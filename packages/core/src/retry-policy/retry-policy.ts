/**
 * retry-policy/retry-policy.ts — Phase 23: Configurable Retry Policies
 *
 * Provides per-peer or global retry strategies with exponential backoff,
 * optional jitter, and customizable limits. The dispatcher (Phase 21)
 * consults these policies to decide whether to retry a failed task or
 * move it to the DLQ.
 *
 * Storage: ~/.cofounder/retry-policies.json
 *
 * Phase 23 — Calcifer (2026-12-08)
 */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

// ─── Types ───────────────────────────────────────────────────────────────────

export type BackoffStrategy = "exponential" | "linear" | "fixed";

export interface RetryPolicy {
  /** Unique policy ID */
  id: string;
  /** Human-readable name (unique, case-insensitive) */
  name: string;
  /** Peer name this policy applies to, or "*" for global default */
  peer: string;
  /** Maximum retry attempts before moving to DLQ */
  max_retries: number;
  /** Backoff strategy: exponential (2^n), linear (n*base), or fixed */
  backoff: BackoffStrategy;
  /** Base delay in milliseconds (default: 1000) */
  base_delay_ms: number;
  /** Maximum delay cap in milliseconds (default: 300000 = 5 min) */
  max_delay_ms: number;
  /** Add random jitter ±jitter_ms to delay (default: 0) */
  jitter_ms: number;
  /** Optional description */
  description?: string;
  /** ISO timestamp when created */
  created_at: string;
  /** ISO timestamp of last update */
  updated_at: string;
}

export interface RetryDecision {
  /** Whether to retry the task */
  should_retry: boolean;
  /** Current attempt number (1-based) */
  attempt: number;
  /** Delay before next retry in ms (0 if should_retry is false) */
  delay_ms: number;
  /** Why this decision was made */
  reason: string;
  /** Policy name used for the decision */
  policy_name: string;
}

export interface AddPolicyInput {
  name: string;
  peer?: string;
  max_retries?: number;
  backoff?: BackoffStrategy;
  base_delay_ms?: number;
  max_delay_ms?: number;
  jitter_ms?: number;
  description?: string;
}

// ─── Defaults ────────────────────────────────────────────────────────────────

const DEFAULT_POLICIES_PATH = join(homedir(), ".cofounder", "retry-policies.json");

const DEFAULT_POLICY: Omit<RetryPolicy, "id" | "name" | "peer" | "created_at" | "updated_at"> = {
  max_retries: 3,
  backoff: "exponential",
  base_delay_ms: 1000,
  max_delay_ms: 300_000,
  jitter_ms: 0,
};

/** Built-in fallback policy used when no custom policy matches. */
export const BUILTIN_DEFAULT_POLICY: RetryPolicy = {
  id: "builtin-default",
  name: "default",
  peer: "*",
  ...DEFAULT_POLICY,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

// ─── Backoff calculation ─────────────────────────────────────────────────────

/**
 * Calculate the raw delay for a given attempt and strategy.
 * `attempt` is 1-based (first retry = attempt 1).
 */
export function calculateDelay(
  attempt: number,
  backoff: BackoffStrategy,
  baseDelayMs: number,
  maxDelayMs: number,
  jitterMs: number,
): number {
  if (attempt < 1) return 0;

  let raw: number;
  switch (backoff) {
    case "exponential":
      raw = baseDelayMs * Math.pow(2, attempt - 1);
      break;
    case "linear":
      raw = baseDelayMs * attempt;
      break;
    case "fixed":
      raw = baseDelayMs;
      break;
    default:
      raw = baseDelayMs;
  }

  // Cap at max
  raw = Math.min(raw, maxDelayMs);

  // Apply jitter: random value in [-jitterMs, +jitterMs]
  if (jitterMs > 0) {
    const jitter = (Math.random() * 2 - 1) * jitterMs;
    raw = Math.max(0, raw + jitter);
  }

  return Math.round(raw);
}

/**
 * Decide whether to retry a task based on the policy and current attempt count.
 */
export function makeRetryDecision(
  policy: RetryPolicy,
  currentAttempts: number,
): RetryDecision {
  const nextAttempt = currentAttempts + 1;

  if (currentAttempts >= policy.max_retries) {
    return {
      should_retry: false,
      attempt: currentAttempts,
      delay_ms: 0,
      reason: `Exceeded max retries (${policy.max_retries})`,
      policy_name: policy.name,
    };
  }

  const delay = calculateDelay(
    nextAttempt,
    policy.backoff,
    policy.base_delay_ms,
    policy.max_delay_ms,
    policy.jitter_ms,
  );

  return {
    should_retry: true,
    attempt: nextAttempt,
    delay_ms: delay,
    reason: `Retry ${nextAttempt}/${policy.max_retries} (${policy.backoff} backoff, ${delay}ms delay)`,
    policy_name: policy.name,
  };
}

// ─── Validation ──────────────────────────────────────────────────────────────

const VALID_NAME_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_BACKOFF: BackoffStrategy[] = ["exponential", "linear", "fixed"];

export function isValidBackoff(s: string): s is BackoffStrategy {
  return VALID_BACKOFF.includes(s as BackoffStrategy);
}

export function validatePolicyName(name: string): string | null {
  if (!name || name.length === 0) return "Policy name cannot be empty";
  if (name.length > 64) return "Policy name too long (max 64 chars)";
  if (!VALID_NAME_RE.test(name)) return "Policy name must be alphanumeric with hyphens/underscores";
  return null;
}

// ─── Storage ─────────────────────────────────────────────────────────────────

export async function loadPolicies(
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy[]> {
  if (!existsSync(path)) return [];
  try {
    const raw = await readFile(path, "utf-8");
    return JSON.parse(raw) as RetryPolicy[];
  } catch {
    return [];
  }
}

export async function savePolicies(
  policies: RetryPolicy[],
  path = DEFAULT_POLICIES_PATH,
): Promise<void> {
  const dir = join(path, "..");
  await mkdir(dir, { recursive: true });
  await writeFile(path, JSON.stringify(policies, null, 2), { mode: 0o600 });
}

export async function addPolicy(
  input: AddPolicyInput,
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy> {
  const nameErr = validatePolicyName(input.name);
  if (nameErr) throw new Error(nameErr);

  if (input.backoff && !isValidBackoff(input.backoff)) {
    throw new Error(`Invalid backoff strategy: ${input.backoff}. Must be one of: ${VALID_BACKOFF.join(", ")}`);
  }

  const policies = await loadPolicies(path);

  // Check for duplicate name (case-insensitive)
  const existing = policies.find(
    (p) => p.name.toLowerCase() === input.name.toLowerCase(),
  );
  if (existing) {
    throw new Error(`Policy "${input.name}" already exists (id: ${existing.id})`);
  }

  const now = new Date().toISOString();
  const policy: RetryPolicy = {
    id: randomUUID(),
    name: input.name,
    peer: input.peer ?? "*",
    max_retries: input.max_retries ?? DEFAULT_POLICY.max_retries,
    backoff: input.backoff ?? DEFAULT_POLICY.backoff,
    base_delay_ms: input.base_delay_ms ?? DEFAULT_POLICY.base_delay_ms,
    max_delay_ms: input.max_delay_ms ?? DEFAULT_POLICY.max_delay_ms,
    jitter_ms: input.jitter_ms ?? DEFAULT_POLICY.jitter_ms,
    description: input.description,
    created_at: now,
    updated_at: now,
  };

  policies.push(policy);
  await savePolicies(policies, path);
  return policy;
}

export async function updatePolicy(
  nameOrId: string,
  updates: Partial<Omit<AddPolicyInput, "name">>,
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy | null> {
  const policies = await loadPolicies(path);
  const idx = policies.findIndex(
    (p) =>
      p.name.toLowerCase() === nameOrId.toLowerCase() ||
      p.id === nameOrId ||
      p.id.startsWith(nameOrId),
  );
  if (idx === -1) return null;

  const policy = policies[idx];

  if (updates.backoff && !isValidBackoff(updates.backoff)) {
    throw new Error(`Invalid backoff strategy: ${updates.backoff}`);
  }

  if (updates.peer !== undefined) policy.peer = updates.peer;
  if (updates.max_retries !== undefined) policy.max_retries = updates.max_retries;
  if (updates.backoff !== undefined) policy.backoff = updates.backoff;
  if (updates.base_delay_ms !== undefined) policy.base_delay_ms = updates.base_delay_ms;
  if (updates.max_delay_ms !== undefined) policy.max_delay_ms = updates.max_delay_ms;
  if (updates.jitter_ms !== undefined) policy.jitter_ms = updates.jitter_ms;
  if (updates.description !== undefined) policy.description = updates.description;
  policy.updated_at = new Date().toISOString();

  policies[idx] = policy;
  await savePolicies(policies, path);
  return policy;
}

export async function removePolicy(
  nameOrId: string,
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy | null> {
  const policies = await loadPolicies(path);
  const idx = policies.findIndex(
    (p) =>
      p.name.toLowerCase() === nameOrId.toLowerCase() ||
      p.id === nameOrId ||
      p.id.startsWith(nameOrId),
  );
  if (idx === -1) return null;

  const [removed] = policies.splice(idx, 1);
  await savePolicies(policies, path);
  return removed;
}

export async function findPolicy(
  nameOrId: string,
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy | null> {
  const policies = await loadPolicies(path);
  return (
    policies.find(
      (p) =>
        p.name.toLowerCase() === nameOrId.toLowerCase() ||
        p.id === nameOrId ||
        p.id.startsWith(nameOrId),
    ) ?? null
  );
}

/**
 * Resolve the retry policy for a given peer.
 *
 * Priority:
 * 1. Exact peer match (policy.peer === peerName)
 * 2. Wildcard policy (policy.peer === "*")
 * 3. Built-in default
 */
export async function resolvePolicy(
  peerName: string,
  path = DEFAULT_POLICIES_PATH,
): Promise<RetryPolicy> {
  const policies = await loadPolicies(path);

  // 1. Exact peer match
  const peerMatch = policies.find(
    (p) => p.peer.toLowerCase() === peerName.toLowerCase(),
  );
  if (peerMatch) return peerMatch;

  // 2. Wildcard
  const wildcard = policies.find((p) => p.peer === "*");
  if (wildcard) return wildcard;

  // 3. Built-in default
  return BUILTIN_DEFAULT_POLICY;
}

/**
 * Format a delay in ms to a human-readable string.
 */
export function formatDelay(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}
