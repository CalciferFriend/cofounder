/**
 * dlq/dlq.ts — Phase 22: Dead Letter Queue
 *
 * When tasks fail repeatedly (exceeding max dispatch retries), they are moved
 * to the Dead Letter Queue (DLQ) instead of being retried forever. The DLQ
 * stores failed tasks with failure metadata for later inspection and redrive.
 *
 * Storage: ~/.cofounder/state/dlq/<id>.json
 *
 * Phase 22 — Calcifer (2026-12-08)
 */

import { readFile, writeFile, readdir, mkdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TaskPriority } from "../queue/queue.ts";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DeadLetterEntry {
  /** Original task ID */
  task_id: string;
  /** Task objective/description */
  objective: string;
  /** Target peer */
  peer: string;
  /** Why the task was moved to DLQ */
  reason: string;
  /** Number of dispatch attempts before DLQ */
  attempts: number;
  /** Last error message from the final failed attempt */
  last_error: string;
  /** ISO timestamp when moved to DLQ */
  moved_at: string;
  /** Original priority of the task */
  original_priority: TaskPriority;
  /** Original task creation time */
  original_created_at: string;
  /** Full original task state (preserved for redrive) */
  original_task?: Record<string, unknown>;
}

export interface DeadLetterStats {
  /** Total entries in DLQ */
  total: number;
  /** Breakdown by peer */
  by_peer: Record<string, number>;
  /** ISO timestamp of oldest entry, or null */
  oldest_at: string | null;
  /** ISO timestamp of newest entry, or null */
  newest_at: string | null;
}

export interface RedriveResult {
  /** Task ID that was redriven */
  task_id: string;
  /** Peer the task targets */
  peer: string;
  /** Priority assigned to the redriven task */
  priority: TaskPriority;
  /** Whether the redrive succeeded */
  ok: boolean;
  /** Error message if redrive failed */
  error?: string;
}

// ─── Directories ─────────────────────────────────────────────────────────────

const DEFAULT_DLQ_DIR = join(homedir(), ".cofounder", "state", "dlq");
const DEFAULT_TASK_DIR = join(homedir(), ".cofounder", "state", "tasks");

function dlqPath(taskId: string, dlqDir: string): string {
  return join(dlqDir, `${taskId}.json`);
}

function taskPath(taskId: string, taskDir: string): string {
  return join(taskDir, `${taskId}.json`);
}

async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

// ─── Core operations ─────────────────────────────────────────────────────────

/**
 * Move a failed task to the Dead Letter Queue.
 *
 * Reads the task state file, creates a DLQ entry with failure metadata,
 * and updates the original task status to "dead_letter".
 */
export async function moveToDeadLetter(
  taskId: string,
  opts: {
    reason: string;
    attempts: number;
    last_error: string;
    dlqDir?: string;
    taskDir?: string;
  },
): Promise<DeadLetterEntry | null> {
  const dlqDir = opts.dlqDir ?? DEFAULT_DLQ_DIR;
  const taskDir = opts.taskDir ?? DEFAULT_TASK_DIR;

  // Read original task state
  const tPath = taskPath(taskId, taskDir);
  if (!existsSync(tPath)) return null;

  let task: Record<string, unknown>;
  try {
    task = JSON.parse(await readFile(tPath, "utf-8"));
  } catch {
    return null;
  }

  const entry: DeadLetterEntry = {
    task_id: taskId,
    objective: (task.objective as string) ?? "",
    peer: (task.to as string) ?? "",
    reason: opts.reason,
    attempts: opts.attempts,
    last_error: opts.last_error,
    moved_at: new Date().toISOString(),
    original_priority: (task.priority as TaskPriority) ?? "normal",
    original_created_at: (task.created_at as string) ?? new Date().toISOString(),
    original_task: task,
  };

  // Write DLQ entry
  await ensureDir(dlqDir);
  await writeFile(
    dlqPath(taskId, dlqDir),
    JSON.stringify(entry, null, 2),
    { mode: 0o600 },
  );

  // Update original task status to "dead_letter"
  try {
    task.status = "dead_letter";
    task.updated_at = new Date().toISOString();
    task.dlq_reason = opts.reason;
    task.dlq_moved_at = entry.moved_at;
    await writeFile(tPath, JSON.stringify(task, null, 2), { mode: 0o600 });
  } catch {
    // Best-effort — DLQ entry is already saved
  }

  return entry;
}

/**
 * List all Dead Letter Queue entries.
 * Sorted by moved_at (newest first). Optionally filter by peer.
 */
export async function listDeadLetterTasks(
  opts: { peer?: string; dlqDir?: string } = {},
): Promise<DeadLetterEntry[]> {
  const dlqDir = opts.dlqDir ?? DEFAULT_DLQ_DIR;
  if (!existsSync(dlqDir)) return [];

  const files = await readdir(dlqDir);
  const entries = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        try {
          const raw = await readFile(join(dlqDir, f), "utf-8");
          return JSON.parse(raw) as DeadLetterEntry;
        } catch {
          return null;
        }
      }),
  );

  return (entries.filter(Boolean) as DeadLetterEntry[])
    .filter((e) => !opts.peer || e.peer === opts.peer)
    .sort((a, b) => new Date(b.moved_at).getTime() - new Date(a.moved_at).getTime());
}

/**
 * Get a single DLQ entry by task ID (exact or prefix match).
 */
export async function getDeadLetterEntry(
  taskIdOrPrefix: string,
  dlqDir = DEFAULT_DLQ_DIR,
): Promise<DeadLetterEntry | null> {
  if (!existsSync(dlqDir)) return null;

  // Try exact match
  const exactPath = dlqPath(taskIdOrPrefix, dlqDir);
  if (existsSync(exactPath)) {
    try {
      return JSON.parse(await readFile(exactPath, "utf-8")) as DeadLetterEntry;
    } catch {
      return null;
    }
  }

  // Try prefix match
  const files = await readdir(dlqDir);
  const matches = files.filter(
    (f) => f.endsWith(".json") && f.startsWith(taskIdOrPrefix),
  );
  if (matches.length !== 1) return null;

  try {
    return JSON.parse(await readFile(join(dlqDir, matches[0]), "utf-8")) as DeadLetterEntry;
  } catch {
    return null;
  }
}

/**
 * Redrive a DLQ entry back to the pending queue.
 *
 * Restores the original task state to pending with reset retry count.
 * Removes the DLQ entry. Optionally override priority.
 */
export async function redriveTask(
  taskIdOrPrefix: string,
  opts: {
    priority?: TaskPriority;
    dlqDir?: string;
    taskDir?: string;
  } = {},
): Promise<RedriveResult> {
  const dlqDir = opts.dlqDir ?? DEFAULT_DLQ_DIR;
  const taskDir = opts.taskDir ?? DEFAULT_TASK_DIR;

  const entry = await getDeadLetterEntry(taskIdOrPrefix, dlqDir);
  if (!entry) {
    return {
      task_id: taskIdOrPrefix,
      peer: "",
      priority: "normal",
      ok: false,
      error: "DLQ entry not found",
    };
  }

  const priority = opts.priority ?? entry.original_priority;

  // Restore task to pending state
  const tPath = taskPath(entry.task_id, taskDir);
  try {
    let task: Record<string, unknown>;
    if (entry.original_task) {
      task = { ...entry.original_task };
    } else if (existsSync(tPath)) {
      task = JSON.parse(await readFile(tPath, "utf-8"));
    } else {
      // Reconstruct minimal task from DLQ entry
      task = {
        id: entry.task_id,
        objective: entry.objective,
        to: entry.peer,
        created_at: entry.original_created_at,
      };
    }

    task.status = "pending";
    task.priority = priority;
    task.approval_status = "approved"; // was already approved before
    task.updated_at = new Date().toISOString();
    task.dispatch_attempts = 0;
    // Clear DLQ markers
    delete task.dlq_reason;
    delete task.dlq_moved_at;
    // Add redrive metadata
    task.redriven_at = new Date().toISOString();
    task.redriven_from_dlq = true;

    await ensureDir(taskDir);
    await writeFile(tPath, JSON.stringify(task, null, 2), { mode: 0o600 });
  } catch (err) {
    return {
      task_id: entry.task_id,
      peer: entry.peer,
      priority,
      ok: false,
      error: `Failed to restore task: ${(err as Error).message}`,
    };
  }

  // Remove DLQ entry
  try {
    await unlink(dlqPath(entry.task_id, dlqDir));
  } catch {
    // Best-effort — task is already redriven
  }

  return {
    task_id: entry.task_id,
    peer: entry.peer,
    priority,
    ok: true,
  };
}

/**
 * Redrive all DLQ entries back to the pending queue.
 * Optionally filter by peer.
 */
export async function redriveAll(
  opts: {
    peer?: string;
    priority?: TaskPriority;
    dlqDir?: string;
    taskDir?: string;
  } = {},
): Promise<RedriveResult[]> {
  const entries = await listDeadLetterTasks({ peer: opts.peer, dlqDir: opts.dlqDir });
  const results: RedriveResult[] = [];

  for (const entry of entries) {
    const result = await redriveTask(entry.task_id, {
      priority: opts.priority,
      dlqDir: opts.dlqDir,
      taskDir: opts.taskDir,
    });
    results.push(result);
  }

  return results;
}

/**
 * Clear one or all DLQ entries.
 * If taskId is provided, clear that specific entry. Otherwise clear all.
 */
export async function clearDeadLetter(
  opts: {
    taskId?: string;
    dlqDir?: string;
  } = {},
): Promise<{ cleared: number; task_ids: string[] }> {
  const dlqDir = opts.dlqDir ?? DEFAULT_DLQ_DIR;

  if (opts.taskId) {
    const entry = await getDeadLetterEntry(opts.taskId, dlqDir);
    if (!entry) return { cleared: 0, task_ids: [] };

    try {
      await unlink(dlqPath(entry.task_id, dlqDir));
      return { cleared: 1, task_ids: [entry.task_id] };
    } catch {
      return { cleared: 0, task_ids: [] };
    }
  }

  // Clear all
  if (!existsSync(dlqDir)) return { cleared: 0, task_ids: [] };

  const files = await readdir(dlqDir);
  const jsonFiles = files.filter((f) => f.endsWith(".json"));
  const clearedIds: string[] = [];

  for (const f of jsonFiles) {
    try {
      await unlink(join(dlqDir, f));
      clearedIds.push(f.replace(".json", ""));
    } catch {
      // Skip failures
    }
  }

  return { cleared: clearedIds.length, task_ids: clearedIds };
}

/**
 * Get statistics about the DLQ.
 */
export async function getDeadLetterStats(
  dlqDir = DEFAULT_DLQ_DIR,
): Promise<DeadLetterStats> {
  const entries = await listDeadLetterTasks({ dlqDir });

  const byPeer: Record<string, number> = {};
  for (const entry of entries) {
    byPeer[entry.peer] = (byPeer[entry.peer] ?? 0) + 1;
  }

  const times = entries.map((e) => new Date(e.moved_at).getTime());

  return {
    total: entries.length,
    by_peer: byPeer,
    oldest_at: times.length > 0 ? new Date(Math.min(...times)).toISOString() : null,
    newest_at: times.length > 0 ? new Date(Math.max(...times)).toISOString() : null,
  };
}
