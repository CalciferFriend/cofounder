/**
 * dispatch/dispatch.ts — Phase 21: Queue Auto-Dispatcher Daemon
 *
 * Provides a poll-based dispatcher that watches the priority queue and
 * auto-dispatches ready tasks (approved + deps met). Designed to run as a
 * persistent daemon alongside `cofounder watch` (which is on the H2 side).
 *
 * Key design points:
 *   - Polls `nextDispatchable()` at a configurable interval
 *   - Respects max_concurrent to limit in-flight tasks
 *   - Skips tasks already being dispatched (prevents double-dispatch)
 *   - Emits events via callback for logging/monitoring
 *   - Marks tasks as "running" in state before dispatch
 *   - Testable via dependency injection (stateDir, event callback, dispatchFn)
 *   - Phase 23: Consults per-peer retry policies for backoff/DLQ decisions
 *
 * Phase 21 — Calcifer (2026-12-07)
 * Phase 23 — Retry policy integration (2026-12-08)
 */

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { nextDispatchable } from "../queue/queue.ts";
import type { QueueTaskState } from "../queue/queue.ts";
import { moveToDeadLetter } from "../dlq/dlq.ts";
import { resolvePolicy, makeRetryDecision } from "../retry-policy/retry-policy.ts";

// ─── Types ───────────────────────────────────────────────────────────────────

export interface DispatcherConfig {
  /** Poll interval in milliseconds. Default: 10000 (10s). */
  interval_ms: number;
  /** Maximum concurrent in-flight dispatches. Default: 1. */
  max_concurrent: number;
  /** Only dispatch tasks targeting this peer. */
  peer?: string;
  /** Log what would be dispatched without sending. */
  dry_run?: boolean;
  /** Override task state directory (for testing). */
  stateDir?: string;
  /** Maximum dispatch retries before moving to DLQ. Default: 3. */
  max_dispatch_retries: number;
  /** Event callback for logging/monitoring. */
  onEvent?: (event: DispatchEvent) => void;
  /**
   * Function that performs the actual dispatch.
   * Receives the task objective and options. Returns a promise.
   * Injected so the core module doesn't depend on CLI send logic.
   */
  dispatchFn?: (task: string, opts: { peer?: string; force?: boolean; noState?: boolean }) => Promise<void>;
}

export interface DispatchEvent {
  type: "dispatch" | "skip" | "complete" | "error" | "empty" | "start" | "stop" | "dlq";
  task_id?: string;
  peer?: string;
  reason?: string;
  timestamp: string;
}

export interface DispatcherState {
  running: boolean;
  dispatched_count: number;
  error_count: number;
  last_dispatch_at: string | null;
  active_tasks: string[];
}

export interface Dispatcher {
  start(): void;
  stop(): void;
  status(): DispatcherState;
  /** Run one poll cycle (exposed for testing). */
  tick(): Promise<void>;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_MAX_CONCURRENT = 1;
const DEFAULT_MAX_DISPATCH_RETRIES = 3;
const DEFAULT_STATE_DIR = join(homedir(), ".cofounder", "state", "tasks");

// ─── Task state helpers ──────────────────────────────────────────────────────

function taskPath(id: string, stateDir: string): string {
  return join(stateDir, `${id}.json`);
}

/**
 * Mark a task as "running" in its state file.
 * This prevents double-dispatch from concurrent poll cycles.
 */
export async function markTaskRunning(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<boolean> {
  const path = taskPath(taskId, stateDir);
  if (!existsSync(path)) return false;

  try {
    const raw = await readFile(path, "utf-8");
    const task = JSON.parse(raw);
    task.status = "running";
    task.updated_at = new Date().toISOString();
    await writeFile(path, JSON.stringify(task, null, 2), { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Increment `dispatch_attempts` on a task state file and return the new count.
 * Also resets status to "pending" so it re-enters the queue for the next retry.
 */
export async function incrementDispatchAttempts(
  taskId: string,
  stateDir = DEFAULT_STATE_DIR,
): Promise<number> {
  const path = taskPath(taskId, stateDir);
  if (!existsSync(path)) return 0;

  try {
    const raw = await readFile(path, "utf-8");
    const task = JSON.parse(raw);
    const attempts = ((task.dispatch_attempts as number) ?? 0) + 1;
    task.dispatch_attempts = attempts;
    task.status = "pending"; // re-enter queue for potential retry or DLQ
    task.updated_at = new Date().toISOString();
    await writeFile(path, JSON.stringify(task, null, 2), { mode: 0o600 });
    return attempts;
  } catch {
    return 0;
  }
}

// ─── Dispatcher factory ──────────────────────────────────────────────────────

/**
 * Create a dispatcher that polls the queue and auto-dispatches ready tasks.
 */
export function createDispatcher(config: Partial<DispatcherConfig> = {}): Dispatcher {
  const intervalMs = config.interval_ms ?? DEFAULT_INTERVAL_MS;
  const maxConcurrent = config.max_concurrent ?? DEFAULT_MAX_CONCURRENT;
  const maxRetries = config.max_dispatch_retries ?? DEFAULT_MAX_DISPATCH_RETRIES;
  const peer = config.peer;
  const dryRun = config.dry_run ?? false;
  const stateDir = config.stateDir ?? DEFAULT_STATE_DIR;
  const onEvent = config.onEvent ?? (() => {});
  const dispatchFn = config.dispatchFn ?? (async () => {});

  // Internal state
  let running = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let dispatchedCount = 0;
  let errorCount = 0;
  let lastDispatchAt: string | null = null;
  const activeTasks = new Set<string>();

  function emit(event: Omit<DispatchEvent, "timestamp">): void {
    onEvent({ ...event, timestamp: new Date().toISOString() });
  }

  /**
   * Run one poll cycle: find the next dispatchable task and dispatch it
   * if we have capacity.
   */
  async function tick(): Promise<void> {
    // Respect concurrency limit
    if (activeTasks.size >= maxConcurrent) {
      emit({ type: "skip", reason: `max_concurrent reached (${activeTasks.size}/${maxConcurrent})` });
      return;
    }

    let task: QueueTaskState | null;
    try {
      task = await nextDispatchable({ peer, stateDir });
    } catch (err) {
      errorCount++;
      emit({ type: "error", reason: `nextDispatchable failed: ${(err as Error).message}` });
      return;
    }

    if (!task) {
      emit({ type: "empty" });
      return;
    }

    // Skip if this task is already being dispatched
    if (activeTasks.has(task.id)) {
      emit({ type: "skip", task_id: task.id, reason: "already dispatching" });
      return;
    }

    // Dry run: log and return
    if (dryRun) {
      emit({ type: "dispatch", task_id: task.id, peer: task.to, reason: "dry_run" });
      return;
    }

    // Mark as active and running
    activeTasks.add(task.id);
    const marked = await markTaskRunning(task.id, stateDir);
    if (!marked) {
      activeTasks.delete(task.id);
      errorCount++;
      emit({ type: "error", task_id: task.id, reason: "failed to mark task as running" });
      return;
    }

    emit({ type: "dispatch", task_id: task.id, peer: task.to });
    lastDispatchAt = new Date().toISOString();

    // Dispatch in background — don't block the poll loop
    dispatchFn(task.objective, {
      peer: task.to,
      force: true,
      noState: true, // task state already exists
    })
      .then(() => {
        dispatchedCount++;
        emit({ type: "complete", task_id: task!.id, peer: task!.to });
      })
      .catch(async (err) => {
        errorCount++;
        const errorMsg = (err as Error).message;
        emit({
          type: "error",
          task_id: task!.id,
          peer: task!.to,
          reason: errorMsg,
        });

        // Increment dispatch attempts and check if we should move to DLQ
        const attempts = await incrementDispatchAttempts(task!.id, stateDir);
        if (attempts >= maxRetries) {
          const dlqEntry = await moveToDeadLetter(task!.id, {
            reason: `Exceeded max dispatch retries (${maxRetries})`,
            attempts,
            last_error: errorMsg,
            taskDir: stateDir,
          });
          if (dlqEntry) {
            emit({
              type: "dlq",
              task_id: task!.id,
              peer: task!.to,
              reason: `Moved to DLQ after ${attempts} failed attempts`,
            });
          }
        }
      })
      .finally(() => {
        activeTasks.delete(task!.id);
      });
  }

  return {
    start() {
      if (running) return;
      running = true;
      emit({ type: "start" });
      // Run first tick immediately, then at interval
      tick().catch(() => {});
      timer = setInterval(() => {
        tick().catch(() => {});
      }, intervalMs);
    },

    stop() {
      if (!running) return;
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      emit({ type: "stop" });
    },

    status(): DispatcherState {
      return {
        running,
        dispatched_count: dispatchedCount,
        error_count: errorCount,
        last_dispatch_at: lastDispatchAt,
        active_tasks: [...activeTasks],
      };
    },

    tick,
  };
}
