import type { ApiResponse, PageResponse } from '@/types/http'
import type {
  McpApprovalItem,
  McpAuditEntry,
  McpBastion,
  McpBastionConnectionTestRequest,
  McpBastionConnectionTestResult,
  McpBastionSaveRequest,
  McpCapabilityGroupSummary,
  McpCatalog,
  McpK8sCluster,
  McpK8sClusterConnectionTestRequest,
  McpK8sClusterSaveRequest,
  McpK8sConnectionTestResult,
  McpK8sTarget,
  McpK8sTargetConnectionTestRequest,
  McpK8sTargetSaveRequest,
  McpDatabaseConnectionTestRequest,
  McpDatabaseConnectionTestResult,
  McpGovernanceConfig,
  McpGovernanceConfigUpdateRequest,
  McpOAuthAuthorizeContext,
  McpOAuthClient,
  McpOAuthSession,
  McpPersonalToken,
  McpPersonalTokenContext,
  McpPersonalTokenCreateResponse,
  McpResource,
  McpResourceSaveRequest,
  McpResourceType,
  McpRiskRule,
  McpRiskRuleSaveRequest,
  McpRolePolicy,
  McpRolePolicySaveRequest,
  McpServerConnectionTestRequest,
  McpServerConnectionTestResult,
} from '@/types/mcp'

import http from './http'

export async function fetchMcpResources(params?: {
  resourceType?: McpResourceType | ''
  businessLineCode?: string
  environmentCode?: string
  keyword?: string
  enabledOnly?: boolean
}): Promise<McpResource[]> {
  const response = await http.get<ApiResponse<PageResponse<McpResource>>>('/mcp/resources', { params })
  return response.data.data.items
}

export async function fetchMcpBastions(params?: {
  keyword?: string
  enabledOnly?: boolean
}): Promise<McpBastion[]> {
  const response = await http.get<ApiResponse<PageResponse<McpBastion>>>('/mcp/bastions', { params })
  return response.data.data.items
}

export async function createMcpBastion(request: McpBastionSaveRequest): Promise<McpBastion> {
  const response = await http.post<ApiResponse<McpBastion>>('/mcp/bastions', request)
  return response.data.data
}

export async function updateMcpBastion(id: number, request: McpBastionSaveRequest): Promise<McpBastion> {
  const response = await http.put<ApiResponse<McpBastion>>(`/mcp/bastions/${id}`, request)
  return response.data.data
}

export async function testMcpBastionConnection(
  request: McpBastionConnectionTestRequest,
): Promise<McpBastionConnectionTestResult> {
  const response = await http.post<ApiResponse<McpBastionConnectionTestResult>>(
    '/mcp/bastions/test-connection',
    request,
  )
  return response.data.data
}

export async function testMcpDatabaseConnection(
  request: McpDatabaseConnectionTestRequest,
): Promise<McpDatabaseConnectionTestResult> {
  const response = await http.post<ApiResponse<McpDatabaseConnectionTestResult>>(
    '/mcp/resources/test-database-connection',
    request,
  )
  return response.data.data
}

export async function testMcpServerConnection(
  request: McpServerConnectionTestRequest,
): Promise<McpServerConnectionTestResult> {
  const response = await http.post<ApiResponse<McpServerConnectionTestResult>>(
    '/mcp/resources/test-server-connection',
    request,
  )
  return response.data.data
}

export async function fetchMcpK8sClusters(): Promise<McpK8sCluster[]> {
  const response = await http.get<ApiResponse<PageResponse<McpK8sCluster>>>('/mcp/k8s/clusters')
  return response.data.data.items
}

export async function createMcpK8sCluster(request: McpK8sClusterSaveRequest): Promise<McpK8sCluster> {
  const response = await http.post<ApiResponse<McpK8sCluster>>('/mcp/k8s/clusters', request)
  return response.data.data
}

export async function updateMcpK8sCluster(id: number, request: McpK8sClusterSaveRequest): Promise<McpK8sCluster> {
  const response = await http.put<ApiResponse<McpK8sCluster>>(`/mcp/k8s/clusters/${id}`, request)
  return response.data.data
}

export async function deleteMcpK8sCluster(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/mcp/k8s/clusters/${id}`)
}

export async function testMcpK8sClusterConnection(
  request: McpK8sClusterConnectionTestRequest,
): Promise<McpK8sConnectionTestResult> {
  const response = await http.post<ApiResponse<McpK8sConnectionTestResult>>('/mcp/k8s/clusters/test-connection', request)
  return response.data.data
}

export async function fetchMcpK8sTargets(params?: {
  businessLineCode?: string
  environmentCode?: string
  enabledOnly?: boolean
}): Promise<McpK8sTarget[]> {
  const response = await http.get<ApiResponse<PageResponse<McpK8sTarget>>>('/mcp/k8s/targets', { params })
  return response.data.data.items
}

export async function createMcpK8sTarget(request: McpK8sTargetSaveRequest): Promise<McpK8sTarget> {
  const response = await http.post<ApiResponse<McpK8sTarget>>('/mcp/k8s/targets', request)
  return response.data.data
}

export async function updateMcpK8sTarget(id: number, request: McpK8sTargetSaveRequest): Promise<McpK8sTarget> {
  const response = await http.put<ApiResponse<McpK8sTarget>>(`/mcp/k8s/targets/${id}`, request)
  return response.data.data
}

export async function deleteMcpK8sTarget(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/mcp/k8s/targets/${id}`)
}

/** 已保存目标的只读探测：核对命名空间可读、已登记的工作负载都存在。 */
export async function testMcpK8sTargetConnection(
  request: McpK8sTargetConnectionTestRequest,
): Promise<McpK8sConnectionTestResult> {
  const response = await http.post<ApiResponse<McpK8sConnectionTestResult>>('/mcp/k8s/targets/test-connection', request)
  return response.data.data
}

export async function createMcpResource(request: McpResourceSaveRequest): Promise<McpResource> {
  const response = await http.post<ApiResponse<McpResource>>('/mcp/resources', request)
  return response.data.data
}

export async function updateMcpResource(id: number, request: McpResourceSaveRequest): Promise<McpResource> {
  const response = await http.put<ApiResponse<McpResource>>(`/mcp/resources/${id}`, request)
  return response.data.data
}

export async function deleteMcpResource(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/mcp/resources/${id}`)
}

export async function fetchMcpCatalog(): Promise<McpCatalog> {
  const response = await http.get<ApiResponse<McpCatalog>>('/mcp/catalog')
  return response.data.data
}

export async function fetchMcpAudits(params?: {
  pageNum?: number
  pageSize?: number
}): Promise<PageResponse<McpAuditEntry>> {
  const response = await http.get<ApiResponse<PageResponse<McpAuditEntry>>>('/mcp/audits', { params })
  return response.data.data
}

export async function fetchMcpCapabilities(): Promise<McpCapabilityGroupSummary[]> {
  const response = await http.get<ApiResponse<McpCapabilityGroupSummary[]>>('/mcp/governance/capabilities')
  return response.data.data
}

export async function fetchMcpGovernanceConfig(): Promise<McpGovernanceConfig> {
  const response = await http.get<ApiResponse<McpGovernanceConfig>>('/mcp/governance/config')
  return response.data.data
}

export async function updateMcpGovernanceConfig(
  request: McpGovernanceConfigUpdateRequest,
): Promise<McpGovernanceConfig> {
  const response = await http.put<ApiResponse<McpGovernanceConfig>>('/mcp/governance/config', request)
  return response.data.data
}

export async function fetchMcpRolePolicies(): Promise<McpRolePolicy[]> {
  const response = await http.get<ApiResponse<McpRolePolicy[]>>('/mcp/governance/role-policies')
  return response.data.data
}

export async function fetchMcpRolePolicy(roleId: number): Promise<McpRolePolicy> {
  const response = await http.get<ApiResponse<McpRolePolicy>>(`/mcp/governance/role-policies/${roleId}`)
  return response.data.data
}

export async function saveMcpRolePolicy(
  roleId: number,
  request: McpRolePolicySaveRequest,
): Promise<McpRolePolicy> {
  const response = await http.put<ApiResponse<McpRolePolicy>>(`/mcp/governance/role-policies/${roleId}`, request)
  return response.data.data
}

export async function fetchMcpRiskRules(): Promise<McpRiskRule[]> {
  const response = await http.get<ApiResponse<McpRiskRule[]>>('/mcp/governance/risk-rules')
  return response.data.data
}

export async function createMcpRiskRule(request: McpRiskRuleSaveRequest): Promise<McpRiskRule> {
  const response = await http.post<ApiResponse<McpRiskRule>>('/mcp/governance/risk-rules', request)
  return response.data.data
}

export async function updateMcpRiskRule(id: number, request: McpRiskRuleSaveRequest): Promise<McpRiskRule> {
  const response = await http.put<ApiResponse<McpRiskRule>>(`/mcp/governance/risk-rules/${id}`, request)
  return response.data.data
}

export async function deleteMcpRiskRule(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/mcp/governance/risk-rules/${id}`)
}

export async function fetchMcpOAuthClients(): Promise<McpOAuthClient[]> {
  const response = await http.get<ApiResponse<McpOAuthClient[]>>('/mcp/governance/oauth-clients')
  return response.data.data
}

export async function updateMcpOAuthClient(
  id: number,
  request: { clientName?: string; clientTier?: string; enabled?: boolean },
): Promise<McpOAuthClient> {
  const response = await http.put<ApiResponse<McpOAuthClient>>(`/mcp/governance/oauth-clients/${id}`, request)
  return response.data.data
}

export async function fetchMcpOAuthSessions(params?: {
  userName?: string
  activeOnly?: boolean
}): Promise<McpOAuthSession[]> {
  const response = await http.get<ApiResponse<McpOAuthSession[]>>('/mcp/governance/oauth-sessions', { params })
  return response.data.data
}

export async function revokeMcpOAuthSession(id: number): Promise<void> {
  await http.post<ApiResponse<void>>(`/mcp/governance/oauth-sessions/${id}/revoke`)
}

function unwrapPersonalTokenResponse<T>(result: ApiResponse<T>): T {
  if (result.code !== 0) throw new Error(result.message || 'MCP 令牌操作失败')
  return result.data
}

export async function fetchMyMcpPersonalTokenContext(): Promise<McpPersonalTokenContext> {
  const response = await http.get<ApiResponse<McpPersonalTokenContext>>('/mcp/personal-tokens/context')
  return unwrapPersonalTokenResponse(response.data)
}

export async function fetchMyMcpPersonalTokens(): Promise<McpPersonalToken[]> {
  const response = await http.get<ApiResponse<McpPersonalToken[]>>('/mcp/personal-tokens')
  return unwrapPersonalTokenResponse(response.data)
}

export async function createMyMcpPersonalToken(request: {
  label: string
  expireDays: number
  clientTier: string
}): Promise<McpPersonalTokenCreateResponse> {
  const response = await http.post<ApiResponse<McpPersonalTokenCreateResponse>>('/mcp/personal-tokens', request)
  return unwrapPersonalTokenResponse(response.data)
}

export async function revokeMyMcpPersonalToken(id: number): Promise<void> {
  const response = await http.post<ApiResponse<void>>(`/mcp/personal-tokens/${id}/revoke`)
  unwrapPersonalTokenResponse(response.data)
}

export async function fetchMcpApprovals(status?: string): Promise<McpApprovalItem[]> {
  const response = await http.get<ApiResponse<McpApprovalItem[]>>('/mcp/approvals', {
    params: status ? { status } : undefined,
  })
  return response.data.data
}

export async function fetchMcpApprovalDetail(approvalNo: string): Promise<McpApprovalItem> {
  const response = await http.get<ApiResponse<McpApprovalItem>>(`/mcp/approvals/${approvalNo}`)
  return response.data.data
}

export async function approveMcpRequest(approvalNo: string, comment?: string): Promise<McpApprovalItem> {
  const response = await http.post<ApiResponse<McpApprovalItem>>(`/mcp/approvals/${approvalNo}/approve`, { comment })
  return response.data.data
}

export async function rejectMcpRequest(approvalNo: string, comment?: string): Promise<McpApprovalItem> {
  const response = await http.post<ApiResponse<McpApprovalItem>>(`/mcp/approvals/${approvalNo}/reject`, { comment })
  return response.data.data
}

export async function fetchMcpOAuthAuthorizeContext(params: {
  client_id: string
  redirect_uri: string
  scope?: string
  state?: string
}): Promise<McpOAuthAuthorizeContext> {
  const response = await http.get<ApiResponse<McpOAuthAuthorizeContext>>('/mcp/oauth/authorize/context', { params })
  return response.data.data
}

export async function submitMcpOAuthAuthorizeDecision(request: {
  clientId: string
  redirectUri: string
  scope?: string
  state?: string
  codeChallenge: string
  codeChallengeMethod?: string
  resource?: string
  approved: boolean
}): Promise<{ redirectUrl: string }> {
  const response = await http.post<ApiResponse<{ redirectUrl: string }>>('/mcp/oauth/authorize/decision', request)
  return response.data.data
}
