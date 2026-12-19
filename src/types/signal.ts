import type { AgentScope } from './agent'

/** 数字员工巡检团队问题发现与通报闭环（REQ-8537152e）阶段 2 的类型：信号事件、批次、指纹字典、归并特例、信号配置与信号源。 */

/** 日志类（错误日志）或状态类（监测状态翻转）。 */
export type SignalType = 'LOG' | 'STATE'

export type SignalIncidentStatus = 'ACTIVE' | 'STOPPED' | 'DISMISSED'

/** 分流判定的原因：为什么派人或为什么不派。 */
export type SignalIncidentReason = 'HARD_SIGNAL' | 'SPIKE' | 'KNOWN' | 'NEW' | 'RECURRENT' | 'STEADY' | 'NONE'

export type SignalVerificationResult = 'RESOLVED' | 'UNRESOLVED' | 'UNVERIFIED'

export type SignalCategory = 'UNKNOWN' | 'NOISE' | 'KNOWN_ISSUE'

export type SignalBatchStatus = 'QUEUED' | 'RUNNING' | 'REPORTED' | 'FAILED' | 'CANCELLED'

export interface SignalIncident {
  id: number
  signalType: SignalType
  sourceCode: string | null
  monitorType: string | null
  objectKey: string | null
  fingerprint: string
  businessLineCode: string
  environmentCode: string
  serviceName: string
  status: SignalIncidentStatus
  reason: SignalIncidentReason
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

export interface SignalBatchItem {
  id: number
  incidentId: number
  position: number
  findingKey: string | null
  fingerprint: string
  serviceName: string
  status: SignalIncidentStatus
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

/** 巡检任务记录：信号触发的核实批次各一条；定时巡检与即时回报在阶段 3 纳入。 */
export interface PatrolTask {
  id: number
  taskNo: string
  triggerType: 'SCHEDULE' | 'SIGNAL' | 'MANUAL' | string
  businessLineCode: string
  environmentCode: string
  serviceName: string | null
  windowStart: string | null
  windowEnd: string | null
  requiredChecksJson: string | null
  dueAt: string | null
  agentId: string | null
  batchId: number | null
  status: string
  missingJson: string | null
  runId: string | null
  reportId: string | null
  createdAt: string
  startedAt: string | null
  endedAt: string | null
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
