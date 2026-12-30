import type { ApiResponse } from '@/types/http'
import type { IntakeAttachment } from '@/types/work-item'
import type { TestExecutionProgress, TestGateResult, TestRoundCase, TestRoundDetail, TestRoundResult, TestRoundSummary } from '@/types/testRound'

import http from './http'

/** 某个需求的全部测试轮次，新的在前。 */
export async function fetchTestRounds(intakeId: number): Promise<TestRoundSummary[]> {
  const response = await http.get<ApiResponse<TestRoundSummary[]>>('/test/rounds', { params: { intakeId } })
  return response.data.data
}

export async function fetchTestRound(id: number): Promise<TestRoundDetail> {
  const response = await http.get<ApiResponse<TestRoundDetail>>(`/test/rounds/${id}`)
  return response.data.data
}

/** 「测试通过」门禁预检：现在能不能点，不能的话卡在哪。 */
export async function fetchTestGate(intakeId: number): Promise<TestGateResult> {
  const response = await http.get<ApiResponse<TestGateResult>>(`/test/intakes/${intakeId}/test-gate`)
  return response.data.data
}

export async function createTestRound(payload: {
  intakeId: number
  title: string
  roundType: string
  environmentCode?: string | null
  autoExecuteEnabled?: boolean
}): Promise<TestRoundSummary> {
  const response = await http.post<ApiResponse<TestRoundSummary>>('/test/rounds', payload)
  return response.data.data
}

/** 加用例。回归轮可以带上上一轮没通过的用例。返回实际加进去的条数。 */
export async function addTestRoundCases(id: number, payload: { caseIds: number[]; bringPrevious: boolean }): Promise<number> {
  const response = await http.post<ApiResponse<number>>(`/test/rounds/${id}/cases`, payload)
  return response.data.data
}

export async function setTestRoundResult(
  roundId: number,
  roundCaseId: number,
  payload: { result: TestRoundResult; remark?: string | null; expectedVersion: number },
): Promise<TestRoundCase> {
  const response = await http.put<ApiResponse<TestRoundCase>>(`/test/rounds/${roundId}/cases/${roundCaseId}/result`, payload)
  return response.data.data
}

export async function assignTestRoundCase(
  roundId: number,
  roundCaseId: number,
  payload: { assigneeUserName: string | null; expectedVersion: number },
): Promise<TestRoundCase> {
  const response = await http.put<ApiResponse<TestRoundCase>>(`/test/rounds/${roundId}/cases/${roundCaseId}/assignee`, payload)
  return response.data.data
}

export async function listTestRoundEvidence(roundId: number, roundCaseId: number): Promise<IntakeAttachment[]> {
  const response = await http.get<ApiResponse<IntakeAttachment[]>>(`/test/rounds/${roundId}/cases/${roundCaseId}/evidence`)
  return response.data.data
}

/** 传截图证据：最多 6 张，单张不超过 20MB。返回这条轮次用例现在的全部证据。 */
export async function uploadTestRoundEvidence(roundId: number, roundCaseId: number, file: File): Promise<IntakeAttachment[]> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await http.post<ApiResponse<IntakeAttachment[]>>(`/test/rounds/${roundId}/cases/${roundCaseId}/evidence`, formData)
  return response.data.data
}

export async function deleteTestRoundEvidence(roundId: number, roundCaseId: number, attachmentId: number): Promise<IntakeAttachment[]> {
  const response = await http.delete<ApiResponse<IntakeAttachment[]>>(`/test/rounds/${roundId}/cases/${roundCaseId}/evidence/${attachmentId}`)
  return response.data.data
}

/** 一键提缺陷：只有失败或阻塞的用例能提，同一条只能提一张。 */
export async function reportTestRoundDefect(roundId: number, roundCaseId: number): Promise<{ ticketId: number; ticketNo: string }> {
  const response = await http.post<ApiResponse<{ ticketId: number; ticketNo: string }>>(`/test/rounds/${roundId}/cases/${roundCaseId}/defect`)
  return response.data.data
}

export async function fetchTestRoundExecution(roundId: number): Promise<TestExecutionProgress> {
  const response = await http.get<ApiResponse<TestExecutionProgress>>(`/test/rounds/${roundId}/execution`)
  return response.data.data
}

/** 开关自动执行。关着时这一轮的任何操作都不产生员工运行。 */
export async function setTestRoundAutoExecute(roundId: number, payload: { enabled: boolean; expectedVersion: number }): Promise<TestRoundSummary> {
  const response = await http.put<ApiResponse<TestRoundSummary>>(`/test/rounds/${roundId}/auto-execute-switch`, payload)
  return response.data.data
}

/** 启动：把还没出结果的用例交给选定的数字员工。 */
export async function startTestRoundAutoExecute(roundId: number, payload: { agentId: string; skillIds: number[] }): Promise<TestRoundSummary> {
  const response = await http.post<ApiResponse<TestRoundSummary>>(`/test/rounds/${roundId}/auto-execute`, payload)
  return response.data.data
}

/** 关闭并出报告。关闭后结果不能再改。 */
export async function closeTestRound(roundId: number): Promise<TestRoundDetail> {
  const response = await http.post<ApiResponse<TestRoundDetail>>(`/test/rounds/${roundId}/close`)
  return response.data.data
}
