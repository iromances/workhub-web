import type { AxiosResponse } from 'axios'
import http from './http'
import { useAuthStore } from '@/stores/auth'
import type { ApiResponse, PageResponse } from '@/types/http'
import type { AgentChatActivity, AgentConfiguration, AgentConversation, AgentConversationDetail, AgentConversationTurn, AgentDefinition, AgentDeliverable, AgentIssue, AgentMemoryEntry, AgentMemorySaveRequest, AgentOptions, AgentRun, AgentRunDetail, AgentRunAcceptance, AgentRunReconciliation, AgentRunReconciliationRequest, AgentRunReconciliationResult, AgentSchedule, AgentTask, AgentTaskSpecification } from '@/types/agent'

async function data<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) throw new Error(response.data.message || '操作未完成')
  return response.data.data
}
const segment = encodeURIComponent
export const fetchAgentOptions = () => data(http.get<ApiResponse<AgentOptions>>('/agents/options'))
export const fetchAgents = (page: number) => data(http.get<ApiResponse<PageResponse<AgentDefinition>>>('/agents', { params: { page, pageSize: 20 } }))
export const fetchAgent = (id: string) => data(http.get<ApiResponse<AgentDefinition>>(`/agents/${segment(id)}`))
export const saveAgent = (id: string | null, expectedVersion: number | null, configuration: AgentConfiguration) => id
  ? data(http.put<ApiResponse<AgentDefinition>>(`/agents/${segment(id)}`, { expectedVersion, configuration }))
  : data(http.post<ApiResponse<AgentDefinition>>('/agents', { expectedVersion, configuration }))
export const setAgentEnabled = (agent: AgentDefinition, enabled: boolean) => data(http.post<ApiResponse<AgentDefinition>>(`/agents/${segment(agent.id)}/${enabled ? 'enable' : 'disable'}`, { expectedVersion: agent.version }))
export const deleteAgent = (agent: AgentDefinition) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agent.id)}`, { params: { expectedVersion: agent.version } }))
/** 职责执行任务：数字员工唯一的常设执行配置；员工还没有时由后端认领存量任务或补建。 */
export const fetchAgentDutyTask = (agentId: string) => data(http.get<ApiResponse<AgentTask>>(`/agents/${segment(agentId)}/duty-task`))
export const updateAgentTask = (task: AgentTask, specification: AgentTaskSpecification, schedule: AgentSchedule) =>
  data(http.put<ApiResponse<AgentTask>>(`/agent-tasks/${segment(task.id)}`, { expectedVersion: task.version, specification, schedule }))
export const runAgentTask = (task: AgentTask, requestKey: string) => data(http.post<ApiResponse<AgentRun>>(`/agent-tasks/${segment(task.id)}/run`, { expectedVersion: task.version, requestKey }))
export const fetchAgentRuns = (agentId: string, page: number) => data(http.get<ApiResponse<PageResponse<AgentRun>>>(`/agents/${segment(agentId)}/runs`, { params: { page, pageSize: 5 } }))
export const fetchAgentRun = (taskId: string, runId: string) => data(http.get<ApiResponse<AgentRunDetail>>(`/agent-tasks/${segment(taskId)}/runs/${segment(runId)}`))
export const cancelAgentRun = (run: AgentRun) => data(http.post<ApiResponse<AgentRun>>(`/agent-tasks/${segment(run.taskId)}/runs/${segment(run.id)}/cancel`, { expectedVersion: run.version }))
export const retryAgentRun = (run: AgentRun, requestKey: string) => data(http.post<ApiResponse<AgentRun>>(`/agent-tasks/${segment(run.taskId)}/runs/${segment(run.id)}/retry`, { expectedVersion: run.version, requestKey }))
export const replyToAgentRun = (run: AgentRun, requestKey: string, message: string) => data(http.post<ApiResponse<AgentRun>>(`/agent-tasks/${segment(run.taskId)}/messages`, { runId: run.id, expectedVersion: run.version, requestKey, message }))

export const fetchAgentRunAcceptance = (taskId: string, runId: string) => data(http.get<ApiResponse<AgentRunAcceptance>>(`/agent-tasks/${segment(taskId)}/runs/${segment(runId)}/acceptance`))

export const deleteAgentRun = (taskId: string, run: AgentRun) =>
  data(http.delete<ApiResponse<null>>(`/agent-tasks/${segment(taskId)}/runs/${segment(run.id)}`, { params: { expectedVersion: run.version } }))

export const fetchAgentRunReconciliation = (taskId: string, runId: string) => data(http.get<ApiResponse<AgentRunReconciliation>>(`/agent-tasks/${segment(taskId)}/runs/${segment(runId)}/reconciliation`))
export const reconcileAgentRun = (taskId: string, runId: string, request: AgentRunReconciliationRequest) => data(http.post<ApiResponse<AgentRunReconciliationResult>>(`/agent-tasks/${segment(taskId)}/runs/${segment(runId)}/reconciliation`, request))

export const fetchAgentIssues = (params: { runId?: string; status?: string; domain?: string; agentId?: string; limit?: number }) =>
  data(http.get<ApiResponse<AgentIssue[]>>('/agent-issues', { params }))

export const fixAgentIssues = (issueIds: string[]) =>
  data(http.post<ApiResponse<AgentIssue[]>>('/agent-issues/fix', { issueIds }))
export const reviewAgentIssue = (issue: AgentIssue, decision: 'APPROVE' | 'REJECT', note: string) =>
  data(http.put<ApiResponse<AgentIssue>>(`/agent-issues/${segment(issue.id)}`, { expectedVersion: issue.version, decision, note }))
export const deployAgentIssue = (issue: AgentIssue, outcome: 'PASS' | 'FAIL') =>
  data(http.post<ApiResponse<AgentIssue>>(`/agent-issues/${segment(issue.id)}/deploy`, { outcome }))

export const fetchStructuredAgentReport = (agentId: string, runId: string) => data(http.get<ApiResponse<{ available: boolean; report?: import('@/types/agentReport').StructuredReport }>>(`/agents/${segment(agentId)}/runs/${segment(runId)}/report`))

/** ===== 会话、消息、记忆与交付物（REQ-5e0a9e11 design §3，路径前缀 /api/agents/{agentId}）===== */
export interface AgentConversationListQuery { keyword?: string; page?: number; pageSize?: number }

export const fetchAgentConversations = (agentId: string, query: AgentConversationListQuery = {}) =>
  data(http.get<ApiResponse<PageResponse<AgentConversation>>>(`/agents/${segment(agentId)}/conversations`, {
    params: { keyword: query.keyword?.trim() || undefined, page: query.page ?? 1, pageSize: query.pageSize ?? 20 },
  }))
/** 新建会话：返回会话详情（消息分页为空）。 */
export const createAgentConversation = (agentId: string) =>
  data(http.post<ApiResponse<AgentConversationDetail>>(`/agents/${segment(agentId)}/conversations`))
/** 消息倒序分页（新→旧）；beforeOrdinal 取上一页最旧一条的 ordinal。 */
export const fetchAgentConversation = (agentId: string, conversationId: string, query: { beforeOrdinal?: number; size?: number } = {}) =>
  data(http.get<ApiResponse<AgentConversationDetail>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}`, {
    params: { beforeOrdinal: query.beforeOrdinal, size: query.size ?? 50 },
  }))
/** 删除会话须带会话的乐观锁版本（列表与详情都会给出）。 */
export const deleteAgentConversation = (agentId: string, conversationId: string, expectedVersion: number) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}`, { params: { expectedVersion } }))
/** 发送消息：1–12000 字符；返回用户消息、空的员工消息和排队中的运行。 */
export const sendAgentConversationMessage = (agentId: string, conversationId: string, content: string, requestKey: string) =>
  data(http.post<ApiResponse<AgentConversationTurn>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}/messages`, { content, requestKey }))
/** 重发：只对最后一条已失败或已停止的员工消息生效，原消息换新运行。 */
export const retryAgentConversationMessage = (agentId: string, conversationId: string, messageId: string, requestKey: string) =>
  data(http.post<ApiResponse<AgentConversationTurn>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}/messages/${segment(messageId)}/retry`, { requestKey }))

export const fetchAgentMemory = (agentId: string) =>
  data(http.get<ApiResponse<AgentMemoryEntry[]>>(`/agents/${segment(agentId)}/memory`))
export const createAgentMemoryEntry = (agentId: string, entry: AgentMemorySaveRequest) =>
  data(http.post<ApiResponse<AgentMemoryEntry>>(`/agents/${segment(agentId)}/memory`, entry))
export const updateAgentMemoryEntry = (agentId: string, name: string, entry: AgentMemorySaveRequest) =>
  data(http.put<ApiResponse<AgentMemoryEntry>>(`/agents/${segment(agentId)}/memory/${segment(name)}`, entry))
export const deleteAgentMemoryEntry = (agentId: string, name: string) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agentId)}/memory/${segment(name)}`))

/** HTML 交付物预览：取回内容生成对象 URL，由调用方在 sandbox iframe 中展示并负责 revoke。 */
export async function fetchAgentDeliverableObjectUrl(agentId: string, runId: string, deliverableId: string): Promise<string> {
  const base = import.meta.env.VITE_API_BASE_URL
  const response = await fetch(`${base}/agents/${segment(agentId)}/runs/${segment(runId)}/deliverables/${segment(deliverableId)}/content`, {
    headers: { Authorization: bearerHeader() },
  })
  if (!response.ok) {
    let message = `预览未完成（${response.status}）`
    try {
      const payload = await response.json() as { message?: string }
      if (payload?.message) message = payload.message
    } catch { /* 非 JSON 错误体沿用状态码提示 */ }
    throw new Error(message)
  }
  return URL.createObjectURL(await response.blob())
}

/** 交付物内容为二进制流且鉴权沿用 Bearer 头，不能走 axios 的 JSON 通道。 */
export async function downloadAgentDeliverable(agentId: string, runId: string, deliverable: AgentDeliverable): Promise<void> {
  const base = import.meta.env.VITE_API_BASE_URL
  const response = await fetch(`${base}/agents/${segment(agentId)}/runs/${segment(runId)}/deliverables/${segment(deliverable.id)}/content`, {
    headers: { Authorization: bearerHeader() },
  })
  if (!response.ok) {
    let message = `下载未完成（${response.status}）`
    try {
      const payload = await response.json() as { message?: string }
      if (payload?.message) message = payload.message
    } catch { /* 非 JSON 错误体沿用状态码提示 */ }
    throw new Error(message)
  }
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = deliverable.filename || 'deliverable'
  link.click()
  URL.revokeObjectURL(url)
}

function bearerHeader(): string {
  const authStore = useAuthStore()
  return authStore.token ? `Bearer ${authStore.token}` : ''
}

/** ===== 对话流（SSE）：EventSource 不能携带 Authorization 头，用 fetch 读取流自实现。 ===== */
export type AgentConversationStreamEvent =
  | { type: 'snapshot'; messageId: string; text: string; status: string; activities: AgentChatActivity[] }
  | { type: 'delta'; messageId: string; text: string }
  | { type: 'activity'; messageId: string; activity: AgentChatActivity }
  | { type: 'done'; messageId: string; status: string }
  | { type: 'error'; message: string }

export interface AgentConversationStreamSession { close(): void }

export interface AgentConversationStreamListener {
  onEvent(event: AgentConversationStreamEvent): void
  /** 收到 done 事件，轮次已结束；随后服务端结束连接。 */
  onDone(): void
  /** 连接建立失败、中断、收到 error 事件或流意外结束；调用方应降级为轮询。 */
  onFailure(cause: unknown): void
}

export function subscribeAgentConversationStream(
  agentId: string,
  conversationId: string,
  query: { runId?: string; after?: number },
  listener: AgentConversationStreamListener,
): AgentConversationStreamSession {
  const controller = new AbortController()
  let finished = false
  void (async () => {
    try {
      const params = new URLSearchParams()
      if (query.runId) params.set('runId', query.runId)
      if (query.after !== undefined) params.set('after', String(query.after))
      const base = import.meta.env.VITE_API_BASE_URL
      const response = await fetch(`${base}/agents/${segment(agentId)}/conversations/${segment(conversationId)}/stream?${params.toString()}`, {
        headers: { Authorization: bearerHeader(), Accept: 'text/event-stream' },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok || !response.body) throw new Error(`流连接建立失败（${response.status}）`)
      await readEventStream(response.body, frame => {
        if (finished) return
        const payload = parseFrameData(frame.data)
        if (frame.event === 'snapshot') {
          listener.onEvent({ type: 'snapshot', messageId: text(payload.messageId), text: text(payload.text), status: text(payload.status), activities: activities(payload.activities) })
        } else if (frame.event === 'delta') {
          listener.onEvent({ type: 'delta', messageId: text(payload.messageId), text: text(payload.text) })
        } else if (frame.event === 'activity') {
          listener.onEvent({ type: 'activity', messageId: text(payload.messageId), activity: oneActivity(payload) })
        } else if (frame.event === 'done') {
          finished = true
          listener.onEvent({ type: 'done', messageId: text(payload.messageId), status: text(payload.status) })
          listener.onDone()
          controller.abort()
        } else if (frame.event === 'error') {
          listener.onEvent({ type: 'error', message: text(payload.message) || '流连接错误' })
          throw new Error(text(payload.message) || '流连接错误')
        }
        // 其余事件（含心跳注释帧与 message 默认事件）忽略。
      })
      if (!finished) listener.onFailure(new Error('流连接已结束'))
    } catch (cause) {
      if (finished || controller.signal.aborted) return
      listener.onFailure(cause)
    }
  })()
  return { close: () => controller.abort() }
}

interface SseFrame { event: string; data: string }

async function readEventStream(body: ReadableStream<Uint8Array>, onFrame: (frame: SseFrame) => void): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const dispatch = (block: string) => {
    let event = ''
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    }
    if (data.length) onFrame({ event: event || 'message', data: data.join('\n') })
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n')
    let boundary = buffer.indexOf('\n\n')
    while (boundary >= 0) {
      dispatch(buffer.slice(0, boundary))
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')
    }
  }
  dispatch(buffer + decoder.decode())
}

function parseFrameData(raw: string): Record<string, unknown> {
  if (!raw) return {}
  try { return JSON.parse(raw) as Record<string, unknown> } catch { return {} }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function oneActivity(payload: Record<string, unknown>): AgentChatActivity {
  return {
    kind: text(payload.kind),
    label: text(payload.label),
    detail: typeof payload.detail === 'string' ? payload.detail : null,
  }
}

function activities(value: unknown): AgentChatActivity[] {
  return Array.isArray(value) ? value.map(oneActivity) : []
}
