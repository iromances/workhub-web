import type { IntakeAnalysisPhase, IntakeSummary } from '../../types/work-item'

/** 缺少名称时只在清单借用描述首行，复制和详情仍按原字段展示。 */
export function intakeTitle(row: Pick<IntakeSummary, 'id' | 'requirementName' | 'requirementSummary' | 'approvalCode'>) {
  return row.requirementName?.trim() || row.requirementSummary?.trim().split(/[\r\n]/, 1)[0]?.trim()
    || row.approvalCode?.trim() || String(row.id)
}

export function analysisLabel(phase?: IntakeAnalysisPhase | null) {
  if (phase === 'CLARIFICATION') return '需求澄清中'
  if (phase === 'DEVELOPMENT') return '任务拆解中'
  return ''
}

export function displayTotalEffort(value?: string | null) {
  const hours = value?.trim()
  return hours && /^\d+(?:\.\d+)?h$/i.test(hours) ? hours : '—'
}

export function initialAnalysisChoices() {
  return { aiClarificationEnabled: false, aiDevelopmentAnalysisEnabled: false }
}

export function analysisChoicesForStage(action: string, choices: ReturnType<typeof initialAnalysisChoices>) {
  if (action !== 'START_CLARIFICATION') return {}
  return {
    aiClarificationEnabled: choices.aiClarificationEnabled === true,
    aiDevelopmentAnalysisEnabled: choices.aiDevelopmentAnalysisEnabled === true,
  }
}
