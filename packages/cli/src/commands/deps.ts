/**
 * commands/deps.ts — `cofounder deps` task dependency management
 *
 * View, add, remove, and inspect task dependencies.
 *
 * Usage:
 *   cofounder deps check <id> [--json]
 *   cofounder deps add <id> <dep-ids...> [--json] [--skip-validation]
 *   cofounder deps remove <id> <dep-ids...> [--json]
 *   cofounder deps list [--peer <name>] [--json]
 *   cofounder deps tree <id> [--json]
 *
 * Phase 20 — Calcifer 🔥 (2026-12-07)
 */

import * as p from "@clack/prompts";
import pc from "picocolors";
import {
  checkDependencies,
  addDependencies,
  removeDependencies,
  listTasksWithDeps,
  buildDependencyTree,
  detectCycle,
} from "@cofounder/core";
import type { DependencyTreeNode } from "@cofounder/core";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function depStatusIcon(status: string): string {
  switch (status) {
    case "met":     return "✅";
    case "unmet":   return "⏳";
    case "failed":  return "❌";
    default:        return "❓";
  }
}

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

// ─── deps check ───────────────────────────────────────────────────────────────

export async function depsCheck(
  idPrefix: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const result = await checkDependencies(idPrefix);

  if (!result) {
    const msg = `No task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }

  if (result.checks.length === 0) {
    p.log.info(`Task ${pc.cyan(idPrefix)} has no dependencies.`);
    return;
  }

  p.log.info(pc.bold(`Dependencies for ${pc.cyan(idPrefix)}:\n`));

  for (const check of result.checks) {
    const icon = depStatusIcon(check.status);
    const shortId = pc.cyan(check.task_id.slice(0, 8));
    const reason = pc.dim(check.reason);
    p.log.info(`  ${icon} ${shortId}  ${check.status.padEnd(7)}  ${reason}`);
  }

  console.log();
  const summaryParts: string[] = [];
  if (result.all_met) {
    summaryParts.push(pc.green("All dependencies met ✅"));
  } else {
    summaryParts.push(pc.yellow("Not all dependencies met"));
  }
  if (result.any_failed) {
    summaryParts.push(pc.red("Some dependencies failed ❌"));
  }
  p.log.info(`  ${summaryParts.join("  |  ")}`);
}

// ─── deps add ─────────────────────────────────────────────────────────────────

export async function depsAdd(
  idPrefix: string,
  depIds: string[],
  opts: { json?: boolean; skipValidation?: boolean } = {},
): Promise<void> {
  if (depIds.length === 0) {
    const msg = "No dependency IDs provided.";
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  let result;
  try {
    result = await addDependencies(idPrefix, depIds, {
      skipValidation: opts.skipValidation,
    });
  } catch (err: any) {
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: err.message }) + "\n");
    } else {
      p.log.error(pc.red(err.message));
    }
    process.exitCode = 1;
    return;
  }

  if (!result) {
    const msg = `No pending task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  // Check for cycles after adding
  const cycle = await detectCycle(result.task.id);
  if (cycle) {
    const cyclePath = cycle.map((id) => id.slice(0, 8)).join(" → ");
    if (opts.json) {
      process.stdout.write(
        JSON.stringify({
          task_id: result.task.id,
          added: result.added,
          already_present: result.already_present,
          warning: `Circular dependency detected: ${cyclePath}`,
        }, null, 2) + "\n",
      );
    } else {
      p.log.warn(
        pc.yellow(`⚠ Circular dependency detected: ${pc.bold(cyclePath)}`),
      );
    }
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        task_id: result.task.id,
        added: result.added,
        already_present: result.already_present,
      }, null, 2) + "\n",
    );
    return;
  }

  const shortId = pc.cyan(result.task.id.slice(0, 8));

  if (result.added.length > 0) {
    p.log.success(
      `Added ${result.added.length} dep${result.added.length === 1 ? "" : "s"} to ${shortId}: ` +
      result.added.map((id) => pc.bold(pc.green(id.slice(0, 8)))).join(", "),
    );
  }

  if (result.already_present.length > 0) {
    p.log.info(
      `Already present on ${shortId}: ` +
      result.already_present.map((id) => pc.dim(id.slice(0, 8))).join(", "),
    );
  }
}

// ─── deps remove ──────────────────────────────────────────────────────────────

export async function depsRemove(
  idPrefix: string,
  depIds: string[],
  opts: { json?: boolean } = {},
): Promise<void> {
  if (depIds.length === 0) {
    const msg = "No dependency IDs provided.";
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  const result = await removeDependencies(idPrefix, depIds);

  if (!result) {
    const msg = `No pending task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify({
        task_id: result.task.id,
        removed: result.removed,
        not_found: result.not_found,
      }, null, 2) + "\n",
    );
    return;
  }

  const shortId = pc.cyan(result.task.id.slice(0, 8));

  if (result.removed.length > 0) {
    p.log.success(
      `Removed ${result.removed.length} dep${result.removed.length === 1 ? "" : "s"} from ${shortId}: ` +
      result.removed.map((id) => pc.bold(id.slice(0, 8))).join(", "),
    );
  }

  if (result.not_found.length > 0) {
    p.log.info(
      `Not found on ${shortId}: ` +
      result.not_found.map((id) => pc.dim(id.slice(0, 8))).join(", "),
    );
  }
}

// ─── deps list ────────────────────────────────────────────────────────────────

export async function depsList(
  opts: { peer?: string; json?: boolean } = {},
): Promise<void> {
  const entries = await listTasksWithDeps({ peer: opts.peer });

  if (entries.length === 0) {
    if (opts.json) {
      process.stdout.write("[]\n");
    } else {
      p.log.info("No pending tasks with dependencies.");
    }
    return;
  }

  if (opts.json) {
    process.stdout.write(
      JSON.stringify(
        entries.map((e) => ({
          task_id: e.task.id,
          objective: e.task.objective,
          depends_on: e.task.depends_on ?? [],
          dep_check: e.dep_check,
        })),
        null,
        2,
      ) + "\n",
    );
    return;
  }

  p.log.info(
    pc.bold(`${entries.length} pending task${entries.length === 1 ? "" : "s"} with dependencies:\n`),
  );

  for (const entry of entries) {
    const shortId = pc.cyan(entry.task.id.slice(0, 8));
    const objective = truncate(entry.task.objective, 60);
    const depCount = (entry.task.depends_on ?? []).length;
    const age = formatAge(entry.task.created_at);

    let statusIcon: string;
    if (entry.dep_check.any_failed) {
      statusIcon = "❌";
    } else if (entry.dep_check.all_met) {
      statusIcon = "✅";
    } else {
      statusIcon = "⏳";
    }

    p.log.info(
      `  ${statusIcon} ${shortId}  ${pc.dim(`${depCount} dep${depCount === 1 ? "" : "s"}`)}  ${pc.dim(age)}\n` +
      `     ${pc.italic(objective)}`,
    );
  }

  p.log.info(
    pc.dim(`\nInspect: cofounder deps check <id>  |  Tree: cofounder deps tree <id>`),
  );
}

// ─── deps tree ────────────────────────────────────────────────────────────────

/**
 * Recursively render a dependency tree with box-drawing characters.
 */
function renderTreeNode(
  node: DependencyTreeNode,
  prefix: string,
  isLast: boolean,
): string {
  const connector = isLast ? "└── " : "├── ";
  const icon = depStatusIcon(node.dep_status);
  const shortId = pc.cyan(node.task_id.slice(0, 8));
  const objective = truncate(node.objective, 50);
  const status = pc.dim(`[${node.status}]`);

  let output = `${prefix}${connector}${icon} ${shortId}  ${objective}  ${status}\n`;

  const childPrefix = prefix + (isLast ? "    " : "│   ");
  for (let i = 0; i < node.depends_on.length; i++) {
    const child = node.depends_on[i];
    const childIsLast = i === node.depends_on.length - 1;
    output += renderTreeNode(child, childPrefix, childIsLast);
  }

  return output;
}

export async function depsTree(
  idPrefix: string,
  opts: { json?: boolean } = {},
): Promise<void> {
  const tree = await buildDependencyTree(idPrefix);

  if (!tree) {
    const msg = `No task found matching "${idPrefix}".`;
    if (opts.json) {
      process.stdout.write(JSON.stringify({ error: msg }) + "\n");
    } else {
      p.log.error(msg);
    }
    process.exitCode = 1;
    return;
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(tree, null, 2) + "\n");
    return;
  }

  if (tree.depends_on.length === 0) {
    p.log.info(`Task ${pc.cyan(idPrefix)} has no dependencies.`);
    return;
  }

  const rootId = pc.cyan(tree.task_id.slice(0, 8));
  const rootObjective = truncate(tree.objective, 50);
  const rootStatus = pc.dim(`[${tree.status}]`);

  let output = `${rootId}  ${rootObjective}  ${rootStatus}\n`;

  for (let i = 0; i < tree.depends_on.length; i++) {
    const node = tree.depends_on[i];
    const isLast = i === tree.depends_on.length - 1;
    output += renderTreeNode(node, "", isLast);
  }

  p.log.info(output);
}
