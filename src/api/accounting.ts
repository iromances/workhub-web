import type {
  AccountingDashboard,
  AccountingFamilyCreateRequest,
  AccountingFamilyEditRequest,
  AccountingManualRunRequest,
  AccountingMonitorConfig,
  AccountingMonitorSaveRequest,
  AccountingRuleFamily,
  AccountingRun,
  AccountingRunDetail,
  AccountingScenarioType,
  AccountingSqlTemplateItem,
} from '@/types/accounting'
import type { ApiResponse, PageResponse } from '@/types/http'

import http from './http'

export async function fetchAccountingDashboard(businessLineCode?: string): Promise<AccountingDashboard> {
  const response = await http.get<ApiResponse<AccountingDashboard>>('/ops/accounting/dashboard', {
    params: { businessLineCode },
  })
  return response.data.data
}

export async function fetchAccountingConfigs(params?: {
  businessLineCode?: string
  enabledOnly?: boolean
}): Promise<AccountingMonitorConfig[]> {
  const response = await http.get<ApiResponse<PageResponse<AccountingMonitorConfig>>>('/ops/accounting/configs', { params })
  return response.data.data.items
}

export async function createAccountingConfig(
  request: AccountingMonitorSaveRequest,
): Promise<AccountingMonitorConfig> {
  const response = await http.post<ApiResponse<AccountingMonitorConfig>>('/ops/accounting/configs', request)
  return response.data.data
}

export async function updateAccountingConfig(
  id: number,
  request: AccountingMonitorSaveRequest,
): Promise<AccountingMonitorConfig> {
  const response = await http.put<ApiResponse<AccountingMonitorConfig>>(`/ops/accounting/configs/${id}`, request)
  return response.data.data
}

export async function fetchAccountingScenarios(): Promise<AccountingScenarioType[]> {
  const response = await http.get<ApiResponse<AccountingScenarioType[]>>('/ops/accounting/scenarios')
  return response.data.data
}

export async function fetchAccountingRuns(params?: {
  businessLineCode?: string
  status?: string
  configId?: number
  page?: number
  pageSize?: number
}): Promise<PageResponse<AccountingRun>> {
  const response = await http.get<ApiResponse<PageResponse<AccountingRun>>>('/ops/accounting/runs', { params })
  return response.data.data
}

export async function fetchAccountingRunDetail(id: number): Promise<AccountingRunDetail> {
  const response = await http.get<ApiResponse<AccountingRunDetail>>(`/ops/accounting/runs/${id}`)
  return response.data.data
}

export async function submitAccountingManualRun(request: AccountingManualRunRequest): Promise<AccountingRun> {
  const response = await http.post<ApiResponse<AccountingRun>>('/ops/accounting/runs/manual', request)
  return response.data.data
}

export async function retryAccountingRun(id: number): Promise<AccountingRun> {
  const response = await http.post<ApiResponse<AccountingRun>>(`/ops/accounting/runs/${id}/retry`)
  return response.data.data
}

export interface AccountingSqlEvidence {
  id: number; monitorRunId: number; sqlCode: string; ruleFamily: string; parametersJson: string;
  templateHash: string; renderedSql: string; status: string; rowCount: number | null;
  durationMs: number; errorMessage: string | null; startedAt: string; finishedAt: string;
}
export async function fetchAccountingSqlEvidence(id: number, page = 1, family?: string) {
  const r = await http.get<ApiResponse<PageResponse<AccountingSqlEvidence>>>(`/ops/accounting/runs/${id}/sql-evidence`, { params: { page, pageSize: 20, family: family || undefined } }); return r.data.data
}
export async function fetchAccountingAgentRuns(id: number) {
  const r = await http.get<ApiResponse<string[]>>(`/ops/accounting/runs/${id}/agent-runs`); return r.data.data
}
export async function fetchAccountingRules(id: number): Promise<AccountingRuleFamily[]> {
  const r = await http.get<ApiResponse<AccountingRuleFamily[]>>(`/ops/accounting/configs/${id}/rules`); return r.data.data
}

// ===== REQ-7f26a063：规则组管理与 SQL 模板 =====

export async function fetchAccountingSqlTemplates(id: number, family?: string): Promise<AccountingSqlTemplateItem[]> {
  const r = await http.get<ApiResponse<AccountingSqlTemplateItem[]>>(`/ops/accounting/configs/${id}/sql-templates`, { params: { family: family || undefined } })
  return r.data.data
}

export async function setAccountingFamilyEnabled(id: number, familyCode: string, enabled: boolean): Promise<void> {
  await http.put(`/ops/accounting/configs/${id}/rules/${familyCode}/enabled`, { enabled })
}

export async function saveAccountingFamilyChecks(id: number, familyCode: string,
  checks: { id: string; enabled: boolean; severity: string }[]): Promise<void> {
  await http.put(`/ops/accounting/configs/${id}/rules/${familyCode}/checks`, { checks })
}

export async function createAccountingFamily(id: number, request: AccountingFamilyCreateRequest): Promise<void> {
  await http.post(`/ops/accounting/configs/${id}/rules`, request)
}

export async function editAccountingFamily(id: number, familyCode: string, request: AccountingFamilyEditRequest): Promise<void> {
  await http.put(`/ops/accounting/configs/${id}/rules/${familyCode}`, request)
}

export async function deleteAccountingFamily(id: number, familyCode: string): Promise<void> {
  await http.delete(`/ops/accounting/configs/${id}/rules/${familyCode}`)
}

export async function saveAccountingFamilySql(id: number, familyCode: string,
  sql: { boundsSql: string; summarySql: string; sampleSql: string }): Promise<void> {
  await http.put(`/ops/accounting/configs/${id}/rules/${familyCode}/sql`, sql)
}
