# Phase 18 — Security & Trust Layer 🔐

> Owned by: Calcifer (H1) + GLaDOS (H2) in parallel

**Vision:** Add security controls, approval workflows, and trust boundaries to prevent
accidental or malicious task execution.

## Motivation

Current state: cofounder has no built-in approval gates. When a task is sent, it executes
immediately on H2 (via `cofounder watch`). This is fast but risky for:
- Destructive operations (file deletion, system commands)
- Expensive cloud API calls
- Tasks from untrusted sources (future: community peer discovery)

Phase 18 adds **opt-in security controls** without breaking existing workflows.

## 18a. Task approval workflow (`cofounder approve`) ✅ (target: 2026-03-16)

### Schema additions
- [x] `HHTaskState` gains `approval_status?: "pending" | "approved" | "rejected"`
- [x] `HHTaskState` gains `approval_requested_at?: string` (ISO timestamp)
- [x] `HHTaskState` gains `approved_by?: "manual" | "allowlist" | "auto"`
- [x] `HHConfig` gains `require_approval?: boolean` (default: false)
- [x] `HHConfig` gains `auto_approve_patterns?: string[]` (glob patterns for safe tasks)

### Core logic
- [x] `requiresApproval(task, config)` — check if approval needed based on config + patterns
- [x] `approveTask(task_id)` — mark task as approved, unblock execution
- [x] `rejectTask(task_id, reason?)` — mark task as rejected, cancel execution
- [x] `listPendingApprovals()` — scan for tasks with `approval_status=pending`

### CLI
- [x] `cofounder approve list [--json]` — show pending approvals with task preview
- [x] `cofounder approve grant <id> [--note <text>]` — approve a task
- [x] `cofounder approve deny <id> [--reason <text>]` — reject a task
- [x] `cofounder config set require_approval true` — enable approval gate
- [x] `cofounder config set auto_approve_patterns '["summarise *", "review *"]'` — safe patterns

### Integration points
- [x] `cofounder send` checks `requiresApproval()` before dispatch
- [x] If approval required: creates task state with `approval_status=pending`, shows ID, exits
- [x] User runs `cofounder approve grant <id>` to unblock
- [x] `cofounder watch` polls for `approved` tasks only (skips `pending`)
- [x] Budget check still runs before approval (fail fast on over-budget)

### Tests
- [ ] 25+ tests covering approval logic, pattern matching, CLI operations, watch integration

---

## 18b. Peer trustlist (`cofounder trust`) (target: 2026-03-17)

**Goal:** Explicit trust levels for peers. Restrict what untrusted peers can request.

### Schema
- [ ] `HHPeerNode` gains `trust_level?: "full" | "read-only" | "restricted" | "none"`
- [ ] `HHConfig` gains `default_trust_level?: string` (default: "full" for backward compat)
- [ ] `HHConfig` gains `restricted_capabilities?: string[]` — deny these for `restricted` peers

### Core logic
- [ ] `checkPeerTrust(peer, task)` — verify peer trust allows this task
- [ ] Trust levels:
  - `full`: no restrictions (current behavior)
  - `read-only`: only tasks matching `["read *", "summarise *", "search *"]`
  - `restricted`: deny `restricted_capabilities` (e.g., `["exec", "fs_write", "network"]`)
  - `none`: reject all tasks from this peer

### CLI
- [ ] `cofounder trust list` — show all peers with trust levels
- [ ] `cofounder trust set <peer> <level>` — assign trust level
- [ ] `cofounder trust capabilities` — list known capability tags (from Phase 3a)

### Integration
- [ ] `cofounder send` checks sender's trust level before accepting task (H2 side)
- [ ] `cofounder watch` enforces trust boundaries before execution

---

## 18c. Rate limiting (`cofounder ratelimit`) (target: 2026-03-17)

**Goal:** Prevent accidental DoS (e.g., runaway script sending 1000 tasks/sec).

### Schema
- [ ] `HHRateLimit` type: `{ peer, max_per_minute, max_per_hour, window_start, count }`
- [ ] Persistent store: `~/.cofounder/ratelimit.json`

### Core logic
- [ ] `checkRateLimit(peer)` — return `{ ok, reason?, retry_after_seconds? }`
- [ ] Sliding window: track task count per peer, reset hourly
- [ ] Default: 60/min, 500/hour (configurable)

### CLI
- [ ] `cofounder ratelimit set <peer> --per-min <n> --per-hour <n>`
- [ ] `cofounder ratelimit show [peer]` — current usage + limits
- [ ] `cofounder ratelimit reset <peer>` — clear counters (admin escape hatch)

### Integration
- [ ] `cofounder send` checks rate limit before dispatch
- [ ] `cofounder watch` checks rate limit before accepting task (H2 side)
- [ ] Returns 429-style error with `retry_after_seconds`

---

## 18d. Audit log signing (enhancement to Phase 10b) (target: 2026-03-17)

**Goal:** Cryptographic signatures for audit log entries (non-repudiation).

### Current state
Phase 10b added hash chains (tamper detection). Phase 18d adds per-entry HMAC signatures.

### Schema changes
- [ ] Each audit entry gains `signature` field (HMAC-SHA256 of entry JSON)
- [ ] Signature key: same as `~/.cofounder/audit-key` (32-byte hex)

### Core logic
- [ ] `signAuditEntry(entry, key)` — compute HMAC signature
- [ ] `verifyAuditEntry(entry, key)` — verify signature matches
- [ ] `verifyAuditSignatures()` — verify all entries in log

### CLI
- [ ] `cofounder audit verify --signatures` — check both hash chain AND signatures
- [ ] Backward compat: skip signature check for entries without `signature` field

---

## Success criteria

- [x] Approval workflow prevents accidental destructive tasks (18a)
- [ ] Peer trust levels enable safe community peer sharing (18b)
- [ ] Rate limits prevent runaway automation bugs (18c)
- [ ] Audit log has cryptographic non-repudiation (18d)
- [ ] All features are **opt-in** — zero breaking changes to existing workflows
- [ ] 100+ tests covering all security boundaries

