import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createDispatcher, markTaskRunning } from "./dispatch.ts";
import type { DispatchEvent, Dispatcher } from "./dispatch.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpStateDir(): string {
  const dir = join(tmpdir(), `hh-dispatch-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function writeTask(dir: string, task: Record<string, unknown>): void {
  writeFileSync(join(dir, `${task.id}.json`), JSON.stringify(task, null, 2));
}

function readTask(dir: string, id: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, `${id}.json`), "utf-8"));
}

function pendingTask(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: `task-${Math.random().toString(36).slice(2, 8)}`,
    status: "pending",
    objective: "test task",
    to: "glados",
    approval_status: "approved",
    priority: "normal",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("dispatch", () => {
  let stateDir: string;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    stateDir = tmpStateDir();
  });

  afterEach(() => {
    dispatcher?.stop();
    try { rmSync(stateDir, { recursive: true, force: true }); } catch {}
  });

  describe("markTaskRunning", () => {
    it("marks an existing task as running", async () => {
      const task = pendingTask({ id: "mark-1" });
      writeTask(stateDir, task);

      const result = await markTaskRunning("mark-1", stateDir);
      expect(result).toBe(true);

      const updated = readTask(stateDir, "mark-1");
      expect(updated.status).toBe("running");
      expect(updated.updated_at).toBeDefined();
    });

    it("returns false for non-existent task", async () => {
      const result = await markTaskRunning("nonexistent", stateDir);
      expect(result).toBe(false);
    });
  });

  describe("createDispatcher", () => {
    it("creates a dispatcher with default state", () => {
      dispatcher = createDispatcher({ stateDir });

      const status = dispatcher.status();
      expect(status.running).toBe(false);
      expect(status.dispatched_count).toBe(0);
      expect(status.error_count).toBe(0);
      expect(status.last_dispatch_at).toBeNull();
      expect(status.active_tasks).toEqual([]);
    });

    it("start and stop toggle running state", () => {
      const events: DispatchEvent[] = [];
      dispatcher = createDispatcher({
        stateDir,
        interval_ms: 60_000, // long interval so we control ticks
        onEvent: (e) => events.push(e),
      });

      dispatcher.start();
      expect(dispatcher.status().running).toBe(true);

      dispatcher.stop();
      expect(dispatcher.status().running).toBe(false);

      const types = events.map((e) => e.type);
      expect(types).toContain("start");
      expect(types).toContain("stop");
    });

    it("start is idempotent", () => {
      const events: DispatchEvent[] = [];
      dispatcher = createDispatcher({
        stateDir,
        interval_ms: 60_000,
        onEvent: (e) => events.push(e),
      });

      dispatcher.start();
      dispatcher.start(); // second call should be a no-op
      dispatcher.stop();

      const startEvents = events.filter((e) => e.type === "start");
      expect(startEvents).toHaveLength(1);
    });

    it("stop is idempotent", () => {
      const events: DispatchEvent[] = [];
      dispatcher = createDispatcher({
        stateDir,
        interval_ms: 60_000,
        onEvent: (e) => events.push(e),
      });

      dispatcher.start();
      dispatcher.stop();
      dispatcher.stop(); // second call should be a no-op

      const stopEvents = events.filter((e) => e.type === "stop");
      expect(stopEvents).toHaveLength(1);
    });
  });

  describe("tick", () => {
    it("emits empty when no tasks in queue", async () => {
      const events: DispatchEvent[] = [];
      dispatcher = createDispatcher({
        stateDir,
        onEvent: (e) => events.push(e),
      });

      await dispatcher.tick();

      expect(events.some((e) => e.type === "empty")).toBe(true);
    });

    it("dispatches next task from queue", async () => {
      const task = pendingTask({ id: "dispatch-1", objective: "do the thing" });
      writeTask(stateDir, task);

      const dispatched: Array<{ task: string; opts: Record<string, unknown> }> = [];
      const events: DispatchEvent[] = [];

      dispatcher = createDispatcher({
        stateDir,
        onEvent: (e) => events.push(e),
        dispatchFn: async (t, opts) => {
          dispatched.push({ task: t, opts });
        },
      });

      await dispatcher.tick();

      // Should have emitted a dispatch event
      const dispatchEvent = events.find((e) => e.type === "dispatch");
      expect(dispatchEvent).toBeDefined();
      expect(dispatchEvent!.task_id).toBe("dispatch-1");

      // Wait for async dispatch to complete
      await new Promise((r) => setTimeout(r, 50));

      expect(dispatched).toHaveLength(1);
      expect(dispatched[0].task).toBe("do the thing");
      expect(dispatched[0].opts.peer).toBe("glados");
      expect(dispatched[0].opts.force).toBe(true);
      expect(dispatched[0].opts.noState).toBe(true);

      // Task should be marked as running in state file
      const updated = readTask(stateDir, "dispatch-1");
      expect(updated.status).toBe("running");
    });

    it("respects max_concurrent limit", async () => {
      const task1 = pendingTask({ id: "conc-1" });
      const task2 = pendingTask({ id: "conc-2" });
      writeTask(stateDir, task1);
      writeTask(stateDir, task2);

      const events: DispatchEvent[] = [];
      let resolveDispatch: (() => void) | null = null;

      dispatcher = createDispatcher({
        stateDir,
        max_concurrent: 1,
        onEvent: (e) => events.push(e),
        dispatchFn: async () => {
          // Block until manually resolved
          await new Promise<void>((r) => { resolveDispatch = r; });
        },
      });

      // First tick dispatches task 1
      await dispatcher.tick();
      expect(dispatcher.status().active_tasks).toHaveLength(1);

      // Second tick should skip due to concurrency limit
      await dispatcher.tick();
      const skipEvent = events.find((e) => e.type === "skip" && e.reason?.includes("max_concurrent"));
      expect(skipEvent).toBeDefined();

      // Resolve the first dispatch
      resolveDispatch?.();
      await new Promise((r) => setTimeout(r, 50));
      expect(dispatcher.status().active_tasks).toHaveLength(0);
    });

    it("dry_run logs without dispatching", async () => {
      const task = pendingTask({ id: "dry-1" });
      writeTask(stateDir, task);

      const dispatched: string[] = [];
      const events: DispatchEvent[] = [];

      dispatcher = createDispatcher({
        stateDir,
        dry_run: true,
        onEvent: (e) => events.push(e),
        dispatchFn: async (t) => { dispatched.push(t); },
      });

      await dispatcher.tick();

      const dispatchEvent = events.find((e) => e.type === "dispatch");
      expect(dispatchEvent).toBeDefined();
      expect(dispatchEvent!.reason).toBe("dry_run");

      // Should NOT have actually dispatched
      expect(dispatched).toHaveLength(0);

      // Task should still be pending (not running)
      const unchanged = readTask(stateDir, "dry-1");
      expect(unchanged.status).toBe("pending");
    });

    it("skips already-dispatching tasks", async () => {
      const task = pendingTask({ id: "dup-1" });
      writeTask(stateDir, task);

      const events: DispatchEvent[] = [];
      let resolveFirst: (() => void) | null = null;

      dispatcher = createDispatcher({
        stateDir,
        max_concurrent: 5, // high limit so concurrency isn't the issue
        onEvent: (e) => events.push(e),
        dispatchFn: async () => {
          await new Promise<void>((r) => { resolveFirst = r; });
        },
      });

      // First tick starts dispatching
      await dispatcher.tick();
      expect(dispatcher.status().active_tasks).toContain("dup-1");

      // No other tasks to pick up — should emit empty (since dup-1 is now running)
      // The task was marked running, so nextDispatchable won't return it
      await dispatcher.tick();

      resolveFirst?.();
      await new Promise((r) => setTimeout(r, 50));
    });

    it("handles dispatch errors gracefully", async () => {
      const task = pendingTask({ id: "err-1" });
      writeTask(stateDir, task);

      const events: DispatchEvent[] = [];

      dispatcher = createDispatcher({
        stateDir,
        onEvent: (e) => events.push(e),
        dispatchFn: async () => {
          throw new Error("connection refused");
        },
      });

      await dispatcher.tick();

      // Wait for async error
      await new Promise((r) => setTimeout(r, 50));

      const errorEvent = events.find((e) => e.type === "error" && e.reason?.includes("connection refused"));
      expect(errorEvent).toBeDefined();
      expect(dispatcher.status().error_count).toBe(1);
      expect(dispatcher.status().active_tasks).toHaveLength(0);
    });

    it("tracks dispatch count after success", async () => {
      const task = pendingTask({ id: "count-1" });
      writeTask(stateDir, task);

      dispatcher = createDispatcher({
        stateDir,
        dispatchFn: async () => {},
      });

      await dispatcher.tick();
      await new Promise((r) => setTimeout(r, 50));

      expect(dispatcher.status().dispatched_count).toBe(1);
      expect(dispatcher.status().last_dispatch_at).not.toBeNull();
    });

    it("filters by peer when configured", async () => {
      const task1 = pendingTask({ id: "peer-1", to: "glados" });
      const task2 = pendingTask({ id: "peer-2", to: "other-node" });
      writeTask(stateDir, task1);
      writeTask(stateDir, task2);

      const dispatched: string[] = [];

      dispatcher = createDispatcher({
        stateDir,
        peer: "glados",
        dispatchFn: async (t) => { dispatched.push(t); },
      });

      await dispatcher.tick();
      await new Promise((r) => setTimeout(r, 50));

      // Only glados task should have been dispatched
      const gladosTask = readTask(stateDir, "peer-1");
      expect(gladosTask.status).toBe("running");
    });

    it("skips unapproved tasks", async () => {
      const task = pendingTask({ id: "unapproved-1", approval_status: "pending" });
      writeTask(stateDir, task);

      const events: DispatchEvent[] = [];
      dispatcher = createDispatcher({
        stateDir,
        onEvent: (e) => events.push(e),
      });

      await dispatcher.tick();

      // Should emit empty since the unapproved task isn't dispatchable
      expect(events.some((e) => e.type === "empty")).toBe(true);
    });

    it("respects priority ordering", async () => {
      const lowTask = pendingTask({ id: "low-1", priority: "low", objective: "low priority" });
      const highTask = pendingTask({ id: "high-1", priority: "high", objective: "high priority" });
      writeTask(stateDir, lowTask);
      writeTask(stateDir, highTask);

      const dispatched: string[] = [];

      dispatcher = createDispatcher({
        stateDir,
        dispatchFn: async (t) => { dispatched.push(t); },
      });

      await dispatcher.tick();
      await new Promise((r) => setTimeout(r, 50));

      // High priority should be dispatched first
      expect(dispatched[0]).toBe("high priority");
    });
  });
});
