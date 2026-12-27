import type { AgentScope } from './agent'

/**
 * 数字员工巡检团队问题发现与通报闭环（REQ-8537152e）的类型：信号事件、批次、巡检任务、指纹字典、归并特例、信号配置、信号源、
 * 应检清单与巡检负责人的对账。
 */

/** 日志类（错误日志）或状态类（监测状态翻转）。 */
export type SignalType = 'LOG' | 'STATE'

export type SignalIncidentStatus = 'ACTIVE' | 'STOPPED'
export type SignalIncidentPhase = SignalIncidentStatus | 'DISCOVERED' | 'RECURRENT' | 'SPIKE' | 'FALLING'

/** 分流判定的原因：为什么派人或为什么不派。 */
export type SignalIncidentReason = 'HARD_SIGNAL' | 'SPIKE' | 'KNOWN' | 'NEW' | 'RECURRENT' | 'STEADY' | 'NONE'

export type SignalVerificationResult = 'RESOLVED' | 'UNRESOLVED' | 'UNVERIFIED'

export type SignalCategory = 'UNKNOWN' | 'NOISE' | 'KNOWN_ISSUE'

export type SignalBatchStatus = 'QUEUED' | 'RUNNING' | 'REPORTED' | 'FAILED' | 'CANCELLED'

/** 相同业务线、环境、指纹的汇总。各轮次操作始终使用自身的 id。 */
export interface SignalEventSummary {
  eventId: number
  latestIncidentId: number
  roundCount: number
  mergedCount: number
  totalSignalCount: number
  ticketCount: number
  firstSeenAt: string
}

/** 已并入记录只供历史和批次查看，不作为事件状态供用户筛选。 */
interface SignalRecordState {
  status: SignalIncidentStatus | 'MERGED'
  phase: SignalIncidentPhase | 'MERGED'
}

export interface SignalIncident extends SignalRecordState {
  id: number
  summary?: SignalEventSummary | null
  signalType: SignalType
  sourceCode: string | null
  monitorType: string | null
  objectKey: string | null
  fingerprint: string
  businessLineCode: string
  environmentCode: string
  serviceName: string
  reason: SignalIncidentReason
  recurrenceCount: number
  spikeCount: number
  spikedAt: string | null
  fellAt: string | null
  stoppedAt: string | null
  stoppedBy: string | null
  stopReason: string | null
  disposition: string | null
  firstSeenAt: string
  lastSeenAt: string
  signalCount: number
  peakPerMinute: number
  representativeSignalId: number | null
  representativeMessage: string | null
  exceptionClass: string | null
  appFrame: string | null
  loggerName: string | null
  messageTemplate: string | null
  previousIncidentId: number | null
  relatedTicketId: number | null
  currentBatchId: number | null
  lastBatchId: number | null
  lastDispatchedAt: string | null
  nextDispatchAt: string | null
  pendingDispatch: boolean
  dispatchCount: number
  directNotifiedAt: string | null
  verificationResult: SignalVerificationResult | null
  verificationSummary: string | null
  verifiedAt: string | null
  dismissedBy: string | null
  dismissedAt: string | null
  dismissReason: string | null
  createdAt: string
}

/** 事件详情里的一条原始信号。 */
export interface SignalRow {
  id: number
  sourceType: string
  serviceName: string
  title: string | null
  message: string | null
  errorType: string | null
  eventCategory: string
  /** 采集时的本地时间，与系统预警页一致。 */
  occurredAt: string
  createdAt: string
  traceId: string | null
  requestId: string | null
}

export interface SignalBatchItem extends SignalRecordState {
  id: number
  incidentId: number
  position: number
  findingKey: string | null
  fingerprint: string
  serviceName: string
  verificationResult: SignalVerificationResult | null
  summary: string | null
}

export interface SignalBatch {
  id: number
  businessLineCode: string
  environmentCode: string
  agentId: string
  agentName: string | null
  conversationId: string | null
  sourceRef: string
  incidentCount: number
  status: SignalBatchStatus
  hasHardSignal: boolean
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  runId: string | null
  reportId: string | null
  fallbackNotifiedAt: string | null
  fallbackReason: string | null
  resultSummary: string | null
  failureReason: string | null
  items: SignalBatchItem[]
}

export interface SignalIncidentDetail {
  incident: SignalIncident
  signals: SignalRow[]
  history: SignalIncident[]
  historyTotal?: number
  otherLines: SignalIncident[]
  currentBatch: SignalBatch | null
}

export interface SignalFingerprint {
  id: number
  businessLineCode: string
  environmentCode: string
  serviceName: string
  fingerprint: string
  signalType: SignalType
  category: SignalCategory
  handlingNote: string | null
  relatedTicketId: number | null
  degraded: boolean
  exceptionClass: string | null
  appFrame: string | null
  loggerName: string | null
  messageTemplate: string | null
  representativeMessage: string | null
  firstSeenAt: string
  lastSeenAt: string
  totalCount: number
  seenDays: number
  lastIncidentId: number | null
  verifiedCount: number
}

export interface SignalMergeRule {
  id: number
  matchType: 'LOGGER' | 'EXCEPTION' | string
  matchValue: string
  /** JSON：[[正则, 替换], ...]，对原文再做一组替换。 */
  extraReplacements: string | null
  /** 直接指定的消息模板。 */
  fixedTemplate: string | null
  enabled: boolean
  origin: 'MANUAL' | 'FEEDBACK' | 'SEED' | string
  remark: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export interface SignalMergeRulePayload {
  matchType: 'LOGGER' | 'EXCEPTION' | ''
  matchValue: string
  extraReplacements: string
  fixedTemplate: string
  enabled: boolean
  remark: string
}

/** 分流与分发实际生效的参数；业务线没单独设置的取全局默认值。 */
export interface SignalParams {
  newWindowHours: number
  spikeWindowMinutes: number
  spikeThreshold: number
  recurrentQuietDays: number
  chronicDays: number
  chronicStableRatio: number
  stopMinutes: number
  batchWindowSeconds: number
  batchSize: number
  lineSlots: number
  redispatchMinutes: number
  shiftHours: number
  shiftMaxBatches: number
  backlogThreshold: number
  fallbackMinutes: number
  globalSlots: number
  hardSignalTypes: string[]
}

export interface SignalConfig {
  id: number
  businessLineCode: string
  businessLineName: string | null
  environmentCode: string
  enabled: boolean
  agentId: string | null
  agentName: string | null
  /** 硬信号直通：xxljob 失败、批次兜底等不经报告直接通报值班人。 */
  directNotifyEnabled: boolean
  hardSignalTypes: string | null
  /** 以下为空表示沿用全局默认值。 */
  newWindowHours: number | null
  spikeWindowMinutes: number | null
  spikeThreshold: number | null
  recurrentQuietDays: number | null
  chronicDays: number | null
  chronicStableRatio: number | null
  stopMinutes: number | null
  batchWindowSeconds: number | null
  batchSize: number | null
  lineSlots: number | null
  redispatchMinutes: number | null
  shiftHours: number | null
  shiftMaxBatches: number | null
  backlogThreshold: number | null
  fallbackMinutes: number | null
  remark: string | null
  effective: SignalParams
  createdAt: string
  updatedAt: string
}

export interface SignalConfigPayload {
  businessLineCode: string
  environmentCode: string
  enabled: boolean
  agentId: string | null
  directNotifyEnabled: boolean
  hardSignalTypes: string | null
  newWindowHours: number | null
  spikeWindowMinutes: number | null
  spikeThreshold: number | null
  recurrentQuietDays: number | null
  chronicDays: number | null
  chronicStableRatio: number | null
  stopMinutes: number | null
  batchWindowSeconds: number | null
  batchSize: number | null
  lineSlots: number | null
  redispatchMinutes: number | null
  shiftHours: number | null
  shiftMaxBatches: number | null
  backlogThreshold: number | null
  fallbackMinutes: number | null
  remark: string
}

export interface SignalConfigOptions {
  businessLines: { code: string; name: string; environments: string[] }[]
  agents: { id: string; name: string; ownerName: string; enabled: boolean; scopes: AgentScope[] }[]
  defaults: SignalParams
}

export type SignalSourceType = 'LOG' | 'STATE'
/** 采集方式：定时采集、按需查询、实时推送。 */
export type SignalCollectMode = 'SCHEDULED' | 'ON_DEMAND' | 'PUSH'

export interface SignalSource {
  sourceCode: string
  sourceName: string
  signalType: SignalSourceType
  collectMode: SignalCollectMode
  defaultIntervalSeconds: number | null
  enabled: boolean
  description: string | null
}

export interface SignalSourceStats {
  sourceCode: string
  accepted: number
  duplicates: number
  rejected: number
}

export interface SignalSourcePayload {
  sourceName: string
  signalType: SignalSourceType | ''
  collectMode: SignalCollectMode | ''
  defaultIntervalSeconds: number | null
  enabled: boolean
  description: string
}

/** 应检清单里的一项（任务创建时的快照）。 */
export interface RequiredCheck {
  code: string
  title: string
  severity: string
}

/** 缺项：报告里没有这一项（MISSING），或结论是未验证（NOT_VERIFIED）。 */
export interface MissingCheck {
  code: string
  title: string
  reason: 'MISSING' | 'NOT_VERIFIED' | string
}

/**
 * 巡检任务：信号核实按批次一条，定时巡检与即时派发按轮次各一条。创建时带这条业务线的应检清单快照，
 * 报告提交后按快照逐项对照算缺项；没有缺项时 missing 为 null。
 */
export interface PatrolTask {
  id: number
  taskNo: string
  triggerType: 'SIGNAL' | 'SCHEDULE' | 'MANUAL' | string
  businessLineCode: string
  environmentCode: string
  serviceName: string | null
  windowStart: string | null
  windowEnd: string | null
  requiredChecks: RequiredCheck[]
  dueAt: string | null
  agentId: string | null
  agentName: string | null
  batchId: number | null
  status: string
  missing: MissingCheck[] | null
  runId: string | null
  reportId: string | null
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  /** 例外已回报给巡检负责人、或已确认无需回报的时间；即时派发的任务不回报，恒为空。 */
  exceptionReportedAt: string | null
}

/** 应检清单：每条业务线在每个环境下必须检查的项目。origin 为 INCIDENT 的是从已结案工单回流的提议，默认停用，确认后启用。 */
export interface PatrolRequiredCheck {
  id: number
  businessLineCode: string
  environmentCode: string
  checkCode: string
  category: string
  title: string
  /** 检查参数，JSON 对象文本。 */
  paramsJson: string | null
  evidenceRequirement: string | null
  defaultSeverity: string
  enabled: boolean
  sortOrder: number
  origin: 'MANUAL' | 'INCIDENT' | string
  sourceTicketId: number | null
  proposedBy: string | null
  remark: string | null
  createdBy: string | null
  updatedBy: string | null
  createdAt: string
  updatedAt: string
}

export interface PatrolCheckPayload {
  businessLineCode: string
  environmentCode: string
  checkCode: string
  category: string
  title: string
  params: string
  evidenceRequirement: string
  defaultSeverity: string
  enabled: boolean
  sortOrder: number | null
  remark: string
}

/** 对账里的一条任务：缺项的、失败或超时的。 */
export interface TaskBrief {
  id: number
  taskNo: string
  triggerType: string
  status: string
  dueAt: string | null
  endedAt: string | null
  missing: MissingCheck[] | null
  exceptionReportedAt: string | null
}

/** 巡检负责人名下一条业务线在最近一个窗口里的对账。 */
export interface LineReconcile {
  businessLineCode: string
  environmentCode: string
  subordinateAgentId: string
  subordinateName: string
  requiredChecks: RequiredCheck[]
  schedule: string
  scheduledTasks: number
  reportedTasks: number
  missing: TaskBrief[]
  failedOrOverdue: TaskBrief[]
  activeIncidents: number
  pendingIncidents: number
  unfinishedBatches: number
  openTickets: number
  backlog: boolean
}

export interface PatrolReconcileView {
  superiorAgentId: string
  superiorName: string
  windowHours: number
  since: string
  asOf: string
  lines: LineReconcile[]
}

/** 有下属的数字员工，即巡检负责人。 */
export interface SuperiorOption {
  agentId: string
  agentName: string
  enabled: boolean
  subordinates: number
}

export interface SignalIncidentQuery {
  businessLineCode?: string
  environmentCode?: string
  status?: string
  reason?: string
  serviceName?: string
  keyword?: string
  page?: number
  pageSize?: number
}

export interface MonitorStatusTransition {
  id: number
  monitorType: string
  monitorId: number | null
  objectKey: string
  businessLineCode: string
  environmentCode: string
  fromStatus: string | null
  toStatus: string
  message: string | null
  occurredAt: string
  incidentId: number | null
  processedAt: string | null
}
