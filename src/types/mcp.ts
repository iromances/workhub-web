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
