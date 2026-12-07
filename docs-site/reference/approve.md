# `cofounder approve` — Task Approval Workflow

`cofounder approve` manages opt-in approval gates for task execution. When
`require_approval` is enabled in config, tasks sent via `cofounder send` are
queued with `approval_status=pending` instead of being dispatched immediately.
A human (or automation) must approve each task before the watch daemon
dispatches it.

## Setup

Enable approval gating in your config:

```bash
cofounder config set require_approval true
```

Optionally, define patterns that skip the approval queue:

```bash
cofounder config set auto_approve_patterns '["summarise *", "search *", "review *.ts"]'
```

Tasks whose objective matches any pattern are auto-approved and dispatched
immediately — no manual step required.

### Pattern Syntax

| Pattern | Matches |
|---------|---------|
| `*` | Any sequence of characters |
| `?` | Exactly one character |
| `summarise *` | "summarise this document", "summarise the report" |
| `review *.ts` | "review parser.ts", "review index.ts" |

Matching is **case-insensitive**.

## Subcommands

### `cofounder approve list`

Show all tasks currently pending approval.

```bash
cofounder approve list
cofounder approve list --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--json` | Output as JSON array |

**Human output:**

```
⏳ abc12345  calcifer → glados  3m ago
   Deploy the app to production
```

**JSON output:**

```json
[
  {
    "task_id": "abc12345-0000-0000-0000-000000000001",
    "from": "calcifer",
    "to": "glados",
    "objective": "Deploy the app to production",
    "created_at": "2026-12-05T10:00:00Z",
    "approval_requested_at": "2026-12-05T10:00:00Z"
  }
]
```

### `cofounder approve grant <id>`

Approve a pending task. The task ID can be a prefix — the first matching task
is used.

```bash
cofounder approve grant abc12345
cofounder approve grant abc12345 --note "Ship it!"
cofounder approve grant abc12345 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--note <text>` | Optional note attached to the approval |
| `--json` | Output result as JSON |

Once approved, the task's `approval_status` is set to `approved` and the watch
daemon will pick it up on its next poll cycle.

### `cofounder approve deny <id>`

Reject a pending task. The task is marked `rejected` and its status set to
`cancelled`.

```bash
cofounder approve deny abc12345
cofounder approve deny abc12345 --reason "Too risky for prod"
cofounder approve deny abc12345 --json
```

**Flags:**

| Flag | Description |
|------|-------------|
| `--reason <text>` | Optional rejection reason (stored in task state) |
| `--json` | Output result as JSON |

## How It Works

1. **`cofounder send`** checks `config.require_approval` before dispatch
2. If enabled, the task objective is tested against `auto_approve_patterns`
3. If a pattern matches → task is auto-approved and sent immediately
4. If no pattern matches → task state is written with `approval_status: "pending"`
5. The user runs `cofounder approve grant <id>` to approve
6. The watch daemon detects the approved task and dispatches it

## Config Schema

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `require_approval` | `boolean` | `false` | Enable approval gating |
| `auto_approve_patterns` | `string[]` | `[]` | Glob patterns that bypass approval |

## Storage

Approval metadata is stored directly in the task state file at
`~/.cofounder/state/tasks/<task_id>.json`:

```json
{
  "id": "abc12345-...",
  "objective": "Deploy the app",
  "status": "pending",
  "approval_status": "pending",
  "approval_requested_at": "2026-12-05T10:00:00.000Z"
}
```

After approval:

```json
{
  "approval_status": "approved",
  "approved_by": "manual"
}
```

After rejection:

```json
{
  "approval_status": "rejected",
  "rejection_reason": "Too risky",
  "status": "cancelled"
}
```

## Related

- [`cofounder send`](./send) — sends tasks (applies approval gate)
- [`cofounder watch`](./watch) — dispatches approved tasks
- [`cofounder config`](./config) — set `require_approval` and `auto_approve_patterns`
- [`cofounder audit`](./audit) — approval events are captured in the audit log
