import type { ApiResponse, PageResponse } from '@/types/http'
import type { IntakeRequestDetail, IntakeRequestScope, IntakeRequestSummary, IntakeRequestFormValues, IntakeUserRef } from '@/types/intake-request'

import http from './http'

/** 开发负责人、质量负责人的候选：有阶段操作权限的启用账号。需要新建需求单的权限。 */
export async function fetchIntakeRequestOwnerOptions(): Promise<IntakeUserRef[]> {
  const response = await http.get<ApiResponse<IntakeUserRef[]>>('/intake-requests/owner-options')
  return response.data.data
}

/** 新建需求单的请求体：表单字段与文件。空值不传，日期与布尔都转成文本。 */
export function buildIntakeRequestFormData(values: IntakeRequestFormValues, files: File[], keepAttachmentIds: number[] = []): FormData {
  const formData = new FormData()
  const text: Record<string, string | null> = {
    requirementType: values.requirementType,
    title: values.title,
    summary: values.summary,
    subsidiary: values.subsidiary,
    businessLineCode: values.businessLineCode,
    devOwnerUserName: values.devOwnerUserName,
    qualityOwnerUserName: values.qualityOwnerUserName || null,
    expectedDate: values.expectedDate || null,
    estimatedEffort: values.estimatedEffort || null,
    etcBusiness: values.etcBusiness === null ? null : values.etcBusiness ? 'true' : 'false',
    remark: values.remark || null,
  }
  for (const [key, value] of Object.entries(text)) {
    if (value !== null && value !== '') {
      formData.append(key, value)
    }
  }
  keepAttachmentIds.forEach(id => formData.append('keepAttachmentIds', String(id)))
  files.forEach(file => formData.append('files', file))
  return formData
}

/** 创建并提交需求单，返回详情。 */
export async function createIntakeRequest(values: IntakeRequestFormValues, files: File[]): Promise<IntakeRequestDetail> {
  const response = await http.post<ApiResponse<IntakeRequestDetail>>('/intake-requests', buildIntakeRequestFormData(values, files), {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return response.data.data
}

/** 已驳回、已撤回的单修改后重新提交；keepAttachmentIds 是要保留的旧附件，files 是新加的。 */
export async function resubmitIntakeRequest(id: number, values: IntakeRequestFormValues, files: File[], keepAttachmentIds: number[]): Promise<IntakeRequestDetail> {
  const response = await http.put<ApiResponse<IntakeRequestDetail>>(`/intake-requests/${id}/resubmit`, buildIntakeRequestFormData(values, files, keepAttachmentIds), {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return response.data.data
}

/** 三个范围：我提的（可按状态、提交时间筛）、待我审批、我已处理的。 */
export async function fetchIntakeRequests(params: {
  scope: IntakeRequestScope
  status?: string
  from?: string
  to?: string
  page?: number
  pageSize?: number
}): Promise<PageResponse<IntakeRequestSummary>> {
  const response = await http.get<ApiResponse<PageResponse<IntakeRequestSummary>>>('/intake-requests', { params })
  return response.data.data
}

export async function fetchIntakeRequestDetail(id: number): Promise<IntakeRequestDetail> {
  const response = await http.get<ApiResponse<IntakeRequestDetail>>(`/intake-requests/${id}`)
  return response.data.data
}

/** 需求单附件走单独的下载接口：提出人没有需求查看权限，不能用通用附件接口。带登录态打开或由 <a> 直接使用。 */
export function buildIntakeRequestAttachmentPath(requestId: number, attachmentId: number): string {
  return `/api/intake-requests/${requestId}/attachments/${attachmentId}`
}

export async function withdrawIntakeRequest(id: number): Promise<IntakeRequestDetail> {
  const response = await http.post<ApiResponse<IntakeRequestDetail>>(`/intake-requests/${id}/withdraw`)
  return response.data.data
}

/** 审批人处理当前节点：同意，或驳回（驳回必须填意见，由后端校验）。 */
export async function decideIntakeRequest(id: number, request: { action: 'APPROVE' | 'REJECT'; opinion?: string }): Promise<IntakeRequestDetail> {
  const response = await http.post<ApiResponse<IntakeRequestDetail>>(`/intake-requests/${id}/decisions`, request)
  return response.data.data
}
