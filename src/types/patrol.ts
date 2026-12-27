import type { IterationTicketOptions, IterationTicketSeverity } from './iteration-ticket'
import type { PatrolLevel } from './patrol-assessment'

/** 数字员工巡检团队问题发现与通报闭环（REQ-8537152e）阶段 1 的类型。 */

/** 值班与责任表的角色：主备值班、值班负责人、研发、业务及专项负责人。 */
export type OncallRole = 'PRIMARY' | 'BACKUP' | 'DEV_OWNER' | 'BIZ_OWNER' | 'DUTY_LEAD' | 'FUND_OWNER' | 'DATA_OWNER'

/** 环境编码大写；空串表示「全部环境」，具体环境的配置优先。 */
export type PatrolEnvironment = string

export interface OncallRosterEntry {
  id: number
  businessLineCode: string
  businessLineName: string
  environmentCode: PatrolEnvironment
  role: OncallRole
  roleLabel: string
  userName: string
  displayName: string
  enabled: boolean
  remark: string | null
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface OncallRosterPayload {
  businessLineCode: string
  environmentCode: PatrolEnvironment
  role: OncallRole | ''
  userName: string
  enabled: boolean
  remark: string
}

export interface SeverityRule {
  id: string
  title: string
  basis: string
  note: string
  exclusion: string
  enabled: boolean
}

export interface SeverityLevel {
  code: PatrolLevel
  label: string
  summary: string
  time: string
  likelihood: string
  rules: SeverityRule[]
}

/** 生产复核标准按版本整体保存，独立于各业务线通报渠道与处置时限。 */
export interface PatrolSeverityStandard {
  revision: number
  content: {
    guidance: string
    riskGuidance: string
    levels: SeverityLevel[]
  }
}

export type NotifyChannel = 'INBOX' | 'WECOM'

/** 通报策略：按业务线、环境、级别配置渠道与时限；时限为空表示不检查。 */
export interface NotifyPolicy {
  policyVersion?: number
  id: number
  businessLineCode: string
  businessLineName: string
  environmentCode: PatrolEnvironment
  severity: IterationTicketSeverity
  channels: NotifyChannel[]
  /** 响应时限（分钟）：到期仍未确认工单即升级。 */
  respondMinutes: number | null
  /** 解决时限（分钟）：到期仍未解决即升级。 */
  resolveMinutes: number | null
  /** 同一问题的静默小时数；为空取服务端默认值。 */
  suppressHours: number | null
  progressMinutes?: number | null
  calendarVersion?: string | null
  targetType?: string | null
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface NotifyPolicyPayload {
  businessLineCode: string
  environmentCode: PatrolEnvironment
  severity: IterationTicketSeverity | ''
  channels: NotifyChannel[]
  respondMinutes: number | null
  resolveMinutes: number | null
  suppressHours: number | null
  progressMinutes?: number | null
  calendarVersion?: string | null
  targetType?: string | null
}

/** 值班表与通报策略表单的下拉选项：启用的业务线及其环境、平台活跃用户。 */
export interface PatrolConfigOptions {
  businessLines: { code: string; name: string; environments: string[] }[]
  users: { userName: string; displayName: string }[]
  /** 通报策略未填静默小时数时服务端采用的默认值。 */
  defaultSuppressHours: number
}

export type TicketDashboardSeverity = IterationTicketSeverity

/** 当前问题：未关闭工单按级别的数量，以及其中响应超时、解决超时的数量。 */
export interface TicketDashboardSeverityCount {
  severity: TicketDashboardSeverity
  openCount: number
  respondOverdue: number
  resolveOverdue: number
}

export interface TicketDashboardOverview {
  severities: TicketDashboardSeverityCount[]
  openTotal: number
  respondOverdueTotal: number
  resolveOverdueTotal: number
  asOf: string
  timeZone?: string
  scopeVersion?: string
}

/** 趋势按巡检时区的自然日统计；日末未关闭含此前创建、当天仍未关闭的工单。 */
export interface TicketDashboardTrendPoint {
  date: string
  severity: TicketDashboardSeverity
  newCount: number
  closedCount: number
  openCount: number
}

export interface TicketDashboardTrend {
  days: number
  fromDate: string
  toDate: string
  points: TicketDashboardTrendPoint[]
  asOf?: string
  timeZone?: string
  scopeVersion?: string
  legacyHistory?: boolean
  cutoverDate?: string | null
}

export type TicketDashboardOptions = Pick<IterationTicketOptions, 'businessLines'> & { queueDefault?: boolean }

export interface TicketDashboardQuery {
  businessLineCode?: string
  environmentCode?: string
  sourceType?: string
  nature?: string
  handlingStatus?: string
  overdue?: boolean
  asOf?: string
  includeReleased?: boolean
}
