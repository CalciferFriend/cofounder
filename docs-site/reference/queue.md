# `cofounder queue` — Task Queue & Priority Dispatch

`cofounder queue` inspects and manages the task priority queue. Tasks in the queue
are sorted by priority (high > normal > low), then FIFO. The queue dispatcher
respects both approval gates (Phase 18) and dependency checks (Phase 20).

## Subcommands

### `cofounder queue list`

Show all pending tasks sorted by priority order.

```bash
cofounder queue list
cofounder queue list --peer glados
cofounder queue list --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Filter by target peer |
| `--json` | Output as JSON array |

**Human output:**

```
3 pending tasks:

  ▲ abc12345  high    ✓approved  2m ago
     Deploy to production

  ● def67890  normal  ✓approved  5m ago
     Run nightly sync

  ▽ ghi11111  low     ⏳pending  10m ago
     Clean up temp files
```

**Priority icons:** ▲ high, ● normal, ▽ low

---

### `cofounder queue stats`

Show queue statistics: total count, breakdown by priority, by peer, approval counts.

```bash
cofounder queue stats
cofounder queue stats --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON |

---

### `cofounder queue set <id> <priority>`

Set the priority of a pending task.

```bash
cofounder queue set abc123 high
cofounder queue set abc123 low --json
```

**Valid priorities:** `high`, `normal`, `low`

---

### `cofounder queue promote <id>`

Promote a task one priority level (low → normal, normal → high).

```bash
cofounder queue promote abc123
```

---

### `cofounder queue demote <id>`

Demote a task one priority level (high → normal, normal → low).

```bash
cofounder queue demote abc123
```

---

### `cofounder queue next`

Show the next task that would be dispatched — the highest-priority task that is
approved and has all dependencies met.

```bash
cofounder queue next
cofounder queue next --peer glados
cofounder queue next --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--peer <name>` | Filter by target peer |
| `--json` | Output as JSON |

---

## Dispatch Order

The queue dispatcher (`nextDispatchable()`) selects the next task using this logic:

1. Filter to `pending` status tasks
2. If approval gating is enabled: task must be `approved`
3. If task has dependencies: all must be `completed` (Phase 20)
4. Sort by priority (high > normal > low), then FIFO by creation time
5. Return the first matching task

---

## Priority Levels

| Priority | Icon | Description |
|----------|------|-------------|
| `high` | ▲ | Dispatched first |
| `normal` | ● | Default priority |
| `low` | ▽ | Dispatched last |

Tasks without an explicit priority default to `normal`.

---

## Integration with Approve

When `require_approval` is enabled:

- `cofounder approve grant <id>` can optionally auto-dispatch the task
- `cofounder approve grant <id> --no-dispatch` approves without dispatching
- `cofounder approve grant <id> --wait` approves and waits for the result

The queue respects approval status — unapproved tasks are never dispatched.
