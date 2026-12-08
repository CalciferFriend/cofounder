/**
 * retry-policy.test.ts — Phase 23: Retry Policy tests
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  calculateDelay,
  makeRetryDecision,
  validatePolicyName,
  isValidBackoff,
  loadPolicies,
  savePolicies,
  addPolicy,
  updatePolicy,
  removePolicy,
  findPolicy,
  resolvePolicy,
  formatDelay,
  BUILTIN_DEFAULT_POLICY,
} from "./retry-policy.ts";
import type { RetryPolicy, BackoffStrategy } from "./retry-policy.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

let tmpDir: string;
let policyPath: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "hh-retry-policy-"));
  policyPath = join(tmpDir, "retry-policies.json");
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

function mkPolicy(overrides: Partial<RetryPolicy> = {}): RetryPolicy {
  return {
    id: "test-id",
    name: "test-policy",
    peer: "*",
    max_retries: 3,
    backoff: "exponential",
    base_delay_ms: 1000,
    max_delay_ms: 300000,
    jitter_ms: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

// ─── calculateDelay ──────────────────────────────────────────────────────────

describe("calculateDelay", () => {
  it("exponential backoff: 1s, 2s, 4s, 8s", () => {
    expect(calculateDelay(1, "exponential", 1000, 300000, 0)).toBe(1000);
    expect(calculateDelay(2, "exponential", 1000, 300000, 0)).toBe(2000);
    expect(calculateDelay(3, "exponential", 1000, 300000, 0)).toBe(4000);
    expect(calculateDelay(4, "exponential", 1000, 300000, 0)).toBe(8000);
  });

  it("linear backoff: 1s, 2s, 3s, 4s", () => {
    expect(calculateDelay(1, "linear", 1000, 300000, 0)).toBe(1000);
    expect(calculateDelay(2, "linear", 1000, 300000, 0)).toBe(2000);
    expect(calculateDelay(3, "linear", 1000, 300000, 0)).toBe(3000);
    expect(calculateDelay(4, "linear", 1000, 300000, 0)).toBe(4000);
  });

  it("fixed backoff: always base delay", () => {
    expect(calculateDelay(1, "fixed", 5000, 300000, 0)).toBe(5000);
    expect(calculateDelay(5, "fixed", 5000, 300000, 0)).toBe(5000);
    expect(calculateDelay(100, "fixed", 5000, 300000, 0)).toBe(5000);
  });

  it("caps at max_delay_ms", () => {
    expect(calculateDelay(20, "exponential", 1000, 60000, 0)).toBe(60000);
  });

  it("returns 0 for attempt < 1", () => {
    expect(calculateDelay(0, "exponential", 1000, 300000, 0)).toBe(0);
    expect(calculateDelay(-1, "exponential", 1000, 300000, 0)).toBe(0);
  });

  it("applies jitter within bounds", () => {
    // Run several times and verify jitter is roughly within range
    const results = new Set<number>();
    for (let i = 0; i < 50; i++) {
      const delay = calculateDelay(1, "fixed", 10000, 300000, 2000);
      results.add(delay);
      expect(delay).toBeGreaterThanOrEqual(8000);
      expect(delay).toBeLessThanOrEqual(12000);
    }
    // With 50 iterations and ±2000ms jitter on 10000ms base, we should see variance
    expect(results.size).toBeGreaterThan(1);
  });

  it("jitter does not produce negative delays", () => {
    // Base delay 100ms with 500ms jitter — raw could go negative but should be clamped
    for (let i = 0; i < 20; i++) {
      const delay = calculateDelay(1, "fixed", 100, 300000, 500);
      expect(delay).toBeGreaterThanOrEqual(0);
    }
  });
});

// ─── makeRetryDecision ───────────────────────────────────────────────────────

describe("makeRetryDecision", () => {
  it("retries when under max_retries", () => {
    const policy = mkPolicy({ max_retries: 5 });
    const decision = makeRetryDecision(policy, 2);
    expect(decision.should_retry).toBe(true);
    expect(decision.attempt).toBe(3);
    expect(decision.delay_ms).toBeGreaterThan(0);
    expect(decision.policy_name).toBe("test-policy");
  });

  it("does not retry when at max_retries", () => {
    const policy = mkPolicy({ max_retries: 3 });
    const decision = makeRetryDecision(policy, 3);
    expect(decision.should_retry).toBe(false);
    expect(decision.delay_ms).toBe(0);
    expect(decision.reason).toContain("Exceeded max retries");
  });

  it("does not retry when over max_retries", () => {
    const policy = mkPolicy({ max_retries: 2 });
    const decision = makeRetryDecision(policy, 5);
    expect(decision.should_retry).toBe(false);
  });

  it("first retry has base delay for exponential", () => {
    const policy = mkPolicy({
      backoff: "exponential",
      base_delay_ms: 2000,
      jitter_ms: 0,
    });
    const decision = makeRetryDecision(policy, 0);
    expect(decision.should_retry).toBe(true);
    expect(decision.attempt).toBe(1);
    expect(decision.delay_ms).toBe(2000);
  });

  it("second retry doubles for exponential", () => {
    const policy = mkPolicy({
      backoff: "exponential",
      base_delay_ms: 1000,
      jitter_ms: 0,
    });
    const decision = makeRetryDecision(policy, 1);
    expect(decision.delay_ms).toBe(2000);
  });
});

// ─── Validation ──────────────────────────────────────────────────────────────

describe("validatePolicyName", () => {
  it("accepts valid names", () => {
    expect(validatePolicyName("my-policy")).toBeNull();
    expect(validatePolicyName("test_123")).toBeNull();
    expect(validatePolicyName("CAPS")).toBeNull();
  });

  it("rejects empty", () => {
    expect(validatePolicyName("")).not.toBeNull();
  });

  it("rejects too long", () => {
    expect(validatePolicyName("a".repeat(65))).not.toBeNull();
  });

  it("rejects special chars", () => {
    expect(validatePolicyName("has space")).not.toBeNull();
    expect(validatePolicyName("has@char")).not.toBeNull();
  });
});

describe("isValidBackoff", () => {
  it("accepts valid strategies", () => {
    expect(isValidBackoff("exponential")).toBe(true);
    expect(isValidBackoff("linear")).toBe(true);
    expect(isValidBackoff("fixed")).toBe(true);
  });

  it("rejects invalid", () => {
    expect(isValidBackoff("random")).toBe(false);
    expect(isValidBackoff("")).toBe(false);
  });
});

// ─── Storage ─────────────────────────────────────────────────────────────────

describe("loadPolicies / savePolicies", () => {
  it("returns empty array for nonexistent file", async () => {
    const policies = await loadPolicies(policyPath);
    expect(policies).toEqual([]);
  });

  it("round-trips policies", async () => {
    const original = [mkPolicy({ name: "a" }), mkPolicy({ name: "b", id: "id-2" })];
    await savePolicies(original, policyPath);
    const loaded = await loadPolicies(policyPath);
    expect(loaded).toEqual(original);
  });
});

describe("addPolicy", () => {
  it("adds a policy with defaults", async () => {
    const policy = await addPolicy({ name: "my-retry" }, policyPath);
    expect(policy.name).toBe("my-retry");
    expect(policy.peer).toBe("*");
    expect(policy.max_retries).toBe(3);
    expect(policy.backoff).toBe("exponential");
    expect(policy.id).toBeTruthy();
  });

  it("adds with custom values", async () => {
    const policy = await addPolicy(
      {
        name: "aggressive",
        peer: "glados",
        max_retries: 10,
        backoff: "linear",
        base_delay_ms: 500,
        max_delay_ms: 60000,
        jitter_ms: 200,
        description: "Fast retry for GLaDOS",
      },
      policyPath,
    );
    expect(policy.peer).toBe("glados");
    expect(policy.max_retries).toBe(10);
    expect(policy.backoff).toBe("linear");
    expect(policy.base_delay_ms).toBe(500);
    expect(policy.jitter_ms).toBe(200);
    expect(policy.description).toBe("Fast retry for GLaDOS");
  });

  it("rejects duplicate name (case-insensitive)", async () => {
    await addPolicy({ name: "my-retry" }, policyPath);
    await expect(addPolicy({ name: "My-Retry" }, policyPath)).rejects.toThrow(
      /already exists/,
    );
  });

  it("rejects invalid name", async () => {
    await expect(addPolicy({ name: "has space" }, policyPath)).rejects.toThrow(
      /alphanumeric/,
    );
  });

  it("rejects invalid backoff", async () => {
    await expect(
      addPolicy({ name: "bad", backoff: "random" as BackoffStrategy }, policyPath),
    ).rejects.toThrow(/Invalid backoff/);
  });
});

describe("updatePolicy", () => {
  it("updates fields by name", async () => {
    await addPolicy({ name: "updatable", max_retries: 3 }, policyPath);
    const updated = await updatePolicy("updatable", { max_retries: 10 }, policyPath);
    expect(updated).not.toBeNull();
    expect(updated!.max_retries).toBe(10);
  });

  it("updates by ID prefix", async () => {
    const p = await addPolicy({ name: "by-id" }, policyPath);
    const prefix = p.id.slice(0, 8);
    const updated = await updatePolicy(prefix, { backoff: "fixed" }, policyPath);
    expect(updated).not.toBeNull();
    expect(updated!.backoff).toBe("fixed");
  });

  it("returns null for nonexistent", async () => {
    const result = await updatePolicy("nope", { max_retries: 5 }, policyPath);
    expect(result).toBeNull();
  });

  it("rejects invalid backoff on update", async () => {
    await addPolicy({ name: "valid" }, policyPath);
    await expect(
      updatePolicy("valid", { backoff: "nope" as BackoffStrategy }, policyPath),
    ).rejects.toThrow(/Invalid backoff/);
  });
});

describe("removePolicy", () => {
  it("removes by name", async () => {
    await addPolicy({ name: "removable" }, policyPath);
    const removed = await removePolicy("removable", policyPath);
    expect(removed).not.toBeNull();
    expect(removed!.name).toBe("removable");
    expect(await loadPolicies(policyPath)).toEqual([]);
  });

  it("returns null for nonexistent", async () => {
    const result = await removePolicy("nope", policyPath);
    expect(result).toBeNull();
  });
});

describe("findPolicy", () => {
  it("finds by name (case-insensitive)", async () => {
    await addPolicy({ name: "findme" }, policyPath);
    const found = await findPolicy("FINDME", policyPath);
    expect(found).not.toBeNull();
    expect(found!.name).toBe("findme");
  });

  it("finds by ID prefix", async () => {
    const p = await addPolicy({ name: "by-prefix" }, policyPath);
    const found = await findPolicy(p.id.slice(0, 8), policyPath);
    expect(found).not.toBeNull();
  });

  it("returns null for no match", async () => {
    expect(await findPolicy("ghost", policyPath)).toBeNull();
  });
});

describe("resolvePolicy", () => {
  it("returns exact peer match", async () => {
    await addPolicy({ name: "global", peer: "*" }, policyPath);
    await addPolicy({ name: "glados-specific", peer: "glados", max_retries: 10 }, policyPath);
    const result = await resolvePolicy("glados", policyPath);
    expect(result.name).toBe("glados-specific");
    expect(result.max_retries).toBe(10);
  });

  it("falls back to wildcard", async () => {
    await addPolicy({ name: "global", peer: "*", max_retries: 7 }, policyPath);
    const result = await resolvePolicy("unknown-peer", policyPath);
    expect(result.name).toBe("global");
    expect(result.max_retries).toBe(7);
  });

  it("falls back to builtin default when no policies defined", async () => {
    const result = await resolvePolicy("any-peer", policyPath);
    expect(result).toEqual(BUILTIN_DEFAULT_POLICY);
  });

  it("case-insensitive peer match", async () => {
    await addPolicy({ name: "case-test", peer: "GLaDOS" }, policyPath);
    const result = await resolvePolicy("glados", policyPath);
    expect(result.name).toBe("case-test");
  });
});

// ─── formatDelay ─────────────────────────────────────────────────────────────

describe("formatDelay", () => {
  it("formats milliseconds", () => {
    expect(formatDelay(500)).toBe("500ms");
  });

  it("formats seconds", () => {
    expect(formatDelay(2500)).toBe("2.5s");
  });

  it("formats minutes", () => {
    expect(formatDelay(90000)).toBe("1.5m");
  });
});
