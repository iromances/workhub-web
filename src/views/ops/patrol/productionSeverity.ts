import type { PatrolSeverityStandard, SeverityLevel, SeverityRule } from '@/types/patrol'
import type { PatrolLevel } from '@/types/patrol-assessment'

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
