/** ===== 数字员工 A2A 双向接入（REQ-79894896，契约 §6、§7）===== */

/** 一个业务线与环境；服务的范围只能选其中一个。 */
export interface A2aScope { businessLineCode: string; environmentCode: string }

/** 可放行的只读工具。 */
export interface A2aToolOption { name: string; description: string }

/** 保存与开启服务时的可选项。entryEnabled 是对外入口开关：关闭时服务暂不可访问，但仍可保存和开启。 */
export interface A2aServiceOptions {
  scopes: A2aScope[]
  tools: A2aToolOption[]
  entryEnabled: boolean
  delegationEnabled: boolean
}

/** 员工的 A2A 服务设置、服务地址与卡片预览。未建立服务（configured=false）时只有 agentId、agentName、enabled=false 与 options 有意义。 */
export interface A2aServiceView {
  agentId: string
  agentName: string
  configured: boolean
  enabled: boolean
  /**
   * 服务的内部标识，与调用凭据的 serviceIds 是同一写法；页面靠它认出「本服务」。
   * 未建立服务时为空。
   */
  serviceId?: string | null
  /** 首次保存时生成的 16 位服务码，是服务地址的最后一段。 */
  serviceCode?: string | null
  /** 服务地址；未建立服务或对外入口未打开时为空，入口未打开时服务不可达。 */
  serviceUrl?: string | null
  /** Agent Card 预览；未开启或对外入口未打开时为空。卡片公开可读，不含员工内部标识、经办人和范围。 */
  card?: Record<string, unknown> | null
  operatorUser?: string | null
  scope?: A2aScope | null
  allowText: boolean
  allowData: boolean
  allowedTools: string[]
  /** 入站调用不立即返回时最多等待的秒数，1 至 60，默认 25。 */
  blockingWaitSeconds: number
  /** 乐观锁版本；未建立服务时为空，首次保存不带。 */
  version?: number | null
  updatedBy?: string | null
  updatedAt?: string | null
  options: A2aServiceOptions
}

/** 保存服务设置：首次保存不带 expectedVersion，由服务端生成服务码。 */
export interface A2aServiceSaveRequest {
  requestKey: string
  expectedVersion?: number
  operatorUser: string
  scope: A2aScope
  allowText: boolean
  allowData: boolean
  allowedTools: string[]
  blockingWaitSeconds: number
  reason?: string
}

/** 开启、停用服务，删除技能：带当前版本的写入。 */
export interface A2aVersionRequest { requestKey: string; expectedVersion: number; reason?: string }

/** 结构化技能：输入与输出约定只支持契约 §6 列出的 JSON Schema 关键字子集。 */
export interface A2aSkillView {
  skillId: string
  name: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  maxInputBytes: number
  enabled: boolean
  version: number
  updatedBy?: string | null
  updatedAt?: string | null
}

/** 新建技能：标识不能用保留的 task；maxInputBytes 默认 65536，enabled 默认 true。 */
export interface A2aSkillCreateRequest {
  requestKey: string
  skillId: string
  name: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  maxInputBytes?: number
  enabled?: boolean
}

/** 修改技能：标识不能改，取路径上的原标识。 */
export interface A2aSkillUpdateRequest {
  requestKey: string
  expectedVersion: number
  name: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  maxInputBytes: number
  enabled: boolean
}

/** 调用凭据：明文只在创建响应里出现一次，之后只有前缀。 */
export interface A2aCredentialView {
  id: string
  name: string
  tokenPrefix: string
  /** 可访问的服务标识。 */
  serviceIds: string[]
  dailyQuota: number
  usedToday: number
  expiresAt: string | null
  revokedAt: string | null
  revokedBy?: string | null
  lastUsedAt: string | null
  createdAt: string
}

/** 新建凭据：expireDays 1 至 365，默认 90；dailyQuota 1 至 10000，默认 100；可访问的服务至少一个。 */
export interface A2aCredentialCreateRequest {
  requestKey: string
  name: string
  expireDays?: number
  dailyQuota?: number
  serviceIds: string[]
}

/** 新建凭据的响应：token 是明文，只在这一次返回。 */
export interface A2aCredentialCreated { credential: A2aCredentialView; token: string }

/** 入站任务的模式与方向。 */
export type A2aMode = 'TEXT' | 'DATA'
export type A2aDirection = 'INBOUND'

/** 入站任务：direction 固定 INBOUND；列表里的 inputText 与 result 是前 500 字的摘要。 */
export interface A2aTaskView {
  id: string
  direction: A2aDirection
  mode: A2aMode
  skillId?: string | null
  status: 'SUBMITTED' | 'WORKING' | 'COMPLETED' | 'FAILED' | 'CANCELED'
  messageId: string
  credentialName?: string | null
  conversationId?: string | null
  runId?: string | null
  runStatus?: string | null
  retries: number
  cancelRequested: boolean
  /** 失败原因代码：RUN_FAILED、EMPTY_RESULT、INVALID_RESULT、TIMEOUT、SERVICE_DISABLED。 */
  errorReason?: string | null
  /** 脱敏后的错误文本。 */
  errorText?: string | null
  inputText?: string | null
  result?: string | null
  acceptedAt: string
  startedAt?: string | null
  finishedAt?: string | null
  updatedAt: string
}

/** 入站任务的分页结果；page 与 size 回显请求参数。 */
export interface A2aTaskPage { items: A2aTaskView[]; total: number; page: number; size: number }

/** 委派授权：一名员工向一个对端发起委派的许可。同一对端与员工只有一条授权。 */
export interface A2aGrantView {
  id: string
  peerId: string
  agentId: string
  agentName?: string | null
  allowText: boolean
  allowData: boolean
  /** 对端的技能标识；task 表示文本任务。 */
  skills: string[]
  dailyLimit: number
  /** 治理开启时，文本权限须经另一名管理员确认；确认人不能是建立人或启用人。 */
  textConfirmed: boolean
  textConfirmedBy?: string | null
  textConfirmedAt?: string | null
  validUntil: string
  enabled: boolean
  version: number
  createdBy: string
  updatedBy: string
  updatedAt: string
}

/** 建立授权：validUntil 是 ISO 时刻；enabled 默认 true。 */
export interface A2aGrantCreateRequest {
  requestKey: string
  agentId: string
  allowText: boolean
  allowData: boolean
  skills: string[]
  dailyLimit: number
  validUntil: string
  enabled?: boolean
  reason?: string
}

/** 修改授权：带授权的当前版本。 */
export interface A2aGrantUpdateRequest {
  requestKey: string
  expectedVersion: number
  agentId: string
  allowText: boolean
  allowData: boolean
  skills: string[]
  dailyLimit: number
  validUntil: string
  enabled: boolean
  reason?: string
}

export type A2aDelegationStatus =
  | 'SENDING' | 'SENT' | 'INPUT_REQUIRED' | 'COMPLETED' | 'FAILED' | 'CANCELED' | 'REJECTED' | 'UNKNOWN' | 'MANUAL'

/** 员工委派记录：SENDING 是已落库尚未发送，SENT 是已拿到对端任务号并在回查；列表里的 result 是前 500 字的摘要。 */
export interface A2aDelegationView {
  id: string
  peerId: string
  peerName?: string | null
  agentId: string
  agentName?: string | null
  messageId: string
  mode: A2aMode
  skillId?: string | null
  remoteTaskId?: string | null
  remoteStatus?: string | null
  status: A2aDelegationStatus
  /** 脱敏后的错误文本。 */
  errorText?: string | null
  result?: string | null
  /** 回查连续失败的次数。 */
  failures: number
  nextCheckAt?: string | null
  sourceRunId: string
  sourceConversationId: string
  createdAt: string
  updatedAt: string
  finishedAt?: string | null
  reported: boolean
}

/** 委派记录的分页结果。 */
export interface A2aDelegationPage { items: A2aDelegationView[]; total: number; page: number; size: number }

/** 找回结果未知的委派：传入候选的对端任务号，按消息号与内容摘要核对；核对不上时保持人工核对，不重发。 */
export interface A2aRecoverRequest { requestKey: string; taskId: string }
