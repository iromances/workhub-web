export interface AgentScope { businessLineCode: string; environmentCode: string }
export interface AgentConfiguration {
  name: string
  description: string
  providerConfigId: number
  model: string | null
  scopes: AgentScope[]
  maxSteps: number
  maxRunSeconds: number
  maxConcurrentRuns: number
  alertLevel?: string
  alertChannels?: string[]
}
export interface AgentDefinition {
  id: string
  configuration: AgentConfiguration
  enabled: boolean
  ownerName: string
  version: number
  createdAt: string
  updatedAt: string
}
export type AgentArtifactKind = 'REPORT' | 'CHANGE_SET' | 'TEST_REPORT' | 'DEPLOYMENT' | 'VERIFICATION'
export type AgentAnalysisScope = 'FULL' | 'INCREMENTAL'
export interface AgentTaskSpecification {
  objective: string
  context: string | null
  acceptanceCriteria: string | null
  expectedArtifacts: AgentArtifactKind[]
  completionTargets: AgentScope[]
  scopes: AgentScope[]
  monitorMode?: 'OBSERVE' | 'EXECUTE_CONFIGURED'
  monitorConfigIds?: number[]
  monitorCheckDate?: string | null
  analysisScope?: AgentAnalysisScope
  webhookUrl?: string | null
}
export interface AgentSchedule {
  expectedVersion: number | null
  mode: 'MANUAL' | 'CRON'
  cronExpression: string | null
  zoneId: string
  misfirePolicy: 'SKIP' | 'RUN_ONCE'
  enabled: boolean
}
export interface AgentTask {
  id: string
  agentId: string
  specification: AgentTaskSpecification
  requestedBy: string
  schedule: AgentSchedule
  nextRunAt: string | null
  version: number
  createdAt: string
  updatedAt: string
}
export interface AgentRun {
  id: string
  taskId: string
  agentId: string
  status: string
  stepCount: number
  elapsedMillis: number
  cancelRequested: boolean
  resultText: string | null
  errorMessage: string | null
  retryAllowed: boolean
  version: number
  createdAt: string
  updatedAt: string
  /** 运行来源：任务轮次（默认）或对话轮次；见 REQ-5e0a9e11 design §3。 */
  interaction?: AgentRunInteraction
  conversationId?: string | null
}
export interface AgentEvent {
  id: string; runId: string; eventKey: string; ordinal: number; kind: string
  payloadJson: string; actor: string; createdAt: string
}
export interface AgentArtifact {
  id: string; runId: string; artifactKey: string; kind: string; provenance: string
  payloadJson: string; contentHash: string; createdAt: string
}
export interface AgentRunDetail {
  run: AgentRun
  configuration: AgentConfiguration
  specification: AgentTaskSpecification
  providerBinding: { providerConfigId: number; channelType: string; apiProtocol: string | null; configurationVersion: number }
  events: AgentEvent[]
  artifacts: AgentArtifact[]
}
export interface AgentRunAcceptance {
  runId: string
  checkedAt: string
  satisfied: boolean
  items: { kind: AgentArtifactKind; status: 'SATISFIED' | 'MISSING' | 'BLOCKED' | 'UNAVAILABLE'; message: string
    evidence: { kind: 'ARTIFACT' | 'CHANGE_SET' | 'EVENT'; id: string; contentHash: string }[]
    targets?: { scope: AgentScope; status: string; message: string; evidence: { kind: string; id: string; contentHash: string }[] }[] }[]
}
export interface AgentOptions {
  providers: { id: number; code: string; name: string; channelType: string; defaultModel: string | null; enabled: boolean }[]
  scopes: { businessLineCode: string; businessLineName: string; environments: string[] }[]
}

export type AgentReconciliationAction = 'RESUME' | 'WAIT_INPUT' | 'CANCEL'
export type AgentReconciliationOutcome = 'NOT_STARTED' | 'ENDED'
export interface AgentReconciliationCall {
  kind: 'API' | 'TOOL' | 'CLI'; key: string; toolCode: string | null; readOnly: boolean | null
  host: string | null; pid: number | null; startInstant: string | null; phase: string | null
  processState: string | null; receiptSource: string | null; receiptKey: string | null
  needsConfirmation: boolean; requestPayloadJson: string | null
}
export interface AgentRunReconciliation {
  runId: string; version: number; snapshotHash: string; leaseUntil: string | null
  canReconcile: boolean; blockedReasons: string[]; resumeBlockedReasons: string[]
  cancelRequested: boolean; calls: AgentReconciliationCall[]
}
export interface AgentReconciliationDecision { key: string; outcome: AgentReconciliationOutcome; evidence: string }
export interface AgentRunReconciliationRequest {
  requestKey: string; expectedVersion: number; snapshotHash: string
  nextAction: AgentReconciliationAction; decisions: AgentReconciliationDecision[]
}
export interface AgentRunReconciliationResult { runId: string; status: string; version: number; eventKey: string }

export type AgentIssueDomain = 'SYSTEM_ALERT' | 'BUSINESS_MONITOR' | 'ACCOUNTING'
export interface AgentIssue {
  id: string; taskId: string; agentId: string; businessLineCode: string; environmentCode: string
  domain: AgentIssueDomain; signature: string; title: string; severity: 'P0' | 'P1' | 'P2'; status: string
  analysis: { codeLocation: string; repro: string; rootCause: string; impactVerification: string; fixDirection: string; repos: { system: string; repository: string; path: string }[] } | null
  evidence: { summary: string; references: string[]; window: string } | null
  fix: { branch: string; repos: { system: string; repository: string; path: string }[]; commit: string; mrUrl: string; diffSummary: string; fixRunId: string } | null
  review: { reviewer: string; decision: string; note: string; reviewedAt: string } | null
  deploy: { testStatus: string; testReceipt: string; testedAt: string; prodStatus: string; prodReceipt: string; prodAt: string } | null
  firstRunId: string; lastRunId: string; firstSeenAt: string; lastSeenAt: string
  occurrenceCount: number; unseenRounds: number; reopenCount: number; version: number
  createdAt: string; updatedAt: string
}

/** ===== 对话式交互与记忆管理（REQ-5e0a9e11，design §3）===== */
export type AgentRunInteraction = 'TASK' | 'CHAT'

/** 会话的公共字段；version 为乐观锁版本，删除会话时回传。 */
export interface AgentConversationInfo {
  id: string
  agentId: string
  title: string
  version: number
  createdAt: string
  updatedAt: string
}

/** 会话列表项：按最近活动倒序，含进行中轮次标记。 */
export interface AgentConversation extends AgentConversationInfo {
  lastSummary: string | null
  /** 是否有进行中的对话轮次。 */
  running: boolean
  runId: string | null
}

export type AgentMessageRole = 'USER' | 'ASSISTANT'

/** 会话消息：ASSISTANT 的 content 在轮次结束后由运行结果写入，status 按关联运行合成。 */
export interface AgentConversationMessage {
  id: string
  conversationId: string
  agentId: string
  ordinal: number
  role: AgentMessageRole
  content: string
  runId: string | null
  /** 员工消息的状态由关联运行合成：REPLYING / COMPLETED / FAILED / STOPPED / INTERRUPTED；用户消息为 null。 */
  status: string | null
  /** 关联运行已失败或已停止，可重发（仅最后一条员工消息生效）。 */
  retryAllowed: boolean
  /** runId 指向运行的来源；TASK 表示任务轮次回执，前端渲染为报告卡片。 */
  interaction: AgentRunInteraction | null
  /** 关联运行的任务标识（停止与过程明细按任务级接口调用）。 */
  taskId: string | null
  errorMessage: string | null
  deliverables: AgentDeliverable[]
  createdAt: string
}

/** 会话详情：会话字段平铺；messages 按 ordinal 倒序分页（新→旧），向前翻页用 beforeOrdinal。 */
export interface AgentConversationDetail extends AgentConversationInfo {
  nativeSessionId: string | null
  cliType: string | null
  createdBy: string
  messages: { items: AgentConversationMessage[]; hasMore: boolean }
}

/** 发送或重发的结果：重发时 userMessage 为 null（消息不变，仅换新运行）。 */
export interface AgentConversationTurn {
  userMessage: AgentConversationMessage | null
  assistantMessage: AgentConversationMessage
  run: AgentRun
}

/** 交付物：员工在会话中经 submit_deliverable 提交的工位文件（T-15 后端契约）。 */
export interface AgentDeliverable {
  id: string
  agentId: string
  runId: string
  messageId: string | null
  filename: string
  contentType: string
  sizeBytes: number
  sha256: string
  description: string | null
  createdAt: string
}

/** 记忆条目：工位记忆目录内的 Markdown 文件（frontmatter 的 name/description/type 加正文）。 */
export interface AgentMemoryEntry {
  name: string
  description: string
  type: string
  content: string
  sizeBytes: number | null
  updatedAt: string | null
}

export interface AgentMemorySaveRequest {
  name: string
  description: string
  type: string
  content: string
}

/** SSE 流上的过程活动（activity 事件与 snapshot 回放共用）。 */
export interface AgentChatActivity {
  kind: string
  label: string
  detail: string | null
}
