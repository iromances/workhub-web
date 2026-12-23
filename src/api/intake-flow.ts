import type { ApiResponse } from '@/types/http'
import type { IntakeUserRef } from '@/types/intake-request'
import type { IntakeFlowConfig, IntakeFlowNodeInput, IntakeFlowTypeCode, IntakeStageHandlerRole } from '@/types/intake-flow'

import http from './http'

/** 两种需求类型各自的配置：启用的流程、阶段处理人、该类型的全部阶段动作。 */
export async function fetchIntakeFlowConfigs(): Promise<IntakeFlowConfig[]> {
  const response = await http.get<ApiResponse<IntakeFlowConfig[]>>('/intake-flows')
  return response.data.data
}

/** 固定审批人的候选：全部启用账号。 */
export async function fetchIntakeFlowApproverOptions(): Promise<IntakeUserRef[]> {
  const response = await http.get<ApiResponse<IntakeUserRef[]>>('/intake-flows/approver-options')
  return response.data.data
}

/** 保存节点链：每次保存产生一个新版本并启用，旧版本停用。 */
export async function saveIntakeFlowNodes(typeCode: IntakeFlowTypeCode, nodes: IntakeFlowNodeInput[]): Promise<IntakeFlowConfig> {
  const response = await http.put<ApiResponse<IntakeFlowConfig>>(`/intake-flows/${typeCode}/nodes`, { nodes })
  return response.data.data
}

/** 停用：停用后该类型不能再提新需求单，在途的不受影响。 */
export async function disableIntakeFlow(typeCode: IntakeFlowTypeCode): Promise<IntakeFlowConfig> {
  const response = await http.post<ApiResponse<IntakeFlowConfig>>(`/intake-flows/${typeCode}/disable`)
  return response.data.data
}

/** 保存阶段处理人，必须覆盖该类型的全部动作。 */
export async function saveIntakeStageHandlers(typeCode: IntakeFlowTypeCode, handlers: { actionCode: string; handlerRole: IntakeStageHandlerRole }[]): Promise<IntakeFlowConfig> {
  const response = await http.put<ApiResponse<IntakeFlowConfig>>(`/intake-flows/${typeCode}/stage-handlers`, { handlers })
  return response.data.data
}
