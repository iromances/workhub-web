export type OpsMonitorType = 'XXL_JOB' | 'MQ'

export interface OpsMonitor {
  id: number
  monitorType: OpsMonitorType
  monitorKey: string
  businessLineCode: string
  businessLineName: string
  environmentCode: string
  name: string
  adminBaseUrl: string | null
  username: string | null
  passwordConfigured: boolean
  xxlJobDatabaseName: string | null
  executorAppName: string | null
  jobHandler: string | null
  jobDesc: string | null
  mqTopic: string | null
  mqConsumerGroup: string | null
  mqLagThreshold: number | null
  enabled: boolean
  lastStatus: string | null
  lastStatusName: string
  lastMessage: string | null
  lastCheckedAt: string | null
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface OpsMonitorSaveRequest {
  monitorType: OpsMonitorType
  monitorKey?: string
  businessLineCode: string
  environmentCode: string
  name?: string
  adminBaseUrl?: string
  username?: string
  password?: string
  xxlJobDatabaseName?: string
  executorAppName?: string
  jobHandler?: string
  jobDesc?: string
  mqTopic?: string
  mqConsumerGroup?: string
  mqLagThreshold?: number
  enabled: boolean
  remark?: string
}

export interface OpsMonitorCheckResult {
  id: number
  monitorType: OpsMonitorType
  monitorKey: string
  status: string
  message: string
  checkedAt: string
  detail: Record<string, unknown>
}

export interface XxlJobFailedJob {
  executorAppName: string
  jobId: number
  jobDesc: string
  author: string
  executorHandler: string
  triggerStatus: number
  failureType: string
  failureTypeName: string
  logId: number
  triggerTime: string
  triggerCode: number
  triggerMsg: string
  handleTime: string
  handleCode: number
  handleMsg: string
}

export interface XxlJobExecutor {
  appName: string
  title: string
}

export interface XxlJobDashboard {
  id: number
  monitorKey: string
  businessLineCode: string
  environmentCode: string
  name: string
  xxlJobDatabaseName: string
  status: string
  message: string
  checkedAt: string
  executorCount: number
  jobCount: number
  enabledJobCount: number
  disabledJobCount: number
  triggerCount: number
  triggerRunningCount: number
  triggerSuccessCount: number
  triggerFailedCount: number
  reportUpdatedAt: string
  failedJobCount: number
  failedJobPage: number
  failedJobPageSize: number
  failedJobs: XxlJobFailedJob[]
}

export interface XxlJobLogPage {
  id: number
  monitorKey: string
  businessLineCode: string
  environmentCode: string
  name: string
  xxlJobDatabaseName: string
  status: string
  message: string
  checkedAt: string
  total: number
  page: number
  pageSize: number
  logs: XxlJobFailedJob[]
}

export interface MqDatabaseStats {
  databaseName: string
  sendTotalCount: number
  sendSuccessCount: number
  sendFailedCount: number
  sendPendingCount: number
  receiveTotalCount: number
  receiveSuccessCount: number
  receiveFailedCount: number
  latestActivityAt: string | null
  errorMessage: string | null
}

export type MqLogType = 'SENDER' | 'RECEIVER'

export type MqFailureType = 'SEND_FAILED' | 'SEND_STUCK' | 'RECEIVE_ACK_FAILED' | 'RECEIVE_BUSINESS_FAILED'

export interface MqMessage {
  databaseName: string
  logType: MqLogType
  logId: number
  messageId: string
  exchange: string
  routingKey: string
  queue: string
  status: number | null
  failureType: MqFailureType
  failureTypeName: string
  retryCount: number | null
  autoRetry: boolean | null
  dealBusinessSuccess: boolean | null
  occurredAt: string
  createTime: string
  errorMsg: string
}

export interface MqDashboard {
  id: number
  monitorKey: string
  businessLineCode: string
  environmentCode: string
  name: string
  status: string
  message: string
  checkedAt: string | null
  databaseCount: number
  sendTotalCount: number
  sendSuccessCount: number
  sendFailedCount: number
  sendPendingCount: number
  receiveTotalCount: number
  receiveSuccessCount: number
  receiveFailedCount: number
  databaseStats: MqDatabaseStats[]
  failedMessageCount: number
  messagePage: number
  messagePageSize: number
  messages: MqMessage[]
  mqTopic: string | null
  mqConsumerGroup: string | null
  mqLagThreshold: number | null
  remark: string | null
}

export interface MqMessagePage {
  id: number
  monitorKey: string
  businessLineCode: string
  environmentCode: string
  name: string
  status: string
  message: string
  checkedAt: string | null
  total: number
  page: number
  pageSize: number
  messages: MqMessage[]
}

export interface SystemAlertSubsystem {
  id: number
  businessLineCode: string
  environmentCode: string
  subsystemName: string
  serviceName: string
  indexPatterns: string[]
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface SystemAlertSubsystemSaveRequest {
  businessLineCode: string
  environmentCode: string
  subsystemName: string
  serviceName: string
  indexPatterns: string[]
  enabled: boolean
  remark?: string
}

export type SystemAlertWatchMode = 'ALL' | 'SELECTED'

/** 预警范围读日志的地方：ELK 或华为云 LTS（REQ-ac608c0d）。 */
export type SystemAlertLogSourceType = 'ELK' | 'LTS'

/** LTS 来源的读取目标：一个日志流，用「日志组 ID / 日志流 ID」定位。 */
export interface SystemAlertScopeStream {
  id: number | null
  logGroupId: string
  logStreamId: string
}

export interface SystemAlertScopeService {
  id: number | null
  subsystemName: string
  serviceName: string
  enabled: boolean
}

export interface SystemAlertScope {
  id: number
  businessLineCode: string
  environmentCode: string
  watchMode: SystemAlertWatchMode
  services: SystemAlertScopeService[]
  indexPatterns: string[]
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
  /** 不传时后端按 ELK 处理；旧版后端不返回这个字段。 */
  sourceType?: SystemAlertLogSourceType
  logStreams?: SystemAlertScopeStream[]
}

export interface SystemAlertScopeSaveRequest {
  businessLineCode: string
  environmentCode: string
  watchMode: SystemAlertWatchMode
  services: Array<Omit<SystemAlertScopeService, 'id'>>
  indexPatterns: string[]
  enabled: boolean
  remark?: string
  sourceType?: SystemAlertLogSourceType
  logStreams?: Array<Omit<SystemAlertScopeStream, 'id'>>
}

export type SystemAlertEventCategory = 'SYSTEM_ERROR' | 'SLOW_SQL'

export type SystemAlertRuleAction = 'IGNORE' | 'SLOW_SQL' | 'SYSTEM_ERROR'

export type SystemAlertRuleMatchScope = 'MESSAGE' | 'ALL_TEXT'

export type SystemAlertRuleMatchMode = 'ANY' | 'ALL'

export interface SystemAlertRule {
  id: number
  ruleName: string
  action: SystemAlertRuleAction
  matchScope: SystemAlertRuleMatchScope
  matchMode: SystemAlertRuleMatchMode
  keywords: string[]
  priority: number
  enabled: boolean
  remark?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export interface SystemAlertRuleSaveRequest {
  ruleName: string
  action: SystemAlertRuleAction
  matchScope: SystemAlertRuleMatchScope
  matchMode: SystemAlertRuleMatchMode
  keywords: string[]
  priority: number
  enabled: boolean
  remark?: string
}

export interface SystemAlertEvent {
  id: number
  businessLineCode: string
  environmentCode: string
  subsystemName: string | null
  serviceName: string
  level: string
  eventCategory: SystemAlertEventCategory
  title: string | null
  message: string | null
  errorType: string | null
  stackTrace: string | null
  traceId: string | null
  requestId: string | null
  occurredAt: string
  sourceType: string
}

export interface SystemAlertDashboard {
  totalCount: number
  page: number
  pageSize: number
  subsystems: SystemAlertSubsystem[]
  events: SystemAlertEvent[]
}

export interface SystemAlertEventBatchDeleteResponse {
  deletedCount: number
  deletedNotificationCount: number
}

export interface SystemAlertDeleteByMessageRequest {
  messageKeyword: string
}

export interface SystemAlertDeleteByEventRequest {
  eventId: number
}

export interface SystemAlertDeleteAndFilterRequest extends SystemAlertDeleteByMessageRequest {
  businessLineCode?: string
  environmentCode?: string
  serviceName?: string
  level?: string
  eventCategory?: SystemAlertEventCategory
  startTime?: string
  endTime?: string
}

export type SystemAlertCleanupTaskStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED'
export type SystemAlertCleanupTaskType = 'DELETE' | 'DELETE_EXACT_MESSAGE' | 'DELETE_AND_FILTER'

export interface SystemAlertCleanupTask {
  id: number
  taskNo: string
  taskType: SystemAlertCleanupTaskType
  messageKeyword: string
  businessLineCode: string | null
  environmentCode: string | null
  serviceName: string | null
  level: string | null
  eventCategory: SystemAlertEventCategory | null
  startTime: string | null
  endTime: string | null
  status: SystemAlertCleanupTaskStatus
  ruleId: number | null
  maxEventId: number
  processedEventId: number
  deletedEventCount: number
  deletedNotificationCount: number
  errorMessage: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  updatedAt: string
}
