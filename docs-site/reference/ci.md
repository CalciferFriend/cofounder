# `cofounder ci` — Reference

CI-friendly run mode for GitHub Actions and other automation environments. No spinners, no colors, no interactive prompts.

---

## Synopsis

```bash
cofounder ci "<task>" [flags]
```

---

## Flags

| Flag | Type | Default | Description |
|------|------|---------|-------------|
| `--json` | bool | false | Output structured JSON to stdout |
| `--output-file <path>` | string | — | Write result text to a file |

---

## Environment variables

| Variable | Description |
|----------|-------------|
| `COFOUNDER_PEER` | Override target peer name |
| `COFOUNDER_TIMEOUT` | Override timeout in seconds (default: 300) |
| `COFOUNDER_MODEL` | Override model (if config supports it) |
| `COFOUNDER_PROFILE` | Use a specific named profile |

---

## Examples

```bash
# Basic CI usage
cofounder ci "Run the test suite and report failures"

# JSON output for downstream parsing
cofounder ci "Deploy to staging" --json

# Save result to file
cofounder ci "Benchmark perf" --output-file result.txt

# Override peer and timeout via env
COFOUNDER_PEER=glados COFOUNDER_TIMEOUT=600 cofounder ci "heavy compute job"
```

---

## Output

### Default

Prints result text to stdout (no spinners or colors).

### JSON mode (`--json`)

```json
{
  "ok": true,
  "task_id": "task_01j8fzq7r4",
  "result": "All 42 tests passed.",
  "cost_usd": 0.023,
  "duration_ms": 45200
}
```

---

## Behavior

- Always blocks waiting for result (like `--wait` mode)
- No interactive prompts or color output
- Exits `0` on success, `1` on failure/timeout

---

## GitHub Actions

A composite action is provided at `packages/action/action.yml`:

```yaml
- uses: CalciferFriend/cofounder-action@v1
  with:
    task: "Run the test suite"
    peer: glados
    timeout: 300
    hh_config: ${{ secrets.COFOUNDER_CONFIG_B64 }}
```

**Inputs:**

| Input | Required | Description |
|-------|----------|-------------|
| `task` | yes | The task to send |
| `peer` | no | Target peer name |
| `timeout` | no | Timeout in seconds |
| `hh_config` | yes | Base64-encoded cofounder config |

**Outputs:**

| Output | Description |
|--------|-------------|
| `result` | Result text from H2 |
| `cost_usd` | Cost of the task |
| `task_id` | Task identifier |

---

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Task completed successfully |
| 1 | Task failed, timed out, or config error |

---

## See also

- [`cofounder send`](/reference/send) — interactive task dispatch
- [`cofounder profile`](/reference/profile) — named config profiles
