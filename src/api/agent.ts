import type { AxiosResponse } from 'axios'
import http from './http'
import { useAuthStore } from '@/stores/auth'
import type { ApiResponse, PageResponse } from '@/types/http'
import type { AgentChatFeedback, AgentProcessPage, AgentProcessStep } from '@/types/agent'
import type { AgentChatActivity, AgentConfigurationInput, AgentConfigurationModels, AgentConversation, AgentConversationDetail, AgentConversationModelUpdate, AgentConversationTurn, AgentDefinition, AgentDeliverable, AgentIntegrationBindingView, AgentIntegrationBindings, AgentIntegrationIdentities, AgentIntegrationIdentity, AgentIntegrationIdentityRequest, AgentIntegrationManualBindRequest, AgentIntegrationTask, AgentMemoryEntry, AgentMemorySaveRequest, AgentModelOptions, AgentOptions, AgentOrganization, AgentRelationView, AgentRun, AgentRunDetail, AgentScheduleUpdateRequest, AgentScheduleView, AgentSubordinateRequest } from '@/types/agent'
import type { A2aCredentialCreated, A2aCredentialCreateRequest, A2aCredentialView, A2aServiceSaveRequest, A2aServiceView, A2aSkillCreateRequest, A2aSkillUpdateRequest, A2aSkillView, A2aTaskPage, A2aVersionRequest } from '@/types/agentA2a'

async function data<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) throw new Error(response.data.message || '操作未完成')
  return response.data.data
}
const segment = encodeURIComponent
export const fetchAgentOptions = () => data(http.get<ApiResponse<AgentOptions>>('/agents/options'))
/** 创建与编辑共用的模型目录，编辑时一并读取员工当前生效的选择。 */
export const fetchAgentConfigurationModels = (agentId?: string, forceRefresh = false) =>
  data(http.get<ApiResponse<AgentConfigurationModels>>('/agents/configuration-models', {
    params: { agentId, forceRefresh: forceRefresh || undefined },
  }))
/** 对话页可选模型与推理强度（仅 CLI 接入返回列表）。 */
export const fetchAgentModelOptions = (agentId: string, forceRefresh = false) =>
  data(http.get<ApiResponse<AgentModelOptions>>(`/agents/${segment(agentId)}/model-options`, {
    params: forceRefresh ? { forceRefresh: true } : undefined,
  }))
/** 员工列表：默认每页 20 条；选人场景可放大到最多 100 条（服务端上限）。 */
export const fetchAgents = (page: number, pageSize = 20) => data(http.get<ApiResponse<PageResponse<AgentDefinition>>>('/agents', { params: { page, pageSize } }))
export const fetchAgent = (id: string) => data(http.get<ApiResponse<AgentDefinition>>(`/agents/${segment(id)}`))
/** 保存员工配置：请求体只有配置版本与配置本身（REQ-33693caf 起没有预警机器人地址）。 */
/** REQ-d3447596：employeeType 不传时创建即私有员工、保存时保持原值；设为平台数字员工仅管理员可用。 */
export const saveAgent = (id: string | null, expectedVersion: number | null, configuration: AgentConfigurationInput,
  employeeType?: AgentDefinition['employeeType']) => id
  ? data(http.put<ApiResponse<AgentDefinition>>(`/agents/${segment(id)}`, { expectedVersion, configuration, employeeType }))
  : data(http.post<ApiResponse<AgentDefinition>>('/agents', { expectedVersion, configuration, employeeType }))
export const setAgentEnabled = (agent: AgentDefinition, enabled: boolean) => data(http.post<ApiResponse<AgentDefinition>>(`/agents/${segment(agent.id)}/${enabled ? 'enable' : 'disable'}`, { expectedVersion: agent.version }))
export const deleteAgent = (agent: AgentDefinition) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agent.id)}`, { params: { expectedVersion: agent.version } }))

/** 员工定时：页面只读取与暂停恢复；周期、时区与定时指令由数字员工在对话里经 update_schedule 设置。 */
export const fetchAgentSchedule = (agentId: string) => data(http.get<ApiResponse<AgentScheduleView>>(`/agents/${segment(agentId)}/schedule`))
export const setAgentScheduleEnabled = (agentId: string, request: AgentScheduleUpdateRequest) =>
  data(http.put<ApiResponse<AgentScheduleView>>(`/agents/${segment(agentId)}/schedule`, request))

/** ===== 组织关系（REQ-2f35ccc2）===== */
/** 员工的上级、下属与近期组织任务；可见性为归属人或 agent:manage（服务端校验）。 */
export const fetchAgentOrganization = (agentId: string) => data(http.get<ApiResponse<AgentOrganization>>(`/agents/${segment(agentId)}/organization`))
/** 给员工添加下属：路径员工为上级。 */
export const addAgentSubordinate = (agentId: string, request: AgentSubordinateRequest) =>
  data(http.post<ApiResponse<AgentRelationView>>(`/agents/${segment(agentId)}/subordinates`, request))
/** 解除关系：从上级或下属任一侧都可以发起。 */
export const removeAgentRelation = (agentId: string, relationId: string) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agentId)}/organization/${segment(relationId)}`))

/** ===== Agent 接入（REQ-f28567e3 一期，Design §3.4）===== */
/** 员工的 Agent 接入状态：绑定详情、所在群与是否开放给接入平台；可见性为归属人或 agent:manage（服务端校验）。 */
export const fetchAgentIntegrationBinding = (agentId: string) => data(http.get<ApiResponse<AgentIntegrationBindingView>>(`/agents/${segment(agentId)}/integration`))
/** 开放或取消开放给接入平台：请求体只有 shared；归属人或 agent:integration:manage 可改（服务端校验）。 */
export const setAgentIntegrationShared = (agentId: string, shared: boolean) =>
  data(http.put<ApiResponse<AgentIntegrationBindingView>>(`/agents/${segment(agentId)}/integration/shared`, { shared }))
/** 该员工的平台任务，新的在前；page 从 1 起，每页 size 条。 */
export const fetchAgentIntegrationTasks = (agentId: string, page: number, size: number) =>
  data(http.get<ApiResponse<PageResponse<AgentIntegrationTask>>>(`/agents/${segment(agentId)}/integration/tasks`, { params: { page, size } }))
/** 全部绑定；需要 agent:integration:manage（服务端校验）。 */
export const fetchAgentIntegrationBindings = () => data(http.get<ApiResponse<AgentIntegrationBindings>>('/agents/integration/bindings'))
/** 试点期手工绑定：接入地址与分身密钥只随请求提交，服务端不回显密钥。 */
export const bindAgentIntegrationManually = (agentId: string, request: AgentIntegrationManualBindRequest) =>
  data(http.post<ApiResponse<AgentIntegrationBindingView>>(`/agents/${segment(agentId)}/integration/bind-manual`, request))
/** 已对应和待对应的平台用户；unmapped 为 true 时带出待对应列表。 */
export const fetchAgentIntegrationIdentities = (unmapped = true) =>
  data(http.get<ApiResponse<AgentIntegrationIdentities>>('/agents/integration/identities', { params: { unmapped } }))
/** 把平台用户对应到 WorkHub 账号；该平台用户或该账号已经对应过时返回 409。 */
export const bindAgentIntegrationIdentity = (userId: string, request: AgentIntegrationIdentityRequest) =>
  data(http.put<ApiResponse<AgentIntegrationIdentity>>(`/agents/integration/identities/${segment(userId)}`, request))
/** 取消对应。 */
export const unbindAgentIntegrationIdentity = (userId: string) =>
  data(http.delete<ApiResponse<{ removed: boolean }>>(`/agents/integration/identities/${segment(userId)}`))

/** 轮次详情（过程明细）与停止：轮次属于某个员工，路径带员工标识。 */
export const fetchAgentRun = (agentId: string, runId: string) => data(http.get<ApiResponse<AgentRunDetail>>(`/agents/${segment(agentId)}/runs/${segment(runId)}`))
export const cancelAgentRun = (agentId: string, run: AgentRun) => data(http.post<ApiResponse<AgentRun>>(`/agents/${segment(agentId)}/runs/${segment(run.id)}/cancel`, { expectedVersion: run.version }))

/** 本轮提交的正式报告（对话内 submit_report）；没有报告时 available=false。 */
export const fetchStructuredAgentReport = (agentId: string, runId: string) => data(http.get<ApiResponse<{ available: boolean;
  schemaVersion?: number; decisions?: import('@/types/patrol-assessment').PatrolDecisionNote[];
  report?: import('@/types/agentReport').StructuredReport }>>(`/agents/${segment(agentId)}/runs/${segment(runId)}/report`))

/** ===== 会话、消息、记忆与交付物（REQ-5e0a9e11 design §3，路径前缀 /api/agents/{agentId}）===== */
export interface AgentConversationListQuery { keyword?: string; page?: number; pageSize?: number }

export const fetchAgentConversations = (agentId: string, query: AgentConversationListQuery = {}) =>
  data(http.get<ApiResponse<PageResponse<AgentConversation>>>(`/agents/${segment(agentId)}/conversations`, {
    params: { keyword: query.keyword?.trim() || undefined, page: query.page ?? 1, pageSize: query.pageSize ?? 20 },
  }))
/** 新建会话：返回会话详情（消息分页为空）。 */
export const createAgentConversation = (agentId: string, payload?: { title?: string; model?: string | null; reasoningLevel?: string | null }) =>
  data(http.post<ApiResponse<AgentConversationDetail>>(`/agents/${segment(agentId)}/conversations`, payload))
/** 设置当前会话的模型与推理档位覆盖（仅 CLI 接入有效；传 null 表示恢复默认）。 */
export const updateAgentConversationModel = (agentId: string, conversationId: string, payload: { model: string | null; reasoningLevel: string | null }) =>
  data(http.put<ApiResponse<AgentConversationModelUpdate>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}/model`, payload))
/** 消息倒序分页（新→旧）；beforeOrdinal 取上一页最旧一条的 ordinal。 */
export const fetchAgentConversation = (agentId: string, conversationId: string, query: { beforeOrdinal?: number; size?: number } = {}) =>
  data(http.get<ApiResponse<AgentConversationDetail>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}`, {
    params: { beforeOrdinal: query.beforeOrdinal, size: query.size ?? 50 },
  }))
/** 删除会话须带会话的乐观锁版本（列表与详情都会给出）。 */
export const deleteAgentConversation = (agentId: string, conversationId: string, expectedVersion: number) =>
  data(http.delete<ApiResponse<null>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}`, { params: { expectedVersion } }))
/** 发送消息：1–12000 字符；返回用户消息、空的员工消息和排队中的轮次。 */
export const sendAgentConversationMessage = (agentId: string, conversationId: string, content: string, requestKey: string, targetRunId?: string) =>
  data(http.post<ApiResponse<AgentConversationTurn>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}/messages`, { content, requestKey, intent: targetRunId ? 'STEER' : 'START', targetRunId }))
/** 重发：只对最后一条已失败或已停止的员工消息生效，原消息换新轮次。 */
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

/** ===== A2A 服务（REQ-79894896，路径前缀 /api/agents/{agentId}/a2a，契约 §7）===== */
/** 服务设置、服务地址与卡片预览；未建立服务时只有 enabled=false 和可配置项。可见性同员工详情（服务端校验）。 */
export const fetchAgentA2aService = (agentId: string) => data(http.get<ApiResponse<A2aServiceView>>(`/agents/${segment(agentId)}/a2a`))
/** 保存服务设置；首次保存不带版本，由服务端生成服务码。 */
export const saveAgentA2aService = (agentId: string, request: A2aServiceSaveRequest) =>
  data(http.put<ApiResponse<A2aServiceView>>(`/agents/${segment(agentId)}/a2a`, request))
/** 开启或停用；开启的条件由服务端逐项校验，原因在 message 里。 */
export const setAgentA2aServiceEnabled = (agentId: string, enabled: boolean, request: A2aVersionRequest) =>
  data(http.post<ApiResponse<A2aServiceView>>(`/agents/${segment(agentId)}/a2a/${enabled ? 'enable' : 'disable'}`, request))
export const fetchAgentA2aSkills = (agentId: string) => data(http.get<ApiResponse<A2aSkillView[]>>(`/agents/${segment(agentId)}/a2a/skills`))
/** 技能的增删改都返回最新的技能清单。 */
export const createAgentA2aSkill = (agentId: string, request: A2aSkillCreateRequest) =>
  data(http.post<ApiResponse<A2aSkillView[]>>(`/agents/${segment(agentId)}/a2a/skills`, request))
export const updateAgentA2aSkill = (agentId: string, skillId: string, request: A2aSkillUpdateRequest) =>
  data(http.put<ApiResponse<A2aSkillView[]>>(`/agents/${segment(agentId)}/a2a/skills/${segment(skillId)}`, request))
export const deleteAgentA2aSkill = (agentId: string, skillId: string, request: A2aVersionRequest) =>
  data(http.delete<ApiResponse<A2aSkillView[]>>(`/agents/${segment(agentId)}/a2a/skills/${segment(skillId)}`, { data: request }))
/** 凭据清单只含前缀；创建响应里的 token 是唯一一次出现的明文。 */
export const fetchAgentA2aCredentials = (agentId: string) => data(http.get<ApiResponse<A2aCredentialView[]>>(`/agents/${segment(agentId)}/a2a/credentials`))
export const createAgentA2aCredential = (agentId: string, request: A2aCredentialCreateRequest) =>
  data(http.post<ApiResponse<A2aCredentialCreated>>(`/agents/${segment(agentId)}/a2a/credentials`, request))
export const revokeAgentA2aCredential = (agentId: string, credentialId: string, request: { requestKey: string }) =>
  data(http.post<ApiResponse<A2aCredentialView[]>>(`/agents/${segment(agentId)}/a2a/credentials/${segment(credentialId)}/revoke`, request))
/** 入站任务，按最近更新倒序分页；近期任务取第 1 页 10 条。 */
export const fetchAgentA2aTasks = (agentId: string, query: { page?: number; size?: number } = {}) =>
  data(http.get<ApiResponse<A2aTaskPage>>(`/agents/${segment(agentId)}/a2a/tasks`, { params: { page: query.page ?? 1, size: query.size ?? 10 } }))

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

export const fetchAgentProcess = (agentId: string, conversationId: string, runId: string, after: number, through?: number) =>
  data(http.get<ApiResponse<AgentProcessPage>>(`/agents/${segment(agentId)}/conversations/${segment(conversationId)}/process`, {
    params: { runId, after, limit: 100, through }, timeout: 10000,
  }))

/** EventSource 不能携带 Authorization 头，用 fetch 读取流。 */
interface ProcessFrame {
  runId: string
  messageId: string
  status: string
  through: number
  incomplete: boolean
  elapsedMillis: number
}

export type AgentConversationStreamEvent =
  | (ProcessFrame & { type: 'snapshot'; processVersion: number; runStatus: string; text: string; thinking: string; thinkingDurationMs: number; activities: AgentChatActivity[] })
  | { type: 'delta'; runId: string; messageId: string; text: string }
  | { type: 'feedback'; runId: string; messageId: string; feedback: AgentChatFeedback }
  | { type: 'step'; step: AgentProcessStep }
  | { type: 'phase'; runId: string; messageId: string; label: string }
  | { type: 'heartbeat'; runId: string; through: number }
  | { type: 'thinking'; messageId: string; text: string; durationMs: number }
  | { type: 'activity'; messageId: string; activity: AgentChatActivity }
  | (ProcessFrame & { type: 'done' })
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
  query: { runId?: string; after?: number; processVersion?: 2 },
  listener: AgentConversationStreamListener,
): AgentConversationStreamSession {
  const controller = new AbortController()
  let finished = false
  void (async () => {
    try {
      const params = new URLSearchParams()
      if (query.runId) params.set('runId', query.runId)
      if (query.processVersion) params.set('processVersion', String(query.processVersion))
      if (query.after !== undefined) params.set('after', String(query.after))
      const base = import.meta.env.VITE_API_BASE_URL
      const response = await fetch(`${base}/agents/${segment(agentId)}/conversations/${segment(conversationId)}/stream?${params.toString()}`, {
        headers: { Authorization: bearerHeader(), Accept: 'text/event-stream, application/json;q=0.8' },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok || !response.body) throw Object.assign(new Error('流连接建立失败'), { status: response.status })
      if (response.headers.get('content-type')?.includes('application/json')) {
        const body = await response.json() as { message?: string }
        throw Object.assign(new Error('未收到会话流'), { status: body?.message?.includes('登录已失效') ? 401 : 0 })
      }
      await readEventStream(response.body, frame => {
        if (finished || controller.signal.aborted) return
        const payload = parseFrameData(frame.data)
        const runId = text(payload.runId)
        if (query.runId && runId && query.runId !== runId) throw new Error('轮次不匹配')
        const state: ProcessFrame = {
          runId, messageId: text(payload.messageId), status: text(payload.status),
          through: numberOf(payload.through), incomplete: payload.incomplete === true, elapsedMillis: numberOf(payload.elapsedMillis),
        }
        if (frame.event === 'snapshot') {
          listener.onEvent({
            type: 'snapshot',
            ...state,
            processVersion: numberOf(payload.processVersion),
            runStatus: text(payload.runStatus),
            text: text(payload.text),
            thinking: text(payload.thinking),
            thinkingDurationMs: numberOf(payload.thinkingDurationMs),
            activities: activities(payload.activities),
          })
        } else if (frame.event === 'feedback') {
          const feedback = payload.feedback as AgentChatFeedback
          if (!Array.isArray(feedback?.inputs) || feedback.inputs.some(i => i.runId !== runId)) throw new Error('补充消息与轮次不匹配')
          listener.onEvent({ type: 'feedback', runId, messageId: state.messageId, feedback })
        } else if (frame.event === 'step') {
          listener.onEvent({ type: 'step', step: payload as unknown as AgentProcessStep })
        } else if (frame.event === 'phase') {
          listener.onEvent({ type: 'phase', runId, messageId: state.messageId, label: text(payload.label) })
        } else if (frame.event === 'heartbeat') {
          listener.onEvent({ type: 'heartbeat', runId, through: state.through })
        } else if (frame.event === 'delta') {
          listener.onEvent({ type: 'delta', runId, messageId: state.messageId, text: text(payload.text) })
        } else if (frame.event === 'thinking') {
          listener.onEvent({ type: 'thinking', messageId: text(payload.messageId), text: text(payload.text), durationMs: numberOf(payload.durationMs) })
        } else if (frame.event === 'activity') {
          const item = payload.activity && typeof payload.activity === 'object' ? payload.activity as Record<string, unknown> : payload
          listener.onEvent({ type: 'activity', messageId: state.messageId, activity: oneActivity(item) })
        } else if (frame.event === 'done') {
          listener.onEvent({ type: 'done', ...state })
          finished = true
          listener.onDone()
          controller.abort()
        } else if (frame.event === 'error') {
          listener.onEvent({ type: 'error', message: text(payload.message) || '流连接错误' })
          throw Object.assign(new Error('流连接错误'), { status: payload.code === 'ACCESS_REVOKED' ? 403 : 0 })
        }
        // 其余事件（含心跳注释帧与 message 默认事件）忽略。
      })
      if (!finished && !controller.signal.aborted) listener.onFailure(new Error('流连接已结束'))
    } catch (cause) {
      if (finished || controller.signal.aborted) return
      controller.abort()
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

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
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
