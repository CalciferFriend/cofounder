# `cofounder deps` — Task Dependencies

`cofounder deps` manages directed acyclic graph (DAG) dependencies between tasks.
When a task has dependencies, it stays in the queue until all dependency tasks
have completed successfully. The queue dispatcher (`nextDispatchable()`) automatically
skips tasks whose dependencies are unmet.

## How Dependencies Work

1. Create tasks via `cofounder send` — they enter the queue with status `pending`
2. Add dependencies: `cofounder deps add <task-id> <dep-id-1> <dep-id-2>`
3. The task stays blocked until every dependency reaches `completed` status
4. If any dependency fails/times out/is cancelled, the task is flagged with `any_failed`
5. `cofounder queue next` skips tasks with unmet or failed dependencies

Dependencies integrate with the approval workflow (Phase 18) and priority queue
(Phase 19) — a task must be both approved **and** have all deps met to be dispatched.

## Subcommands

### `cofounder deps check <id>`

Check the dependency status for a task.

```bash
cofounder deps check abc123
cofounder deps check abc123 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

**Human output:**

```
Dependencies for abc12345:

  ✅ dep1abcd  met      Completed successfully
  ⏳ dep2efgh  unmet    Task is pending
  ❌ dep3ijkl  failed   Task failed

  Not all dependencies met  |  Some dependencies failed ❌
```

**JSON output:**

```json
{
  "all_met": false,
  "any_failed": true,
  "checks": [
    { "task_id": "dep1abcd...", "status": "met", "reason": "Completed successfully" },
    { "task_id": "dep2efgh...", "status": "unmet", "reason": "Task is pending" },
    { "task_id": "dep3ijkl...", "status": "failed", "reason": "Task failed" }
  ]
}
```

---

### `cofounder deps add <id> <dep-ids...>`

Add one or more dependencies to a pending task.

```bash
cofounder deps add abc123 dep1 dep2 dep3
cofounder deps add abc123 dep1 --skip-validation
cofounder deps add abc123 dep1 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |
| `--skip-validation` | Skip checking that dependency tasks exist (useful for pre-staging) |

**Behaviour:**

- Only works on `pending` tasks — returns error for running/completed/failed tasks
- Validates that dependency task IDs exist (unless `--skip-validation`)
- Prevents self-dependency (a task cannot depend on itself)
- Detects and warns about circular dependencies after adding
- Idempotent: re-adding an existing dep reports it as `already_present`

---

### `cofounder deps remove <id> <dep-ids...>`

Remove one or more dependencies from a pending task.

```bash
cofounder deps remove abc123 dep1 dep2
cofounder deps remove abc123 dep1 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

When the last dependency is removed, the `depends_on` field is cleared entirely.

---

### `cofounder deps list`

List all pending tasks that have dependencies, with their resolution status.

```bash
cofounder deps list
cofounder deps list --peer glados
cofounder deps list --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Filter by target peer |
| `--json` | Output as JSON array |

**Sort order:** Failed deps first, then unmet, then met. Within each group, FIFO by creation time.

---

### `cofounder deps tree <id>`

Display the full recursive dependency tree for a task using box-drawing characters.

```bash
cofounder deps tree abc123
cofounder deps tree abc123 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output full tree as JSON |

**Human output:**

```
abc12345  Ship widgets  [pending]
├── ✅ dep1abcd  Build widgets  [completed]
│   └── ✅ dep0zzzz  Gather materials  [completed]
└── ⏳ dep2efgh  Run tests  [pending]
```

**Max depth:** 10 levels (prevents infinite recursion from cycles).

---

## Dependency Statuses

| Status | Icon | Meaning |
|--------|------|---------|
| `met` | ✅ | Dependency task completed successfully |
| `unmet` | ⏳ | Dependency task is still pending or running |
| `failed` | ❌ | Dependency task failed, timed out, or was cancelled |
| `unknown` | ❓ | Dependency task ID not found |

---

## Cycle Detection

`cofounder deps add` automatically runs cycle detection after adding new dependencies.
If a cycle is detected, it warns but does **not** prevent the add — this allows manual
fixing. Use `cofounder deps remove` to break cycles.

Cycles are detected via depth-first search. The warning shows the cycle path:

```
⚠ Circular dependency detected: abc12345 → dep1abcd → abc12345
```

---

## Queue Integration

The queue dispatcher (`nextDispatchable()` from Phase 19) checks dependencies
before selecting a task for dispatch:

1. Task must be `pending` status
2. Task must be `approved` (if approval gating is enabled)
3. **All dependencies must be met** (all `completed`)
4. Highest priority task meeting all criteria is dispatched first

If a dependency has failed, the dependent task is effectively stuck. Use
`cofounder deps remove` to unblock it, or `cofounder cancel` to cancel the
blocked task.

---

## Storage

Dependencies are stored in the existing task state files (`~/.cofounder/state/tasks/<id>.json`)
as an optional `depends_on: string[]` field. No separate store is needed.

```json
{
  "id": "abc123...",
  "objective": "Deploy the app",
  "status": "pending",
  "depends_on": ["dep1...", "dep2..."],
  "priority": "high",
  "approval_status": "approved",
  ...
}
```

---

## Examples

### Chain two tasks

```bash
# Send both tasks
cofounder send "Build the Docker image" --no-state  # → task-001
cofounder send "Deploy to staging"                    # → task-002

# Make deploy wait for build
cofounder deps add task-002 task-001
```

### Inspect dependency status

```bash
cofounder deps check task-002
# ⏳ task-001  unmet  Task is pending

# After task-001 completes:
cofounder deps check task-002
# ✅ task-001  met  Completed successfully
```

### View full dependency graph

```bash
cofounder deps tree task-003
# task-003  Run integration tests  [pending]
# ├── ✅ task-001  Build Docker image  [completed]
# └── ⏳ task-002  Deploy to staging  [pending]
#     └── ✅ task-001  Build Docker image  [completed]
```
