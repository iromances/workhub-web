import type { AccountingResult, AccountingRun } from '@/types/accounting'

/** REQ-7f26a063 v1.1：核对批次详情两级展示的归组纯函数（无界面依赖，便于 node:test 覆盖）。 */

export interface AccountingScene {
  key: string
  name: string
  status: string
  anomalyCount: number
  checkCount: number
  abnormal: AccountingResult[]
  results: AccountingResult[]
}

const TRIGGER_NAMES: Record<AccountingRun['triggerType'], string> = {
  MANUAL: '手动',
  SCHEDULED: '自动',
  RETRY: '重试',
  AGENT: '数字员工',
}

export function triggerName(trigger: AccountingRun['triggerType']): string {
  return TRIGGER_NAMES[trigger] ?? trigger
}

const INTEGRITY = '单据支付一致性'
const RANK: Record<string, number> = { FAILED: 4, ERROR: 3, WARN: 2, PASS: 1, SKIPPED: 0 }

/** 一致性结果 rule_code = <规则组编码>_<检查项ID>；小写段为规则组，大写开头的段为检查项。 */
export function splitRuleCode(ruleCode: string): { familyCode: string; checkId: string } | null {
  const match = /^([a-z0-9_]+?)_([A-Z][A-Z0-9_]*)$/.exec(ruleCode)
  return match ? { familyCode: match[1], checkId: match[2] } : null
}

/** rule_name = <规则组名>·<检查项名>；没有「·」时整段视为场景名。 */
export function splitRuleName(ruleName: string): { sceneName: string; checkName: string } {
  const dot = ruleName.indexOf('·')
  return dot > 0
    ? { sceneName: ruleName.slice(0, dot), checkName: ruleName.slice(dot + 1) }
    : { sceneName: ruleName, checkName: ruleName }
}

/** 按结果行出现顺序归组：一致性按规则组编码，流程场景按 category；场景结果取最差，差异数求和。 */
export function groupScenes(results: AccountingResult[]): AccountingScene[] {
  const scenes: AccountingScene[] = []
  const index = new Map<string, AccountingScene>()
  for (const row of results) {
    let key: string
    let name: string
    if (row.category === INTEGRITY) {
      const parts = splitRuleCode(row.ruleCode)
      key = parts ? parts.familyCode : row.ruleCode
      name = splitRuleName(row.ruleName).sceneName
    } else {
      key = row.category
      name = row.category
    }
    if (!index.has(key)) {
      const scene: AccountingScene = { key, name, status: 'SKIPPED', anomalyCount: 0, checkCount: 0, abnormal: [], results: [] }
      index.set(key, scene)
      scenes.push(scene)
    }
    const scene = index.get(key)!
    scene.results.push(row)
    scene.anomalyCount += row.anomalyCount || 0
  }
  for (const scene of scenes) {
    scene.checkCount = scene.results.length
    scene.status = scene.results.reduce((worst, row) => (RANK[row.status] > RANK[worst] ? row.status : worst), 'SKIPPED')
    scene.abnormal = scene.results.filter(row => row.status === 'WARN' || row.status === 'ERROR' || row.status === 'FAILED')
  }
  return scenes
}

/** SQL 编码后缀 → 中文名（AI_<规则组>_BOUNDS/SUMMARY/SAMPLE）。 */
export function sqlKindName(sqlCode: string): string {
  const suffix = /_(BOUNDS|SUMMARY|SAMPLE)$/.exec(sqlCode || '')
  return suffix ? ({ BOUNDS: '边界', SUMMARY: '汇总', SAMPLE: '样本' } as Record<string, string>)[suffix[1]] : ''
}

export function sqlKindDesc(sqlCode: string): string {
  const suffix = /_(BOUNDS|SUMMARY|SAMPLE)$/.exec(sqlCode || '')
  return suffix ? ({
    BOUNDS: '取驱动表主键范围，供分批执行',
    SUMMARY: '逐批判定该场景全部检查项，输出命中数与绝对差额',
    SAMPLE: '对命中的检查项取不合格单样本（每项最多 20 条）',
  } as Record<string, string>)[suffix[1]] : ''
}
