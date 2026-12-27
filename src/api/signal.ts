import type { AxiosResponse } from 'axios'
import http from './http'
import type { ApiResponse, PageResponse } from '@/types/http'
import type {
  MonitorStatusTransition,
  LineReconcile,
  PatrolCheckPayload,
  PatrolReconcileView,
  PatrolRequiredCheck,
  PatrolTask,
  SignalBatch,
  SignalConfig,
  SignalConfigOptions,
  SignalConfigPayload,
  SignalFingerprint,
  SignalIncident,
  SignalIncidentDetail,
  SignalIncidentQuery,
  SignalMergeRule,
  SignalMergeRulePayload,
  SignalSource,
  SignalSourcePayload,
  SignalSourceStats,
  SuperiorOption,
} from '@/types/signal'

async function unwrap<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) {
    throw new Error(response.data.message || '操作未完成')
  }
  return response.data.data
}

// ---- 信号事件 ----

export const fetchSignalIncidents = (query: SignalIncidentQuery) =>
  unwrap(http.get<ApiResponse<PageResponse<SignalIncident>>>('/ops/signal-incidents', { params: query }))

export const fetchSignalIncident = (id: number) =>
  unwrap(http.get<ApiResponse<SignalIncidentDetail>>(`/ops/signal-incidents/${id}`))

export interface SignalTrend {
  start: string
  end: string
  intervalSeconds: number
  counts: number[]
  expectedCount: number
}

export const fetchSignalTrend = (id: number) =>
  unwrap(http.get<ApiResponse<SignalTrend>>(`/ops/signal-incidents/${id}/trend`))

export const fetchSignalHistory = (id: number, page: number) =>
  unwrap(http.get<ApiResponse<PageResponse<SignalIncident>>>(`/ops/signal-incidents/${id}/history`, { params: { page } }))

/** 确认解决当前一轮，保留同指纹再次发生的监测。 */
export const resolveSignalIncident = (id: number, reason: string) =>
  unwrap(http.post<ApiResponse<SignalIncident>>(`/ops/signal-incidents/${id}/resolve`, { reason }))

/** 标为噪声：同一指纹的新信号不再生成事件。 */
export const dismissSignalIncident = (id: number, reason: string) =>
  unwrap(http.post<ApiResponse<SignalIncident>>(`/ops/signal-incidents/${id}/dismiss`, reason ? { reason } : {}))

/** 人工反馈：MERGE 与另一个事件是同一个问题；SPLIT 这里混了两个问题。 */
export const feedbackSignalIncident = (id: number, action: 'MERGE' | 'SPLIT', targetIncidentId: number, note: string) =>
  unwrap(http.post<ApiResponse<SignalMergeRule>>(`/ops/signal-incidents/${id}/feedback`, { action, targetIncidentId, note: note || null }))

export const fetchSignalBatches = (query: { businessLineCode?: string; environmentCode?: string; status?: string; page?: number; pageSize?: number }) =>
  unwrap(http.get<ApiResponse<PageResponse<SignalBatch>>>('/ops/signal-incidents/batches', { params: query }))

export const fetchSignalBatch = (id: number) =>
  unwrap(http.get<ApiResponse<SignalBatch>>(`/ops/signal-incidents/batches/${id}`))

export const fetchPatrolTasks = (query: { triggerType?: string; businessLineCode?: string; environmentCode?: string; status?: string; page?: number; pageSize?: number }) =>
  unwrap(http.get<ApiResponse<PageResponse<PatrolTask>>>('/ops/signal-incidents/tasks', { params: query }))

export const fetchSignalFingerprints = (query: { businessLineCode?: string; environmentCode?: string; category?: string; keyword?: string; page?: number; pageSize?: number }) =>
  unwrap(http.get<ApiResponse<PageResponse<SignalFingerprint>>>('/ops/signal-incidents/fingerprints', { params: query }))

/** 改归类（UNKNOWN、NOISE、KNOWN_ISSUE）与处置说明；标为噪声会顺带关闭同指纹的未结束事件。 */
export const categorizeSignalFingerprint = (id: number, category: string, handlingNote: string) =>
  unwrap(http.put<ApiResponse<SignalFingerprint>>(`/ops/signal-incidents/fingerprints/${id}`, { category, handlingNote: handlingNote || null }))

export const fetchSignalMergeRules = () =>
  unwrap(http.get<ApiResponse<SignalMergeRule[]>>('/ops/signal-incidents/merge-rules'))

export const createSignalMergeRule = (payload: SignalMergeRulePayload) =>
  unwrap(http.post<ApiResponse<SignalMergeRule>>('/ops/signal-incidents/merge-rules', payload))

export const updateSignalMergeRule = (id: number, payload: SignalMergeRulePayload) =>
  unwrap(http.put<ApiResponse<SignalMergeRule>>(`/ops/signal-incidents/merge-rules/${id}`, payload))

export const deleteSignalMergeRule = (id: number) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/signal-incidents/merge-rules/${id}`))

export const fetchMonitorStatusTransitions = (query: { monitorType?: string; businessLineCode?: string; environmentCode?: string; limit?: number }) =>
  unwrap(http.get<ApiResponse<MonitorStatusTransition[]>>('/ops/signal-incidents/transitions', { params: query }))

// ---- 信号配置与信号源 ----

export const fetchSignalConfigs = () =>
  unwrap(http.get<ApiResponse<SignalConfig[]>>('/ops/signal-config'))

export const fetchSignalConfigOptions = () =>
  unwrap(http.get<ApiResponse<SignalConfigOptions>>('/ops/signal-config/options'))

export const createSignalConfig = (payload: SignalConfigPayload) =>
  unwrap(http.post<ApiResponse<SignalConfig>>('/ops/signal-config', payload))

export const updateSignalConfig = (id: number, payload: SignalConfigPayload) =>
  unwrap(http.put<ApiResponse<SignalConfig>>(`/ops/signal-config/${id}`, payload))

export const deleteSignalConfig = (id: number) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/signal-config/${id}`))

export const fetchSignalSources = () =>
  unwrap(http.get<ApiResponse<SignalSource[]>>('/ops/signal-sources'))

export const fetchSignalSourceStats = () =>
  unwrap(http.get<ApiResponse<SignalSourceStats[]>>('/ops/signal-sources/stats'))

export const createSignalSource = (code: string, payload: SignalSourcePayload) =>
  unwrap(http.post<ApiResponse<SignalSource>>(`/ops/signal-sources/${encodeURIComponent(code)}`, payload))

export const updateSignalSource = (code: string, payload: SignalSourcePayload) =>
  unwrap(http.put<ApiResponse<SignalSource>>(`/ops/signal-sources/${encodeURIComponent(code)}`, payload))

export const deleteSignalSource = (code: string) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/signal-sources/${encodeURIComponent(code)}`))

// ---- 应检清单与巡检对账 ----

/** pendingOnly 为真时只看从已结案工单回流、等人确认的提议。 */
export const fetchPatrolChecks = (query: { businessLineCode?: string; environmentCode?: string; pendingOnly?: boolean }) =>
  unwrap(http.get<ApiResponse<PatrolRequiredCheck[]>>('/ops/patrol-checks', { params: query }))

export const createPatrolCheck = (payload: PatrolCheckPayload) =>
  unwrap(http.post<ApiResponse<PatrolRequiredCheck>>('/ops/patrol-checks', payload))

export const updatePatrolCheck = (id: number, payload: PatrolCheckPayload) =>
  unwrap(http.put<ApiResponse<PatrolRequiredCheck>>(`/ops/patrol-checks/${id}`, payload))

/** 确认回流的提议：启用它，之后的巡检任务把它计入应检清单。 */
export const confirmPatrolCheck = (id: number) =>
  unwrap(http.post<ApiResponse<PatrolRequiredCheck>>(`/ops/patrol-checks/${id}/confirm`))

export const deletePatrolCheck = (id: number) =>
  unwrap(http.delete<ApiResponse<void>>(`/ops/patrol-checks/${id}`))

/** 有下属的数字员工（巡检负责人）。 */
export const fetchPatrolSuperiors = () =>
  unwrap(http.get<ApiResponse<SuperiorOption[]>>('/ops/patrol-tasks/superiors'))

/** 负责人名下每条业务线最近一个窗口的对账；hours 不传取默认窗口。 */
export const fetchPatrolReconcile = (agentId: string, hours?: number) =>
  unwrap(http.get<ApiResponse<PatrolReconcileView>>('/ops/patrol-tasks/reconcile', { params: hours ? { agentId, hours } : { agentId } }))
