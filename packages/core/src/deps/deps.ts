/**
 * deps/deps.ts — Phase 20: Task Dependencies
 *
 * Allows tasks to declare dependencies on other tasks. A task with
 * `depends_on: ["task-id-1", "task-id-2"]` is only dispatchable when
 * all listed dependencies have completed successfully.
 *
 * This module reads the same task state files as the rest of the system
 * (~/.cofounder/state/tasks/<id>.json) — no separate store needed.
 */

import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// ─── Types ───────────────────────────────────────────────────────────────────

export type DependencyStatus = "met" | "unmet" | "failed" | "unknown";

export interface DependencyFields {
  depends_on?: string[];
}

/** Minimal task shape we need for dependency resolution. */
export interface DepsTaskState extends DependencyFields {
  id: string;
  objective: string;
  status: string;
  from: string;
  to: string;
  created_at: string;
  updated_at: string;
  priority?: string;
  approval_status?: string;
  [key: string]: unknown;
}

export interface DependencyCheck {
  task_id: string;
  status: DependencyStatus;
  /** Human-readable explanation */
  reason: string;
}

export interface DependencyCheckResult {
  /** True if all dependencies are met (or task has no dependencies) */
  all_met: boolean;
  /** True if any dependency has failed (task can never succeed) */
  any_failed: boolean;
  /** Per-dependency check results */
  checks: DependencyCheck[];
}

export interface AddDepsResult {
  task: DepsTaskState;
  added: string[];
  already_present: string[];
}

export interface RemoveDepsResult {
  task: DepsTaskState;
  removed: string[];
  not_found: string[];
}

export interface DependencyTree {
  task_id: string;
  objective: string;
  status: string;
  depends_on: DependencyTreeNode[];
}

export interface DependencyTreeNode {
  task_id: string;
  objective: string;
  status: string;
  dep_status: DependencyStatus;
  depends_on: DependencyTreeNode[];
}

// ─── State directory ─────────────────────────────────────────────────────────

const DEFAULT_STATE_DIR = join(homedir(), ".cofounder", "state", "tasks");

function taskPath(id: string, stateDir: string): string {
  return join(stateDir, `${id}.json`);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Load a single task by exact ID.
 * Returns null if not found or unreadable.
 */
async function loadTask(
  id: string,
  stateDir: string,
): Promise<DepsTaskState | null> {
  try {
    const raw = await readFile(taskPath(id, stateDir), "utf-8");
    return JSON.parse(raw) as DepsTaskState;
  } catch {
    return null;
  }
}

/**
 * Find a task by exact ID or ID prefix.
 * Returns null if no match or ambiguous match.
 */
export async function findTaskForDeps(
  prefix: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<DepsTaskState | null> {
  if (!existsSync(stateDir)) return null;

  // Try exact match first
  const exact = await loadTask(prefix, stateDir);
  if (exact) return exact;

  // Try prefix match
  const files = await readdir(stateDir);
  const matches = files.filter(
    (f) => f.endsWith(".json") && f.startsWith(prefix),
  );

  if (matches.length !== 1) return null; // 0 or ambiguous

  try {
    const raw = await readFile(join(stateDir, matches[0]), "utf-8");
    return JSON.parse(raw) as DepsTaskState;
  } catch {
    return null;
  }
}

// ─── Core logic ──────────────────────────────────────────────────────────────

/**
 * Check the dependency status for a single dependency task ID.
 */
function checkSingleDep(
  depId: string,
  depTask: DepsTaskState | null,
): DependencyCheck {
  if (!depTask) {
    return { task_id: depId, status: "unknown", reason: "Task not found" };
  }

  switch (depTask.status) {
    case "completed":
      return { task_id: depId, status: "met", reason: "Completed successfully" };
    case "failed":
    case "timeout":
      return {
        task_id: depId,
        status: "failed",
        reason: `Task ${depTask.status}`,
      };
    case "cancelled":
      return { task_id: depId, status: "failed", reason: "Task cancelled" };
    default:
      return {
        task_id: depId,
        status: "unmet",
        reason: `Task is ${depTask.status}`,
      };
  }
}

/**
 * Check whether all dependencies of a task are met.
 * Returns detailed per-dependency status.
 */
export async function checkDependencies(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<DependencyCheckResult | null> {
  const task = await findTaskForDeps(taskId, stateDir);
  if (!task) return null;

  const deps = task.depends_on ?? [];
  if (deps.length === 0) {
    return { all_met: true, any_failed: false, checks: [] };
  }

  const checks = await Promise.all(
    deps.map(async (depId) => {
      const depTask = await loadTask(depId, stateDir);
      return checkSingleDep(depId, depTask);
    }),
  );

  const allMet = checks.every((c) => c.status === "met");
  const anyFailed = checks.some((c) => c.status === "failed");

  return { all_met: allMet, any_failed: anyFailed, checks };
}

/**
 * Check if a task's dependencies are all met (simple boolean).
 * Returns true if the task has no dependencies or all are completed.
 * Returns false if any are unmet, failed, or unknown.
 */
export async function areDependenciesMet(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<boolean> {
  const result = await checkDependencies(taskId, stateDir);
  return result?.all_met ?? true; // If task not found, don't block on deps
}

/**
 * Add dependency IDs to a task. The task must be in pending status.
 * Validates that dependency task IDs exist.
 * Returns the updated task with lists of added/already-present IDs.
 */
export async function addDependencies(
  taskId: string,
  depIds: string[],
  opts: { stateDir?: string; skipValidation?: boolean } = {},
): Promise<AddDepsResult | null> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const task = await findTaskForDeps(taskId, stateDir);
  if (!task) return null;
  if (task.status !== "pending") return null;

  // Validate dependency targets exist (unless skipped)
  if (!opts.skipValidation) {
    for (const depId of depIds) {
      const depTask = await loadTask(depId, stateDir);
      if (!depTask) {
        throw new Error(`Dependency task not found: ${depId}`);
      }
      // Prevent self-dependency
      if (depId === task.id) {
        throw new Error("A task cannot depend on itself");
      }
    }
  }

  const existing = new Set(task.depends_on ?? []);
  const added: string[] = [];
  const alreadyPresent: string[] = [];

  for (const depId of depIds) {
    if (existing.has(depId)) {
      alreadyPresent.push(depId);
    } else {
      existing.add(depId);
      added.push(depId);
    }
  }

  const updated: DepsTaskState = {
    ...task,
    depends_on: [...existing],
    updated_at: new Date().toISOString(),
  };

  await writeFile(
    taskPath(task.id, stateDir),
    JSON.stringify(updated, null, 2),
    { mode: 0o600 },
  );

  return { task: updated, added, already_present: alreadyPresent };
}

/**
 * Remove dependency IDs from a task. The task must be in pending status.
 */
export async function removeDependencies(
  taskId: string,
  depIds: string[],
  stateDir = DEFAULT_STATE_DIR,
): Promise<RemoveDepsResult | null> {
  const task = await findTaskForDeps(taskId, stateDir);
  if (!task) return null;
  if (task.status !== "pending") return null;

  const existing = new Set(task.depends_on ?? []);
  const removed: string[] = [];
  const notFound: string[] = [];

  for (const depId of depIds) {
    if (existing.has(depId)) {
      existing.delete(depId);
      removed.push(depId);
    } else {
      notFound.push(depId);
    }
  }

  const updated: DepsTaskState = {
    ...task,
    depends_on: existing.size > 0 ? [...existing] : undefined,
    updated_at: new Date().toISOString(),
  };

  await writeFile(
    taskPath(task.id, stateDir),
    JSON.stringify(updated, null, 2),
    { mode: 0o600 },
  );

  return { task: updated, removed, not_found: notFound };
}

/**
 * List all pending tasks that have dependencies, with their resolution status.
 */
export async function listTasksWithDeps(
  opts: { peer?: string; stateDir?: string } = {},
): Promise<Array<{ task: DepsTaskState; dep_check: DependencyCheckResult }>> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  if (!existsSync(stateDir)) return [];

  const files = await readdir(stateDir);
  const tasks = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        try {
          const raw = await readFile(join(stateDir, f), "utf-8");
          return JSON.parse(raw) as DepsTaskState;
        } catch {
          return null;
        }
      }),
  );

  const pending = (tasks.filter(Boolean) as DepsTaskState[])
    .filter((t) => t.status === "pending")
    .filter((t) => t.depends_on && t.depends_on.length > 0)
    .filter((t) => !opts.peer || t.to === opts.peer);

  const results = await Promise.all(
    pending.map(async (task) => {
      const depCheck = await checkDependencies(task.id, stateDir);
      return { task, dep_check: depCheck! };
    }),
  );

  // Sort: failed deps first, then unmet, then met
  return results.sort((a, b) => {
    if (a.dep_check.any_failed !== b.dep_check.any_failed) {
      return a.dep_check.any_failed ? -1 : 1;
    }
    if (a.dep_check.all_met !== b.dep_check.all_met) {
      return a.dep_check.all_met ? 1 : -1;
    }
    return new Date(a.task.created_at).getTime() - new Date(b.task.created_at).getTime();
  });
}

/**
 * Build a dependency tree for a task (recursive).
 * Useful for visualising the full dependency chain.
 * Limits depth to prevent infinite loops (max 10 levels).
 */
export async function buildDependencyTree(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
  _depth = 0,
): Promise<DependencyTree | null> {
  if (_depth > 10) return null; // Prevent infinite recursion

  const task = await findTaskForDeps(taskId, stateDir);
  if (!task) return null;

  const deps = task.depends_on ?? [];
  const dependsOn: DependencyTreeNode[] = await Promise.all(
    deps.map(async (depId): Promise<DependencyTreeNode> => {
      const depTask = await loadTask(depId, stateDir);
      const check = checkSingleDep(depId, depTask);

      // Recursively build sub-tree
      let subDeps: DependencyTreeNode[] = [];
      if (depTask && depTask.depends_on && depTask.depends_on.length > 0) {
        const subTree = await buildDependencyTree(depId, stateDir, _depth + 1);
        if (subTree) {
          subDeps = subTree.depends_on;
        }
      }

      return {
        task_id: depId,
        objective: depTask?.objective ?? "(unknown)",
        status: depTask?.status ?? "unknown",
        dep_status: check.status,
        depends_on: subDeps,
      };
    }),
  );

  return {
    task_id: task.id,
    objective: task.objective,
    status: task.status,
    depends_on: dependsOn,
  };
}

/**
 * Detect circular dependencies starting from a task.
 * Returns the cycle path if found, or null if no cycle.
 */
export async function detectCycle(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<string[] | null> {
  const visited = new Set<string>();
  const path: string[] = [];

  async function dfs(id: string): Promise<string[] | null> {
    if (path.includes(id)) {
      // Found a cycle — return the cycle path
      const cycleStart = path.indexOf(id);
      return [...path.slice(cycleStart), id];
    }

    if (visited.has(id)) return null;
    visited.add(id);
    path.push(id);

    const task = await loadTask(id, stateDir);
    if (task && task.depends_on) {
      for (const depId of task.depends_on) {
        const cycle = await dfs(depId);
        if (cycle) return cycle;
      }
    }

    path.pop();
    return null;
  }

  return dfs(taskId);
}
