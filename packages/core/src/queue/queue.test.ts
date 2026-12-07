/**
 * queue/queue.test.ts — unit tests for task queue & priority dispatch
 *
 * Phase 19 — Calcifer (2026-12-06)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  effectivePriority,
  compareQueueOrder,
  isValidPriority,
  getTaskQueue,
  setPriority,
  promoteTask,
  demoteTask,
  getQueueStats,
  findQueueTask,
  nextDispatchable,
  PRIORITY_ORDER,
} from "./queue.ts";
import type { QueueTaskState, TaskPriority } from "./queue.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

let tmpDir: string;

function makeTask(overrides: Partial<QueueTaskState> = {}): QueueTaskState {
  return {
    id: "task-0001-0000-0000-000000000001",
    objective: "Run inference",
    status: "pending",
    from: "calcifer",
    to: "glados",
    created_at: "2026-12-06T10:00:00Z",
    updated_at: "2026-12-06T10:00:00Z",
    ...overrides,
  };
}

async function writeTask(task: QueueTaskState, dir?: string): Promise<void> {
  await writeFile(
    join(dir ?? tmpDir, `${task.id}.json`),
    JSON.stringify(task, null, 2),
  );
}

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "queue-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

// ─── effectivePriority ───────────────────────────────────────────────────────

describe("effectivePriority", () => {
  it("returns the task's explicit priority", () => {
    expect(effectivePriority(makeTask({ priority: "high" }))).toBe("high");
    expect(effectivePriority(makeTask({ priority: "low" }))).toBe("low");
  });

  it("defaults to 'normal' when priority is not set", () => {
    expect(effectivePriority(makeTask())).toBe("normal");
  });
});

// ─── isValidPriority ─────────────────────────────────────────────────────────

describe("isValidPriority", () => {
  it("accepts valid priorities", () => {
    expect(isValidPriority("high")).toBe(true);
    expect(isValidPriority("normal")).toBe(true);
    expect(isValidPriority("low")).toBe(true);
  });

  it("rejects invalid strings", () => {
    expect(isValidPriority("urgent")).toBe(false);
    expect(isValidPriority("")).toBe(false);
    expect(isValidPriority("HIGH")).toBe(false);
  });
});

// ─── compareQueueOrder ───────────────────────────────────────────────────────

describe("compareQueueOrder", () => {
  it("sorts high before normal before low", () => {
    const high = makeTask({ priority: "high", created_at: "2026-12-06T12:00:00Z" });
    const normal = makeTask({ priority: "normal", created_at: "2026-12-06T10:00:00Z" });
    const low = makeTask({ priority: "low", created_at: "2026-12-06T08:00:00Z" });

    const sorted = [low, normal, high].sort(compareQueueOrder);
    expect(sorted.map((t) => t.priority)).toEqual(["high", "normal", "low"]);
  });

  it("sorts FIFO within same priority (oldest first)", () => {
    const older = makeTask({
      id: "task-older",
      priority: "normal",
      created_at: "2026-12-06T08:00:00Z",
    });
    const newer = makeTask({
      id: "task-newer",
      priority: "normal",
      created_at: "2026-12-06T12:00:00Z",
    });

    const sorted = [newer, older].sort(compareQueueOrder);
    expect(sorted[0].id).toBe("task-older");
    expect(sorted[1].id).toBe("task-newer");
  });

  it("high-priority newer beats normal-priority older", () => {
    const highNew = makeTask({
      id: "high-new",
      priority: "high",
      created_at: "2026-12-06T12:00:00Z",
    });
    const normalOld = makeTask({
      id: "normal-old",
      priority: "normal",
      created_at: "2026-12-06T08:00:00Z",
    });

    expect(compareQueueOrder(highNew, normalOld)).toBeLessThan(0);
  });
});

// ─── PRIORITY_ORDER ──────────────────────────────────────────────────────────

describe("PRIORITY_ORDER", () => {
  it("maps high < normal < low", () => {
    expect(PRIORITY_ORDER.high).toBeLessThan(PRIORITY_ORDER.normal);
    expect(PRIORITY_ORDER.normal).toBeLessThan(PRIORITY_ORDER.low);
  });
});

// ─── getTaskQueue ────────────────────────────────────────────────────────────

describe("getTaskQueue", () => {
  it("returns empty array for non-existent directory", async () => {
    const result = await getTaskQueue({ stateDir: "/tmp/no-such-dir-queue-test" });
    expect(result).toEqual([]);
  });

  it("returns only pending tasks sorted by priority", async () => {
    await writeTask(makeTask({ id: "t-high", priority: "high", status: "pending" }));
    await writeTask(makeTask({ id: "t-low", priority: "low", status: "pending" }));
    await writeTask(makeTask({ id: "t-done", status: "completed" }));
    await writeTask(makeTask({ id: "t-normal", status: "pending" }));

    const queue = await getTaskQueue({ stateDir: tmpDir });
    expect(queue).toHaveLength(3);
    expect(queue[0].id).toBe("t-high");
    expect(queue[1].id).toBe("t-normal");
    expect(queue[2].id).toBe("t-low");
  });

  it("filters by peer name", async () => {
    await writeTask(makeTask({ id: "t1", to: "glados", status: "pending" }));
    await writeTask(makeTask({ id: "t2", to: "skynet", status: "pending" }));

    const queue = await getTaskQueue({ stateDir: tmpDir, peer: "glados" });
    expect(queue).toHaveLength(1);
    expect(queue[0].id).toBe("t1");
  });

  it("skips malformed JSON files gracefully", async () => {
    await writeTask(makeTask({ id: "t-good", status: "pending" }));
    await writeFile(join(tmpDir, "corrupt.json"), "not valid json{{{");

    const queue = await getTaskQueue({ stateDir: tmpDir });
    expect(queue).toHaveLength(1);
    expect(queue[0].id).toBe("t-good");
  });

  it("ignores non-JSON files", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending" }));
    await writeFile(join(tmpDir, "readme.txt"), "ignore me");

    const queue = await getTaskQueue({ stateDir: tmpDir });
    expect(queue).toHaveLength(1);
  });
});

// ─── setPriority ─────────────────────────────────────────────────────────────

describe("setPriority", () => {
  it("sets priority on a pending task", async () => {
    const task = makeTask({ id: "t1", status: "pending" });
    await writeTask(task);

    const result = await setPriority("t1", "high", tmpDir);
    expect(result).not.toBeNull();
    expect(result!.previous_priority).toBe("normal");
    expect(result!.new_priority).toBe("high");
    expect(result!.task.priority).toBe("high");

    // Verify persisted
    const raw = JSON.parse(await readFile(join(tmpDir, "t1.json"), "utf-8"));
    expect(raw.priority).toBe("high");
  });

  it("returns null for non-existent task", async () => {
    const result = await setPriority("no-such-task", "high", tmpDir);
    expect(result).toBeNull();
  });

  it("returns null for non-pending task", async () => {
    await writeTask(makeTask({ id: "t1", status: "completed" }));

    const result = await setPriority("t1", "high", tmpDir);
    expect(result).toBeNull();
  });

  it("updates the updated_at timestamp", async () => {
    const task = makeTask({ id: "t1", status: "pending", updated_at: "2026-01-01T00:00:00Z" });
    await writeTask(task);

    const result = await setPriority("t1", "low", tmpDir);
    expect(new Date(result!.task.updated_at).getTime()).toBeGreaterThan(
      new Date("2026-01-01T00:00:00Z").getTime(),
    );
  });
});

// ─── promoteTask ─────────────────────────────────────────────────────────────

describe("promoteTask", () => {
  it("promotes low → normal", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending", priority: "low" }));
    const result = await promoteTask("t1", tmpDir);
    expect(result).not.toBeNull();
    expect(result!.previous_priority).toBe("low");
    expect(result!.new_priority).toBe("normal");
  });

  it("promotes normal → high", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending", priority: "normal" }));
    const result = await promoteTask("t1", tmpDir);
    expect(result!.new_priority).toBe("high");
  });

  it("returns null when already at highest (high)", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending", priority: "high" }));
    const result = await promoteTask("t1", tmpDir);
    expect(result).toBeNull();
  });

  it("returns null for non-existent task", async () => {
    const result = await promoteTask("missing", tmpDir);
    expect(result).toBeNull();
  });

  it("returns null for completed task", async () => {
    await writeTask(makeTask({ id: "t1", status: "completed", priority: "low" }));
    const result = await promoteTask("t1", tmpDir);
    expect(result).toBeNull();
  });
});

// ─── demoteTask ──────────────────────────────────────────────────────────────

describe("demoteTask", () => {
  it("demotes high → normal", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending", priority: "high" }));
    const result = await demoteTask("t1", tmpDir);
    expect(result!.previous_priority).toBe("high");
    expect(result!.new_priority).toBe("normal");
  });

  it("demotes normal → low", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending" }));
    const result = await demoteTask("t1", tmpDir);
    expect(result!.new_priority).toBe("low");
  });

  it("returns null when already at lowest (low)", async () => {
    await writeTask(makeTask({ id: "t1", status: "pending", priority: "low" }));
    const result = await demoteTask("t1", tmpDir);
    expect(result).toBeNull();
  });
});

// ─── getQueueStats ───────────────────────────────────────────────────────────

describe("getQueueStats", () => {
  it("returns zeroed stats for empty queue", async () => {
    const stats = await getQueueStats(tmpDir);
    expect(stats.total_pending).toBe(0);
    expect(stats.by_priority).toEqual({ high: 0, normal: 0, low: 0 });
    expect(stats.by_peer).toEqual({});
    expect(stats.oldest_pending_at).toBeNull();
    expect(stats.newest_pending_at).toBeNull();
    expect(stats.approval_pending).toBe(0);
    expect(stats.approval_approved).toBe(0);
  });

  it("computes correct stats across priorities and peers", async () => {
    await writeTask(makeTask({
      id: "t1", status: "pending", priority: "high",
      to: "glados", created_at: "2026-12-06T08:00:00Z",
    }));
    await writeTask(makeTask({
      id: "t2", status: "pending", priority: "normal",
      to: "glados", created_at: "2026-12-06T10:00:00Z",
    }));
    await writeTask(makeTask({
      id: "t3", status: "pending", priority: "low",
      to: "skynet", created_at: "2026-12-06T12:00:00Z",
      approval_status: "pending",
    }));

    const stats = await getQueueStats(tmpDir);
    expect(stats.total_pending).toBe(3);
    expect(stats.by_priority).toEqual({ high: 1, normal: 1, low: 1 });
    expect(stats.by_peer).toEqual({ glados: 2, skynet: 1 });
    expect(stats.oldest_pending_at).toBe("2026-12-06T08:00:00.000Z");
    expect(stats.newest_pending_at).toBe("2026-12-06T12:00:00.000Z");
    expect(stats.approval_pending).toBe(1);
    expect(stats.approval_approved).toBe(0);
  });

  it("tracks approval_approved count", async () => {
    await writeTask(makeTask({
      id: "t1", status: "pending", approval_status: "approved",
    }));
    await writeTask(makeTask({
      id: "t2", status: "pending", approval_status: "pending",
    }));

    const stats = await getQueueStats(tmpDir);
    expect(stats.approval_approved).toBe(1);
    expect(stats.approval_pending).toBe(1);
  });
});

// ─── findQueueTask ───────────────────────────────────────────────────────────

describe("findQueueTask", () => {
  it("finds task by exact ID", async () => {
    await writeTask(makeTask({ id: "task-exact-id" }));
    const found = await findQueueTask("task-exact-id", tmpDir);
    expect(found).not.toBeNull();
    expect(found!.id).toBe("task-exact-id");
  });

  it("finds task by ID prefix", async () => {
    await writeTask(makeTask({ id: "task-abcdef-1234" }));
    const found = await findQueueTask("task-abcdef", tmpDir);
    expect(found).not.toBeNull();
    expect(found!.id).toBe("task-abcdef-1234");
  });

  it("returns null for ambiguous prefix", async () => {
    await writeTask(makeTask({ id: "task-abc-001" }));
    await writeTask(makeTask({ id: "task-abc-002" }));
    const found = await findQueueTask("task-abc", tmpDir);
    expect(found).toBeNull();
  });

  it("returns null for non-existent task", async () => {
    const found = await findQueueTask("no-such-id", tmpDir);
    expect(found).toBeNull();
  });

  it("returns null for non-existent directory", async () => {
    const found = await findQueueTask("test", "/tmp/no-such-queue-dir-test");
    expect(found).toBeNull();
  });
});

// ─── nextDispatchable ────────────────────────────────────────────────────────

describe("nextDispatchable", () => {
  it("returns highest-priority dispatchable task", async () => {
    await writeTask(makeTask({
      id: "t-low", priority: "low", status: "pending",
    }));
    await writeTask(makeTask({
      id: "t-high", priority: "high", status: "pending",
    }));

    const next = await nextDispatchable({ stateDir: tmpDir });
    expect(next).not.toBeNull();
    expect(next!.id).toBe("t-high");
  });

  it("skips tasks with approval_status=pending", async () => {
    await writeTask(makeTask({
      id: "t-awaiting", priority: "high", status: "pending",
      approval_status: "pending",
    }));
    await writeTask(makeTask({
      id: "t-ready", priority: "low", status: "pending",
    }));

    const next = await nextDispatchable({ stateDir: tmpDir });
    expect(next!.id).toBe("t-ready");
  });

  it("includes tasks with approval_status=approved", async () => {
    await writeTask(makeTask({
      id: "t-approved", priority: "normal", status: "pending",
      approval_status: "approved",
    }));

    const next = await nextDispatchable({ stateDir: tmpDir });
    expect(next!.id).toBe("t-approved");
  });

  it("returns null when all tasks need approval", async () => {
    await writeTask(makeTask({
      id: "t1", status: "pending", approval_status: "pending",
    }));
    await writeTask(makeTask({
      id: "t2", status: "pending", approval_status: "pending",
    }));

    const next = await nextDispatchable({ stateDir: tmpDir });
    expect(next).toBeNull();
  });

  it("returns null for empty queue", async () => {
    const next = await nextDispatchable({ stateDir: tmpDir });
    expect(next).toBeNull();
  });

  it("filters by peer", async () => {
    await writeTask(makeTask({
      id: "t-glados", to: "glados", status: "pending", priority: "high",
    }));
    await writeTask(makeTask({
      id: "t-skynet", to: "skynet", status: "pending", priority: "high",
    }));

    const next = await nextDispatchable({ stateDir: tmpDir, peer: "skynet" });
    expect(next!.id).toBe("t-skynet");
  });
});
