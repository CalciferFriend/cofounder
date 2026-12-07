/**
 * commands/queue.test.ts — unit tests for `cofounder queue` subcommands
 *
 * Phase 19 — Calcifer 🔥 (2026-12-06)
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { QueueTaskState, TaskPriority, QueueStats, SetPriorityResult } from "@cofounder/core";

// ─── Mock state ──────────────────────────────────────────────────────────────

let _queue: QueueTaskState[] = [];
let _stats: QueueStats = {
  total_pending: 0,
  by_priority: { high: 0, normal: 0, low: 0 },
  by_peer: {},
  oldest_pending_at: null,
  newest_pending_at: null,
  approval_pending: 0,
  approval_approved: 0,
};
let _setPriorityResult: SetPriorityResult | null = null;
let _promoteResult: SetPriorityResult | null = null;
let _demoteResult: SetPriorityResult | null = null;
let _nextResult: QueueTaskState | null = null;

vi.mock("@cofounder/core", () => ({
  getTaskQueue: vi.fn(async () => _queue),
  getQueueStats: vi.fn(async () => _stats),
  setPriority: vi.fn(async () => _setPriorityResult),
  promoteTask: vi.fn(async () => _promoteResult),
  demoteTask: vi.fn(async () => _demoteResult),
  nextDispatchable: vi.fn(async () => _nextResult),
  isValidPriority: vi.fn((v: string) => v === "high" || v === "normal" || v === "low"),
  effectivePriority: vi.fn((t: QueueTaskState) => t.priority ?? "normal"),
}));

vi.mock("@clack/prompts", () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  note: vi.fn(),
  log: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    success: vi.fn(),
    step: vi.fn(),
  },
  spinner: vi.fn(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    message: vi.fn(),
  })),
}));

// ─── Import after mocks ──────────────────────────────────────────────────────

const {
  queueList,
  queueStatsCli,
  queueSet,
  queuePromote,
  queueDemote,
  queueNext,
} = await import("./queue.ts");
const p = await import("@clack/prompts");

// ─── Helpers ─────────────────────────────────────────────────────────────────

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

let stdoutChunks: string[];

beforeEach(() => {
  _queue = [];
  _stats = {
    total_pending: 0,
    by_priority: { high: 0, normal: 0, low: 0 },
    by_peer: {},
    oldest_pending_at: null,
    newest_pending_at: null,
    approval_pending: 0,
    approval_approved: 0,
  };
  _setPriorityResult = null;
  _promoteResult = null;
  _demoteResult = null;
  _nextResult = null;
  stdoutChunks = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: any) => {
    stdoutChunks.push(String(chunk));
    return true;
  });
  vi.mocked(p.log.info).mockReset();
  vi.mocked(p.log.error).mockReset();
  vi.mocked(p.log.warn).mockReset();
  vi.mocked(p.log.success).mockReset();
});

// ─── queueList ───────────────────────────────────────────────────────────────

describe("queueList", () => {
  it("outputs empty JSON array when queue is empty and --json set", async () => {
    _queue = [];
    await queueList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(0);
  });

  it("outputs JSON array with task details when --json set", async () => {
    _queue = [makeTask({ priority: "high" })];
    await queueList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].task_id).toBe("task-0001-0000-0000-000000000001");
    expect(parsed[0].priority).toBe("high");
    expect(parsed[0].from).toBe("calcifer");
    expect(parsed[0].to).toBe("glados");
    expect(parsed[0].objective).toBe("Run inference");
  });

  it("displays info message when queue is empty (human mode)", async () => {
    _queue = [];
    await queueList({});
    expect(p.log.info).toHaveBeenCalledWith("Task queue is empty.");
  });

  it("displays tasks in human-readable format", async () => {
    _queue = [makeTask()];
    await queueList({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("1 pending task"))).toBe(true);
  });

  it("pluralises correctly for multiple tasks", async () => {
    _queue = [
      makeTask({ id: "task-001" }),
      makeTask({ id: "task-002" }),
    ];
    await queueList({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("2 pending tasks"))).toBe(true);
  });

  it("includes approval_status as null in JSON when not set", async () => {
    _queue = [makeTask()];
    await queueList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed[0].approval_status).toBeNull();
  });

  it("includes approval_status in JSON when set", async () => {
    _queue = [makeTask({ approval_status: "pending" })];
    await queueList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed[0].approval_status).toBe("pending");
  });
});

// ─── queueStatsCli ───────────────────────────────────────────────────────────

describe("queueStatsCli", () => {
  it("outputs JSON stats when --json set", async () => {
    _stats = {
      total_pending: 3,
      by_priority: { high: 1, normal: 1, low: 1 },
      by_peer: { glados: 2, skynet: 1 },
      oldest_pending_at: "2026-12-06T08:00:00Z",
      newest_pending_at: "2026-12-06T12:00:00Z",
      approval_pending: 1,
      approval_approved: 1,
    };
    await queueStatsCli({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.total_pending).toBe(3);
    expect(parsed.by_priority.high).toBe(1);
    expect(parsed.by_peer.glados).toBe(2);
    expect(parsed.approval_pending).toBe(1);
  });

  it("displays info message when queue is empty (human mode)", async () => {
    _stats = {
      total_pending: 0,
      by_priority: { high: 0, normal: 0, low: 0 },
      by_peer: {},
      oldest_pending_at: null,
      newest_pending_at: null,
      approval_pending: 0,
      approval_approved: 0,
    };
    await queueStatsCli({});
    expect(p.log.info).toHaveBeenCalledWith("Queue is empty.");
  });

  it("displays stats in human-readable format", async () => {
    _stats = {
      total_pending: 2,
      by_priority: { high: 1, normal: 1, low: 0 },
      by_peer: { glados: 2 },
      oldest_pending_at: "2026-12-06T08:00:00Z",
      newest_pending_at: "2026-12-06T10:00:00Z",
      approval_pending: 0,
      approval_approved: 0,
    };
    await queueStatsCli({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("Total pending"))).toBe(true);
    expect(calls.some((c) => c.includes("2"))).toBe(true);
  });
});

// ─── queueSet ────────────────────────────────────────────────────────────────

describe("queueSet", () => {
  it("sets priority and shows success (human mode)", async () => {
    _setPriorityResult = {
      task: makeTask({ id: "abc12345", priority: "high" }),
      previous_priority: "normal",
      new_priority: "high",
    };
    await queueSet("abc12345", "high", {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("normal");
    expect(msg).toContain("high");
  });

  it("outputs JSON on success when --json set", async () => {
    _setPriorityResult = {
      task: makeTask({ id: "abc12345", priority: "low" }),
      previous_priority: "normal",
      new_priority: "low",
    };
    await queueSet("abc12345", "low", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe("abc12345");
    expect(parsed.previous_priority).toBe("normal");
    expect(parsed.new_priority).toBe("low");
  });

  it("shows error for invalid priority (human mode)", async () => {
    await queueSet("abc", "urgent", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Invalid priority");
  });

  it("outputs JSON error for invalid priority when --json set", async () => {
    await queueSet("abc", "urgent", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Invalid priority");
  });

  it("shows error when task not found (human mode)", async () => {
    _setPriorityResult = null;
    await queueSet("zzz", "high", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("No pending task");
  });

  it("outputs JSON error when task not found and --json set", async () => {
    _setPriorityResult = null;
    await queueSet("zzz", "high", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("No pending task");
  });
});

// ─── queuePromote ────────────────────────────────────────────────────────────

describe("queuePromote", () => {
  it("promotes a task and shows success (human mode)", async () => {
    _promoteResult = {
      task: makeTask({ id: "abc12345", priority: "high" }),
      previous_priority: "normal",
      new_priority: "high",
    };
    await queuePromote("abc12345", {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("promoted");
    expect(msg).toContain("normal");
    expect(msg).toContain("high");
  });

  it("outputs JSON on success when --json set", async () => {
    _promoteResult = {
      task: makeTask({ id: "abc12345", priority: "high" }),
      previous_priority: "normal",
      new_priority: "high",
    };
    await queuePromote("abc12345", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe("abc12345");
    expect(parsed.new_priority).toBe("high");
  });

  it("shows error when cannot promote (human mode)", async () => {
    _promoteResult = null;
    await queuePromote("zzz", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Cannot promote");
  });

  it("outputs JSON error when cannot promote and --json set", async () => {
    _promoteResult = null;
    await queuePromote("zzz", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Cannot promote");
  });
});

// ─── queueDemote ─────────────────────────────────────────────────────────────

describe("queueDemote", () => {
  it("demotes a task and shows success (human mode)", async () => {
    _demoteResult = {
      task: makeTask({ id: "abc12345", priority: "low" }),
      previous_priority: "normal",
      new_priority: "low",
    };
    await queueDemote("abc12345", {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("demoted");
    expect(msg).toContain("normal");
    expect(msg).toContain("low");
  });

  it("outputs JSON on success when --json set", async () => {
    _demoteResult = {
      task: makeTask({ id: "abc12345", priority: "low" }),
      previous_priority: "normal",
      new_priority: "low",
    };
    await queueDemote("abc12345", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe("abc12345");
    expect(parsed.new_priority).toBe("low");
  });

  it("shows error when cannot demote (human mode)", async () => {
    _demoteResult = null;
    await queueDemote("zzz", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Cannot demote");
  });

  it("outputs JSON error when cannot demote and --json set", async () => {
    _demoteResult = null;
    await queueDemote("zzz", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Cannot demote");
  });
});

// ─── queueNext ───────────────────────────────────────────────────────────────

describe("queueNext", () => {
  it("displays next dispatchable task (human mode)", async () => {
    _nextResult = makeTask({ id: "task-ready", priority: "high" });
    await queueNext({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("Next dispatchable"))).toBe(true);
    expect(calls.some((c) => c.includes("task-rea"))).toBe(true);
  });

  it("outputs JSON with task details when --json set", async () => {
    _nextResult = makeTask({ id: "task-ready", priority: "high" });
    await queueNext({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task.task_id).toBe("task-ready");
    expect(parsed.task.priority).toBe("high");
  });

  it("displays info when no dispatchable tasks (human mode)", async () => {
    _nextResult = null;
    await queueNext({});
    expect(p.log.info).toHaveBeenCalledWith("No dispatchable tasks in queue.");
  });

  it("outputs JSON with null task when no dispatchable tasks and --json set", async () => {
    _nextResult = null;
    await queueNext({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.task).toBeNull();
  });

  it("includes approval_status in JSON output when set", async () => {
    _nextResult = makeTask({ id: "task-approved", approval_status: "approved" });
    await queueNext({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.task.approval_status).toBe("approved");
  });

  it("sets approval_status to null in JSON when not set on task", async () => {
    _nextResult = makeTask({ id: "task-noapproval" });
    await queueNext({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.task.approval_status).toBeNull();
  });
});
