/**
 * approval/approval.test.ts — unit tests for task approval workflow
 *
 * Phase 18a — Calcifer (2026-12-05)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  matchPattern,
  requiresApproval,
  approveTask,
  rejectTask,
  listPendingApprovals,
  findTaskByPrefix,
} from "./approval.ts";
import type { ApprovalConfig, ApprovalTaskState } from "./approval.ts";

// ─── Helpers ──────────────────────────────────────────────────────────────────

let tmpDir: string;

function makePendingTask(overrides: Partial<ApprovalTaskState> = {}): ApprovalTaskState {
  return {
    id: "abc12345-0000-0000-0000-000000000001",
    objective: "Deploy the app",
    status: "pending",
    from: "calcifer",
    to: "glados",
    created_at: "2026-12-05T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
    approval_status: "pending",
    approval_requested_at: "2026-12-05T10:00:00Z",
    ...overrides,
  };
}

async function writeTask(task: ApprovalTaskState, dir?: string): Promise<void> {
  await writeFile(
    join(dir ?? tmpDir, `${task.id}.json`),
    JSON.stringify(task, null, 2),
  );
}

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "approval-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

// ─── matchPattern ─────────────────────────────────────────────────────────────

describe("matchPattern", () => {
  it("matches exact strings case-insensitively", () => {
    expect(matchPattern("deploy the app", "Deploy The App")).toBe(true);
  });

  it("rejects non-matching exact strings", () => {
    expect(matchPattern("deploy the app", "review the PR")).toBe(false);
  });

  it("supports * wildcard matching any sequence", () => {
    expect(matchPattern("summarise this document", "summarise *")).toBe(true);
  });

  it("supports * wildcard at the beginning", () => {
    expect(matchPattern("review parser.ts", "* parser.ts")).toBe(true);
  });

  it("supports * wildcard in the middle", () => {
    expect(matchPattern("review parser.ts file", "review * file")).toBe(true);
  });

  it("supports ? wildcard matching exactly one character", () => {
    expect(matchPattern("test-a", "test-?")).toBe(true);
    expect(matchPattern("test-ab", "test-?")).toBe(false);
  });

  it("supports mixed * and ? wildcards", () => {
    expect(matchPattern("deploy v2 to prod", "deploy v? to *")).toBe(true);
  });

  it("matches case-insensitively with wildcards", () => {
    expect(matchPattern("SEARCH for auth endpoints", "search *")).toBe(true);
  });

  it("escapes regex special characters in pattern", () => {
    expect(matchPattern("review file.ts", "review file.ts")).toBe(true);
    expect(matchPattern("review filexts", "review file.ts")).toBe(false);
  });

  it("requires full string match (anchored)", () => {
    expect(matchPattern("prefix deploy the app suffix", "deploy the app")).toBe(false);
  });

  it("handles empty strings", () => {
    expect(matchPattern("", "")).toBe(true);
    expect(matchPattern("something", "")).toBe(false);
    expect(matchPattern("", "something")).toBe(false);
  });
});

// ─── requiresApproval ─────────────────────────────────────────────────────────

describe("requiresApproval", () => {
  it("returns no approval needed when require_approval is false", () => {
    const config: ApprovalConfig = { require_approval: false };
    const result = requiresApproval("deploy anything", config);
    expect(result.requires_approval).toBe(false);
    expect(result.auto_approved).toBe(false);
  });

  it("returns no approval needed when require_approval is undefined", () => {
    const config: ApprovalConfig = {};
    const result = requiresApproval("deploy anything", config);
    expect(result.requires_approval).toBe(false);
    expect(result.auto_approved).toBe(false);
  });

  it("requires approval when enabled and no patterns match", () => {
    const config: ApprovalConfig = {
      require_approval: true,
      auto_approve_patterns: ["review *"],
    };
    const result = requiresApproval("deploy to production", config);
    expect(result.requires_approval).toBe(true);
    expect(result.auto_approved).toBe(false);
    expect(result.matched_pattern).toBeUndefined();
  });

  it("auto-approves when a pattern matches", () => {
    const config: ApprovalConfig = {
      require_approval: true,
      auto_approve_patterns: ["summarise *", "search *"],
    };
    const result = requiresApproval("search for auth endpoints", config);
    expect(result.requires_approval).toBe(false);
    expect(result.auto_approved).toBe(true);
    expect(result.matched_pattern).toBe("search *");
  });

  it("matches the first matching pattern", () => {
    const config: ApprovalConfig = {
      require_approval: true,
      auto_approve_patterns: ["* report", "generate *"],
    };
    const result = requiresApproval("generate report", config);
    expect(result.requires_approval).toBe(false);
    expect(result.auto_approved).toBe(true);
    expect(result.matched_pattern).toBe("* report");
  });

  it("requires approval when patterns list is empty", () => {
    const config: ApprovalConfig = {
      require_approval: true,
      auto_approve_patterns: [],
    };
    const result = requiresApproval("deploy", config);
    expect(result.requires_approval).toBe(true);
    expect(result.auto_approved).toBe(false);
  });

  it("requires approval when auto_approve_patterns is undefined", () => {
    const config: ApprovalConfig = { require_approval: true };
    const result = requiresApproval("deploy", config);
    expect(result.requires_approval).toBe(true);
    expect(result.auto_approved).toBe(false);
  });
});

// ─── approveTask ──────────────────────────────────────────────────────────────

describe("approveTask", () => {
  it("approves a pending task", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await approveTask(task.id, { stateDir: tmpDir });
    expect(result).not.toBeNull();
    expect(result!.approval_status).toBe("approved");
    expect(result!.approved_by).toBe("manual");
  });

  it("sets approved_by to the specified value", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await approveTask(task.id, {
      stateDir: tmpDir,
      approved_by: "allowlist",
    });
    expect(result!.approved_by).toBe("allowlist");
  });

  it("returns null for non-existent task", async () => {
    const result = await approveTask("nonexistent-id", { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("returns null for already-approved task", async () => {
    const task = makePendingTask({ approval_status: "approved" });
    await writeTask(task);
    const result = await approveTask(task.id, { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("returns null for rejected task", async () => {
    const task = makePendingTask({ approval_status: "rejected" });
    await writeTask(task);
    const result = await approveTask(task.id, { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("updates the updated_at timestamp", async () => {
    const task = makePendingTask({ updated_at: "2020-01-01T00:00:00Z" });
    await writeTask(task);
    const result = await approveTask(task.id, { stateDir: tmpDir });
    expect(result!.updated_at).not.toBe("2020-01-01T00:00:00Z");
  });

  it("preserves existing task fields", async () => {
    const task = makePendingTask({ objective: "Important deploy" });
    await writeTask(task);
    const result = await approveTask(task.id, { stateDir: tmpDir });
    expect(result!.objective).toBe("Important deploy");
    expect(result!.from).toBe("calcifer");
    expect(result!.to).toBe("glados");
  });
});

// ─── rejectTask ───────────────────────────────────────────────────────────────

describe("rejectTask", () => {
  it("rejects a pending task", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await rejectTask(task.id, { stateDir: tmpDir });
    expect(result).not.toBeNull();
    expect(result!.approval_status).toBe("rejected");
    expect(result!.status).toBe("cancelled");
  });

  it("stores the rejection reason", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await rejectTask(task.id, {
      stateDir: tmpDir,
      reason: "Too risky",
    });
    expect(result!.rejection_reason).toBe("Too risky");
  });

  it("returns null for non-existent task", async () => {
    const result = await rejectTask("nonexistent-id", { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("returns null for already-approved task", async () => {
    const task = makePendingTask({ approval_status: "approved" });
    await writeTask(task);
    const result = await rejectTask(task.id, { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("returns null for already-rejected task", async () => {
    const task = makePendingTask({ approval_status: "rejected" });
    await writeTask(task);
    const result = await rejectTask(task.id, { stateDir: tmpDir });
    expect(result).toBeNull();
  });

  it("sets status to cancelled", async () => {
    const task = makePendingTask({ status: "queued" });
    await writeTask(task);
    const result = await rejectTask(task.id, { stateDir: tmpDir });
    expect(result!.status).toBe("cancelled");
  });
});

// ─── listPendingApprovals ─────────────────────────────────────────────────────

describe("listPendingApprovals", () => {
  it("returns empty array for empty directory", async () => {
    const result = await listPendingApprovals(tmpDir);
    expect(result).toEqual([]);
  });

  it("returns empty array for non-existent directory", async () => {
    const result = await listPendingApprovals(join(tmpDir, "nonexistent"));
    expect(result).toEqual([]);
  });

  it("returns only pending tasks", async () => {
    const pending = makePendingTask({ id: "task-pending-001" });
    const approved = makePendingTask({ id: "task-approved-001", approval_status: "approved" });
    const noStatus = makePendingTask({ id: "task-nostatus-001", approval_status: undefined });
    await writeTask(pending);
    await writeTask(approved);
    await writeTask(noStatus);
    const result = await listPendingApprovals(tmpDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("task-pending-001");
  });

  it("sorts newest first by created_at", async () => {
    const older = makePendingTask({
      id: "task-older-001",
      created_at: "2026-12-01T10:00:00Z",
    });
    const newer = makePendingTask({
      id: "task-newer-001",
      created_at: "2026-12-05T10:00:00Z",
    });
    await writeTask(older);
    await writeTask(newer);
    const result = await listPendingApprovals(tmpDir);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe("task-newer-001");
    expect(result[1].id).toBe("task-older-001");
  });

  it("ignores non-JSON files", async () => {
    const task = makePendingTask();
    await writeTask(task);
    await writeFile(join(tmpDir, "notes.txt"), "not a task");
    const result = await listPendingApprovals(tmpDir);
    expect(result).toHaveLength(1);
  });

  it("skips malformed JSON files gracefully", async () => {
    const task = makePendingTask();
    await writeTask(task);
    await writeFile(join(tmpDir, "broken.json"), "{bad json!!!");
    const result = await listPendingApprovals(tmpDir);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe(task.id);
  });
});

// ─── findTaskByPrefix ─────────────────────────────────────────────────────────

describe("findTaskByPrefix", () => {
  it("finds a task by exact ID", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await findTaskByPrefix(task.id, tmpDir);
    expect(result).not.toBeNull();
    expect(result!.id).toBe(task.id);
  });

  it("finds a task by prefix", async () => {
    const task = makePendingTask({ id: "abc12345-unique-task-id" });
    await writeTask(task);
    const result = await findTaskByPrefix("abc12345", tmpDir);
    expect(result).not.toBeNull();
    expect(result!.id).toBe("abc12345-unique-task-id");
  });

  it("returns null for non-existent directory", async () => {
    const result = await findTaskByPrefix("abc", join(tmpDir, "nonexistent"));
    expect(result).toBeNull();
  });

  it("returns null when no match found", async () => {
    const task = makePendingTask();
    await writeTask(task);
    const result = await findTaskByPrefix("zzz", tmpDir);
    expect(result).toBeNull();
  });

  it("returns null for ambiguous prefix", async () => {
    const task1 = makePendingTask({ id: "abc-first-task" });
    const task2 = makePendingTask({ id: "abc-second-task" });
    await writeTask(task1);
    await writeTask(task2);
    const result = await findTaskByPrefix("abc", tmpDir);
    expect(result).toBeNull();
  });

  it("returns task when prefix uniquely matches one file", async () => {
    const task1 = makePendingTask({ id: "abc-first-task" });
    const task2 = makePendingTask({ id: "def-second-task" });
    await writeTask(task1);
    await writeTask(task2);
    const result = await findTaskByPrefix("def", tmpDir);
    expect(result).not.toBeNull();
    expect(result!.id).toBe("def-second-task");
  });
});
