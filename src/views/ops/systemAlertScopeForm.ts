import type { SystemAlertLogSourceType, SystemAlertScope, SystemAlertScopeStream } from '../../types/ops'

/**
 * 系统预警「关注业务线」表单里与日志来源有关的纯逻辑（REQ-ac608c0d）。
 * 一个范围只从一种来源读日志：ELK 按索引模式找，华为云 LTS 按日志流找。
 * 两套配置都留在范围上，切换来源只是选用哪一套，改回去就回滚。
 */

export type ScopeStreamDraft = { logGroupId: string; logStreamId: string }

/** 与后端一致的取值范围：日志组 ID、日志流 ID 只允许字母、数字和连字符。 */
export const STREAM_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/
export const MAX_LOG_STREAMS = 20

export const LOG_SOURCE_LABELS: Record<SystemAlertLogSourceType, string> = {
  ELK: 'ELK',
  LTS: '华为云 LTS',
}

export function logSourceLabel(sourceType?: string | null): string {
  return LOG_SOURCE_LABELS[(sourceType || 'ELK') as SystemAlertLogSourceType] || String(sourceType)
}

export function isLtsSource(sourceType?: string | null): boolean {
  return sourceType === 'LTS'
}

export function streamTarget(stream: { logGroupId: string; logStreamId: string }): string {
  return `${stream.logGroupId}/${stream.logStreamId}`
}

/** 列表里「读取目标」一列显示的内容：按范围当前使用的来源取对应那一套。 */
export function scopeReadTargets(scope: Pick<SystemAlertScope, 'sourceType' | 'indexPatterns' | 'logStreams'>): string[] {
  if (isLtsSource(scope.sourceType)) {
    return (scope.logStreams || []).map(streamTarget)
  }
  return scope.indexPatterns || []
}

/** 表单里的日志流草稿整理成要提交的值：去首尾空白，丢弃整行都没填的，完全相同的只留一条。 */
export function normalizeLogStreams(streams: ScopeStreamDraft[]): ScopeStreamDraft[] {
  const seen = new Set<string>()
  const result: ScopeStreamDraft[] = []
  for (const stream of streams) {
    const logGroupId = (stream.logGroupId || '').trim()
    const logStreamId = (stream.logStreamId || '').trim()
    if (!logGroupId && !logStreamId) continue
    const key = `${logGroupId}/${logStreamId}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ logGroupId, logStreamId })
  }
  return result
}

/**
 * 校验当前来源需要的那一套读取目标，返回给用户看的提示；没有问题时返回空字符串。
 * ELK 至少一个索引模式；LTS 至少一个日志流，日志组 ID、日志流 ID 都要填且格式合法。
 */
export function validateReadTargets(
  sourceType: SystemAlertLogSourceType,
  indexPatterns: string[],
  streams: ScopeStreamDraft[],
): string {
  if (!isLtsSource(sourceType)) {
    if (!indexPatterns.some((item) => item.trim())) {
      return '请至少填写一个日志索引模式'
    }
    return ''
  }
  const normalized = normalizeLogStreams(streams)
  if (!normalized.length) {
    return '日志来源为华为云 LTS 时至少填写一个日志流'
  }
  for (const stream of normalized) {
    if (!stream.logGroupId || !stream.logStreamId) {
      return '请把日志组 ID 和日志流 ID 都填写完整'
    }
    if (!STREAM_ID_PATTERN.test(stream.logGroupId) || !STREAM_ID_PATTERN.test(stream.logStreamId)) {
      return '日志组 ID 和日志流 ID 只能包含字母、数字和连字符，最长 64 个字符'
    }
  }
  return ''
}

/** 打开编辑时把范围上的日志流拷进表单，避免直接改到列表里的数据。 */
export function streamsFromScope(scope: Pick<SystemAlertScope, 'logStreams'>): ScopeStreamDraft[] {
  return (scope.logStreams || []).map((item) => ({ logGroupId: item.logGroupId || '', logStreamId: item.logStreamId || '' }))
}

/** 提交时给后端的日志流列表（不带 id）。 */
export function logStreamsForRequest(streams: ScopeStreamDraft[]): Array<Omit<SystemAlertScopeStream, 'id'>> {
  return normalizeLogStreams(streams)
}
