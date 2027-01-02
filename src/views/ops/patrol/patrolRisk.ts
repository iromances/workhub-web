import type { PatrolRisk } from '@/types/patrol-assessment'
import { isoTime, splitEvidence } from './patrolAssessment'

export function riskDraft(risk?: PatrolRisk, refs: string[] = []) {
  return {
    nature: risk?.normal ? 'NORMAL' : risk?.nature || 'RISK',
    evidence: (risk?.evidenceKeys?.length ? risk.evidenceKeys : refs).join('，'),
    actualImpact: risk?.actualImpact || '',
    potentialImpact: risk?.potentialImpact || '',
    likelihood30d: risk?.likelihood30d || '',
    protection: risk?.protection || '',
    firstImpactAt: risk?.firstImpactAt || '',
    prediction: risk?.capacity ? 'CAPACITY' : risk?.failureAt ? 'TIME' : '',
    failureAt: risk?.failureAt || '',
    validUntil: risk?.validUntil || '',
    actionMinutes: risk?.actionMinutes,
    validationMinutes: risk?.validationMinutes,
    bufferMinutes: risk?.bufferMinutes,
    remaining: risk?.capacity?.remaining, netGrowth: risk?.capacity?.netGrowth, unit: risk?.capacity?.unit || '',
    windowSeconds: risk?.capacity?.windowSeconds, sampledAt: risk?.capacity?.sampledAt || '',
    imminentEvidenceKey: risk?.imminentEvidenceKey || '',
    forcedFacts: (risk?.forcedFacts || []).map(f => ({ ...f })),
    standardRevision: risk?.standardRevision,
    ruleEvidence: (risk?.ruleEvidence || []).map(r => ({ ...r })),
    reason: risk?.normal?.reason || '', from: risk?.normal?.from || '', to: risk?.normal?.to || '',
    noLoss: !!risk?.normal?.noLoss, noFailurePath: !!risk?.normal?.noFailurePath,
  }
}

export type RiskDraft = ReturnType<typeof riskDraft>

/** 只传选择的事实，不把空值自动转为 0，也不从建议等级生成影响。 */
export function riskPayload(draft: RiskDraft): PatrolRisk {
  const evidenceKeys = splitEvidence(draft.evidence)
  if (new Set(evidenceKeys).size !== evidenceKeys.length) throw new Error('证据编号重复')
  const risk: PatrolRisk = { evidenceKeys }
  if (draft.nature === 'NORMAL') {
    if (!draft.noLoss || !draft.noFailurePath || !draft.from || !draft.to || !draft.reason.trim()) {
      throw new Error('请核实无损失和无失效路径，并填写观察窗口及理由')
    }
    risk.normal = { noLoss: true, noFailurePath: true, reason: draft.reason.trim(), from: isoTime(draft.from), to: isoTime(draft.to) }
    return risk
  }
  risk.nature = draft.nature
  if (draft.ruleEvidence.length) {
    const revision = draft.standardRevision
    if (!revision || !Number.isInteger(revision) || revision < 1) throw new Error('请重新读取分级标准后引用条款')
    if (draft.ruleEvidence.length > 20) throw new Error('一次最多引用 20 条')
    const ids = new Set<string>()
    risk.standardRevision = revision
    risk.ruleEvidence = draft.ruleEvidence.map(row => {
      if (!/^P[0-3]-(0[1-9]|[1-9][0-9])$/.test(row.ruleId) || ids.has(row.ruleId)) throw new Error('请选择不重复的分级条款')
      ids.add(row.ruleId)
      if (!evidenceKeys.includes(row.evidenceKey)) throw new Error(row.ruleId + ' 需要关联本项证据')
      if (!row.reason.trim() || row.reason.length > 500) throw new Error(row.ruleId + ' 需要填写核实说明，最多 500 字')
      return { ...row, reason: row.reason.trim() }
    })
    if (draft.forcedFacts.length) risk.forcedFacts = draft.forcedFacts.map(f => ({ ...f }))
    return risk
  }
  if (draft.nature === 'IMPROVEMENT') return risk
  for (const key of ['actualImpact', 'potentialImpact', 'likelihood30d', 'protection', 'imminentEvidenceKey'] as const) {
    if (draft[key]) risk[key] = draft[key]
  }
  if (draft.firstImpactAt) risk.firstImpactAt = isoTime(draft.firstImpactAt)
  if (draft.validUntil) risk.validUntil = isoTime(draft.validUntil)
  if (draft.prediction === 'TIME') {
    if (!draft.failureAt) throw new Error('请选择预计失效时间')
    risk.failureAt = isoTime(draft.failureAt)
  }
  if (draft.prediction === 'CAPACITY') {
    const { remaining, netGrowth, unit, windowSeconds, sampledAt } = draft
    if (remaining == null || netGrowth == null || !unit.trim() || !windowSeconds || !sampledAt || !risk.validUntil) {
      throw new Error('请填写容量、净增长、单位、采样窗口、采样时间与有效期')
    }
    risk.capacity = { remaining, netGrowth, unit: unit.trim(), windowSeconds, sampledAt: isoTime(sampledAt) }
  }
  if (draft.prediction && (!risk.capacity || risk.capacity.netGrowth > 0)) {
    for (const key of ['actionMinutes', 'validationMinutes', 'bufferMinutes'] as const) {
      if (draft[key] == null || !Number.isInteger(draft[key])) throw new Error('请填写处置、验证和安全余量的分钟数，允许填 0')
      risk[key] = draft[key]
    }
  }
  if (draft.forcedFacts.length) risk.forcedFacts = draft.forcedFacts.map(f => ({ ...f }))
  return risk
}
