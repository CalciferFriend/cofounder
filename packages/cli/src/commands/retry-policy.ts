/**
 * commands/retry-policy.ts — `cofounder retry-policy` management
 *
 * Configure per-peer or global retry strategies with customizable backoff,
 * delay limits, and jitter. Used by the dispatcher (Phase 21) to decide
 * retry behaviour before moving tasks to the DLQ (Phase 22).
 *
 * Usage:
 *   cofounder retry-policy list [--json]
 *   cofounder retry-policy add <name> [opts]
 *   cofounder retry-policy show <name> [--json]
 *   cofounder retry-policy update <name> [opts]
 *   cofounder retry-policy remove <name> [--force] [--json]
 *   cofounder retry-policy resolve <peer> [--json]
 *   cofounder retry-policy simulate <name> [--attempts <n>] [--json]
 *
 * Phase 23 — Calcifer 🔥 (2026-12-08)
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import {
  loadPolicies,
  addPolicy,
  updatePolicy,
  removePolicy,
  findPolicy,
  resolvePolicy,
  calculateDelay,
  formatDelay,
  isValidBackoff,
} from "@cofounder/core";
import type { RetryPolicy, BackoffStrategy } from "@cofounder/core";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function policyToJson(policy: RetryPolicy): Record<string, unknown> {
  return {
    id: policy.id,
    name: policy.name,
    peer: policy.peer,
    max_retries: policy.max_retries,
    backoff: policy.backoff,
    base_delay_ms: policy.base_delay_ms,
    max_delay_ms: policy.max_delay_ms,
    jitter_ms: policy.jitter_ms,
    description: policy.description ?? null,
    created_at: policy.created_at,
    updated_at: policy.updated_at,
  };
}

function backoffIcon(strategy: string): string {
  switch (strategy) {
    case "exponential": return pc.red("⬆");
    case "linear": return pc.yellow("↗");
    case "fixed": return pc.blue("→");
    default: return "?";
  }
}

function peerLabel(peer: string): string {
  return peer === "*" ? pc.dim("(all peers)") : pc.bold(peer);
}

// ─── retry-policy list ───────────────────────────────────────────────────────

export async function retryPolicyList(
  opts: { json?: boolean } = {},
): Promise<void> {
  const policies = await loadPolicies();

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(policies.map(policyToJson), null, 2) + "\n",
    );
    return;
  }

  if (policies.length === 0) {
    p.log.info(
      "No custom retry policies defined. Using built-in defaults (3 retries, exponential backoff).\n" +
      pc.dim("Add one: cofounder retry-policy add <name> --max-retries 5 --backoff linear"),
    );
    return;
  }

  p.log.info(
    pc.bold(`${policies.length} retry polic${policies.length === 1 ? "y" : "ies"}:\n`),
  );

  for (const policy of policies) {
    const shortId = policy.id.slice(0, 8);
    p.log.info(
      `  ${backoffIcon(policy.backoff)} ${pc.cyan(policy.name)}  ${peerLabel(policy.peer)}  ` +
      `${policy.max_retries} retries  ${policy.backoff}  base=${formatDelay(policy.base_delay_ms)}  ` +
      `max=${formatDelay(policy.max_delay_ms)}` +
      (policy.jitter_ms > 0 ? `  jitter=±${formatDelay(policy.jitter_ms)}` : "") +
      `  ${pc.dim(shortId)}`,
    );
    if (policy.description) {
      p.log.info(`     ${pc.dim(policy.description)}`);
    }
  }
}

// ─── retry-policy add ────────────────────────────────────────────────────────

export async function retryPolicyAdd(
  name: string,
  opts: {
    peer?: string;
    maxRetries?: number;
    backoff?: string;
    baseDelay?: number;
    maxDelay?: number;
    jitter?: number;
    desc?: string;
    json?: boolean;
  } = {},
): Promise<void> {
  if (opts.backoff && !isValidBackoff(opts.backoff)) {
    const msg = `Invalid backoff strategy "${opts.backoff}". Must be: exponential, linear, fixed`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  try {
    const policy = await addPolicy({
      name,
      peer: opts.peer,
      max_retries: opts.maxRetries,
      backoff: opts.backoff as BackoffStrategy | undefined,
      base_delay_ms: opts.baseDelay,
      max_delay_ms: opts.maxDelay,
      jitter_ms: opts.jitter,
      description: opts.desc,
    });

    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: true, policy: policyToJson(policy) }, null, 2) + "\n");
      return;
    }

    p.log.success(
      `Retry policy ${pc.cyan(policy.name)} created\n` +
      `  Peer: ${peerLabel(policy.peer)}  Max retries: ${policy.max_retries}  ` +
      `Backoff: ${policy.backoff}  Base delay: ${formatDelay(policy.base_delay_ms)}`,
    );
  } catch (err) {
    const msg = (err as Error).message;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
  }
}

// ─── retry-policy show ───────────────────────────────────────────────────────

export async function retryPolicyShow(
  nameOrId: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const policy = await findPolicy(nameOrId);

  if (!policy) {
    const msg = `No retry policy found matching "${nameOrId}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(policyToJson(policy), null, 2) + "\n");
    return;
  }

  p.log.info(pc.bold(`Retry Policy: ${pc.cyan(policy.name)}\n`));
  p.log.info(`  ID:          ${policy.id}`);
  p.log.info(`  Peer:        ${peerLabel(policy.peer)}`);
  p.log.info(`  Max retries: ${policy.max_retries}`);
  p.log.info(`  Backoff:     ${backoffIcon(policy.backoff)} ${policy.backoff}`);
  p.log.info(`  Base delay:  ${formatDelay(policy.base_delay_ms)} (${policy.base_delay_ms}ms)`);
  p.log.info(`  Max delay:   ${formatDelay(policy.max_delay_ms)} (${policy.max_delay_ms}ms)`);
  p.log.info(`  Jitter:      ${policy.jitter_ms > 0 ? `±${formatDelay(policy.jitter_ms)}` : "none"}`);
  if (policy.description) {
    p.log.info(`  Description: ${policy.description}`);
  }
  p.log.info(`  Created:     ${policy.created_at}`);
  p.log.info(`  Updated:     ${policy.updated_at}`);
}

// ─── retry-policy update ─────────────────────────────────────────────────────

export async function retryPolicyUpdate(
  nameOrId: string,
  opts: {
    peer?: string;
    maxRetries?: number;
    backoff?: string;
    baseDelay?: number;
    maxDelay?: number;
    jitter?: number;
    desc?: string;
    json?: boolean;
  } = {},
): Promise<void> {
  if (opts.backoff && !isValidBackoff(opts.backoff)) {
    const msg = `Invalid backoff strategy "${opts.backoff}". Must be: exponential, linear, fixed`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  try {
    const policy = await updatePolicy(nameOrId, {
      peer: opts.peer,
      max_retries: opts.maxRetries,
      backoff: opts.backoff as BackoffStrategy | undefined,
      base_delay_ms: opts.baseDelay,
      max_delay_ms: opts.maxDelay,
      jitter_ms: opts.jitter,
      description: opts.desc,
    });

    if (!policy) {
      const msg = `No retry policy found matching "${nameOrId}".`;
      if (opts.json) {
        process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
      } else {
        p.log.error(msg);
      }
      process.exitCode = 1;
      return;
    }

    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: true, policy: policyToJson(policy) }, null, 2) + "\n");
      return;
    }

    p.log.success(`Updated retry policy ${pc.cyan(policy.name)}.`);
  } catch (err) {
    const msg = (err as Error).message;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
  }
}

// ─── retry-policy remove ─────────────────────────────────────────────────────

export async function retryPolicyRemove(
  nameOrId: string,
  opts: { force?: boolean; json?: boolean } = {},
): Promise<void> {
  if (!opts.force && !opts.json) {
    const confirmed = await p.confirm({
      message: `Remove retry policy "${nameOrId}"?`,
    });
    if (p.isCancel(confirmed) || !confirmed) {
      p.log.info("Cancelled.");
      return;
    }
  }

  const removed = await removePolicy(nameOrId);

  if (!removed) {
    const msg = `No retry policy found matching "${nameOrId}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ ok: false, error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({ ok: true, removed: policyToJson(removed) }, null, 2) + "\n",
    );
    return;
  }

  p.log.success(`Removed retry policy ${pc.cyan(removed.name)}.`);
}

// ─── retry-policy resolve ────────────────────────────────────────────────────

export async function retryPolicyResolve(
  peer: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const policy = await resolvePolicy(peer);

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({ peer, resolved_policy: policyToJson(policy) }, null, 2) + "\n",
    );
    return;
  }

  p.log.info(
    pc.bold(`Resolved policy for ${pc.bold(peer)}: ${pc.cyan(policy.name)}\n`),
  );
  p.log.info(
    `  ${policy.max_retries} retries  ${backoffIcon(policy.backoff)} ${policy.backoff}  ` +
    `base=${formatDelay(policy.base_delay_ms)}  max=${formatDelay(policy.max_delay_ms)}` +
    (policy.jitter_ms > 0 ? `  jitter=±${formatDelay(policy.jitter_ms)}` : ""),
  );
  if (policy.id === "builtin-default") {
    p.log.info(pc.dim("  (using built-in default policy)"));
  }
}

// ─── retry-policy simulate ───────────────────────────────────────────────────

export async function retryPolicySimulate(
  nameOrId: string,
  opts: { attempts?: number; json?: boolean } = {},
): Promise<void> {
  const policy = await findPolicy(nameOrId);

  if (!policy) {
    const msg = `No retry policy found matching "${nameOrId}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  const maxAttempts = opts.attempts ?? policy.max_retries;
  const timeline: Array<{ attempt: number; delay_ms: number; cumulative_ms: number }> = [];
  let cumulative = 0;

  for (let i = 1; i <= maxAttempts; i++) {
    const delay = calculateDelay(
      i,
      policy.backoff,
      policy.base_delay_ms,
      policy.max_delay_ms,
      0, // no jitter for simulation (deterministic)
    );
    cumulative += delay;
    timeline.push({ attempt: i, delay_ms: delay, cumulative_ms: cumulative });
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        policy: policyToJson(policy),
        timeline,
        total_delay_ms: cumulative,
      }, null, 2) + "\n",
    );
    return;
  }

  p.log.info(
    pc.bold(`Retry timeline for ${pc.cyan(policy.name)} (${policy.backoff} backoff):\n`),
  );

  for (const step of timeline) {
    const bar = "█".repeat(Math.min(40, Math.round(step.delay_ms / (policy.max_delay_ms / 40))));
    p.log.info(
      `  Retry ${String(step.attempt).padStart(2)}:  ${formatDelay(step.delay_ms).padStart(7)}  ` +
      `cumulative ${formatDelay(step.cumulative_ms).padStart(7)}  ${pc.cyan(bar)}`,
    );
  }

  p.log.info(
    `\n  Total wait: ${pc.bold(formatDelay(cumulative))} across ${maxAttempts} retries` +
    (maxAttempts >= policy.max_retries ? ` → ${pc.red("DLQ")}` : ""),
  );
}
