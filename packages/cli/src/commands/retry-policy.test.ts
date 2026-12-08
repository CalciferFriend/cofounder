/**
 * retry-policy.test.ts — CLI tests for `cofounder retry-policy`
 *
 * Phase 23 — Calcifer 🔥 (2026-12-08)
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock("@clack/prompts", () => ({
  log: {
    info: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
  confirm: vi.fn().mockResolvedValue(true),
  isCancel: vi.fn().mockReturnValue(false),
}));

vi.mock("picocolors", () => ({
  default: {
    bold: (s: string) => s,
    cyan: (s: string) => s,
    dim: (s: string) => s,
    red: (s: string) => s,
    yellow: (s: string) => s,
    blue: (s: string) => s,
    italic: (s: string) => s,
    green: (s: string) => s,
  },
}));

// Mock the core module to use temp dirs
let policyPath: string;

vi.mock("@cofounder/core", async () => {
  const actual = await vi.importActual<typeof import("@cofounder/core")>("@cofounder/core");
  return {
    ...actual,
    // Override load/save/add/update/remove/find/resolve to use policyPath
    loadPolicies: (path?: string) => actual.loadPolicies(path ?? policyPath),
    addPolicy: (input: any, path?: string) => actual.addPolicy(input, path ?? policyPath),
    updatePolicy: (name: string, updates: any, path?: string) =>
      actual.updatePolicy(name, updates, path ?? policyPath),
    removePolicy: (name: string, path?: string) => actual.removePolicy(name, path ?? policyPath),
    findPolicy: (name: string, path?: string) => actual.findPolicy(name, path ?? policyPath),
    resolvePolicy: (peer: string, path?: string) => actual.resolvePolicy(peer, path ?? policyPath),
  };
});

import {
  retryPolicyList,
  retryPolicyAdd,
  retryPolicyShow,
  retryPolicyUpdate,
  retryPolicyRemove,
  retryPolicyResolve,
  retryPolicySimulate,
} from "./retry-policy.ts";

// ─── Setup ───────────────────────────────────────────────────────────────────

let tmpDir: string;
let stdoutOutput: string;
const originalWrite = process.stdout.write;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "hh-rp-cli-"));
  policyPath = join(tmpDir, "retry-policies.json");
  stdoutOutput = "";
  process.stdout.write = ((chunk: string) => {
    stdoutOutput += chunk;
    return true;
  }) as typeof process.stdout.write;
  process.exitCode = undefined;
  vi.clearAllMocks();
});

afterEach(async () => {
  process.stdout.write = originalWrite;
  await rm(tmpDir, { recursive: true, force: true });
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("retryPolicyList", () => {
  it("shows empty message when no policies", async () => {
    await retryPolicyList();
    const { log } = await import("@clack/prompts");
    expect((log.info as any).mock.calls[0][0]).toContain("No custom retry policies");
  });

  it("lists policies as JSON", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "test-pol", peer: "glados", max_retries: 5 });
    await retryPolicyList({ json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].name).toBe("test-pol");
    expect(parsed[0].peer).toBe("glados");
    expect(parsed[0].max_retries).toBe(5);
  });

  it("lists policies in human format", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "my-policy" });
    await retryPolicyList();
    const { log } = await import("@clack/prompts");
    expect((log.info as any).mock.calls[0][0]).toContain("1 retry policy");
  });
});

describe("retryPolicyAdd", () => {
  it("adds with defaults", async () => {
    await retryPolicyAdd("basic");
    const { log } = await import("@clack/prompts");
    expect((log.success as any).mock.calls[0][0]).toContain("basic");
    expect(process.exitCode).toBeUndefined();
  });

  it("adds with custom values as JSON", async () => {
    await retryPolicyAdd("custom", {
      peer: "glados",
      maxRetries: 10,
      backoff: "linear",
      baseDelay: 500,
      maxDelay: 60000,
      jitter: 200,
      desc: "Fast retry",
      json: true,
    });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.ok).toBe(true);
    expect(parsed.policy.name).toBe("custom");
    expect(parsed.policy.peer).toBe("glados");
    expect(parsed.policy.max_retries).toBe(10);
    expect(parsed.policy.backoff).toBe("linear");
  });

  it("rejects invalid backoff", async () => {
    await retryPolicyAdd("bad", { backoff: "random" });
    const { log } = await import("@clack/prompts");
    expect((log.error as any)).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("rejects duplicate name", async () => {
    await retryPolicyAdd("dup", { json: true });
    stdoutOutput = "";
    await retryPolicyAdd("dup", { json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain("already exists");
  });
});

describe("retryPolicyShow", () => {
  it("shows policy details", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "showme", max_retries: 7, backoff: "linear" });
    await retryPolicyShow("showme");
    const { log } = await import("@clack/prompts");
    const calls = (log.info as any).mock.calls.flat().join("\n");
    expect(calls).toContain("showme");
    expect(calls).toContain("7");
    expect(calls).toContain("linear");
  });

  it("shows as JSON", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "json-show" });
    await retryPolicyShow("json-show", { json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.name).toBe("json-show");
  });

  it("errors on not found", async () => {
    await retryPolicyShow("nope");
    expect(process.exitCode).toBe(1);
  });
});

describe("retryPolicyUpdate", () => {
  it("updates a policy", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "updatable", max_retries: 3 });
    await retryPolicyUpdate("updatable", { maxRetries: 10, json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.ok).toBe(true);
    expect(parsed.policy.max_retries).toBe(10);
  });

  it("errors on not found", async () => {
    await retryPolicyUpdate("ghost", { maxRetries: 5 });
    expect(process.exitCode).toBe(1);
  });
});

describe("retryPolicyRemove", () => {
  it("removes a policy", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "removable" });
    await retryPolicyRemove("removable", { force: true, json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.ok).toBe(true);
    expect(parsed.removed.name).toBe("removable");
  });

  it("errors on not found", async () => {
    await retryPolicyRemove("ghost", { force: true });
    expect(process.exitCode).toBe(1);
  });
});

describe("retryPolicyResolve", () => {
  it("resolves peer-specific policy", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "glados-pol", peer: "glados", max_retries: 10 });
    await retryPolicyResolve("glados", { json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.peer).toBe("glados");
    expect(parsed.resolved_policy.name).toBe("glados-pol");
    expect(parsed.resolved_policy.max_retries).toBe(10);
  });

  it("falls back to builtin default", async () => {
    await retryPolicyResolve("unknown", { json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.resolved_policy.name).toBe("default");
    expect(parsed.resolved_policy.id).toBe("builtin-default");
  });
});

describe("retryPolicySimulate", () => {
  it("simulates exponential backoff timeline", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "sim-exp", max_retries: 5, backoff: "exponential", base_delay_ms: 1000 });
    await retryPolicySimulate("sim-exp", { json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.timeline).toHaveLength(5);
    expect(parsed.timeline[0].delay_ms).toBe(1000);
    expect(parsed.timeline[1].delay_ms).toBe(2000);
    expect(parsed.timeline[2].delay_ms).toBe(4000);
    expect(parsed.total_delay_ms).toBe(1000 + 2000 + 4000 + 8000 + 16000);
  });

  it("simulates with custom attempt count", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "sim-partial", max_retries: 10 });
    await retryPolicySimulate("sim-partial", { attempts: 3, json: true });
    const parsed = JSON.parse(stdoutOutput);
    expect(parsed.timeline).toHaveLength(3);
  });

  it("renders human-readable timeline", async () => {
    const { addPolicy } = await import("@cofounder/core");
    await addPolicy({ name: "sim-human", max_retries: 3, backoff: "linear", base_delay_ms: 2000 });
    await retryPolicySimulate("sim-human");
    const { log } = await import("@clack/prompts");
    const calls = (log.info as any).mock.calls.flat().join("\n");
    expect(calls).toContain("Retry");
    expect(calls).toContain("Total wait");
  });

  it("errors on not found", async () => {
    await retryPolicySimulate("ghost");
    expect(process.exitCode).toBe(1);
  });
});
