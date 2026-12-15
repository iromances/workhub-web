export type AccountingGranularity = 'HOURLY' | 'DAILY' | 'SCENARIO'
export type AccountingRunStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'WARNING' | 'PARTIAL' | 'FAILED'
export type AccountingResultStatus = 'PASS' | 'WARN' | 'ERROR' | 'FAILED' | 'SKIPPED'
export type AccountingScenarioTypeCode =
  | 'BATCH_WITHHOLD'
  | 'COMPENSATION'
  | 'BUYBACK'
  | 'PAYMENT'
  | 'CLEARING_SETTLE'
  | 'ACCOUNTING_INTEGRITY'

export interface AccountingMonitorConfig {
  id: number
  businessLineCode: string
  businessLineName: string | null
  environmentCode: string
  systemName: string
  displayName: string
  scenarioType: AccountingScenarioTypeCode
  expectedTime: string | null
  checkTime: string
  expectedCountSqlCode: string | null
  expectedFixedCount: number | null
  actualCountSqlCode: string | null
  successCountSqlCode: string | null
  toleranceRate: number
  alertEnabled: boolean
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface AccountingRun {
  id: number
  runNo: string
  idempotencyKey: string
  configId: number
  businessLineCode: string
  businessLineName: string | null
  systemName: string
  displayName: string
  triggerType: 'MANUAL' | 'SCHEDULED' | 'RETRY' | 'AGENT'
  startTime: string | null
  endTime: string | null
  ruleCodes: string | null
  status: AccountingRunStatus
  ruleTotal: number
  passedCount: number
  warningCount: number
  failedCount: number
  skippedCount: number
  anomalyCount: number
  requestedBy: string
  startedAt: string | null
  finishedAt: string | null
  errorMessage: string | null
  createdAt: string
}

export interface AccountingResult {
  id: number
  runId: number
  ruleCode: string
  ruleName: string
  category: string
  granularity: AccountingGranularity
  severity: 'WARN' | 'ERROR'
  status: AccountingResultStatus
  anomalyCount: number
  differenceAmount: number
  sampleJson: string
  message: string | null
  durationMs: number
  createdAt: string
}

export interface AccountingScenarioDimension {
  dimensionCode: string
  name: string
  description: string
}

export interface AccountingScenarioType {
  type: AccountingScenarioTypeCode
  name: string
  description: string
  dimensions: AccountingScenarioDimension[]
}

export interface AccountingDashboardSummary {
  monitorCount: number
  runningCount: number
  successCount: number
  warningCount: number
  errorCount: number
  anomalyCount: number
}

export interface AccountingMonitorStatus {
  config: AccountingMonitorConfig
  latestRun: AccountingRun | null
}

export interface AccountingDashboard {
  summary: AccountingDashboardSummary
  monitors: AccountingMonitorStatus[]
}

export interface AccountingRunDetail {
  run: AccountingRun
  results: AccountingResult[]
}

export type ExpectedCountSource = 'SQL' | 'FIXED'

export interface AccountingMonitorSaveRequest {
  businessLineCode: string
  environmentCode: string
  systemName: string
  displayName: string
  scenarioType: AccountingScenarioTypeCode
  expectedTime?: string | null
  checkTime: string
  expectedCountSqlCode?: string | null
  expectedFixedCount?: number | null
  actualCountSqlCode: string | null
  successCountSqlCode?: string | null
  toleranceRate: number
  alertEnabled: boolean
  enabled: boolean
  remark?: string
}

export interface AccountingManualRunRequest {
  configId: number
  checkDate?: string | null
  requestKey: string
}

// ===== REQ-7f26a063：规则组管理与 SQL 模板 =====

export interface AccountingRuleCheck {
  id: string
  name: string
  severity: 'WARN' | 'ERROR' | string
  note: string
  enabled: boolean
}

export interface AccountingRuleFamily {
  code: string
  name: string
  description: string | null
  batchSize: number
  sourceType: 'BUILTIN' | 'CUSTOM' | string
  enabled: boolean
  deleted: boolean
  sortOrder: number
  checks: AccountingRuleCheck[]
  sqlCodes: string[]
}

export interface AccountingSqlTemplateItem {
  purpose: string
  familyCode: string | null
  suffix: string | null
  sqlCode: string
  templateId: number | null
  name: string | null
  description: string | null
  sqlTemplate: string | null
  paramDesc: string | null
  enabled: boolean
}

export interface AccountingFamilyCheckInput {
  id: string
  name: string
  severity: 'WARN' | 'ERROR'
  note?: string | null
}

export interface AccountingFamilyCreateRequest {
  code: string
  name: string
  description?: string | null
  batchSize: number
  checks: AccountingFamilyCheckInput[]
  sql: { bounds: string; summary: string; sample: string }
}

export interface AccountingFamilyEditRequest {
  name: string
  description?: string | null
  batchSize: number
  checks: AccountingFamilyCheckInput[]
}
