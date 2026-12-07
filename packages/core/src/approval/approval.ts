/**
 * approval/approval.ts — Phase 18a: Task approval workflow
 *
 * Provides opt-in approval gates for task execution. When `require_approval`
 * is enabled in config, tasks are created with `approval_status=pending` and
 * must be approved (manually or via allowlist pattern matching) before the
 * watch daemon dispatches them.
 *
 * All functions are pure or side-effect-isolated — they read/write task state
 * files but don't depend on CLI output or config loading.
 */

import { readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// ─── Types ───────────────────────────────────────────────────────────────────

export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface ApprovalConfig {
  require_approval?: boolean;
  auto_approve_patterns?: string[];
}

export interface ApprovalFields {
  approval_status?: ApprovalStatus;
  approval_requested_at?: string;
  approved_by?: "manual" | "allowlist" | "auto";
  rejection_reason?: string;
}

/** Minimal task shape we need for approval decisions. */
export interface ApprovalTaskState extends ApprovalFields {
  id: string;
  objective: string;
  status: string;
  from: string;
  to: string;
  created_at: string;
  updated_at: string;
  [key: string]: unknown;
}

export interface ApprovalResult {
  requires_approval: boolean;
  auto_approved: boolean;
  matched_pattern?: string;
}

// ─── State directory ─────────────────────────────────────────────────────────

const DEFAULT_STATE_DIR = join(homedir(), ".cofounder", "state", "tasks");

function taskPath(id: string, stateDir: string): string {
  return join(stateDir, `${id}.json`);
}

// ─── Pattern matching ────────────────────────────────────────────────────────

/**
 * Match a task objective against a glob-like pattern.
 * Supports:
 *   - `*` matches any sequence of characters
 *   - `?` matches exactly one character
 *   - Case-insensitive matching
 *
 * Examples:
 *   - "summarise *" matches "summarise this document"
 *   - "review *.ts" matches "review parser.ts"
 *   - "search *" matches "search for auth endpoints"
 */
export function matchPattern(objective: string, pattern: string): boolean {
  // Convert glob pattern to regex
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape regex specials (except * and ?)
    .replace(/\*/g, ".*")                   // * → .*
    .replace(/\?/g, ".");                   // ? → .
  const re = new RegExp(`^${escaped}$`, "i");
  return re.test(objective);
}

// ─── Core logic ──────────────────────────────────────────────────────────────

/**
 * Check whether a task requires approval based on the config.
 * Returns the decision and any matched auto-approve pattern.
 */
export function requiresApproval(
  objective: string,
  config: ApprovalConfig,
): ApprovalResult {
  // If approval not required, skip entirely
  if (!config.require_approval) {
    return { requires_approval: false, auto_approved: false };
  }

  // Check auto-approve patterns
  const patterns = config.auto_approve_patterns ?? [];
  for (const pattern of patterns) {
    if (matchPattern(objective, pattern)) {
      return {
        requires_approval: false,
        auto_approved: true,
        matched_pattern: pattern,
      };
    }
  }

  // Approval required, no pattern matched
  return { requires_approval: true, auto_approved: false };
}

/**
 * Approve a pending task. Updates the task state file with approval metadata.
 * Returns the updated task or null if the task wasn't found or wasn't pending approval.
 */
export async function approveTask(
  taskId: string,
  opts: {
    approved_by?: "manual" | "allowlist" | "auto";
    note?: string;
    stateDir?: string;
  } = {},
): Promise<ApprovalTaskState | null> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const path = taskPath(taskId, stateDir);

  let task: ApprovalTaskState;
  try {
    const raw = await readFile(path, "utf-8");
    task = JSON.parse(raw) as ApprovalTaskState;
  } catch {
    return null;
  }

  if (task.approval_status !== "pending") {
    return null; // Not pending approval — can't approve
  }

  const updated: ApprovalTaskState = {
    ...task,
    approval_status: "approved",
    approved_by: opts.approved_by ?? "manual",
    updated_at: new Date().toISOString(),
  };

  await writeFile(path, JSON.stringify(updated, null, 2), { mode: 0o600 });
  return updated;
}

/**
 * Reject a pending task. Marks it as rejected and optionally cancelled.
 * Returns the updated task or null if not found/not pending.
 */
export async function rejectTask(
  taskId: string,
  opts: {
    reason?: string;
    stateDir?: string;
  } = {},
): Promise<ApprovalTaskState | null> {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const path = taskPath(taskId, stateDir);

  let task: ApprovalTaskState;
  try {
    const raw = await readFile(path, "utf-8");
    task = JSON.parse(raw) as ApprovalTaskState;
  } catch {
    return null;
  }

  if (task.approval_status !== "pending") {
    return null; // Not pending approval — can't reject
  }

  const updated: ApprovalTaskState = {
    ...task,
    approval_status: "rejected",
    rejection_reason: opts.reason,
    status: "cancelled",
    updated_at: new Date().toISOString(),
  };

  await writeFile(path, JSON.stringify(updated, null, 2), { mode: 0o600 });
  return updated;
}

/**
 * List all tasks with approval_status=pending.
 * Returns them sorted newest-first.
 */
export async function listPendingApprovals(
  stateDir = DEFAULT_STATE_DIR,
): Promise<ApprovalTaskState[]> {
  if (!existsSync(stateDir)) return [];

  const files = await readdir(stateDir);
  const tasks = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        try {
          const raw = await readFile(join(stateDir, f), "utf-8");
          return JSON.parse(raw) as ApprovalTaskState;
        } catch {
          return null;
        }
      }),
  );

  return (tasks.filter(Boolean) as ApprovalTaskState[])
    .filter((t) => t.approval_status === "pending")
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
}

/**
 * Find a task by exact ID or ID prefix.
 * Returns null if no match or ambiguous match.
 */
export async function findTaskByPrefix(
  prefix: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<ApprovalTaskState | null> {
  if (!existsSync(stateDir)) return null;

  // Try exact match first
  try {
    const raw = await readFile(taskPath(prefix, stateDir), "utf-8");
    return JSON.parse(raw) as ApprovalTaskState;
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
    return JSON.parse(raw) as ApprovalTaskState;
  } catch {
    return null;
  }
}

// ─── Queue inspection ────────────────────────────────────────────────────────

export type QueueFilter = {
  status?: ApprovalStatus;
  peer?: string;
  since?: number; // Unix ms
};

/**
 * List all tasks that have been through the approval workflow.
 * Unlike `listPendingApprovals`, this returns all approval-tracked tasks
 * regardless of their current approval_status.
 */
export async function listApprovalQueue(
  filter: QueueFilter = {},
  stateDir = DEFAULT_STATE_DIR,
): Promise<ApprovalTaskState[]> {
  if (!existsSync(stateDir)) return [];

  const files = await readdir(stateDir);
  const tasks = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => {
        try {
          const raw = await readFile(join(stateDir, f), "utf-8");
          return JSON.parse(raw) as ApprovalTaskState;
        } catch {
          return null;
        }
      }),
  );

  return (tasks.filter(Boolean) as ApprovalTaskState[])
    .filter((t) => t.approval_status !== undefined) // only approval-tracked tasks
    .filter((t) => !filter.status || t.approval_status === filter.status)
    .filter((t) => !filter.peer || t.to === filter.peer)
    .filter(
      (t) =>
        !filter.since ||
        new Date(t.created_at).getTime() >= filter.since,
    )
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
}

export interface QueueSummary {
  pending: number;
  approved: number;
  rejected: number;
  total: number;
  oldest_pending_at: string | null;
}

/**
 * Get summary counts for the approval queue.
 */
export async function getQueueSummary(
  stateDir = DEFAULT_STATE_DIR,
): Promise<QueueSummary> {
  const all = await listApprovalQueue({}, stateDir);
  const pending = all.filter((t) => t.approval_status === "pending");
  const approved = all.filter((t) => t.approval_status === "approved");
  const rejected = all.filter((t) => t.approval_status === "rejected");

  return {
    pending: pending.length,
    approved: approved.length,
    rejected: rejected.length,
    total: all.length,
    oldest_pending_at:
      pending.length > 0
        ? pending[pending.length - 1].created_at // sorted newest-first, so last is oldest
        : null,
  };
}
