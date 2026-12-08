# `cofounder dlq` — Dead Letter Queue

`cofounder dlq` manages the dead letter queue (DLQ). Tasks that exhaust their
dispatch retry budget (default: 3 attempts) are moved to the DLQ instead of
being retried forever. You can inspect failures, redrive tasks back to the
pending queue, or clear stale entries.

## How tasks enter the DLQ

When `cofounder dispatch` encounters a failed task delivery:

1. The dispatcher increments `dispatch_attempts` on the task state file
2. If `dispatch_attempts >= max_dispatch_retries` (default 3), the task is moved to DLQ
3. A `dlq` event is emitted for logging/monitoring
4. The original task status is set to `dead_letter`

You can configure the retry threshold with `cofounder dispatch start --max-retries <n>`.

## Subcommands

### `cofounder dlq list`

List all DLQ entries, sorted newest-first.

```bash
cofounder dlq list
cofounder dlq list --peer glados
cofounder dlq list --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Filter by target peer |
| `--json` | Output as JSON array |

### `cofounder dlq show <id>`

Inspect a specific DLQ entry by task ID or prefix.

```bash
cofounder dlq show abc12345
cofounder dlq show abc12345 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON object |

**Output includes:** task ID, peer, priority, attempt count, reason, last error,
timestamps, and the full original objective.

### `cofounder dlq redrive <id>`

Re-queue a DLQ entry back to the pending task queue. The task's retry count is
reset and approval status is set to `approved` (it was already approved before
it failed).

```bash
cofounder dlq redrive abc12345
cofounder dlq redrive abc12345 --priority high
cofounder dlq redrive abc12345 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--priority <level>` | Override priority for the redriven task (`high`, `normal`, `low`) |
| `--json` | Output as JSON |

### `cofounder dlq redrive-all`

Re-queue all DLQ entries back to pending.

```bash
cofounder dlq redrive-all
cofounder dlq redrive-all --peer glados
cofounder dlq redrive-all --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Only redrive entries targeting this peer |
| `--json` | Output as JSON array |

### `cofounder dlq clear [id]`

Remove DLQ entries permanently. With an `id`, removes that one entry. Without
an `id`, removes all entries (requires `--force` or interactive confirmation).

```bash
cofounder dlq clear abc12345
cofounder dlq clear --force
cofounder dlq clear --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--force` | Skip confirmation prompt (for `clear all`) |
| `--json` | Output as JSON |

### `cofounder dlq stats`

Show aggregate statistics about the DLQ.

```bash
cofounder dlq stats
cofounder dlq stats --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

**Output includes:** total entries, breakdown by peer, oldest and newest entry timestamps.

## Storage format

DLQ entries are stored as JSON files in `~/.cofounder/state/dlq/<task_id>.json`.

```json
{
  "task_id": "abc12345-...",
  "objective": "Run inference on model X",
  "peer": "glados",
  "reason": "Exceeded max dispatch retries (3)",
  "attempts": 3,
  "last_error": "connection refused",
  "moved_at": "2026-12-08T01:00:00.000Z",
  "original_priority": "normal",
  "original_created_at": "2026-12-07T23:00:00.000Z",
  "original_task": { "...full original task state..." }
}
```

The `original_task` field preserves the complete task state at the time of DLQ
entry, enabling faithful restoration on redrive.

## Redrive flow

When you redrive a task:

1. The original task state is restored from the DLQ entry
2. `status` is set to `pending`, `dispatch_attempts` reset to 0
3. `approval_status` is set to `approved` (pre-approved from initial approval)
4. `redriven_at` timestamp and `redriven_from_dlq: true` flag are added
5. DLQ markers (`dlq_reason`, `dlq_moved_at`) are removed from task state
6. The DLQ entry file is deleted
7. The task re-enters the priority queue for the next dispatch cycle

## Integration with dispatcher

The `cofounder dispatch` daemon automatically moves tasks to the DLQ:

```bash
# Default: 3 retries before DLQ
cofounder dispatch start

# Custom retry threshold
cofounder dispatch start --max-retries 5

# Check DLQ after running dispatcher
cofounder dlq list
cofounder dlq stats
```

## Examples

```bash
# View failed tasks
cofounder dlq list

# Inspect why a task failed
cofounder dlq show abc123

# Retry a failed task with higher priority
cofounder dlq redrive abc123 --priority high

# Retry all failed tasks for a specific peer
cofounder dlq redrive-all --peer glados

# Clean up old DLQ entries
cofounder dlq clear --force
```
