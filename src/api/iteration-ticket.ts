import type { AxiosResponse } from 'axios'
import http from './http'
import type { ApiResponse } from '@/types/http'
import type {
  IterationTicket,
  IterationTicketAiTriggerPayload,
  IterationTicketCreatePayload,
  IterationTicketOptions,
  IterationTicketPage,
  IterationTicketQuery,
  IterationTicketTransitionPayload,
  IterationTicketUpdatePayload,
  TicketRecheck,
  TicketRecheckView,
} from '@/types/iteration-ticket'

async function unwrap<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) {
    throw new Error(response.data.message || '操作未完成')
  }
  return response.data.data
}

export const fetchIterationTickets = (query: IterationTicketQuery = {}) =>
  unwrap(http.get<ApiResponse<IterationTicketPage>>('/iteration-tickets', { params: query }))

export const fetchIterationTicketOptions = () =>
  unwrap(http.get<ApiResponse<IterationTicketOptions>>('/iteration-tickets/options'))

export const fetchIterationTicketDetail = (id: number) =>
  unwrap(http.get<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}`))

export const createIterationTicket = (payload: IterationTicketCreatePayload) =>
  unwrap(http.post<ApiResponse<IterationTicket>>('/iteration-tickets', payload))

export const updateIterationTicket = (id: number, payload: IterationTicketUpdatePayload) =>
  unwrap(http.put<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}`, payload))

export const transitionIterationTicket = (id: number, payload: IterationTicketTransitionPayload) =>
  unwrap(http.post<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}/transition`, payload))

export const runIterationTicketSubmitTestReview = (id: number, expectedVersion: number) =>
  unwrap(http.post<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}/submit-test/review`, { expectedVersion }))

/** 确认工单（REQ-8537152e）：不改变主状态，只记录确认人与时间，响应超时的升级到此为止。 */
export const acknowledgeIterationTicket = (id: number, expectedVersion: number) =>
  unwrap(http.post<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}/acknowledge`, { expectedVersion }))

export const triggerIterationTicketAiStage = (id: number, payload: IterationTicketAiTriggerPayload) =>
  unwrap(http.post<ApiResponse<IterationTicket>>(`/iteration-tickets/${id}/ai-trigger`, payload))

/** 一张工单的复查情况（REQ-8537152e）：轮次、通过与恢复时间、每一轮的结论。 */
export const fetchIterationTicketRechecks = (id: number) =>
  unwrap(http.get<ApiResponse<TicketRecheckView>>(`/iteration-tickets/${id}/rechecks`))

/** 手动发起一轮复查：triggerStatus 不传取工单当前的状态；同一触发点只起一次。 */
export const triggerIterationTicketRecheck = (id: number, triggerStatus?: string) =>
  unwrap(http.post<ApiResponse<TicketRecheck>>(`/iteration-tickets/${id}/rechecks`, triggerStatus ? { triggerStatus } : {}))

/** 把已上线、已关闭的巡检工单的签名提议为应检项：一律停用，等人在应检清单里确认后才生效。 */
export const proposeIterationTicketCheck = (id: number) =>
  unwrap(http.post<ApiResponse<void>>(`/iteration-tickets/${id}/propose-check`))
