// Protocol schemas
export {
  CofounderMessage,
  CofounderTaskMessage,
  CofounderResultMessage,
  CofounderHeartbeatMessage,
  CofounderHandoffMessage,
  CofounderWakeMessage,
  CofounderErrorMessage,
  CofounderTaskPayload,
  CofounderResultPayload,
  CofounderHeartbeatPayload,
  CofounderHandoffPayload,
  HHWakePayload,
  HHErrorPayload,
  AttachmentPayload,
  isTaskMessage,
  isResultMessage,
  isHeartbeatMessage,
  isHandoffMessage,
  isWakeMessage,
  isErrorMessage,
  createTaskMessage,
  createResultMessage,
  createHeartbeatMessage,
  createWakeMessage,
  CofounderHandoff,
  CofounderHeartbeat,
  CofounderPair,
} from "./protocol/index.ts";

// Attachment utilities (Phase 7d)
export {
  loadAttachment,
  loadAttachments,
  detectMimeType,
  isMultimodalType,
  formatAttachmentSummary,
  decodeAttachment,
  ATTACH_SIZE_LIMIT_BYTES,
  ATTACH_HARD_LIMIT_BYTES,
} from "./attach.ts";
export type { LoadAttachmentResult } from "./attach.ts";

// Transport layer
export {
  getTailscaleStatus,
  pingPeer,
  waitForPeer,
  getTailscalePeers,
  getTailscaleVersion,
  isTailscaleInstalled,
  sshExec,
  testSSH,
  sendMagicPacket,
  wakeAndWait,
} from "./transport/index.ts";
export type { SSHConfig, WOLConfig, TailscalePeer } from "./transport/index.ts";

// Trust model
export {
  generatePairingCode,
  hashPairingCode,
  verifyPairingCode,
} from "./trust/pairing.ts";
export { isPeerTrusted, addTrustedPeer } from "./trust/allowlist.ts";
export type { PeerAllowlist } from "./trust/allowlist.ts";

// Gateway
export { checkGatewayHealth } from "./gateway/health.ts";
export { getBindAddress } from "./gateway/bind.ts";
export type { BindMode } from "./gateway/bind.ts";
export { wakeAgent } from "./gateway/wake.ts";
export type { WakeOptions, WakeResult } from "./gateway/wake.ts";
export {
  buildSocatCommand,
  buildSystemdService,
  isSocatInstalled,
  buildNetshPortProxyCommand,
  buildNetshPortProxyRemoveCommand,
  addWindowsLoopbackProxy,
  isWindowsLoopbackProxyInstalled,
} from "./gateway/proxy.ts";
export type { ProxyConfig } from "./gateway/proxy.ts";
export {
  startResultServer,
  deliverResultWebhook,
  parseWebhookUrl,
} from "./gateway/result-server.ts";
export type { ResultServerHandle, ResultServerOptions, ResultWebhookPayload } from "./gateway/result-server.ts";
export { startCapabilitiesServer } from "./gateway/capabilities-server.ts";
export type { CapabilitiesServerHandle, CapabilitiesServerOptions } from "./gateway/capabilities-server.ts";
export { startStreamServer, parseStreamUrl, parseStreamToken } from "./gateway/stream-server.ts";
export type { StreamChunkPayload, StreamServerOptions, StreamServerHandle } from "./gateway/stream-server.ts";
export { postChunk, createChunkStreamer } from "./gateway/stream-client.ts";
export type { PostChunkResult } from "./gateway/stream-client.ts";

// Retry / backoff
export {
  withRetry,
  getRetryState,
  setRetryState,
  clearRetryState,
  nextRetryAt,
  cronRetryDecision,
  cronRetryDecisionSync,
  cronRetryDecisionAsync,
} from "./retry.ts";
export type { RetryOptions, RetryState, RetryStateDisk, RetryStatus } from "./retry.ts";

// Routing (capability-aware + heuristic fallback)
export { suggestRouting, routeTask } from "./routing.ts";
export type { RoutingHint, RoutingDecision } from "./routing.ts";

// Provider pricing
export {
  getPricing,
  estimateCost,
  formatCost,
  formatTokens,
} from "./providers/pricing.ts";
export type { TokenPrice } from "./providers/pricing.ts";

// Handoff context (multi-turn summaries)
export {
  appendContextEntry,
  loadContextEntries,
  buildContextSummary,
  loadContextSummary,
  clearContextEntries,
  contextEntryCount,
  summarizeTask,
  shouldCondenseWithLLM,
} from "./context/index.ts";
export type { ContextEntry, SummarizeInput } from "./context/index.ts";

// Capability registry
export {
  HHCapabilityReport,
  HHGPUInfo,
  HHOllamaInfo,
  HHSkillTag,
  UNKNOWN_CAPABILITIES,
  scanCapabilities,
  saveCapabilities,
  loadCapabilities,
  savePeerCapabilities,
  loadPeerCapabilities,
  isPeerCapabilityStale,
} from "./capabilities/index.ts";
export type { ScanOptions } from "./capabilities/index.ts";

// Schedule
export { HHSchedule, HHScheduleList } from "./schedule/schema.ts";
export {
  loadSchedules,
  saveSchedules,
  addSchedule,
  findSchedule,
  removeSchedule,
  enableSchedule,
  disableSchedule,
  updateLastRun,
  updateNextRun,
} from "./schedule/store.ts";
export type { AddScheduleInput } from "./schedule/store.ts";
export {
  readCrontab,
  writeCrontab,
  installCronEntry,
  removeCronEntry,
  listHHCronEntries,
  validateCron,
  calculateNextRun,
} from "./schedule/crontab.ts";
export type { CrontabEntry } from "./schedule/crontab.ts";

// ─── Notifications ────────────────────────────────────────────────────────────
export { deliverNotification } from "./notify/notify.ts";
export type { NotificationContext, GenericWebhookPayload } from "./notify/notify.ts";
export {
  loadNotifyWebhooks,
  saveNotifyWebhooks,
  addNotifyWebhook,
  removeNotifyWebhook,
  filterWebhooksByEvent,
  getActiveWebhooks,
} from "./notify/config.ts";
export type { HHNotifyWebhook, HHNotifyEvent } from "./notify/config.ts";
export {
  loadTemplates,
  saveTemplates,
  addTemplate,
  removeTemplate,
  findTemplate,
  extractPlaceholders,
  substituteVars,
} from "./template/store.ts";
export type { HHTemplate, AddTemplateInput, SubstituteOptions } from "./template/store.ts";
export {
  interpolatePipelineTask,
  parsePipelineSpec,
  parsePipelineFile,
} from "./pipeline.ts";
export type {
  PipelineStep,
  PipelineDefinition,
  PipelineStepResult,
  PipelineRunResult,
} from "./pipeline.ts";
export {
  loadWorkflows,
  saveWorkflows,
  addWorkflow,
  removeWorkflow,
  findWorkflow,
  recordWorkflowRun,
  workflowToPipelineDefinition,
} from "./workflow/store.ts";
export type {
  HHWorkflow,
  HHWorkflowStep,
  AddWorkflowInput,
} from "./workflow/store.ts";

export {
  loadAliases,
  saveAliases,
  addAlias,
  removeAlias,
  findAlias,
} from "./alias/store.ts";
export type { HHAlias, AddAliasInput } from "./alias/store.ts";

export { MockGateway } from "./gateway/mock-gateway.ts";
export type { MockGatewayOptions, ReceivedWake } from "./gateway/mock-gateway.ts";

// ─── Audit (Phase 10b) ────────────────────────────────────────────────────────
export {
  appendAuditEntry,
  readAuditLog,
  verifyAuditChain,
  getOrCreateAuditKey,
} from "./audit/audit.ts";
export type { AuditEntry, AuditFilter, VerifyResult } from "./audit/audit.ts";

// ─── Phase 11a: Web Dashboard ─────────────────────────────────────────────────
export { startDashboard } from "./web/dashboard-server.ts";
export type { DashboardServerHandle } from "./web/dashboard-server.ts";

// ─── Phase 11b: Budget Caps ───────────────────────────────────────────────────
export {
  loadBudgets,
  saveBudgets,
  addBudget,
  removeBudget,
  checkBudget,
  BudgetConfig,
} from "./budget.ts";
export type { CheckBudgetResult } from "./budget.ts";

// ─── Phase 11c: Notification Targets ──────────────────────────────────────────
export {
  loadNotifyTargets,
  saveNotifyTargets,
  deliverNotificationToTarget,
  broadcastNotification,
  NotifyTarget,
} from "./notify/targets.ts";

// ─── Phase 16: Execution Tracing ──────────────────────────────────────────────
export {
  createTraceContext,
  saveTrace,
  loadTrace,
  listTraces,
  clearTrace,
  clearAllTraces,
  formatStepLabel,
  renderBar,
  TRACE_DIR,
} from "./trace/trace.ts";
export type {
  TraceEvent,
  TraceLog,
  TraceContext,
  StepFinisher,
  TraceStepName,
} from "./trace/trace.ts";

// ─── Phase 17b: Task Tagging ──────────────────────────────────────────────────
export {
  validateTag,
  addTag,
  removeTag,
  getTagRecord,
  listTagRecords,
  findByTag,
  clearTagRecord,
} from "./tag/tag.ts";
export type { TagRecord } from "./tag/tag.ts";

// ─── Phase 18a: Task Approval ────────────────────────────────────────────────
export {
  requiresApproval,
  approveTask,
  rejectTask,
  listPendingApprovals,
  findTaskByPrefix,
  matchPattern,
  listApprovalQueue,
  getQueueSummary,
} from "./approval/approval.ts";
export type {
  ApprovalStatus,
  ApprovalConfig,
  ApprovalFields,
  ApprovalTaskState,
  ApprovalResult,
  QueueFilter,
  QueueSummary,
} from "./approval/approval.ts";

// ─── Phase 19: Task Queue & Priority Dispatch ────────────────────────────────
export {
  effectivePriority,
  compareQueueOrder,
  isValidPriority,
  getTaskQueue,
  setPriority,
  promoteTask,
  demoteTask,
  getQueueStats,
  findQueueTask,
  nextDispatchable,
  PRIORITY_ORDER,
} from "./queue/queue.ts";
export type {
  TaskPriority,
  QueueTaskState,
  QueueStats,
  SetPriorityResult,
} from "./queue/queue.ts";

// ─── Phase 20: Task Dependencies ──────────────────────────────────────────────
export {
  checkDependencies,
  areDependenciesMet,
  addDependencies,
  removeDependencies,
  listTasksWithDeps,
  buildDependencyTree,
  detectCycle,
  findTaskForDeps,
} from "./deps/deps.ts";
export type {
  DependencyStatus,
  DependencyFields,
  DepsTaskState,
  DependencyCheck,
  DependencyCheckResult,
  AddDepsResult,
  RemoveDepsResult,
  DependencyTree,
  DependencyTreeNode,
} from "./deps/deps.ts";

// ─── Phase 21: Queue Auto-Dispatcher ──────────────────────────────────────────
export {
  createDispatcher,
  markTaskRunning,
  incrementDispatchAttempts,
} from "./dispatch/dispatch.ts";
export type {
  DispatcherConfig,
  DispatchEvent,
  DispatcherState,
  Dispatcher,
} from "./dispatch/dispatch.ts";

// --- Phase 22: Dead Letter Queue ---
export {
  moveToDeadLetter,
  listDeadLetterTasks,
  getDeadLetterEntry,
  redriveTask,
  redriveAll,
  clearDeadLetter,
  getDeadLetterStats,
} from "./dlq/dlq.ts";
export type {
  DeadLetterEntry,
  DeadLetterStats,
  RedriveResult,
} from "./dlq/dlq.ts";

// ─── Rate Limiter ─────────────────────────────────────────────────────────────
export {
  RateLimiter,
  createRateLimiter,
} from "./rate-limit/rate-limiter.ts";
export type {
  RateLimiterOptions,
  RateLimitResult,
} from "./rate-limit/rate-limiter.ts";

// ─── Phase 23: Retry Policies ────────────────────────────────────────────────
export {
  calculateDelay,
  makeRetryDecision,
  validatePolicyName,
  isValidBackoff,
  loadPolicies,
  savePolicies,
  addPolicy,
  updatePolicy,
  removePolicy,
  findPolicy,
  resolvePolicy,
  formatDelay,
  BUILTIN_DEFAULT_POLICY,
} from "./retry-policy/retry-policy.ts";
export type {
  BackoffStrategy,
  RetryPolicy,
  RetryDecision,
  AddPolicyInput,
} from "./retry-policy/retry-policy.ts";
