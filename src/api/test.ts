import type { ApiResponse, PageResponse } from '@/types/http'
import type {
  TestCaseFilter,
  TestCaseForm,
  TestCaseHistoryResponse,
  TestCaseImportResult,
  TestCaseResponse,
  TestCaseReuseResponse,
  TestCaseStatus,
  TestModuleImportResult,
  TestModuleResponse,
  TestOptionsResponse,
  TestOverviewResponse,
  TestPointCoverage,
  TestPointResponse,
  TestPointStatus,
  TestReviewDetail,
  TestReviewSummary,
} from '@/types/test'

import http from './http'

/** 测试页面的下拉选项：启用的业务线和账号。 */
export async function fetchTestOptions(): Promise<TestOptionsResponse> {
  const response = await http.get<ApiResponse<TestOptionsResponse>>('/test/options')
  return response.data.data
}

/** 需求「测试」页签的汇总。 */
export async function fetchTestOverview(intakeId: number): Promise<TestOverviewResponse> {
  const response = await http.get<ApiResponse<TestOverviewResponse>>(`/test/intakes/${intakeId}/overview`)
  return response.data.data
}

// ---- 模块树 ----

export async function fetchTestModules(businessLineCode: string, systemName?: string, includeDisabled = false): Promise<TestModuleResponse[]> {
  const response = await http.get<ApiResponse<TestModuleResponse[]>>('/test/modules', {
    params: { businessLineCode, systemName: systemName || undefined, includeDisabled },
  })
  return response.data.data
}

export async function fetchTestSystemNames(businessLineCode: string): Promise<string[]> {
  const response = await http.get<ApiResponse<string[]>>('/test/modules/systems', { params: { businessLineCode } })
  return response.data.data
}

export async function createTestModule(payload: { businessLineCode: string; systemName: string; parentId: number | null; moduleName: string }): Promise<TestModuleResponse> {
  const response = await http.post<ApiResponse<TestModuleResponse>>('/test/modules', payload)
  return response.data.data
}

export async function renameTestModule(id: number, moduleName: string, sortOrder: number | null, expectedVersion: number): Promise<TestModuleResponse> {
  const response = await http.put<ApiResponse<TestModuleResponse>>(`/test/modules/${id}`, { moduleName, sortOrder, expectedVersion })
  return response.data.data
}

export async function moveTestModule(id: number, parentId: number, expectedVersion: number): Promise<TestModuleResponse> {
  const response = await http.post<ApiResponse<TestModuleResponse>>(`/test/modules/${id}/move`, { parentId, expectedVersion })
  return response.data.data
}

export async function setTestModuleStatus(id: number, status: 'ENABLED' | 'DISABLED', expectedVersion: number): Promise<TestModuleResponse> {
  const response = await http.post<ApiResponse<TestModuleResponse>>(`/test/modules/${id}/${status === 'ENABLED' ? 'enable' : 'disable'}`, { expectedVersion })
  return response.data.data
}

export async function importTestModulesFromIntake(intakeId: number): Promise<TestModuleImportResult> {
  const response = await http.post<ApiResponse<TestModuleImportResult>>(`/test/modules/import-from-intake/${intakeId}`)
  return response.data.data
}

// ---- 用例 ----

export async function fetchTestCases(filter: TestCaseFilter): Promise<PageResponse<TestCaseResponse>> {
  const response = await http.get<ApiResponse<PageResponse<TestCaseResponse>>>('/test/cases', { params: toCaseQuery(filter) })
  return response.data.data
}

/** 查询参数：空值不带，模块编号用逗号连起来（和巡检接口的做法一致）。 */
function toCaseQuery(filter: TestCaseFilter): Record<string, unknown> {
  const params: Record<string, unknown> = { ...filter, moduleIds: filter.moduleIds?.length ? filter.moduleIds.join(',') : undefined }
  for (const key of Object.keys(params)) {
    if (params[key] === undefined || params[key] === '') delete params[key]
  }
  return params
}

export async function fetchTestCase(id: number): Promise<TestCaseResponse> {
  const response = await http.get<ApiResponse<TestCaseResponse>>(`/test/cases/${id}`)
  return response.data.data
}

export async function fetchTestCaseHistory(id: number): Promise<TestCaseHistoryResponse[]> {
  const response = await http.get<ApiResponse<TestCaseHistoryResponse[]>>(`/test/cases/${id}/history`)
  return response.data.data
}

export async function createTestCase(form: TestCaseForm): Promise<TestCaseResponse> {
  const response = await http.post<ApiResponse<TestCaseResponse>>('/test/cases', form)
  return response.data.data
}

export async function updateTestCase(id: number, expectedVersion: number, form: TestCaseForm): Promise<TestCaseResponse> {
  const response = await http.put<ApiResponse<TestCaseResponse>>(`/test/cases/${id}`, { expectedVersion, form })
  return response.data.data
}

export async function changeTestCaseStatus(id: number, status: TestCaseStatus, expectedVersion: number): Promise<TestCaseResponse> {
  const response = await http.post<ApiResponse<TestCaseResponse>>(`/test/cases/${id}/status`, { status, expectedVersion })
  return response.data.data
}

export async function linkTestCase(id: number, intakeId: number, linkType: 'NEW' | 'REUSE'): Promise<TestCaseResponse> {
  const response = await http.post<ApiResponse<TestCaseResponse>>(`/test/cases/${id}/links`, { intakeId, linkType })
  return response.data.data
}

export async function unlinkTestCase(id: number, intakeId: number): Promise<TestCaseResponse> {
  const response = await http.delete<ApiResponse<TestCaseResponse>>(`/test/cases/${id}/links/${intakeId}`)
  return response.data.data
}

/** 「按系统复用」勾选后批量挂到需求上，返回新挂上的条数。 */
export async function linkTestCasesBatch(intakeId: number, caseIds: number[], linkType: 'NEW' | 'REUSE'): Promise<number> {
  const response = await http.post<ApiResponse<number>>('/test/cases/link-batch', { intakeId, caseIds, linkType })
  return response.data.data
}

export async function fetchReuseCandidates(intakeId: number): Promise<TestCaseReuseResponse> {
  const response = await http.get<ApiResponse<TestCaseReuseResponse>>('/test/cases/reuse-candidates', { params: { intakeId } })
  return response.data.data
}

/** 左树每个节点的数字：直接挂在该节点下的在用用例数，键是「业务线::系统」。 */
export async function fetchTestCaseLeafCounts(businessLineCode: string): Promise<Record<string, number>> {
  const response = await http.get<ApiResponse<Record<string, number>>>('/test/cases/leaf-counts', { params: { businessLineCode } })
  return response.data.data
}

export async function exportTestCases(filter: TestCaseFilter): Promise<Blob> {
  const response = await http.get<Blob>('/test/cases/export', { params: toCaseQuery(filter), responseType: 'blob' })
  return response.data
}

export async function downloadTestCaseTemplate(): Promise<Blob> {
  const response = await http.get<Blob>('/test/cases/import-template', { responseType: 'blob' })
  return response.data
}

export async function importTestCases(file: File, target: { businessLineCode: string; systemName?: string; moduleId?: number | null }): Promise<TestCaseImportResult> {
  const form = new FormData()
  form.append('file', file)
  form.append('businessLineCode', target.businessLineCode)
  if (target.systemName) form.append('systemName', target.systemName)
  if (target.moduleId) form.append('moduleId', String(target.moduleId))
  const response = await http.post<ApiResponse<TestCaseImportResult>>('/test/cases/import', form)
  return response.data.data
}

// ---- 测试点 ----

export async function fetchTestPoints(intakeId: number): Promise<TestPointResponse[]> {
  const response = await http.get<ApiResponse<TestPointResponse[]>>('/test/points', { params: { intakeId } })
  return response.data.data
}

export async function fetchTestPointCoverage(intakeId: number): Promise<TestPointCoverage> {
  const response = await http.get<ApiResponse<TestPointCoverage>>('/test/points/coverage', { params: { intakeId } })
  return response.data.data
}

export async function createTestPoint(intakeId: number, point: { title: string; description?: string; moduleName?: string; requirementSource?: string; sceneType?: string; riskLevel?: string }): Promise<TestPointResponse> {
  const response = await http.post<ApiResponse<TestPointResponse>>('/test/points', point, { params: { intakeId } })
  return response.data.data
}

export async function changeTestPointStatus(intakeId: number, pointIds: number[], status: TestPointStatus): Promise<number> {
  const response = await http.post<ApiResponse<number>>('/test/points/status', { pointIds, status }, { params: { intakeId } })
  return response.data.data
}

// ---- 评审 ----

export async function fetchTestReviews(params: { keyword?: string; status?: string; page?: number; pageSize?: number }): Promise<PageResponse<TestReviewSummary>> {
  const response = await http.get<ApiResponse<PageResponse<TestReviewSummary>>>('/test/reviews', { params })
  return response.data.data
}

export async function fetchTestReview(id: number): Promise<TestReviewDetail> {
  const response = await http.get<ApiResponse<TestReviewDetail>>(`/test/reviews/${id}`)
  return response.data.data
}

export async function createTestReview(payload: { title: string; caseIds: number[]; reviewers: string[] }): Promise<TestReviewSummary> {
  const response = await http.post<ApiResponse<TestReviewSummary>>('/test/reviews', payload)
  return response.data.data
}

export async function concludeTestReview(reviewId: number, caseId: number, conclusion: 'PASS' | 'REJECT', comment: string): Promise<void> {
  await http.post<ApiResponse<void>>(`/test/reviews/${reviewId}/items/${caseId}/conclusion`, { conclusion, comment })
}

export async function commentTestReview(reviewId: number, caseId: number | null, content: string): Promise<void> {
  await http.post<ApiResponse<void>>(`/test/reviews/${reviewId}/comments`, { caseId, content })
}

export async function closeTestReview(reviewId: number): Promise<TestReviewDetail> {
  const response = await http.post<ApiResponse<TestReviewDetail>>(`/test/reviews/${reviewId}/close`)
  return response.data.data
}
