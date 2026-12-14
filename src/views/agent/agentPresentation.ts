import axios from 'axios'
import type { AgentScope } from '@/types/agent'

export const statusLabels: Record<string, string> = {
  QUEUED: '排队中', RUNNING: '回复中', WAITING_RESOURCE: '等待确认', CANCELLING: '正在停止', CANCELLED: '已停止', COMPLETED: '已完成', FAILED: '失败',
}
/** 轮次事件文案：对话轮次的生命周期、对话内工具的留痕与结束钩子。 */
export const eventLabels: Record<string, string> = {
  QUEUED: '轮次已排队', RUNNING: '开始执行', MODEL_REQUEST: '调用 AI', MODEL_RESPONSE: 'AI 返回内容', STEP_COMPLETED: '一步行动完成',
  CLI_REQUEST: '启动对话进程', CLI_STARTED: '对话进程已启动', CLI_RESULT: '对话进程结束', CLI_RAW_RESULT: '模型原始输出留痕',
  CHAT_ACTIVITY: '过程活动', CHAT_THINKING: '模型思考', CHAT_USAGE: '模型用量',
  REPORT_SUBMITTED: '提交正式报告', BUSINESS_MONITOR_SUBMITTED: '已提交业务监测场景', BUSINESS_MONITOR_RESULT: '业务监测规则结果',
  DELIVERY_VERIFIED: '代码交付核验', ISSUE_FIX_SETTLED: '问题修复轮次结论',
  CANCEL_REQUESTED: '请求停止', RECOVERY: '失联恢复检查', ...statusLabels,
}
/** 后端时间为 UTC 且不带时区标记（LocalDateTime）；带偏移的原样解析。 */
export function localTime(value: string | null | undefined): string {
  if (!value) return '—'
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}
export const scopeKey = (scope: AgentScope) => `${scope.businessLineCode}/${scope.environmentCode}`
export const scopesFromKeys = (keys: string[]): AgentScope[] => keys.map(key => {
  const [businessLineCode, environmentCode] = key.split('/')
  return { businessLineCode, environmentCode }
})
export function requestKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), item => item.toString(16).padStart(2, '0')).join('')
}
export function errorText(error: unknown): string {
  if (axios.isAxiosError<{ message?: string }>(error)) return error.response?.data?.message || '请求未完成，请刷新状态后重试'
  return error instanceof Error ? error.message : '操作未完成'
}
export function prettyPayload(value: string): string {
  try { return JSON.stringify(JSON.parse(value), null, 2) } catch { return value }
}
export function eventSummary(value: string): string {
  try {
    const payload = JSON.parse(value) as Record<string, unknown>
    for (const key of ['summary', 'message', 'reason', 'tool', 'result']) if (typeof payload[key] === 'string') return payload[key] as string
  } catch { /* 原文可在详情中查看。 */ }
  return ''
}

export const issueDomainLabels: Record<string, string> = { SYSTEM_ALERT: '系统预警', BUSINESS_MONITOR: '服务监测', ACCOUNTING: '业务监测', CHAT: '对话建单' }
export const issueStatusLabels: Record<string, string> = { OPEN: '开放', ANALYZED: '已分析', FIXING: '修复中', PENDING_REVIEW: '待审核', TESTING: '测试中', FIXED: '已修复', REJECTED: '已拒绝', CLOSED: '已关闭' }
