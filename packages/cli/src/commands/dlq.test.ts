/**
 * commands/dlq.test.ts — unit tests for `cofounder dlq` subcommands
 *
 * Phase 22 — Calcifer 🔥 (2026-12-08)
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type { DeadLetterEntry, DeadLetterStats, RedriveResult } from "@cofounder/core";

// ─── Mock state ──────────────────────────────────────────────────────────────

let _entries: DeadLetterEntry[] = [];
let _entry: DeadLetterEntry | null = null;
let _redriveResult: RedriveResult = { task_id: "", peer: "", priority: "normal", ok: false, error: "not set" };
let _redriveAllResults: RedriveResult[] = [];
let _clearResult: { cleared: number; task_ids: string[] } = { cleared: 0, task_ids: [] };
let _stats: DeadLetterStats = { total: 0, by_peer: {}, oldest_at: null, newest_at: null };

vi.mock("@cofounder/core", () => ({
  listDeadLetterTasks: vi.fn(async () => _entries),
  getDeadLetterEntry: vi.fn(async () => _entry),
  redriveTask: vi.fn(async () => _redriveResult),
  redriveAll: vi.fn(async () => _redriveAllResults),
  clearDeadLetter: vi.fn(async () => _clearResult),
  getDeadLetterStats: vi.fn(async () => _stats),
  isValidPriority: vi.fn((v: string) => v === "high" || v === "normal" || v === "low"),
}));

vi.mock("@clack/prompts", () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  note: vi.fn(),
  confirm: vi.fn(async () => true),
  isCancel: vi.fn(() => false),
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
  dlqList,
  dlqShow,
  dlqRedrive,
  dlqRedriveAll,
  dlqClear,
  dlqStats,
} = await import("./dlq.ts");
const p = await import("@clack/prompts");

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeEntry(overrides: Partial<DeadLetterEntry> = {}): DeadLetterEntry {
  return {
    task_id: "dead-0001-0000-0000-000000000001",
    objective: "Run inference on model",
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

let stdoutChunks: string[];

beforeEach(() => {
  _entries = [];
  _entry = null;
  _redriveResult = { task_id: "", peer: "", priority: "normal", ok: false, error: "not set" };
  _redriveAllResults = [];
  _clearResult = { cleared: 0, task_ids: [] };
  _stats = { total: 0, by_peer: {}, oldest_at: null, newest_at: null };
  stdoutChunks = [];
  process.exitCode = undefined;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: any) => {
    stdoutChunks.push(String(chunk));
    return true;
  });
  vi.mocked(p.log.info).mockReset();
  vi.mocked(p.log.error).mockReset();
  vi.mocked(p.log.warn).mockReset();
  vi.mocked(p.log.success).mockReset();
});

// ─── dlqList ──────────────────────────────────────────────────────────────────

describe("dlqList", () => {
  it("outputs empty JSON array when DLQ is empty and --json set", async () => {
    _entries = [];
    await dlqList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(0);
  });

  it("outputs JSON array with entry details when --json set", async () => {
    _entries = [makeEntry()];
    await dlqList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed).toHaveLength(1);
    expect(parsed[0].task_id).toBe("dead-0001-0000-0000-000000000001");
    expect(parsed[0].peer).toBe("glados");
    expect(parsed[0].reason).toBe("max retries exceeded");
    expect(parsed[0].attempts).toBe(3);
  });

  it("displays info message when DLQ is empty (human mode)", async () => {
    _entries = [];
    await dlqList({});
    expect(p.log.info).toHaveBeenCalledWith("Dead letter queue is empty.");
  });

  it("displays entries in human-readable format", async () => {
    _entries = [makeEntry()];
    await dlqList({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("1 dead-letter task"))).toBe(true);
  });

  it("pluralises correctly for multiple entries", async () => {
    _entries = [
      makeEntry({ task_id: "dead-001" }),
      makeEntry({ task_id: "dead-002" }),
    ];
    await dlqList({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("2 dead-letter tasks"))).toBe(true);
  });

  it("excludes original_task from JSON output", async () => {
    _entries = [makeEntry({ original_task: { id: "dead-001", big: "data" } } as any)];
    await dlqList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed[0].original_task).toBeUndefined();
  });
});

// ─── dlqShow ──────────────────────────────────────────────────────────────────

describe("dlqShow", () => {
  it("outputs JSON entry when --json set", async () => {
    _entry = makeEntry();
    await dlqShow("dead-0001", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.task_id).toBe("dead-0001-0000-0000-000000000001");
    expect(parsed.peer).toBe("glados");
    expect(parsed.attempts).toBe(3);
  });

  it("displays entry details in human-readable format", async () => {
    _entry = makeEntry();
    await dlqShow("dead-0001", {});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("Task ID:"))).toBe(true);
    expect(calls.some((c) => c.includes("glados"))).toBe(true);
    expect(calls.some((c) => c.includes("max retries exceeded"))).toBe(true);
  });

  it("outputs JSON error when entry not found", async () => {
    _entry = null;
    await dlqShow("nonexistent", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.error).toContain("No DLQ entry");
  });

  it("shows error when entry not found (human mode)", async () => {
    _entry = null;
    await dlqShow("nonexistent", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("No DLQ entry");
    expect(process.exitCode).toBe(1);
  });
});

// ─── dlqRedrive ───────────────────────────────────────────────────────────────

describe("dlqRedrive", () => {
  it("outputs JSON result on success when --json set", async () => {
    _redriveResult = { task_id: "dead-001", peer: "glados", priority: "normal", ok: true };
    await dlqRedrive("dead-001", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(true);
    expect(parsed.task_id).toBe("dead-001");
    expect(parsed.priority).toBe("normal");
  });

  it("displays success message in human mode", async () => {
    _redriveResult = { task_id: "dead-001", peer: "glados", priority: "high", ok: true };
    await dlqRedrive("dead-001", {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("redriven");
    expect(msg).toContain("high");
  });

  it("outputs JSON error on failure", async () => {
    _redriveResult = { task_id: "dead-001", peer: "", priority: "normal", ok: false, error: "DLQ entry not found" };
    await dlqRedrive("dead-001", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("not found");
  });

  it("shows error on failure in human mode", async () => {
    _redriveResult = { task_id: "dead-001", peer: "", priority: "normal", ok: false, error: "DLQ entry not found" };
    await dlqRedrive("dead-001", {});
    expect(p.log.error).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("validates priority before redriving", async () => {
    await dlqRedrive("dead-001", { priority: "urgent" });
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg).toContain("Invalid priority");
  });

  it("outputs JSON error for invalid priority when --json set", async () => {
    await dlqRedrive("dead-001", { priority: "urgent", json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("Invalid priority");
  });

  it("allows priority override", async () => {
    _redriveResult = { task_id: "dead-001", peer: "glados", priority: "high", ok: true };
    await dlqRedrive("dead-001", { priority: "high" });
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("high");
  });
});

// ─── dlqRedriveAll ────────────────────────────────────────────────────────────

describe("dlqRedriveAll", () => {
  it("outputs JSON results when --json set", async () => {
    _redriveAllResults = [
      { task_id: "dead-001", peer: "glados", priority: "normal", ok: true },
      { task_id: "dead-002", peer: "glados", priority: "normal", ok: true },
    ];
    await dlqRedriveAll({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].ok).toBe(true);
  });

  it("displays empty message when no entries to redrive", async () => {
    _redriveAllResults = [];
    await dlqRedriveAll({});
    expect(p.log.info).toHaveBeenCalledWith("No DLQ entries to redrive.");
  });

  it("displays per-entry results in human mode", async () => {
    _redriveAllResults = [
      { task_id: "dead-001", peer: "glados", priority: "normal", ok: true },
      { task_id: "dead-002", peer: "glados", priority: "normal", ok: false, error: "failed" },
    ];
    await dlqRedriveAll({});
    expect(p.log.success).toHaveBeenCalledTimes(1);
    expect(p.log.error).toHaveBeenCalledTimes(1);
    const infoMsg = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(infoMsg.some((c) => c.includes("1 ok"))).toBe(true);
    expect(infoMsg.some((c) => c.includes("1 failed"))).toBe(true);
  });

  it("displays only ok count when all succeed", async () => {
    _redriveAllResults = [
      { task_id: "dead-001", peer: "glados", priority: "normal", ok: true },
    ];
    await dlqRedriveAll({});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(infoCalls.some((c) => c.includes("1 ok") && !c.includes("failed"))).toBe(true);
  });
});

// ─── dlqClear ─────────────────────────────────────────────────────────────────

describe("dlqClear", () => {
  it("outputs JSON result when --json set", async () => {
    _clearResult = { cleared: 2, task_ids: ["dead-001", "dead-002"] };
    await dlqClear({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.cleared).toBe(2);
    expect(parsed.task_ids).toHaveLength(2);
  });

  it("displays success message for single entry clear", async () => {
    _clearResult = { cleared: 1, task_ids: ["dead-001"] };
    await dlqClear({ taskId: "dead-001" });
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("1 DLQ entry");
  });

  it("displays success message for multiple entries clear", async () => {
    _clearResult = { cleared: 3, task_ids: ["dead-001", "dead-002", "dead-003"] };
    await dlqClear({ force: true });
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("3 DLQ entries");
  });

  it("displays info when nothing to clear for specific task", async () => {
    _clearResult = { cleared: 0, task_ids: [] };
    await dlqClear({ taskId: "nonexistent" });
    expect(p.log.info).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.info).mock.calls[0][0]);
    expect(msg).toContain("No DLQ entry");
  });

  it("displays info when DLQ is already empty", async () => {
    _clearResult = { cleared: 0, task_ids: [] };
    await dlqClear({ force: true });
    expect(p.log.info).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.info).mock.calls[0][0]);
    expect(msg).toContain("already empty");
  });
});

// ─── dlqStats ─────────────────────────────────────────────────────────────────

describe("dlqStats", () => {
  it("outputs JSON stats when --json set", async () => {
    _stats = {
      total: 3,
      by_peer: { glados: 2, skynet: 1 },
      oldest_at: "2026-12-07T00:00:00.000Z",
      newest_at: "2026-12-08T12:00:00.000Z",
    };
    await dlqStats({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.total).toBe(3);
    expect(parsed.by_peer.glados).toBe(2);
    expect(parsed.oldest_at).toBe("2026-12-07T00:00:00.000Z");
  });

  it("displays info when DLQ is empty (human mode)", async () => {
    _stats = { total: 0, by_peer: {}, oldest_at: null, newest_at: null };
    await dlqStats({});
    expect(p.log.info).toHaveBeenCalledWith("Dead letter queue is empty.");
  });

  it("displays stats in human-readable format", async () => {
    _stats = {
      total: 2,
      by_peer: { glados: 2 },
      oldest_at: "2026-12-08T00:00:00.000Z",
      newest_at: "2026-12-08T12:00:00.000Z",
    };
    await dlqStats({});
    const calls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("Total entries"))).toBe(true);
    expect(calls.some((c) => c.includes("2"))).toBe(true);
    expect(calls.some((c) => c.includes("glados"))).toBe(true);
  });
});
