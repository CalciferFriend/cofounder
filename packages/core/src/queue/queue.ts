/**
 * queue/queue.ts — Phase 19: Task Queue & Priority Dispatch
 *
 * Provides priority-aware task queue management. Tasks in the pending state
 * are ordered by priority (high > normal > low) then by creation time (FIFO
 * within the same priority level).
 *
 * This module reads/writes the same task state files as the rest of the system
 * (~/.cofounder/state/tasks/<id>.json) — no separate store needed.
 */

import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { areDependenciesMet } from "../deps/deps.ts";

// ─── Types ───────────────────────────────────────────────────────────────────

export type TaskPriority = "high" | "normal" | "low";

export const PRIORITY_ORDER: Record<TaskPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

/** Minimal task shape we read from disk. */
export interface QueueTaskState {
  id: string;
  objective: string;
  status: string;
  from: string;
  to: string;
  created_at: string;
  updated_at: string;
  priority?: TaskPriority;
  approval_status?: string;
  routing_hint?: string;
  [key: string]: unknown;
}

export interface QueueStats {
  total_pending: number;
  by_priority: { high: number; normal: number; low: number };
  by_peer: Record<string, number>;
  oldest_pending_at: string | null;
  newest_pending_at: string | null;
  approval_pending: number;
  approval_approved: number;
}

export interface SetPriorityResult {
  task: QueueTaskState;
  previous_priority: TaskPriority;
  new_priority: TaskPriority;
}

// ─── State directory ─────────────────────────────────────────────────────────

const DEFAULT_STATE_DIR = join(homedir(), ".cofounder", "state", "tasks");

function taskPath(id: string, stateDir: string): string {
  return join(stateDir, `${id}.json`);
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Resolve the effective priority of a task (default: "normal"). */
export function effectivePriority(task: QueueTaskState): TaskPriority {
  return task.priority ?? "normal";
}

/**
 * Compare two tasks for queue ordering.
 * Higher priority first; within same priority, oldest (FIFO) first.
 */
export function compareQueueOrder(a: QueueTaskState, b: QueueTaskState): number {
  const pa = PRIORITY_ORDER[effectivePriority(a)];
  const pb = PRIORITY_ORDER[effectivePriority(b)];
  if (pa !== pb) return pa - pb;
  // FIFO: oldest first (ascending created_at)
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

/**
 * Validate a priority string.
 */
export function isValidPriority(value: string): value is TaskPriority {
  return value === "high" || value === "normal" || value === "low";
}

// ─── Core operations ─────────────────────────────────────────────────────────

/**
 * Load all pending tasks sorted by priority queue order.
 * Optionally filter by peer name.
 */
export async function getTaskQueue(
  opts: { peer?: string; stateDir?: string } = {},
): Promise<QueueTaskState[]> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  if (!existsSync(stateDir)) return [];

  const files = await readdir(stateDir);
  const tasks = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        try {
          const raw = await readFile(join(stateDir, f), "utf-8");
          return JSON.parse(raw) as QueueTaskState;
        } catch {
          return null;
        }
      }),
  );

  return (tasks.filter(Boolean) as QueueTaskState[])
    .filter((t) => t.status === "pending")
    .filter((t) => !opts.peer || t.to === opts.peer)
    .sort(compareQueueOrder);
}

/**
 * Set the priority of a task. The task must be in pending status.
 * Returns the updated task with previous/new priority, or null if not found
 * or not in pending state.
 */
export async function setPriority(
  taskId: string,
  priority: TaskPriority,
  stateDir = DEFAULT_STATE_DIR,
): Promise<SetPriorityResult | null> {
  const task = await findQueueTask(taskId, stateDir);
  if (!task) return null;
  if (task.status !== "pending") return null;

  const previous = effectivePriority(task);
  const updated: QueueTaskState = {
    ...task,
    priority,
    updated_at: new Date().toISOString(),
  };

  await writeFile(
    taskPath(task.id, stateDir),
    JSON.stringify(updated, null, 2),
    { mode: 0o600 },
  );

  return { task: updated, previous_priority: previous, new_priority: priority };
}

/**
 * Promote a task one priority level (low→normal, normal→high).
 * Returns null if already at highest or not found/not pending.
 */
export async function promoteTask(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<SetPriorityResult | null> {
  const task = await findQueueTask(taskId, stateDir);
  if (!task) return null;
  if (task.status !== "pending") return null;

  const current = effectivePriority(task);
  const nextMap: Record<TaskPriority, TaskPriority | null> = {
    low: "normal",
    normal: "high",
    high: null, // already highest
  };
  const next = nextMap[current];
  if (!next) return null;

  return setPriority(task.id, next, stateDir);
}

/**
 * Demote a task one priority level (high→normal, normal→low).
 * Returns null if already at lowest or not found/not pending.
 */
export async function demoteTask(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<SetPriorityResult | null> {
  const task = await findQueueTask(taskId, stateDir);
  if (!task) return null;
  if (task.status !== "pending") return null;

  const current = effectivePriority(task);
  const nextMap: Record<TaskPriority, TaskPriority | null> = {
    high: "normal",
    normal: "low",
    low: null, // already lowest
  };
  const next = nextMap[current];
  if (!next) return null;

  return setPriority(task.id, next, stateDir);
}

/**
 * Get statistics about the pending task queue.
 */
export async function getQueueStats(
  stateDir = DEFAULT_STATE_DIR,
): Promise<QueueStats> {
  const queue = await getTaskQueue({ stateDir });

  const byPriority = { high: 0, normal: 0, low: 0 };
  const byPeer: Record<string, number> = {};
  let approvalPending = 0;
  let approvalApproved = 0;

  for (const task of queue) {
    const pri = effectivePriority(task);
    byPriority[pri]++;

    byPeer[task.to] = (byPeer[task.to] ?? 0) + 1;

    if (task.approval_status === "pending") approvalPending++;
    if (task.approval_status === "approved") approvalApproved++;
  }

  // Queue is sorted by priority then FIFO — oldest is at the end for high priority
  // but we want the absolute oldest/newest regardless of priority
  const times = queue.map((t) => new Date(t.created_at).getTime());

  return {
    total_pending: queue.length,
    by_priority: byPriority,
    by_peer: byPeer,
    oldest_pending_at: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
    newest_pending_at: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
    approval_pending: approvalPending,
    approval_approved: approvalApproved,
  };
}

/**
 * Find a task by exact ID or ID prefix.
 * Returns null if no match or ambiguous match.
 */
export async function findQueueTask(
  prefix: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<QueueTaskState | null> {
  if (!existsSync(stateDir)) return null;

  // Try exact match first
  try {
    const raw = await readFile(taskPath(prefix, stateDir), "utf-8");
    return JSON.parse(raw) as QueueTaskState;
  } catch {
    // Not an exact match — try prefix
  }

  const files = await readdir(stateDir);
  const matches = files.filter(
    (f) => f.endsWith(".json") && f.startsWith(prefix),
  );

  if (matches.length === 0) return null;
  if (matches.length > 1) return null; // Ambiguous

  try {
    const raw = await readFile(join(stateDir, matches[0]), "utf-8");
    return JSON.parse(raw) as QueueTaskState;
  } catch {
    return null;
  }
}

/**
 * Return the next dispatchable task from the queue.
 * A task is dispatchable if it's pending and:
 *   1. Either has no approval_status set (approval not required), or
 *      has approval_status === "approved"
 *   2. All dependencies (if any) are met (completed successfully)
 *
 * Returns null if the queue is empty or all pending tasks are blocked.
 */
export async function nextDispatchable(
  opts: { peer?: string; stateDir?: string } = {},
): Promise<QueueTaskState | null> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const queue = await getTaskQueue(opts);

  for (const t of queue) {
    // Check approval gate
    if (t.approval_status && t.approval_status !== "approved") continue;

    // Check dependency gate (Phase 20)
    const deps = (t as QueueTaskState & { depends_on?: string[] }).depends_on;
    if (deps && deps.length > 0) {
      const depsMet = await areDependenciesMet(t.id, stateDir);
      if (!depsMet) continue;
    }

    return t;
  }

  return null;
}
