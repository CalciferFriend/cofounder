# `cofounder context` — Reference

Manage per-peer context history. Context summaries are stored in `~/.cofounder/context/` and carried forward across tasks to maintain conversational continuity.

---

## Synopsis

```bash
cofounder context <subcommand> [flags]
```

---

## Subcommands

### `cofounder context list`

List all peers with stored context entries.

```bash
cofounder context list
```

Shows peer names, entry count, and most recent timestamp.

---

### `cofounder context show <peer>`

Display all stored context entries for a specific peer.

```bash
cofounder context show glados
```

Prints each context entry with its timestamp and summary text.

---

### `cofounder context clear <peer>`

Wipe all context for a specific peer.

```bash
cofounder context clear glados
```

Removes all stored context entries. Useful when context has become stale or misleading.

---

### `cofounder context prune [--days <n>]`

Remove context entries older than N days.

```bash
# Default: prune entries older than 30 days
cofounder context prune

# Custom window
cofounder context prune --days 7
```

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--days <n>` | int | 30 | Remove entries older than this many days |

---

## How context works

1. When a task completes, a context summary is auto-generated
2. The summary is stored in `~/.cofounder/context/<peer>.json`
3. On the next task to that peer, the last N summaries are included in `CofounderTaskMessage.context_summary`
4. H2 uses this context to maintain continuity without re-reading full history
5. `cofounder chat` carries context forward across turns within a session

---

## Storage

Context files are stored at `~/.cofounder/context/<peer>.json` as JSON arrays. Each entry contains:

```json
{
  "summary": "User asked about disk usage. Reported 42% utilization.",
  "task_id": "task_01j8fzq7r4",
  "created_at": "2026-03-15T14:30:00.000Z"
}
```

H1 retains the last 10 summaries per peer by default.

---

## See also

- [`cofounder send`](/reference/send) — sends context with tasks automatically
- [`cofounder chat`](/reference/chat) — interactive REPL with context carry-forward
