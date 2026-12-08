# `cofounder retry-policy` — Configurable Retry Policies

`cofounder retry-policy` manages per-peer or global retry strategies used by
the [dispatcher](/reference/dispatch) to decide retry behaviour before moving
tasks to the [DLQ](/reference/dlq).

Policies define max retries, backoff strategy (exponential, linear, or fixed),
delay limits, and optional jitter. The dispatcher resolves the best-matching
policy for each peer automatically.

## Policy resolution

When the dispatcher handles a failed task, it resolves the retry policy using
this priority:

1. **Exact peer match** — a policy with `peer` matching the task's target peer
2. **Wildcard policy** — a policy with `peer: "*"`
3. **Built-in default** — 3 retries, exponential backoff, 1s base delay, 5m max

## Backoff strategies

| Strategy | Formula | Example (base=1s) |
|----------|---------|-------------------|
| `exponential` | `base × 2^(attempt-1)` | 1s, 2s, 4s, 8s, 16s… |
| `linear` | `base × attempt` | 1s, 2s, 3s, 4s, 5s… |
| `fixed` | `base` (constant) | 1s, 1s, 1s, 1s, 1s… |

All strategies are capped at `max_delay_ms`. Jitter adds a random offset
within `±jitter_ms` to prevent thundering-herd retries.

## Subcommands

### `cofounder retry-policy list`

List all custom retry policies.

```bash
cofounder retry-policy list
cofounder retry-policy list --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON array |

### `cofounder retry-policy add <name>`

Create a new retry policy.

```bash
cofounder retry-policy add aggressive --peer glados --max-retries 10 --backoff linear --base-delay 500 --max-delay 60000 --jitter 200 --desc "Fast retry for GLaDOS"
cofounder retry-policy add default-override --max-retries 5
cofounder retry-policy add conservative --backoff fixed --base-delay 30000 --json
```

**Flags:**

| Flag | Default | Description |
|------|---------|-------------|
| `--peer <name>` | `*` | Peer this policy applies to (`*` = all) |
| `--max-retries <n>` | `3` | Maximum retry attempts before DLQ |
| `--backoff <strategy>` | `exponential` | `exponential`, `linear`, or `fixed` |
| `--base-delay <ms>` | `1000` | Base delay in milliseconds |
| `--max-delay <ms>` | `300000` | Maximum delay cap in milliseconds |
| `--jitter <ms>` | `0` | Random jitter ±ms added to each delay |
| `--desc <text>` | — | Optional description |
| `--json` | — | Output as JSON |

### `cofounder retry-policy show <name>`

Inspect a specific policy by name or ID prefix.

```bash
cofounder retry-policy show aggressive
cofounder retry-policy show abc12345 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON object |

### `cofounder retry-policy update <name>`

Update fields on an existing policy.

```bash
cofounder retry-policy update aggressive --max-retries 15
cofounder retry-policy update aggressive --backoff exponential --base-delay 2000 --json
```

**Flags:** Same as `add` (except `--desc` replaces the description).

### `cofounder retry-policy remove <name>`

Delete a policy.

```bash
cofounder retry-policy remove aggressive
cofounder retry-policy remove aggressive --force --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--force` | Skip confirmation prompt |
| `--json` | Output as JSON |

### `cofounder retry-policy resolve <peer>`

Show which policy would be used for a given peer (useful for debugging).

```bash
cofounder retry-policy resolve glados
cofounder retry-policy resolve unknown-peer --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

### `cofounder retry-policy simulate <name>`

Preview the retry timeline for a policy (deterministic — no jitter applied).

```bash
cofounder retry-policy simulate aggressive
cofounder retry-policy simulate aggressive --attempts 5 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--attempts <n>` | Number of attempts to simulate (default: `max_retries`) |
| `--json` | Output as JSON with timeline array and total delay |

## Storage format

Policies are stored in `~/.cofounder/retry-policies.json`:

```json
[
  {
    "id": "uuid-...",
    "name": "aggressive",
    "peer": "glados",
    "max_retries": 10,
    "backoff": "linear",
    "base_delay_ms": 500,
    "max_delay_ms": 60000,
    "jitter_ms": 200,
    "description": "Fast retry for GLaDOS",
    "created_at": "2026-12-08T03:00:00.000Z",
    "updated_at": "2026-12-08T03:00:00.000Z"
  }
]
```

## Integration with dispatcher

The dispatcher consults retry policies automatically:

```bash
# Dispatcher uses resolved policy for each peer
cofounder dispatch start

# Check which policy a peer would use
cofounder retry-policy resolve glados

# Preview retry behaviour before configuring
cofounder retry-policy simulate my-policy --attempts 10
```

## Examples

```bash
# Set up a lenient policy for a flaky peer
cofounder retry-policy add flaky-peer --peer rpi5 --max-retries 10 --backoff exponential --base-delay 5000 --jitter 1000

# Override global defaults
cofounder retry-policy add global-override --max-retries 5 --backoff linear --base-delay 2000

# Check what policy applies to a peer
cofounder retry-policy resolve rpi5

# Simulate the retry timeline
cofounder retry-policy simulate flaky-peer

# Update an existing policy
cofounder retry-policy update flaky-peer --max-retries 15

# Clean up
cofounder retry-policy remove flaky-peer --force
```
