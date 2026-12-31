import type { TestDeploymentRequest } from '@/types/test-deployment'
import type { ApiResponse, PageResponse } from '@/types/http'
import type { WecomApprovalImport, WecomApprovalPage, WecomApprovalPreview, WecomApprovalQuery, WecomApprovalSyncResult } from '@/types/wecom-approval'
import type { DemandTypeFilter, DevelopmentAnalysisResponse, IntakeAiDevelopment, IntakeBoard, IntakeBoardGroupBy, IntakeBusinessLineUpdateRequest, IntakeClarificationAnalysisResponse, IntakeDashboard, IntakeDetail, IntakeRequirementFolder, IntakeStageActionRequest, IntakeSubmitTestReview, IntakeSummary, IntakeTodo, IntakeTodoCreateRequest, IntakeTodoStatusRequest, IntakeTodoUpdateRequest } from '@/types/work-item'

import { isAxiosError } from 'axios'
import { approvalFileError, decodeApprovalFile, type ApprovalFileRequest } from './wecomApprovalFile'
import http from './http'
export { buildIntakeTodoPath, buildIntakeTodoScreenshotsPath, buildIntakeTodoStatusPath, buildIntakeTodosPath } from './intakeTodoPaths'
import { buildIntakeTodoPath, buildIntakeTodoScreenshotsPath, buildIntakeTodoStatusPath, buildIntakeTodosPath } from './intakeTodoPaths'

export async function fetchDesktopCapabilities(): Promise<{ openFolderEnabled: boolean }> {
  const response = await http.get<ApiResponse<{ openFolderEnabled: boolean }>>('/intake/desktop-capabilities')
  return response.data.data
}

export async function fetchIntakeRecords(params?: {
  status?: string
  requirementName?: string
  approvalCode?: string
  proposerName?: string
  developmentOwnerUserName?: string
  /** 一个词命中需求编号、名称、描述、备注、提出人、研发负责人（账号或显示名）任一字段 */
  keyword?: string
  businessLine?: string
  requirementType?: string
  demandStatus?: string
  releasedStartDate?: string
  releasedEndDate?: string
  page?: number
  pageSize?: number
}): Promise<PageResponse<IntakeSummary>> {
  const response = await http.get<ApiResponse<PageResponse<IntakeSummary>>>('/intake', { params })
  return response.data.data
}

export async function fetchIntakeDashboard(demandType: DemandTypeFilter = 'ALL'): Promise<IntakeDashboard> {
  const response = await http.get<ApiResponse<IntakeDashboard>>('/intake/dashboard', { params: { demandType } })
  return response.data.data
}

export async function fetchIntakeBoard(
  includeClosed = false,
  groupBy: IntakeBoardGroupBy = 'demandOwner',
): Promise<IntakeBoard> {
  const response = await http.get<ApiResponse<IntakeBoard>>('/intake/board', { params: { includeClosed, groupBy } })
  return response.data.data
}

export async function fetchIntakeDetail(id: number, recordView = true): Promise<IntakeDetail> {
  const response = await http.get<ApiResponse<IntakeDetail>>(`/intake/${id}`, { params: { recordView } })
  return response.data.data
}

export async function fetchIntakeTodos(id: number): Promise<PageResponse<IntakeTodo>> {
  const response = await http.get<ApiResponse<PageResponse<IntakeTodo>>>(buildIntakeTodosPath(id))
  return response.data.data
}

export async function createIntakeTodo(id: number, request: IntakeTodoCreateRequest): Promise<IntakeTodo> {
  const response = await http.post<ApiResponse<IntakeTodo>>(buildIntakeTodosPath(id), request)
  return response.data.data
}

export async function updateIntakeTodo(id: number, todoId: number, request: IntakeTodoUpdateRequest): Promise<IntakeTodo> {
  const response = await http.put<ApiResponse<IntakeTodo>>(buildIntakeTodoPath(id, todoId), request)
  return response.data.data
}

export async function updateIntakeTodoStatus(id: number, todoId: number, request: IntakeTodoStatusRequest): Promise<IntakeTodo> {
  const response = await http.post<ApiResponse<IntakeTodo>>(buildIntakeTodoStatusPath(id, todoId), request)
  return response.data.data
}

export async function syncIntakeTodoScreenshots(
  id: number,
  todoId: number,
  request: { files: File[]; removedIds: number[] },
): Promise<IntakeTodo> {
  const formData = new FormData()
  request.files.forEach((file) => formData.append('files', file))
  request.removedIds.forEach((attachmentId) => formData.append('removedIds', String(attachmentId)))
  const response = await http.post<ApiResponse<IntakeTodo>>(buildIntakeTodoScreenshotsPath(id, todoId), formData)
  return response.data.data
}

export async function deleteIntakeTodo(id: number, todoId: number): Promise<void> {
  await http.delete<ApiResponse<void>>(buildIntakeTodoPath(id, todoId))
}

async function postWecomApproval<T>(operation: 'search' | 'preview' | 'import' | 'sync', body: object = {}) {
  const { data } = await http.post<ApiResponse<T>>(`/intake/wecom-approvals/${operation}`, body)
  if (data.code !== 0 || !data.data) {
    throw new Error(data.message || '企微审批请求未完成，请稍后重试')
  }
  return data.data
}

export function searchWecomApprovals(query: WecomApprovalQuery) {
  return postWecomApproval<WecomApprovalPage>('search', query)
}

/** 立即同步一轮增量；后端已在同步或刚同步过时返回 skipped。 */
export function syncWecomApprovals() {
  return postWecomApproval<WecomApprovalSyncResult>('sync')
}

export function previewWecomApproval(approvalCode: string) {
  return postWecomApproval<WecomApprovalPreview>('preview', { approvalCode })
}

export async function fetchWecomApprovalFile(request: ApprovalFileRequest, signal: AbortSignal) {
  try {
    const response = await http.post<Blob>('/intake/wecom-approvals/attachment', request, {
      responseType: 'blob', signal,
    })
    return await decodeApprovalFile(response.data, String(response.headers['content-disposition'] || ''),
      request.position, request.pdfFirstPage)
  } catch (error) {
    if (isAxiosError(error)) throw await approvalFileError(error.response?.data)
    throw error
  }
}

export function importWecomApproval(request: WecomApprovalImport) {
  return postWecomApproval<IntakeDetail>('import', request)
}

export async function createUploadIntake(formData: FormData): Promise<IntakeDetail> {
  const projectGroup = formData.get('projectGroup')
  if (typeof projectGroup === 'string' && projectGroup && !formData.has('businessLineCode')) {
    formData.append('businessLineCode', projectGroup)
  }
  const response = await http.post<ApiResponse<IntakeDetail>>('/intake/upload', formData)
  return response.data.data
}

export async function retryIntakeEnrichment(id: number): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/enrichment/retry`)
  return response.data.data
}

export async function openIntakeRequirementFolder(id: number): Promise<IntakeRequirementFolder> {
  const response = await http.post<ApiResponse<IntakeRequirementFolder>>(`/intake/${id}/requirement-folder/open`)
  return response.data.data
}

export async function openIntakeDevelopmentPlanFolder(id: number): Promise<IntakeRequirementFolder> {
  const response = await http.post<ApiResponse<IntakeRequirementFolder>>(`/intake/${id}/development-plan-folder/open`)
  return response.data.data
}

export async function updateIntakeAiAgent(id: number, agentId: string | null): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/ai-agent`, { agentId })
  return response.data.data
}

export async function rollbackIntakeStage(id: number, reason: string): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/stage-rollback`, { reason })
  return response.data.data
}

export async function advanceIntakeStage(id: number, request: IntakeStageActionRequest | FormData): Promise<IntakeDetail> {
  const isFormData = typeof FormData !== 'undefined' && request instanceof FormData
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/stage-actions`, request, isFormData ? {} : undefined)
  return response.data.data
}

export async function pauseIntakeDemand(id: number, request: { reason: string; pauseDate: string }): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/pause`, request)
  return response.data.data
}

export async function resumeIntakeDemand(id: number): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/resume`)
  return response.data.data
}

export async function updateIntakeZentaoLink(id: number, zentaoUrl: string): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/zentao-link`, { zentaoUrl })
  return response.data.data
}

export async function updateIntakeDevelopmentBranch(id: number, developmentBranchName: string): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/development-branch`, { developmentBranchName })
  return response.data.data
}

export async function updateIntakeApprovalCode(id: number, approvalCode: string): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/approval-code`, { approvalCode })
  return response.data.data
}

export async function updateIntakeBusinessLine(id: number, request: IntakeBusinessLineUpdateRequest): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/business-line`, request)
  return response.data.data
}

export async function updateIntakePriority(id: number, request: { priority: string }): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/priority`, request)
  return response.data.data
}

export async function updateIntakeRequirementType(id: number, request: { requirementType: string }): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/requirement-type`, request)
  return response.data.data
}

export async function generateIntakeSqlDraft(id: number): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/sql-draft`, undefined, { timeout: 0 })
  return response.data.data
}

export async function fetchDevelopmentAnalysis(id: number): Promise<DevelopmentAnalysisResponse | null> {
  const response = await http.get<ApiResponse<DevelopmentAnalysisResponse | null>>(`/intake/${id}/development-analysis`)
  return normalizeDevelopmentAnalysis(response.data.data)
}

export async function fetchDevelopmentAnalysisHistory(id: number): Promise<DevelopmentAnalysisResponse[]> {
  const response = await http.get<ApiResponse<DevelopmentAnalysisResponse[]>>(`/intake/${id}/development-analysis/history`)
  return response.data.data || []
}

export async function startDevelopmentAnalysis(id: number): Promise<DevelopmentAnalysisResponse> {
  const response = await http.post<ApiResponse<DevelopmentAnalysisResponse>>(`/intake/${id}/development-analysis`, undefined, { timeout: 0 })
  return response.data.data
}

export async function fetchClarificationAnalysis(id: number): Promise<IntakeClarificationAnalysisResponse | null> {
  const response = await http.get<ApiResponse<IntakeClarificationAnalysisResponse | null>>(`/intake/${id}/clarification-analysis`)
  return response.data.data
}

export async function fetchClarificationAnalysisHistory(id: number): Promise<IntakeClarificationAnalysisResponse[]> {
  const response = await http.get<ApiResponse<IntakeClarificationAnalysisResponse[]>>(`/intake/${id}/clarification-analysis/history`)
  return response.data.data || []
}

export async function startClarificationAnalysis(id: number): Promise<IntakeClarificationAnalysisResponse> {
  const response = await http.post<ApiResponse<IntakeClarificationAnalysisResponse>>(`/intake/${id}/clarification-analysis`, undefined, { timeout: 0 })
  return response.data.data
}

export async function replyClarificationItem(
  id: number,
  request: { itemType: 'QUESTION' | 'RISK'; itemIndex: number; responseText?: string | null },
): Promise<IntakeClarificationAnalysisResponse> {
  const response = await http.post<ApiResponse<IntakeClarificationAnalysisResponse>>(
    `/intake/${id}/clarification-analysis/items/reply`,
    request,
  )
  return response.data.data
}

export async function updateDevelopmentAnalysisOwners(
  id: number,
  workItems: Array<{ index: number; ownerUserName: string | null }>,
): Promise<DevelopmentAnalysisResponse> {
  const response = await http.post<ApiResponse<DevelopmentAnalysisResponse>>(
    `/intake/${id}/development-analysis/owners`,
    { workItems },
  )
  return normalizeDevelopmentAnalysis(response.data.data)
}

export async function updateDevelopmentAnalysisDraft(
  id: number,
  draft: {
    projectGroup: string | null
    totalEstimatedEffort: string | null
    developmentEstimatedEffort: string | null
    testingEstimatedEffort: string | null
    plannedDueDate: string | null
    workItems: Array<{
      title: string
      description: string | null
      requirementChangePoint: string | null
      taskType: string | null
      targetResources: string[]
      changePoints: string[]
      systemTags: string[]
      evidenceRefs: string[]
      confidence: string | null
      moduleName: string | null
      relatedFiles: string[]
      estimatedEffort: string | null
      ownerUserName: string | null
      priority: string | null
      plannedStartDate: string | null
      plannedEndDate: string | null
      dependency: string | null
      risk: string | null
    }>
  },
): Promise<DevelopmentAnalysisResponse> {
  const response = await http.post<ApiResponse<DevelopmentAnalysisResponse>>(
    `/intake/${id}/development-analysis/draft`,
    {
      ...draft,
      businessLine: draft.projectGroup,
      projectGroup: undefined,
    },
  )
  return normalizeDevelopmentAnalysis(response.data.data)
}

export async function confirmDevelopmentAnalysis(id: number): Promise<void> {
  await http.post<ApiResponse<unknown>>(`/intake/${id}/development-analysis/confirm`)
}

export interface DevelopmentZentaoSyncItemResult {
  title: string
  zentaoTaskId: string | null
  zentaoTaskUrl: string | null
  action: 'CREATED' | 'UPDATED' | 'CANCELLED' | 'FAILED'
  error: string | null
}

export interface DevelopmentZentaoSyncResponse {
  intakeId: number
  syncStatus: 'SYNCED' | 'PARTIAL' | 'FAILED'
  summary: string
  items: DevelopmentZentaoSyncItemResult[]
}

export async function syncDevelopmentZentao(id: number): Promise<DevelopmentZentaoSyncResponse> {
  const response = await http.post<ApiResponse<DevelopmentZentaoSyncResponse>>(
    `/intake/${id}/development-analysis/zentao-sync`,
  )
  return response.data.data
}


export async function deleteIntake(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/intake/${id}`)
}

export async function appendIntakeAttachments(id: number, formData: FormData): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/intake/${id}/attachments`, formData)
  return response.data.data
}

export async function deleteIntakeAttachment(id: number, attachmentId: number): Promise<IntakeDetail> {
  const response = await http.delete<ApiResponse<IntakeDetail>>(`/attachments/${attachmentId}`, {
    params: { intakeId: id },
  })
  return response.data.data
}

export async function replaceIntakeAttachment(id: number, attachmentId: number, formData: FormData): Promise<IntakeDetail> {
  const response = await http.post<ApiResponse<IntakeDetail>>(`/attachments/${attachmentId}/replace`, formData, {
    params: { intakeId: id },
  })
  return response.data.data
}

export async function downloadAttachment(id: number): Promise<Blob> {
  const response = await http.get(`/attachments/${id}/download`, { responseType: 'blob' })
  return response.data as Blob
}

function normalizeDevelopmentAnalysis<T extends DevelopmentAnalysisResponse | null>(analysis: T): T {
  if (!analysis?.draft) {
    return analysis
  }
  const draft = analysis.draft as typeof analysis.draft & { businessLine?: string; projectGroup?: string | null }
  if (!draft.projectGroup && draft.businessLine) {
    draft.projectGroup = draft.businessLine
  }
  return analysis
}

export async function fetchIntakeAiDevelopment(id: number): Promise<IntakeAiDevelopment | null> {
  const response = await http.get<ApiResponse<IntakeAiDevelopment | null>>(`/intake/${id}/ai-development`)
  return response.data.data
}

export async function retryIntakeAiDevelopment(id: number): Promise<IntakeAiDevelopment> {
  const response = await http.post<ApiResponse<IntakeAiDevelopment>>(`/intake/${id}/ai-development/retry`)
  return response.data.data
}

export async function fetchSubmitTestReview(id: number): Promise<IntakeSubmitTestReview | null> {
  const response = await http.get<ApiResponse<IntakeSubmitTestReview | null>>(`/intake/${id}/submit-test-review`)
  return response.data.data
}

export async function startSubmitTestReview(id: number): Promise<IntakeSubmitTestReview> {
  const response = await http.post<ApiResponse<IntakeSubmitTestReview>>(`/intake/${id}/submit-test-review`)
  return response.data.data
}

export async function confirmSubmitTest(
  id: number,
  request: { testOwnerUserName: string; environmentCode?: string; forceConfirm: boolean; skipAiReview?: boolean; createZentaoTestTask?: boolean; triggerJenkins?: boolean; actualEffort?: string; actualCompletedTime?: string; occurredAt?: string; jenkinsJobName?: string; testDeployment?: TestDeploymentRequest; testDeployments?: TestDeploymentRequest[] },
): Promise<IntakeSubmitTestReview> {
  const response = await http.post<ApiResponse<IntakeSubmitTestReview>>(`/intake/${id}/submit-test-review/confirm`, request, { timeout: 180000 })
  return response.data.data
}
