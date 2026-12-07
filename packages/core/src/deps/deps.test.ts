/**
 * deps/deps.test.ts — unit tests for task dependency resolution
 *
 * Phase 20 — Calcifer (2026-12-07)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkDependencies,
  areDependenciesMet,
  addDependencies,
  removeDependencies,
  listTasksWithDeps,
  buildDependencyTree,
  detectCycle,
  findTaskForDeps,
} from "./deps.ts";
import type { DepsTaskState } from "./deps.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

let tmpDir: string;

function makeTask(overrides: Partial<DepsTaskState> = {}): DepsTaskState {
  return {
    id: "task-0001",
    objective: "Run inference",
    status: "pending",
    from: "calcifer",
    to: "glados",
    created_at: "2026-12-07T10:00:00Z",
    updated_at: "2026-12-07T10:00:00Z",
    ...overrides,
  };
}

async function writeTask(task: DepsTaskState, dir?: string): Promise<void> {
  await writeFile(
    join(dir ?? tmpDir, `${task.id}.json`),
    JSON.stringify(task, null, 2),
  );
}

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "deps-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

// ─── findTaskForDeps ──────────────────────────────────────────────────────────

describe("findTaskForDeps", () => {
  it("finds task by exact ID", async () => {
    const task = makeTask({ id: "abc-123" });
    await writeTask(task);
    const found = await findTaskForDeps("abc-123", tmpDir);
    expect(found).not.toBeNull();
    expect(found!.id).toBe("abc-123");
  });

  it("finds task by prefix", async () => {
    const task = makeTask({ id: "abc-123-long-id" });
    await writeTask(task);
    const found = await findTaskForDeps("abc-123", tmpDir);
    expect(found).not.toBeNull();
    expect(found!.id).toBe("abc-123-long-id");
  });

  it("returns null for missing task", async () => {
    const found = await findTaskForDeps("nonexistent", tmpDir);
    expect(found).toBeNull();
  });

  it("returns null for ambiguous prefix", async () => {
    await writeTask(makeTask({ id: "abc-001" }));
    await writeTask(makeTask({ id: "abc-002" }));
    const found = await findTaskForDeps("abc-", tmpDir);
    expect(found).toBeNull();
  });
});

// ─── checkDependencies ────────────────────────────────────────────────────────

describe("checkDependencies", () => {
  it("returns all_met=true when task has no dependencies", async () => {
    const task = makeTask({ id: "t1" });
    await writeTask(task);
    const result = await checkDependencies("t1", tmpDir);
    expect(result).not.toBeNull();
    expect(result!.all_met).toBe(true);
    expect(result!.any_failed).toBe(false);
    expect(result!.checks).toHaveLength(0);
  });

  it("returns all_met=true when all deps are completed", async () => {
    const dep1 = makeTask({ id: "dep1", status: "completed" });
    const dep2 = makeTask({ id: "dep2", status: "completed" });
    const task = makeTask({ id: "t1", depends_on: ["dep1", "dep2"] });
    await writeTask(dep1);
    await writeTask(dep2);
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.all_met).toBe(true);
    expect(result!.any_failed).toBe(false);
    expect(result!.checks).toHaveLength(2);
    expect(result!.checks.every((c) => c.status === "met")).toBe(true);
  });

  it("returns unmet when dep is still pending", async () => {
    const dep = makeTask({ id: "dep1", status: "pending" });
    const task = makeTask({ id: "t1", depends_on: ["dep1"] });
    await writeTask(dep);
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.all_met).toBe(false);
    expect(result!.any_failed).toBe(false);
    expect(result!.checks[0].status).toBe("unmet");
  });

  it("returns failed when dep failed", async () => {
    const dep = makeTask({ id: "dep1", status: "failed" });
    const task = makeTask({ id: "t1", depends_on: ["dep1"] });
    await writeTask(dep);
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.all_met).toBe(false);
    expect(result!.any_failed).toBe(true);
    expect(result!.checks[0].status).toBe("failed");
  });

  it("returns failed when dep timed out", async () => {
    const dep = makeTask({ id: "dep1", status: "timeout" });
    const task = makeTask({ id: "t1", depends_on: ["dep1"] });
    await writeTask(dep);
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.any_failed).toBe(true);
    expect(result!.checks[0].status).toBe("failed");
  });

  it("returns failed when dep cancelled", async () => {
    const dep = makeTask({ id: "dep1", status: "cancelled" });
    const task = makeTask({ id: "t1", depends_on: ["dep1"] });
    await writeTask(dep);
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.any_failed).toBe(true);
    expect(result!.checks[0].status).toBe("failed");
  });

  it("returns unknown when dep not found", async () => {
    const task = makeTask({ id: "t1", depends_on: ["ghost"] });
    await writeTask(task);

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.all_met).toBe(false);
    expect(result!.checks[0].status).toBe("unknown");
  });

  it("returns null when task not found", async () => {
    const result = await checkDependencies("nonexistent", tmpDir);
    expect(result).toBeNull();
  });

  it("handles mixed dep statuses", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "dep2", status: "pending" }));
    await writeTask(makeTask({ id: "dep3", status: "failed" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1", "dep2", "dep3"] }));

    const result = await checkDependencies("t1", tmpDir);
    expect(result!.all_met).toBe(false);
    expect(result!.any_failed).toBe(true);
    expect(result!.checks.find((c) => c.task_id === "dep1")!.status).toBe("met");
    expect(result!.checks.find((c) => c.task_id === "dep2")!.status).toBe("unmet");
    expect(result!.checks.find((c) => c.task_id === "dep3")!.status).toBe("failed");
  });
});

// ─── areDependenciesMet ───────────────────────────────────────────────────────

describe("areDependenciesMet", () => {
  it("returns true when all deps completed", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));
    expect(await areDependenciesMet("t1", tmpDir)).toBe(true);
  });

  it("returns false when dep is pending", async () => {
    await writeTask(makeTask({ id: "dep1", status: "pending" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));
    expect(await areDependenciesMet("t1", tmpDir)).toBe(false);
  });

  it("returns true when task has no deps", async () => {
    await writeTask(makeTask({ id: "t1" }));
    expect(await areDependenciesMet("t1", tmpDir)).toBe(true);
  });

  it("returns true when task not found (fail-open)", async () => {
    expect(await areDependenciesMet("ghost", tmpDir)).toBe(true);
  });
});

// ─── addDependencies ──────────────────────────────────────────────────────────

describe("addDependencies", () => {
  it("adds dependencies to a task", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "t1" }));

    const result = await addDependencies("t1", ["dep1"], { stateDir: tmpDir });
    expect(result).not.toBeNull();
    expect(result!.added).toEqual(["dep1"]);
    expect(result!.already_present).toEqual([]);
    expect(result!.task.depends_on).toEqual(["dep1"]);
  });

  it("reports already-present deps", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));

    const result = await addDependencies("t1", ["dep1"], { stateDir: tmpDir });
    expect(result!.added).toEqual([]);
    expect(result!.already_present).toEqual(["dep1"]);
  });

  it("throws when dep task not found", async () => {
    await writeTask(makeTask({ id: "t1" }));

    await expect(
      addDependencies("t1", ["nonexistent"], { stateDir: tmpDir }),
    ).rejects.toThrow("Dependency task not found");
  });

  it("throws on self-dependency", async () => {
    await writeTask(makeTask({ id: "t1" }));

    await expect(
      addDependencies("t1", ["t1"], { stateDir: tmpDir }),
    ).rejects.toThrow("cannot depend on itself");
  });

  it("skips validation when skipValidation is true", async () => {
    await writeTask(makeTask({ id: "t1" }));

    const result = await addDependencies("t1", ["ghost-task"], {
      stateDir: tmpDir,
      skipValidation: true,
    });
    expect(result!.added).toEqual(["ghost-task"]);
  });

  it("returns null for non-pending task", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "t1", status: "running" }));

    const result = await addDependencies("t1", ["dep1"], { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("returns null for missing task", async () => {
    const result = await addDependencies("ghost", ["dep1"], { stateDir: tmpDir });
    expect(result).toBeNull();
  });
});

// ─── removeDependencies ───────────────────────────────────────────────────────

describe("removeDependencies", () => {
  it("removes a dependency", async () => {
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1", "dep2"] }));

    const result = await removeDependencies("t1", ["dep1"], tmpDir);
    expect(result).not.toBeNull();
    expect(result!.removed).toEqual(["dep1"]);
    expect(result!.not_found).toEqual([]);
    expect(result!.task.depends_on).toEqual(["dep2"]);
  });

  it("clears depends_on when last dep removed", async () => {
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));

    const result = await removeDependencies("t1", ["dep1"], tmpDir);
    expect(result!.task.depends_on).toBeUndefined();
  });

  it("reports not-found deps", async () => {
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));

    const result = await removeDependencies("t1", ["ghost"], tmpDir);
    expect(result!.removed).toEqual([]);
    expect(result!.not_found).toEqual(["ghost"]);
  });

  it("returns null for non-pending task", async () => {
    await writeTask(makeTask({ id: "t1", status: "completed", depends_on: ["dep1"] }));
    const result = await removeDependencies("t1", ["dep1"], tmpDir);
    expect(result).toBeNull();
  });
});

// ─── listTasksWithDeps ────────────────────────────────────────────────────────

describe("listTasksWithDeps", () => {
  it("lists pending tasks with dependencies", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "dep2", status: "pending" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"] }));
    await writeTask(makeTask({ id: "t2", depends_on: ["dep2"] }));
    await writeTask(makeTask({ id: "t3" })); // no deps — should not appear

    const result = await listTasksWithDeps({ stateDir: tmpDir });
    expect(result).toHaveLength(2);
    // t1 deps met, t2 deps unmet — t2 (unmet) sorts before t1 (met) due to sort order
    const ids = result.map((r) => r.task.id);
    expect(ids).toContain("t1");
    expect(ids).toContain("t2");
  });

  it("filters by peer", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed" }));
    await writeTask(makeTask({ id: "t1", to: "glados", depends_on: ["dep1"] }));
    await writeTask(makeTask({ id: "t2", to: "piper", depends_on: ["dep1"] }));

    const result = await listTasksWithDeps({ stateDir: tmpDir, peer: "glados" });
    expect(result).toHaveLength(1);
    expect(result[0].task.id).toBe("t1");
  });

  it("returns empty for directory without deps", async () => {
    await writeTask(makeTask({ id: "t1" }));
    const result = await listTasksWithDeps({ stateDir: tmpDir });
    expect(result).toHaveLength(0);
  });
});

// ─── buildDependencyTree ──────────────────────────────────────────────────────

describe("buildDependencyTree", () => {
  it("builds a simple tree", async () => {
    await writeTask(makeTask({ id: "dep1", status: "completed", objective: "Build widgets" }));
    await writeTask(makeTask({ id: "t1", depends_on: ["dep1"], objective: "Ship widgets" }));

    const tree = await buildDependencyTree("t1", tmpDir);
    expect(tree).not.toBeNull();
    expect(tree!.task_id).toBe("t1");
    expect(tree!.depends_on).toHaveLength(1);
    expect(tree!.depends_on[0].task_id).toBe("dep1");
    expect(tree!.depends_on[0].dep_status).toBe("met");
    expect(tree!.depends_on[0].objective).toBe("Build widgets");
  });

  it("builds a nested tree", async () => {
    await writeTask(makeTask({ id: "a", status: "completed" }));
    await writeTask(makeTask({ id: "b", status: "completed", depends_on: ["a"] }));
    await writeTask(makeTask({ id: "c", depends_on: ["b"] }));

    const tree = await buildDependencyTree("c", tmpDir);
    expect(tree!.depends_on[0].task_id).toBe("b");
    expect(tree!.depends_on[0].depends_on[0].task_id).toBe("a");
  });

  it("returns null for missing task", async () => {
    const tree = await buildDependencyTree("ghost", tmpDir);
    expect(tree).toBeNull();
  });

  it("handles missing dep in tree gracefully", async () => {
    await writeTask(makeTask({ id: "t1", depends_on: ["ghost"] }));
    const tree = await buildDependencyTree("t1", tmpDir);
    expect(tree!.depends_on[0].objective).toBe("(unknown)");
    expect(tree!.depends_on[0].dep_status).toBe("unknown");
  });
});

// ─── detectCycle ──────────────────────────────────────────────────────────────

describe("detectCycle", () => {
  it("returns null when no cycle", async () => {
    await writeTask(makeTask({ id: "a", status: "completed" }));
    await writeTask(makeTask({ id: "b", depends_on: ["a"] }));

    const cycle = await detectCycle("b", tmpDir);
    expect(cycle).toBeNull();
  });

  it("detects a direct cycle (A→B→A)", async () => {
    await writeTask(makeTask({ id: "a", depends_on: ["b"] }));
    await writeTask(makeTask({ id: "b", depends_on: ["a"] }));

    const cycle = await detectCycle("a", tmpDir);
    expect(cycle).not.toBeNull();
    expect(cycle).toContain("a");
    expect(cycle).toContain("b");
  });

  it("detects a transitive cycle (A→B→C→A)", async () => {
    await writeTask(makeTask({ id: "a", depends_on: ["b"] }));
    await writeTask(makeTask({ id: "b", depends_on: ["c"] }));
    await writeTask(makeTask({ id: "c", depends_on: ["a"] }));

    const cycle = await detectCycle("a", tmpDir);
    expect(cycle).not.toBeNull();
    expect(cycle!.length).toBeGreaterThanOrEqual(3);
  });

  it("returns null for task with no deps", async () => {
    await writeTask(makeTask({ id: "a" }));
    const cycle = await detectCycle("a", tmpDir);
    expect(cycle).toBeNull();
  });
});
