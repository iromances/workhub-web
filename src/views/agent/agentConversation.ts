import type { AgentConversation, AgentConversationDetail, AgentConversationInfo, AgentConversationMessage, AgentConversationSource } from '@/types/agent'

/** 会话详情里的消息按 ordinal 倒序返回（新→旧），消息流按时间正序展示。 */
export function ascendingMessages(detail: AgentConversationDetail): AgentConversationMessage[] {
  return detail.messages.items.slice().reverse()
}

/** 详情里的会话信息（不含消息分页），供标题、最近活动与删除版本号使用。 */
export function conversationOf(detail: AgentConversationDetail): AgentConversationInfo {
  return {
    id: detail.id,
    agentId: detail.agentId,
    title: detail.title,
    source: detail.source,
    version: detail.version,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  }
}

const sourceLabels: Record<AgentConversationSource, string> = { USER: '对话', SCHEDULE: '定时', INTAKE_DEV: '需求开发', ISSUE_FIX: '问题修复' }

/** 会话来源文案；系统发起的会话（定时、需求开发、问题修复）在列表与标题上标出来源。 */
export function conversationSourceLabel(source: AgentConversationSource | null | undefined): string {
  return (source && sourceLabels[source]) || '对话'
}

/** 新建会话的详情转为列表项：尚无消息，也没有进行中的轮次。 */
export function conversationListItem(detail: AgentConversationDetail): AgentConversation {
  return { ...conversationOf(detail), lastSummary: null, running: false, runId: null }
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
