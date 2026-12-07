/**
 * commands/queue.ts — `cofounder queue` task queue & priority management
 *
 * View, reorder, and manage the pending task queue. Tasks are ordered by
 * priority (high > normal > low) then FIFO within the same level.
 *
 * Usage:
 *   cofounder queue list [--peer <name>] [--json]
 *   cofounder queue stats [--json]
 *   cofounder queue set <id> <priority> [--json]
 *   cofounder queue promote <id> [--json]
 *   cofounder queue demote <id> [--json]
 *   cofounder queue next [--peer <name>] [--json]
 *
 * Phase 19 — Calcifer 🔥 (2026-12-06)
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import {
  getTaskQueue,
  getQueueStats,
  setPriority,
  promoteTask,
  demoteTask,
  nextDispatchable,
  isValidPriority,
  effectivePriority,
} from "@cofounder/core";
import type { TaskPriority, QueueTaskState } from "@cofounder/core";

// ─── queue list ──────────────────────────────────────────────────────────────

export async function queueList(
  opts: { peer?: string; json?: boolean } = {},
): Promise<void> {
  const queue = await getTaskQueue({ peer: opts.peer });

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        queue.map((t) => ({
          task_id: t.id,
          priority: effectivePriority(t),
          from: t.from,
          to: t.to,
          objective: t.objective,
          created_at: t.created_at,
          approval_status: t.approval_status ?? null,
        })),
        null,
        2,
      ) + "\n",
    );
    return;
  }

  if (queue.length === 0) {
    p.log.info("Task queue is empty.");
    return;
  }

  p.log.info(
    pc.bold(`${queue.length} pending task${queue.length === 1 ? "" : "s"} in queue:\n`),
  );

  for (let i = 0; i < queue.length; i++) {
    const task = queue[i];
    const pri = effectivePriority(task);
    const icon = priorityIcon(pri);
    const shortId = task.id.slice(0, 8);
    const age = formatAge(task.created_at);
    const approval = task.approval_status === "pending" ? pc.yellow(" ⏳approval") : "";

    p.log.info(
      `  ${pc.dim(`${i + 1}.`)} ${icon} ${pc.cyan(shortId)}  ${pri.padEnd(6)}  ${task.from} → ${pc.bold(task.to)}  ${pc.dim(age)}${approval}\n` +
      `     ${pc.italic(truncate(task.objective, 80))}`,
    );
  }

  p.log.info(
    pc.dim(`\nManage: cofounder queue set <id> high|normal|low`),
  );
}

// ─── queue stats ─────────────────────────────────────────────────────────────

export async function queueStatsCli(
  opts: { json?: boolean } = {},
): Promise<void> {
  const stats = await getQueueStats();

  if (opts.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }

  if (stats.total_pending === 0) {
    p.log.info("Queue is empty.");
    return;
  }

  p.log.info(pc.bold("Queue Statistics\n"));
  p.log.info(`  Total pending:  ${pc.bold(String(stats.total_pending))}`);
  p.log.info(
    `  By priority:    ${pc.red(`high=${stats.by_priority.high}`)}  ` +
    `${pc.yellow(`normal=${stats.by_priority.normal}`)}  ` +
    `${pc.dim(`low=${stats.by_priority.low}`)}`,
  );

  if (Object.keys(stats.by_peer).length > 0) {
    const peerStr = Object.entries(stats.by_peer)
      .map(([peer, count]) => `${peer}=${count}`)
      .join("  ");
    p.log.info(`  By peer:        ${peerStr}`);
  }

  if (stats.approval_pending > 0 || stats.approval_approved > 0) {
    p.log.info(
      `  Approval:       ${pc.yellow(`pending=${stats.approval_pending}`)}  ${pc.green(`approved=${stats.approval_approved}`)}`,
    );
  }

  if (stats.oldest_pending_at) {
    p.log.info(`  Oldest:         ${formatAge(stats.oldest_pending_at)}`);
  }
}

// ─── queue set ───────────────────────────────────────────────────────────────

export async function queueSet(
  idPrefix: string,
  priority: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  if (!isValidPriority(priority)) {
    const msg = `Invalid priority "${priority}". Must be: high, normal, low`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  const result = await setPriority(idPrefix, priority as TaskPriority);

  if (!result) {
    const msg = `No pending task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        ok: true,
        task_id: result.task.id,
        previous_priority: result.previous_priority,
        new_priority: result.new_priority,
      }) + "\n",
    );
  } else {
    const shortId = result.task.id.slice(0, 8);
    p.log.success(
      `${pc.cyan(shortId)} priority: ${priorityIcon(result.previous_priority)} ${result.previous_priority} → ` +
      `${priorityIcon(result.new_priority)} ${result.new_priority}`,
    );
  }
}

// ─── queue promote ───────────────────────────────────────────────────────────

export async function queuePromote(
  idPrefix: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const result = await promoteTask(idPrefix);

  if (!result) {
    const msg = `Cannot promote "${idPrefix}" — task not found, not pending, or already at highest priority.`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        ok: true,
        task_id: result.task.id,
        previous_priority: result.previous_priority,
        new_priority: result.new_priority,
      }) + "\n",
    );
  } else {
    const shortId = result.task.id.slice(0, 8);
    p.log.success(
      `${pc.cyan(shortId)} promoted: ${priorityIcon(result.previous_priority)} ${result.previous_priority} → ` +
      `${priorityIcon(result.new_priority)} ${result.new_priority}`,
    );
  }
}

// ─── queue demote ────────────────────────────────────────────────────────────

export async function queueDemote(
  idPrefix: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const result = await demoteTask(idPrefix);

  if (!result) {
    const msg = `Cannot demote "${idPrefix}" — task not found, not pending, or already at lowest priority.`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        ok: true,
        task_id: result.task.id,
        previous_priority: result.previous_priority,
        new_priority: result.new_priority,
      }) + "\n",
    );
  } else {
    const shortId = result.task.id.slice(0, 8);
    p.log.success(
      `${pc.cyan(shortId)} demoted: ${priorityIcon(result.previous_priority)} ${result.previous_priority} → ` +
      `${priorityIcon(result.new_priority)} ${result.new_priority}`,
    );
  }
}

// ─── queue next ──────────────────────────────────────────────────────────────

export async function queueNext(
  opts: { peer?: string; json?: boolean } = {},
): Promise<void> {
  const task = await nextDispatchable({ peer: opts.peer });

  if (!task) {
    const msg = "No dispatchable tasks in queue.";
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, task: null }) + "\n");
    } else {
      p.log.info(msg);
    }
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        ok: true,
        task: {
          task_id: task.id,
          priority: effectivePriority(task),
          from: task.from,
          to: task.to,
          objective: task.objective,
          created_at: task.created_at,
          approval_status: task.approval_status ?? null,
        },
      }, null, 2) + "\n",
    );
  } else {
    const pri = effectivePriority(task);
    const shortId = task.id.slice(0, 8);
    p.log.info(
      `Next dispatchable: ${priorityIcon(pri)} ${pc.cyan(shortId)}  ${pri}  ${task.from} → ${pc.bold(task.to)}\n` +
      `  ${pc.italic(truncate(task.objective, 80))}`,
    );
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function priorityIcon(pri: TaskPriority): string {
  switch (pri) {
    case "high": return pc.red("▲");
    case "normal": return pc.yellow("●");
    case "low": return pc.dim("▽");
  }
}

function truncate(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen - 3) + "..." : text;
}

function formatAge(isoDate: string): string {
  const ms = Date.now() - new Date(isoDate).getTime();
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
