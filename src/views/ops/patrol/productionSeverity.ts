import type { PatrolSeverityStandard, SeverityLevel, SeverityRule } from '@/types/patrol'
import type { PatrolLevel } from '@/types/patrol-assessment'
import { FACTS } from './patrolAssessment'

export const IMPACT_LABELS = { CATASTROPHIC: '灾难性', SEVERE: '严重', MODERATE: '中等', MINOR: '轻微' }
export const CHANCE_LABELS = { EXTREME: '极高', HIGH: '高', MEDIUM: '中', LOW: '低' }

export function automaticState(standard: PatrolSeverityStandard): string {
  if (!standard.content.automatic || !standard.mode) return '当前服务未返回自动判级配置'
  return {
    LIVE: '自动判级已启用，仅适用于配置范围',
    SHADOW: '仅比对判级结果，不接管处置',
    PAUSED: '自动判级已暂停',
    OFF: '自动判级未启用',
  }[standard.mode]
}

export function automaticChoices(standard: PatrolSeverityStandard) {
  return [
    { value: 'VERIFY', label: '待核实', disabled: false },
    ...standard.content.levels.map(l => ({ value: l.code, label: l.code + ' ' + l.label, disabled: false })),
    ...standard.content.levels.flatMap(level => level.rules.map(r => ({
      value: r.id, label: r.id + ' ' + r.title + (r.enabled ? '' : '（已停用）'), disabled: !r.enabled,
    }))),
  ]
}

export function automaticTargets(standard: PatrolSeverityStandard): Set<string> {
  const auto = standard.content.automatic
  if (!auto) return new Set()
  return new Set([auto.imminent, auto.improvement, ...Object.values(auto.facts),
    ...Object.values(auto.impacts).flatMap(r => [r.actual, r.due, r.soon, r.later, ...Object.values(r.likelihood)])])
}

export function disabledTargets(standard: PatrolSeverityStandard): string[] {
  const targets = automaticTargets(standard)
  return automaticChoices(standard).filter(c => c.disabled && targets.has(c.value)).map(c => c.value)
}

export function claimableRules(standard: PatrolSeverityStandard): SeverityRule[] {
  const computed = new Set(standard.content.automatic?.computedOnly)
  return findProductionRules(standard, '').filter(rule => !computed.has(rule.id))
}

export function includesProduction(environment?: string | null): boolean {
  const env = environment?.trim().toUpperCase()
  return !env || env === 'PROD'
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, '')
}

/** 完整编号只匹配自身。排除项不参与正向检索，避免把 EAS 等例外显示成 P0 命中。 */
export function findProductionRules(standard: PatrolSeverityStandard, level: PatrolLevel | '', keyword = '') {
  const terms = keyword.trim().split(/\s+/).map(normalizeSearch)
  return standard.content.levels.flatMap(item => {
    if (level && item.code !== level) return []
    return item.rules.filter(rule => {
      if (!rule.enabled) return false
      const text = normalizeSearch([rule.id, rule.title, rule.basis, rule.note].join(' '))
      return terms.every(term => /^p[0-3]\d{2}$/.test(term) ? normalizeSearch(rule.id) === term : text.includes(term))
    })
  })
}

/** 保留编辑框中的原文，只在查阅时标记指向停用条款的引用。 */
export function referenceText(standard?: PatrolSeverityStandard) {
  const disabled = new Set(standard?.content.levels.flatMap(level => level.rules.filter(r => !r.enabled).map(r => r.id)))
  return (text: string) => disabled.size
    ? text.replace(/P[0-3]-\d{2}(?!\d)/gi, id => disabled.has(id.toUpperCase()) ? id + '（已停用）' : id)
    : text
}

export function newSeverityRule(level: SeverityLevel): SeverityRule {
  const id = level.code + '-' + String(level.rules.length + 1).padStart(2, '0')
  return { id, title: '', basis: '', note: '', exclusion: '', enabled: true }
}

export function validateStandard(standard: PatrolSeverityStandard): string {
  const { guidance, riskGuidance, levels } = standard.content
  if (!guidance.trim()) return '请填写判定原则'
  if (!riskGuidance.trim()) return '请填写非任务风险说明'
  const auto = standard.content.automatic
  if (auto) {
    if (!Number.isInteger(auto.windowMinutes) || auto.windowMinutes < 1 || auto.windowMinutes > 525600) {
      return '判级时间窗口应为 1 至 525600 的整数分钟'
    }
    const ids = new Set(levels.flatMap(level => level.rules.map(rule => rule.id)))
    if (!Array.isArray(auto.computedOnly) || auto.computedOnly.some(id => !ids.has(id))) {
      return '请核对仅由结构化事实判定的条款编号'
    }
    const targets = new Set(automaticChoices(standard).map(item => item.value))
    const assigned = [auto.imminent, auto.improvement, ...Object.keys(FACTS).map(key => auto.facts[key])]
    for (const impact of Object.keys(IMPACT_LABELS)) {
      const row = auto.impacts[impact]
      if (!row) return '请补全影响等级的自动判级条件'
      assigned.push(row.actual, row.due, row.soon, row.later, ...Object.keys(CHANCE_LABELS).map(k => row.likelihood?.[k]))
    }
    if (assigned.some(value => !targets.has(value))) return '自动判级条件需要选择有效的条款、级别或待核实'
  }
  for (const level of levels) {
    if (!level.label.trim() || !level.summary.trim()) return '请补全 ' + level.code + ' 的名称和级别说明'
    if (!level.time.trim() || !level.likelihood.trim()) return '请补全 ' + level.code + ' 的非任务风险规则'
    if (!level.rules.some(r => r.enabled)) return level.code + ' 至少保留一条启用的规则'
    for (const rule of level.rules) {
      if (!rule.title.trim() || !rule.basis.trim()) return '请补全 ' + rule.id + ' 的判定条件和依据'
    }
  }
  return ''
}
