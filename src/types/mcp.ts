export type McpResourceType = 'DATABASE' | 'SERVER'

export interface McpBastion {
  id: number
  name: string
  host: string
  port: number
  username: string
  passwordConfigured: boolean
  identityFile: string | null
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface McpBastionSaveRequest {
  name: string
  host: string
  port: number
  username: string
  password?: string
  identityFile?: string
  enabled: boolean
  remark?: string
}

export interface McpBastionConnectionTestRequest {
  id?: number
  host: string
  port: number
  username: string
  password?: string
  identityFile?: string
}

export interface McpBastionConnectionTestResult {
  success: boolean
  durationMs: number
  message: string
  testedAt: string
}

export interface McpDatabaseConnectionTestRequest {
  id?: number
  host: string
  port: number
  databaseSchema?: string
  username: string
  password?: string
  sshBastionEnabled: boolean
  bastionId?: number
}

export interface McpDatabaseConnectionTestResult {
  success: boolean
  connectionMode: 'DIRECT' | 'BASTION'
  failureStage: 'BASTION' | 'DATABASE' | null
  bastionName: string | null
  durationMs: number
  message: string
  testedAt: string
}

export interface McpServerConnectionTestRequest {
  id?: number
  host: string
  port: number
  username: string
  sshPassword?: string
  sshIdentityFile?: string
  sshBastionEnabled: boolean
  sshBastionHost?: string
  sshBastionPort?: number
  sshBastionUser?: string
  sshBastionPassword?: string
}

export interface McpServerConnectionTestResult {
  success: boolean
  connectionMode: 'DIRECT' | 'BASTION'
  failureStage: 'BASTION' | 'SERVER' | null
  durationMs: number
  message: string
  testedAt: string
}

export interface McpResourceProfile {
  key: string
  maxRows?: number | null
  queryTimeoutSeconds?: number | null
  maxResultBytes?: number | null
  maxOutputLines?: number | null
  timeoutSeconds?: number | null
}

export interface McpResource {
  id: number
  resourceType: McpResourceType
  targetKey: string
  publicResource: boolean
  featureTags: string[]
  businessLineCode: string
  businessLineCodes: string[]
  environmentCode: string
  name: string
  systemName: string | null
  systemNames: string[]
  host: string
  port: number
  databaseSchema: string | null
  username: string | null
  passwordConfigured: boolean
  sshPasswordConfigured: boolean
  sshBastionEnabled: boolean
  bastionId: number | null
  bastionName: string | null
  sshBastionHost: string | null
  sshBastionPort: number | null
  sshBastionUser: string | null
  sshBastionPasswordConfigured: boolean
  sshIdentityFile: string | null
  allowedServices: string[]
  allowedLogPaths: string[]
  profiles: McpResourceProfile[]
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface McpResourceSaveRequest {
  resourceType: McpResourceType
  targetKey?: string
  publicResource?: boolean
  featureTags?: string[]
  businessLineCode?: string
  businessLineCodes: string[]
  environmentCode: string
  name?: string
  systemName?: string
  systemNames?: string[]
  host: string
  port: number
  databaseSchema?: string
  username?: string
  password?: string
  sshPassword?: string
  sshBastionEnabled?: boolean
  bastionId?: number
  sshBastionHost?: string
  sshBastionPort?: number
  sshBastionUser?: string
  sshBastionPassword?: string
  sshIdentityFile?: string
  allowedServices?: string[]
  allowedLogPaths?: string[]
  profiles: McpResourceProfile[]
  enabled: boolean
  remark?: string
}

export interface McpCatalog {
  businessLines: Array<Record<string, unknown>>
  environments: Array<Record<string, unknown>>
  databaseTargets: Array<Record<string, unknown>>
  serverTargets: Array<Record<string, unknown>>
}

/** AI 客户端接入信息；token 仅对持 MCP 资源管理权限的操作人返回明文。 */
export interface McpAccess {
  path: string
  publicBaseUrl: string | null
  tokenConfigured: boolean
  token: string | null
}

export interface McpAuditEntry {
  fields: Record<string, unknown>
}

export interface McpToolMeta {
  toolName: string
  capabilityGroup: string
  displayName: string
  writeOperation: boolean
  internalAgentOnly: boolean
  defaultRiskLevel: string
}

export interface McpCapabilityGroupSummary {
  code: string
  displayName: string
  description: string
  writeGroup: boolean
  internalAgentOnly: boolean
  tools: McpToolMeta[]
}

export interface McpGovernanceConfig {
  externalMcpEnabled: boolean
  externalWriteEnabled: boolean
  patEnabled: boolean
  identityProvider: string
  availableIdentityProviders: string[]
  approvalChannel: string
  availableApprovalChannels: string[]
  publicBaseUrl: string | null
  externalAllowedTools: string[]
  cloudAiAllowedTools: string[]
  forceMaskExternal: boolean
  extraMaskPatterns: string[]
  aiRiskReviewEnabled: boolean
  aiRiskReviewTimeoutSeconds: number
  aiRiskReviewFallback: 'REQUIRE_APPROVAL' | 'DENY' | 'ALLOW'
  aiRiskReviewPolicy: string | null
  aiRiskReviewUseCaseConfigured: boolean
  approvalWaitSeconds: number
  approvalTtlSeconds: number
  approvalMode: 'SELF_CONFIRM' | 'ROLE_APPROVER'
  approverRoleCodes: string[]
  updatedBy: string | null
  updatedAt: string | null
}

export interface McpGovernanceConfigUpdateRequest {
  externalMcpEnabled?: boolean
  externalWriteEnabled?: boolean
  patEnabled?: boolean
  identityProvider?: string
  approvalChannel?: string
  publicBaseUrl?: string
  externalAllowedTools?: string[]
  cloudAiAllowedTools?: string[]
  forceMaskExternal?: boolean
  extraMaskPatterns?: string[]
  aiRiskReviewEnabled?: boolean
  aiRiskReviewTimeoutSeconds?: number
  aiRiskReviewFallback?: string
  aiRiskReviewPolicy?: string
  approvalWaitSeconds?: number
  approvalTtlSeconds?: number
  approvalMode?: string
  approverRoleCodes?: string[]
}

export interface McpRolePolicy {
  roleId: number
  roleCode: string
  roleName: string
  roleEnabled: boolean
  enabled: boolean
  capabilityGroups: string[]
  allowedToolsOverride: string[]
  deniedTools: string[]
  businessLineScope: 'MEMBER_ONLY' | 'SPECIFIED' | 'ALL'
  businessLineCodes: string[]
  allowProdEnv: boolean
  allowWriteTools: boolean
  clientTiers: string[]
  remark: string | null
  updatedBy: string | null
  updatedAt: string | null
}

export interface McpRolePolicySaveRequest {
  enabled: boolean
  capabilityGroups: string[]
  allowedToolsOverride?: string[]
  deniedTools?: string[]
  businessLineScope: 'MEMBER_ONLY' | 'SPECIFIED' | 'ALL'
  businessLineCodes: string[]
  allowProdEnv: boolean
  allowWriteTools: boolean
  clientTiers: string[]
  remark?: string
}

export interface McpRiskRule {
  id: number
  ruleCode: string
  ruleName: string
  enabled: boolean
  priority: number
  toolPattern: string
  environmentPattern: string
  clientTier: string
  argumentRegex: string | null
  action: 'ALLOW' | 'REQUIRE_APPROVAL' | 'DENY'
  approvalMode: 'SELF_CONFIRM' | 'ROLE_APPROVER' | null
  reasonTemplate: string | null
  createdAt: string
  updatedAt: string
}

export interface McpRiskRuleSaveRequest {
  ruleCode?: string
  ruleName: string
  enabled: boolean
  priority: number
  toolPattern: string
  environmentPattern: string
  clientTier: string
  argumentRegex?: string
  action: 'ALLOW' | 'REQUIRE_APPROVAL' | 'DENY'
  approvalMode?: string
  reasonTemplate?: string
}

export interface McpOAuthClient {
  id: number
  clientId: string
  clientName: string
  redirectUris: string[]
  grantTypes: string[]
  tokenEndpointAuthMethod: string
  clientTier: 'INTERNAL_CLIENT' | 'EXTERNAL_CLOUD_AI'
  registrationSource: string
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface McpOAuthSession {
  id: number
  clientId: string
  clientName: string
  clientTier: string
  userId: number
  userName: string
  scope: string | null
  accessExpiresAt: string
  refreshExpiresAt: string
  revokedAt: string | null
  lastUsedAt: string | null
  createdIp: string | null
  createdAt: string
  active: boolean
}

export interface McpPersonalTokenContext {
  clientTiers: string[]
  hasTokens: boolean
  externalMcpEnabled: boolean
  patEnabled: boolean
  mcpEndpoint: string
}

export interface McpPersonalToken {
  id: number
  userName: string
  label: string
  tokenPrefix: string
  clientTier: string
  expiresAt: string | null
  revokedAt: string | null
  lastUsedAt: string | null
  createdAt: string
  active: boolean
}

export interface McpPersonalTokenCreateResponse {
  meta: McpPersonalToken
  token: string
}

export interface McpApprovalItem {
  id: number
  approvalNo: string
  status: 'PENDING' | 'APPROVED_EXECUTING' | 'EXECUTED' | 'EXECUTION_FAILED' | 'REJECTED' | 'EXPIRED'
  requesterUserId: number
  requesterUserName: string
  clientId: string | null
  clientName: string | null
  clientTier: string
  toolName: string
  capabilityGroup: string | null
  businessLineCode: string | null
  /** 业务线名称；旧后端不带，页面上只显示编码。 */
  businessLineName?: string | null
  environmentCode: string | null
  argumentsJson: string
  argumentsSha256: string
  riskSource: string
  riskLevel: string
  riskReason: string | null
  approvalMode: string
  approverRoleCodes: string[]
  decisionBy: string | null
  decisionComment: string | null
  decisionAt: string | null
  resultJson: string | null
  errorMessage: string | null
  expiresAt: string
  createdAt: string
  canApprove: boolean
  approvalUrl: string
}

export interface McpPluginBundle {
  baseUrl: string
  mcpEndpoint: string
  protectedResourceMetadataUrl: string
  authorizationServerMetadataUrl: string
  externalMcpEnabled: boolean
  externalWriteEnabled: boolean
  patEnabled: boolean
  forceMaskExternal: boolean
  identityProvider: string
  approvalChannel: string
  httpsEndpoint: boolean
  networkNotice: string
  cursorDeeplink: string
  vscodeDeeplink: string
  claudeCodeCommand: string
  codexCommand: string
  marketplaceFiles: Record<string, string>
  capabilityGroups: McpCapabilityGroupSummary[]
}

export interface McpOAuthAuthorizeContext {
  externalMcpEnabled: boolean
  identityProvider: string
  clientId: string
  clientName: string
  clientTier: string
  redirectUri: string
  scope: string
  state: string | null
  userName: string | null
  displayName: string | null
  userAuthorizedForMcp: boolean
  unauthorizedReason: string | null
  effectiveRoles: string[]
  effectiveCapabilityGroups: string[]
  effectiveTools: string[]
  allowProdEnv: boolean
  forceMaskExternal: boolean
}
