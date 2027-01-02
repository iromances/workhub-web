import type { AxiosResponse } from 'axios'
import http from './http'
import type { PatrolActionResult, PatrolDetail, PatrolMetrics, PatrolPage, PatrolPreview, PatrolQuery, TicketSeverity } from '@/types/patrol-assessment'
import type { ApiResponse } from '@/types/http'
import type {
  NotifyPolicy,
  NotifyPolicyPayload,
  OncallRosterEntry,
  OncallRosterPayload,
  PatrolConfigOptions,
  PatrolSeverityStandard,
  TicketDashboardOptions,
  TicketDashboardOverview,
  TicketDashboardQuery,
  TicketDashboardTrend,
} from '@/types/patrol'

async function unwrap<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) {
    throw new Error(response.data.message || '操作未完成')
  }
  return response.data.data
}

/** 值班与责任表与通报策略共用的下拉选项。 */
export const fetchPatrolConfigOptions = () =>
  unwrap(http.get<ApiResponse<PatrolConfigOptions>>('/ops/oncall-roster/options'))

export const fetchOncallRoster = (businessLineCode?: string) =>
  unwrap(http.get<ApiResponse<OncallRosterEntry[]>>('/ops/oncall-roster', { params: { businessLineCode } }))

export const createOncallRoster = (payload: OncallRosterPayload) =>
  unwrap(http.post<ApiResponse<OncallRosterEntry>>('/ops/oncall-roster', payload))

/** 六项都可以改；业务线、环境、角色、用户是唯一键，改成与另一条记录都相同会被后端拒绝。 */
export const updateOncallRoster = (id: number, payload: OncallRosterPayload) =>
  unwrap(http.put<ApiResponse<OncallRosterEntry>>(`/ops/oncall-roster/${id}`, payload))

export const deleteOncallRoster = (id: number) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/oncall-roster/${id}`))

const standardPath = '/ops/notify-policy/severity-standard'

export const fetchSeverityStandard = () =>
  unwrap(http.get<ApiResponse<PatrolSeverityStandard>>(standardPath))

export const updateSeverityStandard = (payload: PatrolSeverityStandard) =>
  unwrap(http.put<ApiResponse<PatrolSeverityStandard>>(standardPath, {
    revision: payload.revision, content: payload.content,
  }))

export const fetchNotifyPolicies = (businessLineCode?: string) =>
  unwrap(http.get<ApiResponse<NotifyPolicy[]>>('/ops/notify-policy', { params: { businessLineCode } }))

export const createNotifyPolicy = (payload: NotifyPolicyPayload) =>
  unwrap(http.post<ApiResponse<NotifyPolicy>>('/ops/notify-policy', payload))

/** 业务线、环境、级别也可以改，它们是唯一键，改成与另一条策略都相同会被后端拒绝。 */
export const updateNotifyPolicy = (id: number, payload: NotifyPolicyPayload) =>
  unwrap(http.put<ApiResponse<NotifyPolicy>>(`/ops/notify-policy/${id}`, payload))

export const deleteNotifyPolicy = (id: number) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/notify-policy/${id}`))

/** 巡检中心只需要业务线与环境，避免请求含人员、构建配置的工单选项。 */
export const fetchTicketDashboardOptions = () =>
  unwrap(http.get<ApiResponse<TicketDashboardOptions>>('/iteration-tickets/dashboard/options'))

export const fetchTicketDashboardOverview = (query: TicketDashboardQuery) =>
  unwrap(http.get<ApiResponse<TicketDashboardOverview>>('/iteration-tickets/dashboard/overview', { params: query }))

export const fetchTicketDashboardTrend = (query: TicketDashboardQuery, days: number) =>
  unwrap(http.get<ApiResponse<TicketDashboardTrend>>('/iteration-tickets/dashboard/trend', {
    params: { ...query, days },
  }))

const assessmentPath = '/ops/patrol-assessments'

export const fetchPatrolMetrics = (businessLineCode?: string, environmentCode?: string) =>
  unwrap(http.get<ApiResponse<PatrolMetrics[]>>(`${assessmentPath}/metrics`, { params: { businessLineCode, environmentCode } }))

export const fetchTicketSeverities = (ids: number[]) =>
  unwrap(http.get<ApiResponse<TicketSeverity[]>>(`${assessmentPath}/ticket-severities`, {
    params: { ticketIds: [...new Set(ids)].join(',') },
  }))

export const fetchPatrolAssessments = (query: PatrolQuery) =>
  unwrap(http.get<ApiResponse<PatrolPage>>(assessmentPath, {
    params: { ...query, incidentIds: query.incidentIds?.join(',') },
  }))

export const fetchPatrolAssessment = (id: number, beforeVersion?: number) =>
  unwrap(http.get<ApiResponse<PatrolDetail>>(`${assessmentPath}/${id}`, { params: { beforeVersion } }))

export const previewPatrolAssessment = (body: Record<string, unknown>) =>
  unwrap(http.post<ApiResponse<PatrolPreview>>(`${assessmentPath}/preview`, body))

export const submitPatrolAction = (id: number, body: Record<string, unknown>) =>
  unwrap(http.post<ApiResponse<PatrolActionResult>>(`${assessmentPath}/${id}/actions`, body))
