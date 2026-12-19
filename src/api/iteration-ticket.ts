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
