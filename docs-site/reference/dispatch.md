# `cofounder dispatch` — Queue Auto-Dispatcher

`cofounder dispatch` is a poll-based daemon that watches the priority queue and
auto-dispatches ready tasks. It respects the [approval gate](/reference/approve),
[task dependencies](/reference/deps), [priority order](/reference/queue),
[retry policies](/reference/retry-policy), and concurrency limits.

Tasks that exhaust their retry budget are moved to the [DLQ](/reference/dlq).

## How it works

1. Every `interval_ms` (default: 10s), the dispatcher calls `nextDispatchable()`
2. This returns the highest-priority task that is:
   - Status: `pending`
   - Approval: `approved` (or no approval required)
   - Dependencies: all met (completed)
3. The dispatcher marks the task as `running` and dispatches it
4. On success: task is marked `completed`
5. On failure: `dispatch_attempts` is incremented
   - If attempts < max retries → task returns to `pending` for retry
   - If attempts >= max retries → task is moved to DLQ

## Subcommands

### `cofounder dispatch start`

Start the dispatcher daemon. Runs until interrupted (Ctrl-C / SIGTERM).

```bash
cofounder dispatch start
cofounder dispatch start --interval 5000 --max-concurrent 3
cofounder dispatch start --peer glados --dry-run
```

**Flags:**

| Flag | Default | Description |
|------|---------|-------------|
| `--interval <ms>` | `10000` | Poll interval in milliseconds |
| `--max-concurrent <n>` | `1` | Maximum in-flight tasks |
| `--peer <name>` | — | Only dispatch tasks targeting this peer |
| `--max-retries <n>` | `3` | Max retries before DLQ (overridden by retry policy) |
| `--dry-run` | — | Log what would be dispatched without sending |

**Events emitted:**

| Event | Description |
|-------|-------------|
| `start` | Dispatcher started |
| `dispatch` | Task dispatched to peer |
| `complete` | Task completed successfully |
| `error` | Dispatch failed (will retry) |
| `dlq` | Task moved to dead letter queue |
| `skip` | Skipped (concurrency limit or already dispatching) |
| `empty` | No tasks ready for dispatch |
| `stop` | Dispatcher stopped |

### `cofounder dispatch status`

Show current queue status and next dispatchable task.

```bash
cofounder dispatch status
cofounder dispatch status --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

### `cofounder dispatch once`

Run a single dispatch cycle (useful for cron or scripting).

```bash
cofounder dispatch once
cofounder dispatch once --peer glados --dry-run
cofounder dispatch once --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Only consider tasks for this peer |
| `--dry-run` | Preview without sending |
| `--json` | Output as JSON |

## Concurrency control

The `--max-concurrent` flag limits how many tasks can be in-flight simultaneously.
When the limit is reached, the dispatcher skips poll cycles until an in-flight
task completes.

```bash
# Allow up to 3 parallel dispatches
cofounder dispatch start --max-concurrent 3
```

## Retry policy integration

The dispatcher resolves per-peer [retry policies](/reference/retry-policy) to
decide backoff delays and DLQ thresholds. If no custom policy exists, the
built-in default (3 retries, exponential backoff) is used.

```bash
# Set up a lenient retry policy for a peer
cofounder retry-policy add gpu-node --peer glados --max-retries 10 --backoff linear

# Start dispatcher — it will use the policy for glados tasks automatically
cofounder dispatch start
```

## Examples

```bash
# Basic daemon mode
cofounder dispatch start

# High-throughput mode
cofounder dispatch start --interval 2000 --max-concurrent 5

# Single dispatch for cron
cofounder dispatch once --json

# Preview mode
cofounder dispatch start --dry-run

# Targeted dispatch
cofounder dispatch start --peer glados
```
