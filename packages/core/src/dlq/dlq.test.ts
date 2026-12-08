import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  moveToDeadLetter,
  listDeadLetterTasks,
  getDeadLetterEntry,
  redriveTask,
  redriveAll,
  clearDeadLetter,
  getDeadLetterStats,
} from "./dlq.ts";
import type { DeadLetterEntry } from "./dlq.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function tmpDir(prefix: string): string {
  const dir = join(tmpdir(), `hh-dlq-test-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function writeTask(dir: string, task: Record<string, unknown>): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${task.id}.json`), JSON.stringify(task, null, 2));
}

function readTask(dir: string, id: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(dir, `${id}.json`), "utf-8"));
}

function writeDlqEntry(dir: string, entry: DeadLetterEntry): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${entry.task_id}.json`), JSON.stringify(entry, null, 2));
}

function failedTask(id: string, overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id,
    status: "failed",
    objective: "test task",
    to: "glados",
    from: "calcifer",
    priority: "normal",
    approval_status: "approved",
    created_at: "2026-12-08T00:00:00.000Z",
    updated_at: "2026-12-08T01:00:00.000Z",
    ...overrides,
  };
}

function dlqEntry(taskId: string, overrides: Partial<DeadLetterEntry> = {}): DeadLetterEntry {
  return {
    task_id: taskId,
    objective: "test task",
    peer: "glados",
    reason: "max retries exceeded",
    attempts: 3,
    last_error: "connection refused",
    moved_at: "2026-12-08T01:00:00.000Z",
    original_priority: "normal",
    original_created_at: "2026-12-08T00:00:00.000Z",
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("dlq", () => {
  let taskDir: string;
  let dlqDir: string;

  beforeEach(() => {
    taskDir = tmpDir("tasks");
    dlqDir = tmpDir("dlq");
  });

  afterEach(() => {
    try { rmSync(taskDir, { recursive: true, force: true }); } catch {}
    try { rmSync(dlqDir, { recursive: true, force: true }); } catch {}
  });

  describe("moveToDeadLetter", () => {
    it("creates DLQ entry from existing task", async () => {
      const task = failedTask("move-1");
      writeTask(taskDir, task);

      const entry = await moveToDeadLetter("move-1", {
        reason: "max retries exceeded",
        attempts: 3,
        last_error: "connection refused",
        dlqDir,
        taskDir,
      });

      expect(entry).not.toBeNull();
      expect(entry!.task_id).toBe("move-1");
      expect(entry!.objective).toBe("test task");
      expect(entry!.peer).toBe("glados");
      expect(entry!.reason).toBe("max retries exceeded");
      expect(entry!.attempts).toBe(3);
      expect(entry!.last_error).toBe("connection refused");
      expect(entry!.original_priority).toBe("normal");
      expect(entry!.moved_at).toBeDefined();

      // DLQ file should exist
      const dlqFile = join(dlqDir, "move-1.json");
      expect(existsSync(dlqFile)).toBe(true);

      // Original task should be marked as dead_letter
      const updated = readTask(taskDir, "move-1");
      expect(updated.status).toBe("dead_letter");
      expect(updated.dlq_reason).toBe("max retries exceeded");
    });

    it("preserves original task in DLQ entry", async () => {
      const task = failedTask("preserve-1", { custom_field: "preserved" });
      writeTask(taskDir, task);

      const entry = await moveToDeadLetter("preserve-1", {
        reason: "test",
        attempts: 1,
        last_error: "err",
        dlqDir,
        taskDir,
      });

      expect(entry!.original_task).toBeDefined();
      expect(entry!.original_task!.custom_field).toBe("preserved");
    });

    it("returns null for non-existent task", async () => {
      const entry = await moveToDeadLetter("nonexistent", {
        reason: "test",
        attempts: 1,
        last_error: "err",
        dlqDir,
        taskDir,
      });

      expect(entry).toBeNull();
    });

    it("handles high priority tasks", async () => {
      const task = failedTask("high-1", { priority: "high" });
      writeTask(taskDir, task);

      const entry = await moveToDeadLetter("high-1", {
        reason: "timeout",
        attempts: 5,
        last_error: "timeout after 120s",
        dlqDir,
        taskDir,
      });

      expect(entry!.original_priority).toBe("high");
    });
  });

  describe("listDeadLetterTasks", () => {
    it("returns empty array when DLQ dir does not exist", async () => {
      const entries = await listDeadLetterTasks({
        dlqDir: join(tmpdir(), "nonexistent-dlq-" + Date.now()),
      });
      expect(entries).toEqual([]);
    });

    it("lists all DLQ entries sorted by moved_at (newest first)", async () => {
      writeDlqEntry(dlqDir, dlqEntry("old-1", { moved_at: "2026-12-07T00:00:00.000Z" }));
      writeDlqEntry(dlqDir, dlqEntry("new-1", { moved_at: "2026-12-08T12:00:00.000Z" }));
      writeDlqEntry(dlqDir, dlqEntry("mid-1", { moved_at: "2026-12-08T00:00:00.000Z" }));

      const entries = await listDeadLetterTasks({ dlqDir });

      expect(entries).toHaveLength(3);
      expect(entries[0].task_id).toBe("new-1");
      expect(entries[1].task_id).toBe("mid-1");
      expect(entries[2].task_id).toBe("old-1");
    });

    it("filters by peer", async () => {
      writeDlqEntry(dlqDir, dlqEntry("glados-1", { peer: "glados" }));
      writeDlqEntry(dlqDir, dlqEntry("other-1", { peer: "other-node" }));

      const entries = await listDeadLetterTasks({ peer: "glados", dlqDir });

      expect(entries).toHaveLength(1);
      expect(entries[0].task_id).toBe("glados-1");
    });
  });

  describe("getDeadLetterEntry", () => {
    it("finds entry by exact ID", async () => {
      writeDlqEntry(dlqDir, dlqEntry("exact-1"));

      const entry = await getDeadLetterEntry("exact-1", dlqDir);
      expect(entry).not.toBeNull();
      expect(entry!.task_id).toBe("exact-1");
    });

    it("finds entry by prefix", async () => {
      writeDlqEntry(dlqDir, dlqEntry("prefix-match-task-1"));

      const entry = await getDeadLetterEntry("prefix-match", dlqDir);
      expect(entry).not.toBeNull();
      expect(entry!.task_id).toBe("prefix-match-task-1");
    });

    it("returns null for ambiguous prefix", async () => {
      writeDlqEntry(dlqDir, dlqEntry("ambig-1"));
      writeDlqEntry(dlqDir, dlqEntry("ambig-2"));

      const entry = await getDeadLetterEntry("ambig", dlqDir);
      expect(entry).toBeNull();
    });

    it("returns null for no match", async () => {
      const entry = await getDeadLetterEntry("nonexistent", dlqDir);
      expect(entry).toBeNull();
    });
  });

  describe("redriveTask", () => {
    it("restores task to pending queue from DLQ", async () => {
      const task = failedTask("redrive-1", { status: "dead_letter" });
      writeTask(taskDir, task);
      writeDlqEntry(dlqDir, dlqEntry("redrive-1", {
        original_task: task as Record<string, unknown>,
      }));

      const result = await redriveTask("redrive-1", { dlqDir, taskDir });

      expect(result.ok).toBe(true);
      expect(result.task_id).toBe("redrive-1");
      expect(result.peer).toBe("glados");

      // Task should be pending again
      const restored = readTask(taskDir, "redrive-1");
      expect(restored.status).toBe("pending");
      expect(restored.approval_status).toBe("approved");
      expect(restored.dispatch_attempts).toBe(0);
      expect(restored.redriven_from_dlq).toBe(true);
      expect(restored.redriven_at).toBeDefined();

      // DLQ entry should be removed
      expect(existsSync(join(dlqDir, "redrive-1.json"))).toBe(false);
    });

    it("allows priority override on redrive", async () => {
      const task = failedTask("priority-1", { priority: "low" });
      writeTask(taskDir, task);
      writeDlqEntry(dlqDir, dlqEntry("priority-1", {
        original_priority: "low",
        original_task: task as Record<string, unknown>,
      }));

      const result = await redriveTask("priority-1", {
        priority: "high",
        dlqDir,
        taskDir,
      });

      expect(result.ok).toBe(true);
      expect(result.priority).toBe("high");

      const restored = readTask(taskDir, "priority-1");
      expect(restored.priority).toBe("high");
    });

    it("returns error for non-existent DLQ entry", async () => {
      const result = await redriveTask("nonexistent", { dlqDir, taskDir });

      expect(result.ok).toBe(false);
      expect(result.error).toContain("not found");
    });

    it("reconstructs task from DLQ entry when task file is missing", async () => {
      // Don't write a task file — only DLQ entry
      writeDlqEntry(dlqDir, dlqEntry("reconstruct-1", {
        objective: "reconstructed task",
        peer: "glados",
      }));

      const result = await redriveTask("reconstruct-1", { dlqDir, taskDir });

      expect(result.ok).toBe(true);

      const restored = readTask(taskDir, "reconstruct-1");
      expect(restored.status).toBe("pending");
      expect(restored.objective).toBe("reconstructed task");
      expect(restored.to).toBe("glados");
    });

    it("supports prefix matching", async () => {
      writeDlqEntry(dlqDir, dlqEntry("prefix-redrive-task-1"));
      writeTask(taskDir, failedTask("prefix-redrive-task-1", { status: "dead_letter" }));

      const result = await redriveTask("prefix-redrive", { dlqDir, taskDir });

      expect(result.ok).toBe(true);
      expect(result.task_id).toBe("prefix-redrive-task-1");
    });
  });

  describe("redriveAll", () => {
    it("redrives all DLQ entries", async () => {
      writeTask(taskDir, failedTask("all-1", { status: "dead_letter" }));
      writeTask(taskDir, failedTask("all-2", { status: "dead_letter" }));
      writeDlqEntry(dlqDir, dlqEntry("all-1"));
      writeDlqEntry(dlqDir, dlqEntry("all-2"));

      const results = await redriveAll({ dlqDir, taskDir });

      expect(results).toHaveLength(2);
      expect(results.every((r) => r.ok)).toBe(true);

      // Both tasks should be pending
      expect(readTask(taskDir, "all-1").status).toBe("pending");
      expect(readTask(taskDir, "all-2").status).toBe("pending");

      // DLQ should be empty
      const remaining = await listDeadLetterTasks({ dlqDir });
      expect(remaining).toHaveLength(0);
    });

    it("filters redrive by peer", async () => {
      writeTask(taskDir, failedTask("peer-a-1", { to: "glados", status: "dead_letter" }));
      writeTask(taskDir, failedTask("peer-b-1", { to: "other", status: "dead_letter" }));
      writeDlqEntry(dlqDir, dlqEntry("peer-a-1", { peer: "glados" }));
      writeDlqEntry(dlqDir, dlqEntry("peer-b-1", { peer: "other" }));

      const results = await redriveAll({ peer: "glados", dlqDir, taskDir });

      expect(results).toHaveLength(1);
      expect(results[0].task_id).toBe("peer-a-1");

      // Only glados task redriven, other still in DLQ
      const remaining = await listDeadLetterTasks({ dlqDir });
      expect(remaining).toHaveLength(1);
      expect(remaining[0].task_id).toBe("peer-b-1");
    });

    it("returns empty array when DLQ is empty", async () => {
      const results = await redriveAll({ dlqDir, taskDir });
      expect(results).toEqual([]);
    });

    it("allows priority override on bulk redrive", async () => {
      writeTask(taskDir, failedTask("bulk-1", { priority: "low", status: "dead_letter" }));
      writeDlqEntry(dlqDir, dlqEntry("bulk-1", { original_priority: "low" }));

      const results = await redriveAll({ priority: "high", dlqDir, taskDir });

      expect(results).toHaveLength(1);
      expect(results[0].priority).toBe("high");
      expect(readTask(taskDir, "bulk-1").priority).toBe("high");
    });
  });

  describe("clearDeadLetter", () => {
    it("clears a specific DLQ entry by ID", async () => {
      writeDlqEntry(dlqDir, dlqEntry("clear-1"));
      writeDlqEntry(dlqDir, dlqEntry("clear-2"));

      const result = await clearDeadLetter({ taskId: "clear-1", dlqDir });

      expect(result.cleared).toBe(1);
      expect(result.task_ids).toEqual(["clear-1"]);

      // clear-2 should still exist
      expect(existsSync(join(dlqDir, "clear-2.json"))).toBe(true);
    });

    it("clears all DLQ entries", async () => {
      writeDlqEntry(dlqDir, dlqEntry("all-clear-1"));
      writeDlqEntry(dlqDir, dlqEntry("all-clear-2"));
      writeDlqEntry(dlqDir, dlqEntry("all-clear-3"));

      const result = await clearDeadLetter({ dlqDir });

      expect(result.cleared).toBe(3);
      expect(result.task_ids).toHaveLength(3);
    });

    it("returns 0 when clearing non-existent entry", async () => {
      const result = await clearDeadLetter({ taskId: "nonexistent", dlqDir });
      expect(result.cleared).toBe(0);
    });

    it("returns 0 when DLQ is empty", async () => {
      const result = await clearDeadLetter({ dlqDir });
      expect(result.cleared).toBe(0);
    });

    it("supports prefix matching for clear", async () => {
      writeDlqEntry(dlqDir, dlqEntry("prefix-clear-task-1"));

      const result = await clearDeadLetter({ taskId: "prefix-clear", dlqDir });

      expect(result.cleared).toBe(1);
      expect(result.task_ids).toEqual(["prefix-clear-task-1"]);
    });
  });

  describe("getDeadLetterStats", () => {
    it("returns empty stats when DLQ is empty", async () => {
      const stats = await getDeadLetterStats(dlqDir);

      expect(stats.total).toBe(0);
      expect(stats.by_peer).toEqual({});
      expect(stats.oldest_at).toBeNull();
      expect(stats.newest_at).toBeNull();
    });

    it("computes correct stats", async () => {
      writeDlqEntry(dlqDir, dlqEntry("stats-1", {
        peer: "glados",
        moved_at: "2026-12-07T00:00:00.000Z",
      }));
      writeDlqEntry(dlqDir, dlqEntry("stats-2", {
        peer: "glados",
        moved_at: "2026-12-08T12:00:00.000Z",
      }));
      writeDlqEntry(dlqDir, dlqEntry("stats-3", {
        peer: "other-node",
        moved_at: "2026-12-08T06:00:00.000Z",
      }));

      const stats = await getDeadLetterStats(dlqDir);

      expect(stats.total).toBe(3);
      expect(stats.by_peer).toEqual({ glados: 2, "other-node": 1 });
      expect(stats.oldest_at).toBe("2026-12-07T00:00:00.000Z");
      expect(stats.newest_at).toBe("2026-12-08T12:00:00.000Z");
    });
  });
});
