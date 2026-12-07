/**
 * commands/deps.test.ts — unit tests for `cofounder deps` subcommands
 *
 * Phase 20 — Calcifer (2026-12-07)
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import type {
  DependencyCheckResult,
  DependencyCheck,
  AddDepsResult,
  RemoveDepsResult,
  DepsTaskState,
  DependencyTree,
  DependencyTreeNode,
} from "@cofounder/core";

// ─── Mock state ──────────────────────────────────────────────────────────────

let _checkResult: DependencyCheckResult | null = null;
let _addResult: AddDepsResult | null = null;
let _removeResult: RemoveDepsResult | null = null;
let _listResult: Array<{ task: DepsTaskState; dep_check: DependencyCheckResult }> = [];
let _treeResult: DependencyTree | null = null;
let _cycleResult: string[] | null = null;

vi.mock("@cofounder/core", () => ({
  checkDependencies: vi.fn(async () => _checkResult),
  addDependencies: vi.fn(async () => _addResult),
  removeDependencies: vi.fn(async () => _removeResult),
  listTasksWithDeps: vi.fn(async () => _listResult),
  buildDependencyTree: vi.fn(async () => _treeResult),
  detectCycle: vi.fn(async () => _cycleResult),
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
  checkDependencies,
  addDependencies,
  removeDependencies,
  listTasksWithDeps,
  buildDependencyTree,
  detectCycle,
} = await import("@cofounder/core");
const { depsCheck, depsAdd, depsRemove, depsList, depsTree } = await import("./deps.ts");
const p = await import("@clack/prompts");

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeTask(overrides: Partial<DepsTaskState> = {}): DepsTaskState {
  return {
    id: "task-001",
    objective: "Run inference",
    status: "pending",
    from: "calcifer",
    to: "glados",
    created_at: "2026-12-07T10:00:00Z",
    updated_at: "2026-12-07T10:00:00Z",
    ...overrides,
  };
}

function makeCheck(overrides: Partial<DependencyCheck> = {}): DependencyCheck {
  return {
    task_id: "dep-001",
    status: "met",
    reason: "Completed successfully",
    ...overrides,
  };
}

function makeTreeNode(overrides: Partial<DependencyTreeNode> = {}): DependencyTreeNode {
  return {
    task_id: "dep-001",
    objective: "Build widgets",
    status: "completed",
    dep_status: "met",
    depends_on: [],
    ...overrides,
  };
}

let stdoutChunks: string[];

beforeEach(() => {
  _checkResult = null;
  _addResult = null;
  _removeResult = null;
  _listResult = [];
  _treeResult = null;
  _cycleResult = null;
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

// ─── depsCheck ───────────────────────────────────────────────────────────────

describe("depsCheck", () => {
  it("displays dependency status for task with all deps met", async () => {
    _checkResult = {
      all_met: true,
      any_failed: false,
      checks: [
        makeCheck({ task_id: "dep-001", status: "met", reason: "Completed successfully" }),
        makeCheck({ task_id: "dep-002", status: "met", reason: "Completed successfully" }),
      ],
    };
    await depsCheck("task-001", {});
    // The final summary line is logged via p.log.info (not success)
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(infoCalls.some((c) => c.includes("met"))).toBe(true);
  });

  it("displays mixed status (met + unmet + failed)", async () => {
    _checkResult = {
      all_met: false,
      any_failed: true,
      checks: [
        makeCheck({ task_id: "dep-001", status: "met", reason: "Completed successfully" }),
        makeCheck({ task_id: "dep-002", status: "unmet", reason: "Task is pending" }),
        makeCheck({ task_id: "dep-003", status: "failed", reason: "Task failed" }),
      ],
    };
    await depsCheck("task-001", {});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const warnCalls = vi.mocked(p.log.warn).mock.calls.map((c) => String(c[0]));
    const errorCalls = vi.mocked(p.log.error).mock.calls.map((c) => String(c[0]));
    const allCalls = [...infoCalls, ...warnCalls, ...errorCalls];
    // Should mention at least the unmet or failed status
    expect(allCalls.some((c) => c.includes("unmet") || c.includes("failed") || c.includes("not met"))).toBe(true);
  });

  it("shows 'no dependencies' for task with empty deps", async () => {
    _checkResult = {
      all_met: true,
      any_failed: false,
      checks: [],
    };
    await depsCheck("task-001", {});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(infoCalls.some((c) => c.toLowerCase().includes("no dependenc"))).toBe(true);
  });

  it("shows error when task not found", async () => {
    _checkResult = null;
    await depsCheck("nonexistent", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg.toLowerCase()).toContain("no task found");
  });

  it("outputs JSON when --json set", async () => {
    _checkResult = {
      all_met: true,
      any_failed: false,
      checks: [
        makeCheck({ task_id: "dep-001", status: "met", reason: "Completed successfully" }),
      ],
    };
    await depsCheck("task-001", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.all_met).toBe(true);
    expect(parsed.any_failed).toBe(false);
    expect(parsed.checks).toHaveLength(1);
    expect(parsed.checks[0].task_id).toBe("dep-001");
    expect(parsed.checks[0].status).toBe("met");
  });
});

// ─── depsAdd ─────────────────────────────────────────────────────────────────

describe("depsAdd", () => {
  it("adds dependencies successfully", async () => {
    _addResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-001", "dep-002"] }),
      added: ["dep-001", "dep-002"],
      already_present: [],
    };
    await depsAdd("task-001", ["dep-001", "dep-002"], {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("dep-001");
  });

  it("reports already-present deps", async () => {
    _addResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-001"] }),
      added: [],
      already_present: ["dep-001"],
    };
    await depsAdd("task-001", ["dep-001"], {});
    const warnCalls = vi.mocked(p.log.warn).mock.calls.map((c) => String(c[0]));
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = [...warnCalls, ...infoCalls];
    expect(allCalls.some((c) => c.includes("already") || c.includes("dep-001"))).toBe(true);
  });

  it("warns about cycle detection", async () => {
    _addResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-001"] }),
      added: ["dep-001"],
      already_present: [],
    };
    _cycleResult = ["task-001", "dep-001", "task-001"];
    await depsAdd("task-001", ["dep-001"], {});
    expect(detectCycle).toHaveBeenCalled();
    const warnCalls = vi.mocked(p.log.warn).mock.calls.map((c) => String(c[0]));
    const errorCalls = vi.mocked(p.log.error).mock.calls.map((c) => String(c[0]));
    const allCalls = [...warnCalls, ...errorCalls];
    expect(allCalls.some((c) => c.toLowerCase().includes("cycle") || c.toLowerCase().includes("circular"))).toBe(true);
  });

  it("shows error when task not found", async () => {
    _addResult = null;
    await depsAdd("nonexistent", ["dep-001"], {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg.toLowerCase()).toContain("no pending task found");
  });

  it("outputs JSON when --json set", async () => {
    _addResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-001", "dep-002"] }),
      added: ["dep-001", "dep-002"],
      already_present: [],
    };
    _cycleResult = null;
    await depsAdd("task-001", ["dep-001", "dep-002"], { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.added).toEqual(["dep-001", "dep-002"]);
    expect(parsed.already_present).toEqual([]);
    expect(parsed.task_id).toBe("task-001");
  });
});

// ─── depsRemove ──────────────────────────────────────────────────────────────

describe("depsRemove", () => {
  it("removes dependencies successfully", async () => {
    _removeResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-002"] }),
      removed: ["dep-001"],
      not_found: [],
    };
    await depsRemove("task-001", ["dep-001"], {});
    expect(p.log.success).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.success).mock.calls[0][0]);
    expect(msg).toContain("dep-001");
  });

  it("reports not-found deps", async () => {
    _removeResult = {
      task: makeTask({ id: "task-001", depends_on: ["dep-001"] }),
      removed: [],
      not_found: ["ghost-dep"],
    };
    await depsRemove("task-001", ["ghost-dep"], {});
    const warnCalls = vi.mocked(p.log.warn).mock.calls.map((c) => String(c[0]));
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = [...warnCalls, ...infoCalls];
    expect(allCalls.some((c) => c.includes("Not found") || c.includes("ghost-de"))).toBe(true);
  });

  it("shows error when task not found", async () => {
    _removeResult = null;
    await depsRemove("nonexistent", ["dep-001"], {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg.toLowerCase()).toContain("no pending task found");
  });

  it("outputs JSON when --json set", async () => {
    _removeResult = {
      task: makeTask({ id: "task-001", depends_on: [] }),
      removed: ["dep-001", "dep-002"],
      not_found: [],
    };
    await depsRemove("task-001", ["dep-001", "dep-002"], { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.removed).toEqual(["dep-001", "dep-002"]);
    expect(parsed.not_found).toEqual([]);
    expect(parsed.task_id).toBe("task-001");
  });
});

// ─── depsList ────────────────────────────────────────────────────────────────

describe("depsList", () => {
  it("lists tasks with dependencies and their status", async () => {
    _listResult = [
      {
        task: makeTask({ id: "task-001", objective: "Train model", depends_on: ["dep-001"] }),
        dep_check: {
          all_met: false,
          any_failed: false,
          checks: [makeCheck({ task_id: "dep-001", status: "unmet", reason: "Task is pending" })],
        },
      },
      {
        task: makeTask({ id: "task-002", objective: "Deploy service", depends_on: ["dep-002"] }),
        dep_check: {
          all_met: true,
          any_failed: false,
          checks: [makeCheck({ task_id: "dep-002", status: "met", reason: "Completed successfully" })],
        },
      },
    ];
    await depsList({});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = infoCalls.join("\n");
    expect(allCalls).toContain("task-001");
    expect(allCalls).toContain("task-002");
  });

  it("shows 'no tasks with dependencies' when empty", async () => {
    _listResult = [];
    await depsList({});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    expect(infoCalls.some((c) => c.toLowerCase().includes("no") && c.toLowerCase().includes("dependenc"))).toBe(true);
  });

  it("filters by peer", async () => {
    _listResult = [
      {
        task: makeTask({ id: "task-001", to: "glados", depends_on: ["dep-001"] }),
        dep_check: {
          all_met: true,
          any_failed: false,
          checks: [makeCheck({ task_id: "dep-001", status: "met" })],
        },
      },
    ];
    await depsList({ peer: "glados" });
    expect(listTasksWithDeps).toHaveBeenCalled();
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = infoCalls.join("\n");
    expect(allCalls).toContain("task-001");
  });

  it("outputs JSON when --json set", async () => {
    _listResult = [
      {
        task: makeTask({ id: "task-001", depends_on: ["dep-001"] }),
        dep_check: {
          all_met: true,
          any_failed: false,
          checks: [makeCheck({ task_id: "dep-001", status: "met" })],
        },
      },
    ];
    await depsList({ json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].task_id).toBe("task-001");
    expect(parsed[0].dep_check.all_met).toBe(true);
  });
});

// ─── depsTree ────────────────────────────────────────────────────────────────

describe("depsTree", () => {
  it("renders a simple tree", async () => {
    _treeResult = {
      task_id: "task-001",
      objective: "Ship widgets",
      status: "pending",
      depends_on: [
        makeTreeNode({
          task_id: "dep-001",
          objective: "Build widgets",
          status: "completed",
          dep_status: "met",
          depends_on: [],
        }),
      ],
    };
    await depsTree("task-001", {});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = infoCalls.join("\n");
    expect(allCalls).toContain("task-001");
    expect(allCalls).toContain("dep-001");
  });

  it("renders a nested tree", async () => {
    _treeResult = {
      task_id: "task-001",
      objective: "Deploy service",
      status: "pending",
      depends_on: [
        makeTreeNode({
          task_id: "dep-001",
          objective: "Build artifact",
          status: "completed",
          dep_status: "met",
          depends_on: [
            makeTreeNode({
              task_id: "dep-002",
              objective: "Run tests",
              status: "completed",
              dep_status: "met",
              depends_on: [],
            }),
          ],
        }),
      ],
    };
    await depsTree("task-001", {});
    const infoCalls = vi.mocked(p.log.info).mock.calls.map((c) => String(c[0]));
    const allCalls = infoCalls.join("\n");
    expect(allCalls).toContain("task-001");
    expect(allCalls).toContain("dep-001");
    expect(allCalls).toContain("dep-002");
  });

  it("shows error when task not found", async () => {
    _treeResult = null;
    await depsTree("nonexistent", {});
    expect(p.log.error).toHaveBeenCalled();
    const msg = String(vi.mocked(p.log.error).mock.calls[0][0]);
    expect(msg.toLowerCase()).toContain("no task found");
  });

  it("outputs JSON when --json set", async () => {
    _treeResult = {
      task_id: "task-001",
      objective: "Ship widgets",
      status: "pending",
      depends_on: [
        makeTreeNode({
          task_id: "dep-001",
          objective: "Build widgets",
          status: "completed",
          dep_status: "met",
          depends_on: [],
        }),
      ],
    };
    await depsTree("task-001", { json: true });
    const parsed = JSON.parse(stdoutChunks.join(""));
    expect(parsed.task_id).toBe("task-001");
    expect(parsed.objective).toBe("Ship widgets");
    expect(parsed.depends_on).toHaveLength(1);
    expect(parsed.depends_on[0].task_id).toBe("dep-001");
    expect(parsed.depends_on[0].dep_status).toBe("met");
  });
});
