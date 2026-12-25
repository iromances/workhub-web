import type { AgentConfiguration, AgentConversation, AgentConversationDetail, AgentConversationInfo, AgentConversationMessage, AgentConversationSource, AgentModelOption, AgentOptions } from '@/types/agent'

/** 会话详情里的消息按 ordinal 倒序返回（新→旧），消息流按时间正序展示。 */
export function ascendingMessages(detail: AgentConversationDetail): AgentConversationMessage[] {
  return detail.messages.items.slice().reverse()
}

/** 尾页查询可能早于跟进消息的发送回执。只替换这次查询覆盖的区间，保留已翻到的历史和刚排队的新消息。 */
export function mergeConversationTail(current: AgentConversationMessage[], hasMore: boolean, detail: AgentConversationDetail) {
  const latest = ascendingMessages(detail)
  const first = latest[0]
  const last = latest.at(-1)
  const earlier = first && detail.messages.hasMore ? current.filter(item => item.ordinal < first.ordinal) : []
  const later = last ? current.filter(item => item.ordinal > last.ordinal) : []
  return { items: [...earlier, ...latest, ...later], hasMore: earlier.length ? hasMore : detail.messages.hasMore }
}

/** 详情里的会话信息（不含消息分页），供标题、最近活动、模型覆盖与删除版本号使用。 */
export function conversationOf(detail: AgentConversationDetail): AgentConversationInfo {
  return {
    id: detail.id,
    agentId: detail.agentId,
    title: detail.title,
    source: detail.source,
    version: detail.version,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    model: detail.model ?? null,
    reasoningLevel: detail.reasoningLevel ?? null,
  }
}

const sourceLabels: Record<AgentConversationSource, string> = {
  USER: '对话', SCHEDULE: '定时', COLLAB: '协作', INTAKE_DEV: '需求开发', ISSUE_FIX: '问题修复',
  TICKET_DEV: '工单开发', TICKET_ACCEPT: '工单验收', TICKET_VERIFY: '上线复查',
  // REQ-2f35ccc2：上级派发给下属的任务会话、下属向上级的汇报会话
  ORG_TASK: '上级派发', ORG_REPORT: '下属汇报',
  // REQ-8537152e：平台把信号事件攒批派给巡检员工的值班会话、工单待上线与已上线后的复查
  SIGNAL: '信号核实', TICKET_RECHECK: '工单复查',
  // REQ-f28567e3：会话成员在接入平台里 @ 数字员工的分身，由平台代为发起的轮次
  AGENT_TASK: '平台任务',
}

/** 会话来源文案；系统发起的会话（定时、需求开发、问题修复、上级派发、下属汇报、信号核实、工单复查、平台任务）在列表与标题上标出来源。 */
export function conversationSourceLabel(source: AgentConversationSource | null | undefined): string {
  return (source && sourceLabels[source]) || '对话'
}

/** 工单流转的交接阶段；TICKET_RECHECK 是平台发起的复查，不是交接阶段。 */
type TicketPhase = 'TICKET_DEV' | 'TICKET_ACCEPT' | 'TICKET_VERIFY'
const ticketPhases: Record<TicketPhase, string> = {
  TICKET_DEV: '研发交付', TICKET_ACCEPT: '测试核查', TICKET_VERIFY: '上线后核查',
}

/** 工单可能由巡检直接生成。只有这种关联没有交接阶段。 */
export function ticketCollaborationLabel(phase: string | null | undefined, kind: string): string {
  if (phase && Object.hasOwn(ticketPhases, phase)) return ticketPhases[phase as TicketPhase]
  if (!phase && (kind === 'SPECIAL_INSPECTION' || kind === 'SCHEDULED_INSPECTION')) return '巡检'
  return '阶段待核对'
}

/** 新建会话的详情转为列表项：尚无消息，也没有进行中的轮次。 */
export function conversationListItem(detail: AgentConversationDetail): AgentConversation {
  return { ...conversationOf(detail), lastSummary: null, running: false, runId: null }
}

/** 会话列表分组（REQ-a94537c5）：人工对话在前，系统发起的在后；各组保持传入顺序，空组不返回。 */
export function groupConversations(conversations: AgentConversation[]): { key: 'USER' | 'SYSTEM'; label: string; items: AgentConversation[] }[] {
  const groups: { key: 'USER' | 'SYSTEM'; label: string; items: AgentConversation[] }[] = [
    { key: 'USER', label: '对话', items: conversations.filter(item => item.source === 'USER') },
    { key: 'SYSTEM', label: '系统会话', items: conversations.filter(item => item.source !== 'USER') },
  ]
  return groups.filter(group => group.items.length)
}

/** 会话列表的相对时间：刚刚 / n 分 / n 小时 / 昨天 HH:mm / MM-DD / YYYY-MM-DD。时间按后端口径（UTC、不带时区）解析，空值或无法解析返回空串。 */
export function relativeTime(value: string | null | undefined, now: number = Date.now()): string {
  if (!value) return ''
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return ''
  const elapsed = now - date.getTime()
  if (elapsed < 60_000) return '刚刚'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} 分`
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} 小时`
  const pad = (part: number) => String(part).padStart(2, '0')
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const startOfDay = (time: number) => { const day = new Date(time); day.setHours(0, 0, 0, 0); return day.getTime() }
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date.getTime())) / 86_400_000)
  if (daysAgo <= 1) return `昨天 ${clock}`
  if (date.getFullYear() === new Date(now).getFullYear()) return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 输入框右下角的生效模型名：会话覆盖模型 → 员工配置的模型 → 所选 AI 接入的默认模型 →「默认模型」。 */
export function chatModelLabel(
  configuration: Pick<AgentConfiguration, 'providerConfigId' | 'model'>,
  providers: AgentOptions['providers'],
  overrideModel?: string | null,
): string {
  const overridden = overrideModel?.trim()
  if (overridden) return overridden
  const configured = configuration.model?.trim()
  if (configured) return configured
  return providers.find(item => item.id === configuration.providerConfigId)?.defaultModel?.trim() || '默认模型'
}

/** 按钮上展示的模型短名：去掉 Provider/ 前缀，完整标识保留在提示文案里。 */
export function shortModelName(model: string | null | undefined): string {
  const value = model?.trim() || ''
  if (!value) return '默认模型'
  const slash = value.indexOf('/')
  return slash > 0 && slash < value.length - 1 ? value.slice(slash + 1) : value
}

const reasoningEffortLabels: Record<string, string> = {
  none: '关闭',
  minimal: '关闭',
  disabled: '关闭',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '极高',
  enabled: '开启',
}

/** 推理强度档位展示文案：目录尚未拉取时把常见英文档位转成简短中文，未知值原样显示。 */
export function reasoningEffortLabel(value: string | null | undefined): string {
  const trimmed = value?.trim()
  if (!trimmed) return ''
  return reasoningEffortLabels[trimmed.toLowerCase()] ?? trimmed
}

/** 切换模型后校对推理档位：当前档位仍受支持则保留，否则改用新模型的默认档位或首个支持档位。 */
export function reconcileReasoningEffort(
  model: Pick<AgentModelOption, 'defaultReasoningEffort' | 'supportedReasoningEfforts'> | null | undefined,
  current: string | null | undefined,
): string | null {
  if (!model) return current?.trim() || null
  const supported = model.supportedReasoningEfforts || []
  const trimmed = current?.trim()
  if (trimmed && supported.some(item => item.value === trimmed)) return trimmed
  if (model.defaultReasoningEffort?.trim()) return model.defaultReasoningEffort.trim()
  return supported[0]?.value ?? null
}

/** 按时间正序找到会话中第一条仍在回复中的员工消息（即当前正在执行或最先排队的轮次）。 */
export function firstReplyingMessage(messages: AgentConversationMessage[]): AgentConversationMessage | null {
  return messages.find(item => item.role === 'ASSISTANT' && isReplyingStatus(item.status)) ?? null
}

/** 排队等待中的员工消息：除当前正在跟踪的轮次外，其余状态仍为回复中的员工消息。 */
export function queuedAssistantMessages(messages: AgentConversationMessage[], activeMessageId: string): AgentConversationMessage[] {
  return messages.filter(item => item.role === 'ASSISTANT' && item.id !== activeMessageId && isReplyingStatus(item.status))
}

/** 思维链折叠标题文案：思考中显示「思考中 · n 秒」，结束后显示「思考 持续了 n 秒」（无耗时时显示「思考过程」）。 */
export function thinkingDurationLabel(durationMs: number | null | undefined, active = false): string {
  const ms = typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0
  if (active) {
    if (ms < 1000) return '思考中…'
    const sec = Math.floor(ms / 1000)
    const min = Math.floor(sec / 60)
    return min ? `思考中 · ${min} 分 ${sec % 60} 秒` : `思考中 · ${sec} 秒`
  }
  if (!ms) return '思考过程'
  const sec = Math.max(1, Math.round(ms / 1000))
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  if (!min) return `思考 持续了 ${sec} 秒`
  return rem ? `思考 持续了 ${min} 分 ${rem} 秒` : `思考 持续了 ${min} 分`
}

/** 进行中的状态：运行状态（发送/恢复轮次时来自运行）与员工消息状态（后端按运行合成）两套词表都算进行中。 */
export function isReplyingStatus(status: string | null | undefined): boolean {
  return !!status && ['QUEUED', 'RUNNING', 'CANCELLING', 'REPLYING'].includes(status)
}

const messageStatusLabels: Record<string, string> = {
  QUEUED: '回复中',
  RUNNING: '回复中',
  REPLYING: '回复中',
  CANCELLING: '停止中',
  COMPLETED: '完成',
  FAILED: '失败',
  CANCELLED: '已停止',
  STOPPED: '已停止',
  INTERRUPTED: '已中断，待处理',
}

/** 员工消息的状态文案；未知状态按已中断处理（引导查看运行详情）。 */
export function messageStatusLabel(status: string): string {
  return messageStatusLabels[status] ?? '已中断，待处理'
}

const finishedStatuses = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'STOPPED'])

/** 已中断：既不在回复中、也不是正常终态（如等待资源/输入），需人工查看运行详情。 */
export function isInterruptedStatus(status: string): boolean {
  return !!status && !isReplyingStatus(status) && !finishedStatuses.has(status)
}
