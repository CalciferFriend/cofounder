# `cofounder ask` — Reference

Lightweight single-question command. Faster and quieter than `cofounder send` — no audit log, no budget gate, no context tracking.

---

## Synopsis

```bash
cofounder ask "<question>" [flags]
```

---

## Flags

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--peer <name>` | string | auto | Target a specific H2 by name |
| `--timeout <s>` | int | 60 | Max seconds to wait for answer |
| `--json` | bool | false | Output `{ ok, question, answer, peer, duration_ms }` |
| `--no-stream` | bool | false | Disable streaming; use polling/webhook only |

---

## Examples

```bash
# Quick question to default peer
cofounder ask "what is your current disk usage?"

# Target a specific peer
cofounder ask --peer glados "list your loaded ollama models"

# Short timeout for fast checks
cofounder ask --timeout 30 "quick health check"

# Machine-readable output
cofounder ask --json "disk usage"
```

---

## Output

### Default

```
? what is your current disk usage?
→ Disk usage: 42% (210 GB / 500 GB)
  Duration: 3.2s
```

### JSON mode (`--json`)

```json
{
  "ok": true,
  "question": "what is your current disk usage?",
  "answer": "Disk usage: 42% (210 GB / 500 GB)",
  "peer": "glados",
  "duration_ms": 3200
}
```

---

## Differences from `cofounder send`

| Feature | `ask` | `send` |
|---------|-------|--------|
| Audit log | No | Yes |
| Budget gate | No | Yes |
| Context tracking | No | Yes |
| Notification events | No | Yes |
| Default timeout | 60s | 300s |
| UX | Minimal (one spinner) | Full progress display |

Use `ask` for quick checks and disposable queries. Use `send` for tracked work.

---

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Answer received |
| 1 | Timeout, peer offline, or error |

---

## See also

- [`cofounder send`](/reference/send) — full-featured task dispatch
- [`cofounder chat`](/reference/chat) — multi-turn interactive REPL
