# `cofounder health-report` — Reference

Generate a comprehensive health digest for your cofounder node pair.
Combines task stats, budget, audit chain verification, peer uptime, and anomaly
detection into a shareable Markdown report (or JSON).

## Usage

```bash
cofounder health-report                       # last 7 days, Markdown to stdout
cofounder health-report --days 30             # last 30 days
cofounder health-report --peer glados         # filter to one peer
cofounder health-report --out report.md       # write to file
cofounder health-report --json                # raw JSON data
cofounder health-report --webhook <url>       # POST report to webhook
cofounder health-report --no-verify-audit     # skip audit chain integrity check
```

## Options

| Flag | Default | Description |
|------|---------|-------------|
| `--days <n>` | `7` | Number of days to include in the report window |
| `--peer <name>` | all | Filter tasks and uptime to a specific peer |
| `--out <path>` | stdout | Write Markdown report to a file |
| `--json` | — | Output raw JSON data instead of Markdown |
| `--webhook <url>` | — | POST a JSON payload with the report to a webhook URL |
| `--no-verify-audit` | — | Skip audit chain integrity verification |

## Report Sections

### Overview

Task counts (completed, failed, timeout, cancelled), success rate, and average
duration across the report window.

### Cost

Cloud vs local cost breakdown, total spend, local savings estimate, and total
tokens consumed. Uses the same budget aggregation as `cofounder budget`.

### Daily Activity

ASCII bar chart showing tasks per day over the report window.

### Peer Status

Snapshot of gateway health and Tailscale reachability for each configured peer
at the time the report is generated.

### Per-Peer Breakdown

Per-peer table: task count, success rate, average cost, and total cost.

### Audit Log

Verifies the tamper-evident audit chain (see `cofounder audit verify`). Reports
chain integrity status and total entry count.

### Anomalies

Automatic anomaly detection flags:

| Kind | Severity | Trigger |
|------|----------|---------|
| `high_failure_rate` | critical | >40% failure rate (5+ tasks) |
| `high_failure_rate` | warn | >20% failure rate (3+ tasks) |
| `no_activity` | warn | Zero tasks in 7+ day window |
| `cost_spike` | warn | Cloud spend exceeds $5 in window |
| `audit_broken` | critical | Audit hash chain integrity failure |

## Webhook Payload

When `--webhook <url>` is provided, the report is POSTed as JSON:

```json
{
  "type": "health_report",
  "generated_at": "2026-03-15T12:00:00.000Z",
  "window_days": 7,
  "total_tasks": 42,
  "success_rate": 0.95,
  "total_cost_usd": 1.23,
  "anomaly_count": 0,
  "anomalies": [],
  "audit_chain_ok": true,
  "markdown_report": "# 🏥 cofounder Health Report\n..."
}
```

## JSON Output

With `--json`, the full `HealthReport` object is printed to stdout. This includes
all fields from every report section: `tasks_per_day[]`, `peer_uptime[]`,
`peer_breakdown[]`, `anomalies[]`, cost fields, and audit status.

## Automation

Run on a weekly cron to get automated health digests:

```bash
# Every Monday at 9am — generate and post to Slack
0 9 * * 1 cofounder health-report --webhook https://hooks.slack.com/...
```

Or save to a file for archival:

```bash
cofounder health-report --out ~/reports/health-$(date +%Y-%m-%d).md
```

## Exit Codes

| Code | Meaning |
|------|---------|
| `0` | Report generated successfully |
| `1` | Error building report (config missing, disk error, etc.) |
