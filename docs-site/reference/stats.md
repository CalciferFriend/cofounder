# `cofounder stats` — Reference

Deep task analytics with ASCII charts, heatmaps, and per-peer breakdowns.

---

## Synopsis

```bash
cofounder stats [flags]
```

---

## Flags

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--days <n>` | int | 14 | Analysis window in days |
| `--peer <name>` | string | all | Filter to a specific peer |
| `--json` | bool | false | Output raw analytics object |

---

## Examples

```bash
# Default: last 14 days
cofounder stats

# Last 30 days
cofounder stats --days 30

# Single peer
cofounder stats --peer glados

# Machine-readable
cofounder stats --json
```

---

## Output sections

### Tasks per day

ASCII bar chart showing daily task volume over the analysis window.

```
2026-03-14 ████████████ 12
2026-03-15 ████████████████████ 20
2026-03-16 ████████ 8
```

### 24-hour heatmap

Shows task density by hour of day (UTC), useful for identifying peak usage patterns.

### Per-peer breakdown

| Peer | Tasks | Success | Avg duration | Avg cost |
|------|-------|---------|-------------|----------|
| glados | 42 | 95% | 12.3s | $0.02 |
| pi5 | 8 | 88% | 45.1s | $0.00 |

### Top task types

Inferred from the first word of task objectives:

```
review  → 15 tasks
generate → 12 tasks
test    → 8 tasks
```

---

## JSON output

```json
{
  "window_days": 14,
  "total_tasks": 62,
  "completed": 58,
  "failed": 4,
  "pending": 0,
  "success_rate": 0.935,
  "tasks_per_day": [
    { "date": "2026-03-14", "count": 12 },
    { "date": "2026-03-15", "count": 20 }
  ],
  "hourly_heatmap": [0, 0, 1, 2, 5, 8, ...],
  "peer_breakdown": [
    {
      "peer": "glados",
      "tasks_sent": 42,
      "success_rate": 0.952,
      "avg_duration_ms": 12300,
      "avg_cost_usd": 0.023
    }
  ],
  "top_task_types": [
    { "pattern": "review", "count": 15 }
  ]
}
```

---

## See also

- [`cofounder health-report`](/reference/health-report) — weekly digest combining stats, budget, audit, and uptime
- [`cofounder budget`](/reference/budget) — cost tracking and summaries
- [`cofounder logs`](/reference/logs) — task history viewer
