import type { AgentEvent } from '@/types/agent'

export interface MonitorRule { ruleCode: string; ruleName: string; status: string; anomalyCount: number; differenceAmount: string | number; message: string }
export interface MonitorEvidence { monitorRunId: number; run: { runNo: string; status: string }; rules: MonitorRule[] }
export function monitorEvidence(events: AgentEvent[]): MonitorEvidence[] {
  const batches = new Map<number, MonitorEvidence>()
  for (const event of events) {
    if (event.kind !== 'BUSINESS_MONITOR_RESULT') continue
    try {
      const value = JSON.parse(event.payloadJson) as MonitorEvidence
      if (Number.isSafeInteger(value.monitorRunId) && value.monitorRunId > 0 && value.run?.runNo && Array.isArray(value.rules)) batches.set(value.monitorRunId, value)
    } catch { /* 缺失的执行证据不推断为已通过。 */ }
  }
  return [...batches.values()]
}
