import type { AgentChatFeedback, AgentChatInput, AgentProcessPage, AgentProcessStep } from '@/types/agent'

/** 仅存这一轮已应用的公开投影。快照的 through 不是已收到的位置。 */
export interface ProcessState {
  runId: string
  messageId: string
  after: number
  rows: Map<string, AgentProcessStep>
  incomplete: boolean
  elapsedMillis: number
  phase?: string
  loading: boolean
  loaded: boolean
  error: boolean
}

export function newProcess(runId: string, messageId: string): ProcessState {
  return { runId, messageId, after: 0, rows: new Map(), incomplete: false, elapsedMillis: 0, loading: false, loaded: false, error: false }
}

function pending(step: AgentProcessStep) {
  return step.status === 'RUNNING' || step.status === 'QUEUED'
}

export function mergeStep(state: ProcessState, step: AgentProcessStep): boolean {
  if (state.runId !== step.runId || state.messageId !== step.messageId) return false
  if (!Number.isSafeInteger(step.seq) || step.seq < 1 || !Number.isSafeInteger(step.order)
    || step.order < 1 || step.order > step.seq || !step.stepId || !step.label
    || !['PHASE', 'SUMMARY', 'TOOL'].includes(step.kind)
    || (step.kind === 'SUMMARY' && step.source !== 'MODEL')
    || !['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'DENIED', 'CANCELLED', 'UNKNOWN'].includes(step.status)) {
    throw new Error('过程步骤无效')
  }
  const old = state.rows.get(step.stepId)
  state.after = Math.max(state.after, step.seq)
  if (old && (old.seq >= step.seq || (!pending(old) && pending(step)))) return false
  state.rows.set(step.stepId, step)
  state.phase = undefined
  if (step.errorCode === 'INCOMPLETE') state.incomplete = true
  return true
}

export function orderedSteps(state: ProcessState | undefined, live: boolean): AgentProcessStep[] {
  if (!state) return []
  return [...state.rows.values()].filter(step => step.kind !== 'PHASE')
    .sort((a, b) => a.order - b.order)
    .map(step => !live && pending(step)
      ? { ...step, status: 'UNKNOWN', resultSummary: '结果未确认', durationMs: null }
      : step)
}

export function issue(step: AgentProcessStep) {
  return step.kind === 'TOOL' && (!pending(step) && step.status !== 'SUCCEEDED' || step.truncated)
}

export function countCalls(steps: AgentProcessStep[]) {
  return steps.filter(step => step.kind === 'TOOL' && step.status !== 'QUEUED' && step.status !== 'DENIED').length
}

export function recentSteps(steps: AgentProcessStep[], limit = 5, open?: ReadonlySet<string>) {
  return steps.filter((step, index) => index >= steps.length - limit || pending(step) || issue(step) || open?.has(step.stepId))
}

export function defaultExpanded(manual: boolean | null, live: boolean, issues: boolean) {
  return manual ?? (live || issues)
}

export function responseStatus(error: unknown): number {
  const e = error as { status?: number; response?: { status?: number } } | null
  return e?.status ?? e?.response?.status ?? 0
}

export function denied(error: unknown): boolean {
  return [401, 403].includes(responseStatus(error))
}

/** 固定首个上界。若分页期间恢复了 SSE，旧页只能补齐缺失项，不能覆盖更新的结果。 */
export async function catchUp(
  state: ProcessState,
  read: (after: number, through?: number) => Promise<AgentProcessPage>,
  current: () => boolean,
  through?: number,
) {
  let after = state.after
  while (current()) {
    const page = await read(after, through)
    if (!current()) return
    through ??= page.through
    if (state.runId !== page.runId || state.messageId !== page.messageId || page.through !== through
      || !Number.isSafeInteger(page.nextAfter) || page.nextAfter > through || page.nextAfter < after
      || (page.hasMore ? page.nextAfter === after : page.nextAfter !== through)
      || page.steps.some(step => step.messageId !== state.messageId || step.runId !== state.runId
        || step.seq <= after || step.seq > page.nextAfter)) throw new Error('过程分页不一致')
    for (const step of page.steps) mergeStep(state, step)
    state.after = Math.max(state.after, page.nextAfter)
    state.incomplete ||= page.incomplete
    state.elapsedMillis = Math.max(state.elapsedMillis, page.elapsedMillis)
    if (!page.hasMore) {
      state.loaded = true
      return page
    }
    after = page.nextAfter
  }
}

/** 发送响应可能晚于 SSE 回执到达，旧状态不能覆盖已确认的投递。 */
export function mergeFeedback(old: AgentChatFeedback | null | undefined, next: AgentChatFeedback): AgentChatFeedback {
  const rank = { RECEIVED: 0, SENDING: 1, ACCEPTED: 2, UNCONFIRMED: 3, DELIVERED: 4 }
  const inputs = new Map((old?.inputs ?? []).map(input => [input.id, input]))
  for (const input of next.inputs) {
    const prior = inputs.get(input.id)
    if (!prior || rank[prior.status] < rank[input.status]) inputs.set(input.id, input)
  }
  const result = old?.outcome === 'BLOCKED' || old?.outcome && !next.outcome ? old : next
  return { ...result, inputs: [...inputs.values()].sort((a, b) => a.ordinal - b.ordinal) }
}

export function inputLabel(status: AgentChatInput['status'], toolRunning = false) {
  return {
    RECEIVED: '已收到，等待本轮接收',
    SENDING: '正在送达本轮',
    ACCEPTED: toolRunning ? '执行器已收到，等待当前工具返回' : '执行器已收到，等待交给模型',
    DELIVERED: '本轮已接收',
    UNCONFIRMED: '未确认送达，请核对回复',
  }[status]
}

export function timeline(steps: AgentProcessStep[], inputs: AgentChatInput[]) {
  const rows: Array<{ key: string; step?: AgentProcessStep; input?: AgentChatInput }> = []
  let cursor = 0
  const add = (input: AgentChatInput) => rows.push({ key: 'input-' + input.id, input })
  for (const step of steps) {
    const time = Date.parse(step.startedAt ?? '')
    while (cursor < inputs.length && Date.parse(inputs[cursor].createdAt.replace(/Z?$/, 'Z')) <= time) add(inputs[cursor++])
    rows.push({ key: step.stepId, step })
  }
  while (cursor < inputs.length) add(inputs[cursor++])
  return rows
}
