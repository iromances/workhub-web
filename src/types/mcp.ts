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
  /** 启用的 K8s 目标；没有登记时为空数组。不带集群令牌。 */
  kubernetesTargets?: Array<Record<string, unknown>>
}

/** REQ-78c9b901：K8s 只读诊断的集群与目标。令牌只写不读，页面只看得到「已配置」。 */
export interface McpK8sCluster {
  id: number
  name: string
  apiBaseUrl: string
  caCertConfigured: boolean
  tokenConfigured: boolean
  enabled: boolean
  targetCount: number
  remark: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface McpK8sClusterSaveRequest {
  name: string
  apiBaseUrl: string
  /** 修改时留空表示沿用已保存的证书 */
  caCertPem?: string
  /** 修改时改为不校验服务端证书 */
  clearCaCert?: boolean
  /** 修改时留空表示沿用已保存的令牌 */
  token?: string
  enabled: boolean
  remark?: string
}

export interface McpK8sClusterConnectionTestRequest {
  id?: number
  apiBaseUrl: string
  caCertPem?: string
  token?: string
}

export interface McpK8sConnectionTestResult {
  success: boolean
  durationMs: number
  message: string
  observations: string[]
  testedAt: string
}

export interface McpK8sTargetConnectionTestRequest {
  targetId: number
}

/** 目标的读取限额；缺省值与上限由服务端收敛。 */
export interface McpK8sProfile {
  key: string
  maxLines?: number | null
  timeoutSeconds?: number | null
  maxBytes?: number | null
  maxEvents?: number | null
}

/** 一个命名空间里登记的工作负载（Deployment），绑定到业务线和环境。 */
export interface McpK8sTarget {
  id: number
  targetKey: string
  clusterId: number
  clusterName: string | null
  name: string
  businessLineCodes: string[]
  businessLineLabels: string[]
  environmentCode: string
  namespace: string
  workloads: string[]
  profiles: McpK8sProfile[]
  enabled: boolean
  remark: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface McpK8sTargetSaveRequest {
  /** 留空时按业务线、环境、命名空间生成 */
  targetKey?: string
  clusterId: number
  /** 留空时自动生成 */
  name?: string
  businessLineCodes: string[]
  environmentCode: string
  namespace: string
  workloads: string[]
  profiles?: McpK8sProfile[]
  enabled: boolean
  remark?: string
}

/** AI 客户端接入信息；token 仅对持 MCP 资源管理权限的操作人返回明文。 */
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
