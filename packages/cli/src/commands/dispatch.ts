/**
 * commands/dispatch.ts — `cofounder dispatch` queue auto-dispatcher daemon
 *
 * Polls the priority queue and auto-dispatches ready tasks (approved + deps met).
 * Designed to run as a persistent daemon on the H1 node.
 *
 * Usage:
 *   cofounder dispatch start [--interval <ms>] [--max-concurrent <n>] [--peer <name>] [--dry-run]
 *   cofounder dispatch status [--json]
 *   cofounder dispatch once [--peer <name>] [--dry-run] [--json]
 *
 * Phase 21 — Calcifer 🔥 (2026-12-08)
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import { createDispatcher } from "@cofounder/core";
import type { DispatchEvent, DispatcherState } from "@cofounder/core";

// ─── Event formatting ─────────────────────────────────────────────────────────

const EVENT_ICONS: Record<string, string> = {
  dispatch: "🚀",
  skip: "⏭",
  complete: "✅",
  error: "❌",
  empty: "💤",
  start: "▶",
  stop: "■",
  dlq: "☠",
};

function formatEvent(event: DispatchEvent): string {
  const icon = EVENT_ICONS[event.type] ?? "●";
  const time = new Date(event.timestamp).toLocaleTimeString();
  let msg = `${pc.dim(time)} ${icon} ${pc.bold(event.type)}`;
  if (event.task_id) msg += ` ${pc.cyan(event.task_id.slice(0, 8))}`;
  if (event.peer) msg += ` → ${pc.yellow(event.peer)}`;
  if (event.reason) msg += ` (${pc.dim(event.reason)})`;
  return msg;
}

// ─── dispatch start ───────────────────────────────────────────────────────────

export async function dispatchStart(
  opts: {
    interval?: number;
    maxConcurrent?: number;
    maxRetries?: number;
    peer?: string;
    dryRun?: boolean;
  } = {},
): Promise<void> {
  const intervalMs = opts.interval ?? 10_000;
  const maxConcurrent = opts.maxConcurrent ?? 1;
  const maxRetries = opts.maxRetries ?? 3;
  const dryRun = opts.dryRun ?? false;

  p.intro(pc.bold("cofounder dispatch"));

  if (dryRun) {
    p.log.warn("Dry-run mode — tasks will be logged but not dispatched.");
  }

  p.log.info(
    `Polling every ${pc.bold(String(intervalMs / 1000) + "s")} ` +
    `| max concurrent: ${pc.bold(String(maxConcurrent))} ` +
    `| max retries: ${pc.bold(String(maxRetries))}` +
    (opts.peer ? ` | peer: ${pc.cyan(opts.peer)}` : ""),
  );

  const dispatcher = createDispatcher({
    interval_ms: intervalMs,
    max_concurrent: maxConcurrent,
    max_dispatch_retries: maxRetries,
    peer: opts.peer,
    dry_run: dryRun,
    onEvent: (event) => {
      // Don't log empty-queue polls to avoid noise
      if (event.type === "empty") return;
      console.log(formatEvent(event));
    },
    dispatchFn: async (task, dispatchOpts) => {
      // Dynamic import to avoid circular deps — CLI send is heavy
      const { send } = await import("./send.ts");
      await send(task, {
        peer: dispatchOpts.peer,
        wait: false,
        json: false,
      });
    },
  });

  // Handle shutdown
  const shutdown = () => {
    dispatcher.stop();
    const status = dispatcher.status();
    p.log.info(
      `Dispatched: ${status.dispatched_count} | Errors: ${status.error_count}`,
    );
    p.outro("Dispatcher stopped.");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  dispatcher.start();
  p.log.success("Dispatcher running. Press Ctrl+C to stop.");

  // Keep process alive
  await new Promise(() => {}); // never resolves — daemon loop
}

// ─── dispatch status ──────────────────────────────────────────────────────────

export async function dispatchStatus(
  opts: { json?: boolean } = {},
): Promise<void> {
  // Status reads from a lightweight state file, not the daemon itself.
  // For now, report what the queue looks like.
  const { getTaskQueue, getQueueStats, nextDispatchable } = await import("@cofounder/core");

  const queue = await getTaskQueue();
  const stats = await getQueueStats();
  const next = await nextDispatchable();

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        queue_length: queue.length,
        stats: {
          total: stats.total,
          by_priority: stats.by_priority,
          by_peer: stats.by_peer,
          approved: stats.approved,
          pending_approval: stats.pending_approval,
        },
        next_dispatchable: next
          ? {
              task_id: next.id,
              peer: next.to,
              objective: next.objective.slice(0, 100),
              priority: (next as Record<string, unknown>).priority ?? "normal",
            }
          : null,
      }, null, 2) + "\n",
    );
    return;
  }

  p.intro(pc.bold("cofounder dispatch status"));

  if (queue.length === 0) {
    p.log.info("Queue is empty. Nothing to dispatch.");
  } else {
    p.log.info(`Queue: ${pc.bold(String(queue.length))} task(s) pending.`);

    // Priority breakdown
    const high = queue.filter((t) => ((t as Record<string, unknown>).priority ?? "normal") === "high").length;
    const normal = queue.filter((t) => ((t as Record<string, unknown>).priority ?? "normal") === "normal").length;
    const low = queue.filter((t) => ((t as Record<string, unknown>).priority ?? "normal") === "low").length;

    if (high > 0) p.log.info(`  ▲ High:   ${high}`);
    if (normal > 0) p.log.info(`  ● Normal: ${normal}`);
    if (low > 0) p.log.info(`  ▽ Low:    ${low}`);
  }

  if (next) {
    p.log.success(
      `Next dispatchable: ${pc.cyan(next.id.slice(0, 8))} → ${pc.yellow(next.to ?? "auto")} — "${next.objective.slice(0, 60)}"`,
    );
  } else {
    p.log.warn("No tasks currently dispatchable (check approval status / dependencies).");
  }

  p.outro("Done.");
}

// ─── dispatch once ────────────────────────────────────────────────────────────

export async function dispatchOnce(
  opts: { peer?: string; dryRun?: boolean; json?: boolean } = {},
): Promise<void> {
  const events: DispatchEvent[] = [];
  let dispatched = false;

  const dispatcher = createDispatcher({
    interval_ms: 999_999, // won't fire — we call tick() manually
    max_concurrent: 1,
    peer: opts.peer,
    dry_run: opts.dryRun,
    onEvent: (event) => {
      events.push(event);
      if (event.type === "dispatch") dispatched = true;
    },
    dispatchFn: async (task, dispatchOpts) => {
      const { send } = await import("./send.ts");
      await send(task, {
        peer: dispatchOpts.peer,
        wait: false,
        json: opts.json,
      });
    },
  });

  await dispatcher.tick();

  // Wait a moment for async dispatch to settle
  await new Promise((r) => setTimeout(r, 200));
  dispatcher.stop();

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        dispatched,
        events: events.map((e) => ({
          type: e.type,
          task_id: e.task_id ?? null,
          peer: e.peer ?? null,
          reason: e.reason ?? null,
          timestamp: e.timestamp,
        })),
      }, null, 2) + "\n",
    );
    return;
  }

  if (!dispatched) {
    const reason = events.find((e) => e.type === "empty" || e.type === "skip");
    if (reason?.type === "empty") {
      p.log.info("No tasks ready to dispatch.");
    } else if (reason) {
      p.log.warn(`Skipped: ${reason.reason}`);
    }
  } else {
    for (const event of events) {
      console.log(formatEvent(event));
    }
  }
}
