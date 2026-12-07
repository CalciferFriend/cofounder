/**
 * commands/approve.test.ts — unit tests for `cofounder approve` subcommands
 *
 * Phase 18a — Calcifer (2026-12-05)
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// ─── Mock state ──────────────────────────────────────────────────────────────

let _pendingTasks: any[] = [];
let _approveResult: any = null;
let _rejectResult: any = null;
let _findResult: any = null;

vi.mock("@cofounder/core", () => ({
  listPendingApprovals: vi.fn(async () => _pendingTasks),
  approveTask: vi.fn(async () => _approveResult),
  rejectTask: vi.fn(async () => _rejectResult),
  findTaskByPrefix: vi.fn(async () => _findResult),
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

// Mock send to prevent it from running the full send pipeline after approval
vi.mock("./send.ts", () => ({
  send: vi.fn(async () => undefined),
}));

// ─── Import after mocks ──────────────────────────────────────────────────────

const { approveList, approveGrant, approveDeny } = await import("./approve.ts");
const p = await import("@clack/prompts");

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makePendingTask(overrides: Record<string, unknown> = {}): any {
  return {
    id: "abc12345-0000-0000-0000-000000000001",
    objective: "Deploy the app",
    status: "pending",
    from: "calcifer",
    to: "glados",
    created_at: "2026-12-05T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
    approval_status: "pending",
    approval_requested_at: "2026-12-05T10:00:00Z",
    ...overrides,
  };
}

let stdoutChunks: string[];

beforeEach(() => {
  _pendingTasks = [];
  _approveResult = null;
  _rejectResult = null;
  _findResult = null;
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

// ─── approveList ──────────────────────────────────────────────────────────────

describe("approveList", () => {
  it("outputs JSON array when --json set with no pending tasks", async () => {
    _pendingTasks = [];
    await approveList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(0);
  });

  it("outputs JSON array with task details when --json set", async () => {
    _pendingTasks = [makePendingTask()];
    await approveList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].task_id).toBe("abc12345-0000-0000-0000-000000000001");
    expect(parsed[0].from).toBe("calcifer");
    expect(parsed[0].to).toBe("glados");
    expect(parsed[0].objective).toBe("Deploy the app");
  });

  it("displays info message when no tasks are pending (human mode)", async () => {
    _pendingTasks = [];
    await approveList({});
    expect(p.log.info).toHaveBeenCalledWith("No tasks pending approval.");
  });

  it("displays tasks in human-readable format", async () => {
    _pendingTasks = [makePendingTask()];
    await approveList({});
    // Should show the count header and task details
    expect(p.log.info).toHaveBeenCalled();
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("1 task"))).toBe(true);
  });

  it("pluralises correctly for multiple tasks", async () => {
    _pendingTasks = [
      makePendingTask({ id: "task-001" }),
      makePendingTask({ id: "task-002" }),
    ];
    await approveList({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("2 tasks"))).toBe(true);
  });

  it("includes created_at and approval_requested_at in JSON output", async () => {
    _pendingTasks = [makePendingTask()];
    await approveList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed[0].created_at).toBe("2026-12-05T10:00:00Z");
    expect(parsed[0].approval_requested_at).toBe("2026-12-05T10:00:00Z");
  });
});

// ─── approveGrant ─────────────────────────────────────────────────────────────

describe("approveGrant", () => {
  it("approves a pending task and shows success message", async () => {
    const task = makePendingTask();
    _findResult = task;
    _approveResult = { ...task, approval_status: "approved", approved_by: "manual" };
    await approveGrant("abc12345", {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("approved");
  });

  it("outputs JSON on successful approval when --json set", async () => {
    const task = makePendingTask();
    _findResult = task;
    _approveResult = { ...task, approval_status: "approved", approved_by: "manual" };
    await approveGrant("abc12345", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe(task.id);
    expect(parsed.approval_status).toBe("approved");
    expect(parsed.approved_by).toBe("manual");
  });

  it("shows error when task not found (human mode)", async () => {
    _findResult = null;
    await approveGrant("zzz", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("No task found");
  });

  it("outputs JSON error when task not found and --json set", async () => {
    _findResult = null;
    await approveGrant("zzz", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("No task found");
  });

  it("warns when task is not pending approval (human mode)", async () => {
    _findResult = makePendingTask({ approval_status: "approved" });
    await approveGrant("abc", {});
    expect(p.log.warn).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.warn).mock.calls[0][0]);
    expect(msg).toContain("not pending approval");
  });

  it("outputs JSON error when task is not pending and --json set", async () => {
    _findResult = makePendingTask({ approval_status: "approved" });
    await approveGrant("abc", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("not pending approval");
  });

  it("shows error when approveTask returns null", async () => {
    const task = makePendingTask();
    _findResult = task;
    _approveResult = null;
    await approveGrant("abc12345", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Failed to approve");
  });

  it("outputs JSON error when approveTask returns null and --json set", async () => {
    const task = makePendingTask();
    _findResult = task;
    _approveResult = null;
    await approveGrant("abc12345", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Failed to approve");
  });

  it("includes note in success message when provided", async () => {
    const task = makePendingTask();
    _findResult = task;
    _approveResult = { ...task, approval_status: "approved", approved_by: "manual" };
    await approveGrant("abc12345", { note: "Ship it!" });
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("Ship it!");
  });
});

// ─── approveDeny ──────────────────────────────────────────────────────────────

describe("approveDeny", () => {
  it("rejects a pending task and shows info message", async () => {
    const task = makePendingTask();
    _findResult = task;
    _rejectResult = { ...task, approval_status: "rejected", status: "cancelled" };
    await approveDeny("abc12345", {});
    expect(p.log.info).toHaveBeenCalled();
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("rejected"))).toBe(true);
  });

  it("outputs JSON on successful rejection when --json set", async () => {
    const task = makePendingTask();
    _findResult = task;
    _rejectResult = {
      ...task,
      approval_status: "rejected",
      rejection_reason: "Too risky",
      status: "cancelled",
    };
    await approveDeny("abc12345", { reason: "Too risky", json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe(task.id);
    expect(parsed.approval_status).toBe("rejected");
    expect(parsed.rejection_reason).toBe("Too risky");
    expect(parsed.status).toBe("cancelled");
  });

  it("shows error when task not found (human mode)", async () => {
    _findResult = null;
    await approveDeny("zzz", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("No task found");
  });

  it("outputs JSON error when task not found and --json set", async () => {
    _findResult = null;
    await approveDeny("zzz", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("No task found");
  });

  it("warns when task is not pending approval (human mode)", async () => {
    _findResult = makePendingTask({ approval_status: "rejected" });
    await approveDeny("abc", {});
    expect(p.log.warn).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.warn).mock.calls[0][0]);
    expect(msg).toContain("not pending approval");
  });

  it("shows error when rejectTask returns null", async () => {
    const task = makePendingTask();
    _findResult = task;
    _rejectResult = null;
    await approveDeny("abc12345", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Failed to reject");
  });

  it("outputs JSON error when rejectTask returns null and --json set", async () => {
    const task = makePendingTask();
    _findResult = task;
    _rejectResult = null;
    await approveDeny("abc12345", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Failed to reject");
  });

  it("includes reason in info message when provided", async () => {
    const task = makePendingTask();
    _findResult = task;
    _rejectResult = { ...task, approval_status: "rejected", status: "cancelled", rejection_reason: "Not safe" };
    await approveDeny("abc12345", { reason: "Not safe" });
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("Not safe"))).toBe(true);
  });
});
