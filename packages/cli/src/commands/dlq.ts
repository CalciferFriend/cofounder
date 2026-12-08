/**
 * commands/dlq.ts — `cofounder dlq` dead letter queue management
 *
 * View, redrive, and clear tasks that have exhausted their retry budget.
 *
 * Usage:
 *   cofounder dlq list [--peer <name>] [--json]
 *   cofounder dlq show <id> [--json]
 *   cofounder dlq redrive <id> [--priority <level>] [--json]
 *   cofounder dlq redrive-all [--peer <name>] [--json]
 *   cofounder dlq clear [<id>] [--force] [--json]
 *   cofounder dlq stats [--json]
 *
 * Phase 22 — Calcifer 🔥 (2026-12-08)
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import {
  listDeadLetterTasks,
  getDeadLetterEntry,
  redriveTask,
  redriveAll,
  clearDeadLetter,
  getDeadLetterStats,
  isValidPriority,
} from "@cofounder/core";
import type { DeadLetterEntry, TaskPriority } from "@cofounder/core";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function truncate(text: string, maxLen: number): string {
  return text.length > maxLen ? text.slice(0, maxLen - 1) + "…" : text;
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

function priorityIcon(pri: string): string {
  switch (pri) {
    case "high": return pc.red("▲");
    case "normal": return pc.yellow("●");
    case "low": return pc.dim("▽");
    default: return "●";
  }
}

function entryToJson(entry: DeadLetterEntry): Record<string, unknown> {
  return {
    task_id: entry.task_id,
    objective: entry.objective,
    peer: entry.peer,
    reason: entry.reason,
    attempts: entry.attempts,
    last_error: entry.last_error,
    moved_at: entry.moved_at,
    original_priority: entry.original_priority,
    original_created_at: entry.original_created_at,
  };
}

// ─── dlq list ─────────────────────────────────────────────────────────────────

export async function dlqList(
  opts: { peer?: string; json?: boolean } = {},
): Promise<void> {
  const entries = await listDeadLetterTasks({ peer: opts.peer });

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(entries.map(entryToJson), null, 2) + "\n",
    );
    return;
  }

  if (entries.length === 0) {
    p.log.info("Dead letter queue is empty.");
    return;
  }

  p.log.info(
    pc.bold(`${entries.length} dead-letter task${entries.length === 1 ? "" : "s"}:\n`),
  );

  for (const entry of entries) {
    const shortId = entry.task_id.slice(0, 8);
    const age = formatAge(entry.moved_at);
    const pri = priorityIcon(entry.original_priority);

    p.log.info(
      `  ${pc.red("☠")} ${pc.cyan(shortId)}  ${pri} ${entry.original_priority.padEnd(6)}  → ${pc.bold(entry.peer)}  ${pc.dim(age)}  ${pc.dim(`${entry.attempts} attempts`)}\n` +
      `     ${pc.italic(truncate(entry.objective, 70))}\n` +
      `     ${pc.dim(truncate(entry.reason, 70))}`,
    );
  }

  p.log.info(
    pc.dim(`\nRedrive: cofounder dlq redrive <id>  |  Inspect: cofounder dlq show <id>`),
  );
}

// ─── dlq show ─────────────────────────────────────────────────────────────────

export async function dlqShow(
  idPrefix: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const entry = await getDeadLetterEntry(idPrefix);

  if (!entry) {
    const msg = `No DLQ entry found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(entryToJson(entry), null, 2) + "\n");
    return;
  }

  p.log.info(pc.bold(`Dead Letter Entry: ${pc.cyan(entry.task_id.slice(0, 8))}\n`));
  p.log.info(`  Task ID:     ${entry.task_id}`);
  p.log.info(`  Peer:        ${pc.bold(entry.peer)}`);
  p.log.info(`  Priority:    ${priorityIcon(entry.original_priority)} ${entry.original_priority}`);
  p.log.info(`  Attempts:    ${entry.attempts}`);
  p.log.info(`  Moved at:    ${entry.moved_at} (${formatAge(entry.moved_at)})`);
  p.log.info(`  Created at:  ${entry.original_created_at}`);
  p.log.info(`  Reason:      ${pc.yellow(entry.reason)}`);
  p.log.info(`  Last error:  ${pc.red(entry.last_error)}`);
  p.log.info(`  Objective:   ${pc.italic(entry.objective)}`);
}

// ─── dlq redrive ──────────────────────────────────────────────────────────────

export async function dlqRedrive(
  idPrefix: string,
  opts: { priority?: string; json?: boolean } = {},
): Promise<void> {
  if (opts.priority && !isValidPriority(opts.priority)) {
    const msg = `Invalid priority "${opts.priority}". Must be: high, normal, low`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  const result = await redriveTask(idPrefix, {
    priority: opts.priority as TaskPriority | undefined,
  });

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }

  if (!result.ok) {
    p.log.error(result.error ?? "Redrive failed.");
    process.exitCode = 1;
    return;
  }

  const shortId = pc.cyan(result.task_id.slice(0, 8));
  p.log.success(
    `${shortId} redriven to pending queue (priority: ${priorityIcon(result.priority)} ${result.priority})`,
  );
}

// ─── dlq redrive-all ──────────────────────────────────────────────────────────

export async function dlqRedriveAll(
  opts: { peer?: string; json?: boolean } = {},
): Promise<void> {
  const results = await redriveAll({ peer: opts.peer });

  if (opts.json) {
    process.stdout.write(JSON.stringify(results, null, 2) + "\n");
    return;
  }

  if (results.length === 0) {
    p.log.info("No DLQ entries to redrive.");
    return;
  }

  const ok = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;

  for (const result of results) {
    const shortId = pc.cyan(result.task_id.slice(0, 8));
    if (result.ok) {
      p.log.success(`${shortId} redriven (${result.priority})`);
    } else {
      p.log.error(`${shortId} failed: ${result.error}`);
    }
  }

  p.log.info(
    `\nRedrive complete: ${pc.green(`${ok} ok`)}${failed > 0 ? `  ${pc.red(`${failed} failed`)}` : ""}`,
  );
}

// ─── dlq clear ────────────────────────────────────────────────────────────────

export async function dlqClear(
  opts: { taskId?: string; force?: boolean; json?: boolean } = {},
): Promise<void> {
  // If no specific task and not forced, confirm
  if (!opts.taskId && !opts.force && !opts.json) {
    const confirmed = await p.confirm({
      message: "Clear all DLQ entries? This cannot be undone.",
    });
    if (p.isCancel(confirmed) || !confirmed) {
      p.log.info("Cancelled.");
      return;
    }
  }

  const result = await clearDeadLetter({ taskId: opts.taskId });

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }

  if (result.cleared === 0) {
    p.log.info(opts.taskId ? `No DLQ entry found matching "${opts.taskId}".` : "DLQ is already empty.");
    return;
  }

  p.log.success(`Cleared ${result.cleared} DLQ entr${result.cleared === 1 ? "y" : "ies"}.`);
}

// ─── dlq stats ────────────────────────────────────────────────────────────────

export async function dlqStats(
  opts: { json?: boolean } = {},
): Promise<void> {
  const stats = await getDeadLetterStats();

  if (opts.json) {
    process.stdout.write(JSON.stringify(stats, null, 2) + "\n");
    return;
  }

  if (stats.total === 0) {
    p.log.info("Dead letter queue is empty.");
    return;
  }

  p.log.info(pc.bold("Dead Letter Queue Statistics\n"));
  p.log.info(`  Total entries:  ${pc.bold(String(stats.total))}`);

  if (Object.keys(stats.by_peer).length > 0) {
    const peerStr = Object.entries(stats.by_peer)
      .map(([peer, count]) => `${peer}=${count}`)
      .join("  ");
    p.log.info(`  By peer:        ${peerStr}`);
  }

  if (stats.oldest_at) {
    p.log.info(`  Oldest:         ${formatAge(stats.oldest_at)}`);
  }
  if (stats.newest_at) {
    p.log.info(`  Newest:         ${formatAge(stats.newest_at)}`);
  }
}
