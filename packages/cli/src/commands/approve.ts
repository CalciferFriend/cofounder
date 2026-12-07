/**
 * commands/approve.ts — `cofounder approve` task approval workflow
 *
 * When `require_approval` is enabled in config, tasks are created with
 * `approval_status=pending` and must be approved before execution.
 *
 * Phase 19 addition: `approve grant` now auto-dispatches the task to the
 * peer after approval (unless --no-dispatch is set). This closes the
 * approval loop — no need for a separate watch daemon to pick up approved tasks.
 *
 * Usage:
 *   cofounder approve list [--json]
 *   cofounder approve grant <id> [--note "..."] [--no-dispatch] [--wait]
 *   cofounder approve deny <id> [--reason "..."]
 *
 * Phase 18a — Calcifer 🔥 (2026-12-03)
 * Phase 19  — Calcifer 🔥 (2026-12-06) — auto-dispatch on grant
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import {
  listPendingApprovals,
  approveTask,
  rejectTask,
  findTaskByPrefix,
} from "@cofounder/core";
import { send } from "./send.ts";

// ─── approve list ────────────────────────────────────────────────────────────

export async function approveList(
  opts: { json?: boolean } = {},
): Promise<void> {
  const pending = await listPendingApprovals();

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        pending.map((t) => ({
          task_id: t.id,
          from: t.from,
          to: t.to,
          objective: t.objective,
          created_at: t.created_at,
          approval_requested_at: t.approval_requested_at,
        })),
        null,
        2,
      ) + "\n",
    );
    return;
  }

  if (pending.length === 0) {
    p.log.info("No tasks pending approval.");
    return;
  }

  p.log.info(
    pc.bold(`${pending.length} task${pending.length === 1 ? "" : "s"} pending approval:\n`),
  );

  for (const task of pending) {
    const shortId = task.id.slice(0, 8);
    const age = formatAge(task.created_at);
    p.log.info(
      `  ${pc.yellow("⏳")} ${pc.cyan(shortId)}  ${pc.bold(task.from)} → ${task.to}  ${pc.dim(age)}\n` +
      `     ${pc.italic(truncate(task.objective, 80))}`,
    );
  }

  p.log.info(
    pc.dim(`\nApprove: cofounder approve grant <id>\nReject:  cofounder approve deny <id>`),
  );
}

// ─── approve grant ───────────────────────────────────────────────────────────

export async function approveGrant(
  idPrefix: string,
  opts: { note?: string; json?: boolean; noDispatch?: boolean; wait?: boolean } = {},
): Promise<void> {
  // Try to find the task first
  const task = await findTaskByPrefix(idPrefix);

  if (!task) {
    const msg = `No task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  if (task.approval_status !== "pending") {
    const msg = `Task ${task.id.slice(0, 8)} is not pending approval (status: ${task.approval_status ?? "none"}).`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg, task_id: task.id }) + "\n");
    } else {
      p.log.warn(msg);
    }
    return;
  }

  const updated = await approveTask(task.id, { approved_by: "manual" });

  if (!updated) {
    const msg = `Failed to approve task ${task.id.slice(0, 8)}.`;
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
        task_id: updated.id,
        approval_status: updated.approval_status,
        approved_by: updated.approved_by,
        dispatched: !opts.noDispatch,
      }) + "\n",
    );
  } else {
    p.log.success(
      `${pc.green("✓")} Task ${pc.cyan(updated.id.slice(0, 8))} approved.` +
      (opts.note ? ` Note: ${opts.note}` : ""),
    );
  }

  // ─── Phase 19: Auto-dispatch ────────────────────────────────────────────
  // After approval, automatically send the task to the peer.
  // Use --no-dispatch to skip this and handle dispatch manually.
  if (!opts.noDispatch) {
    p.log.info(pc.dim(`Dispatching task to ${updated.to}…`));
    await send(updated.objective as string, {
      peer: updated.to as string,
      wait: opts.wait,
      force: true, // bypass cron guard — this is a manual dispatch
      noState: true, // task state already exists from the approval gate
    });
  } else {
    p.log.info(pc.dim(`Task approved but not dispatched (--no-dispatch). Dispatch manually or wait for watch poll.`));
  }
}

// ─── approve deny ────────────────────────────────────────────────────────────

export async function approveDeny(
  idPrefix: string,
  opts: { reason?: string; json?: boolean } = {},
): Promise<void> {
  const task = await findTaskByPrefix(idPrefix);

  if (!task) {
    const msg = `No task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    return;
  }

  if (task.approval_status !== "pending") {
    const msg = `Task ${task.id.slice(0, 8)} is not pending approval (status: ${task.approval_status ?? "none"}).`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg, task_id: task.id }) + "\n");
    } else {
      p.log.warn(msg);
    }
    return;
  }

  const updated = await rejectTask(task.id, { reason: opts.reason });

  if (!updated) {
    const msg = `Failed to reject task ${task.id.slice(0, 8)}.`;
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
        task_id: updated.id,
        approval_status: updated.approval_status,
        rejection_reason: updated.rejection_reason,
        status: updated.status,
      }) + "\n",
    );
  } else {
    p.log.info(
      `${pc.red("✗")} Task ${pc.cyan(updated.id.slice(0, 8))} rejected.` +
      (opts.reason ? ` Reason: ${opts.reason}` : ""),
    );
    p.log.info(pc.dim(`Task status set to cancelled.`));
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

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
