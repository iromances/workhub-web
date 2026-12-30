import { shallowRef } from 'vue'
import type {
  A2aCredentialCreateRequest,
  A2aCredentialCreated,
  A2aCredentialView,
  A2aDelegationView,
  A2aGrantCreateRequest,
  A2aGrantUpdateRequest,
  A2aGrantView,
  A2aMode,
  A2aRecoverRequest,
  A2aScope,
  A2aServiceSaveRequest,
  A2aServiceView,
  A2aSkillCreateRequest,
  A2aSkillUpdateRequest,
  A2aSkillView,
  A2aTaskView,
} from '@/types/agentA2a'

/**
 * 数字员工 A2A 双向接入（REQ-79894896）的纯逻辑：约定文本的本地试解析、请求体拼装、请求键、状态文案与一次性明文。
 * 页面不做权限判断和规则校验，失败原因以服务端提示为准；这里的检查只拦明显发不出去的请求。不取数、不碰 DOM。
 */

/** 本地检查的结果：通过时带请求体（不含请求键），不通过时带原因，页面不发请求。 */
export type Checked<T> = { ok: true; request: T } | { ok: false; error: string }

/** 结构化技能的约定只支持这些 JSON Schema 关键字（契约 §6）；pattern、$ref 和组合关键字不支持。 */
export const SCHEMA_KEYWORDS: ReadonlySet<string> = new Set([
  'type', 'properties', 'required', 'items', 'enum', 'additionalProperties',
  'minLength', 'maxLength', 'minimum', 'maximum', 'minItems', 'maxItems', 'description',
])
/** 约定紧凑序列化（UTF-8）后的上限，与服务端同一口径。 */
export const SCHEMA_MAX_BYTES = 32 * 1024
export const SKILL_ID_PATTERN = /^[a-z0-9_-]{1,64}$/
/** Agent Card 里代表文本任务的保留标识，结构化技能不能占用。 */
export const RESERVED_SKILL_ID = 'task'
/** 输入大小上限的默认值与范围，沿用契约 §6 和服务端的校验范围。 */
export const MAX_INPUT_BYTES_DEFAULT = 65536
export const MAX_INPUT_BYTES_MIN = 1024
export const MAX_INPUT_BYTES_MAX = 262144
export const BLOCKING_SECONDS_DEFAULT = 25
export const CREDENTIAL_EXPIRE_DAYS_DEFAULT = 90
export const CREDENTIAL_DAILY_QUOTA_DEFAULT = 100
/** 委派授权的每日上限默认值；契约只给出 1 至 1000 的范围，没有给默认值。 */
export const GRANT_DAILY_LIMIT_DEFAULT = 100

// ---- 约定的本地试解析 ----

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length
}

function uniqueTrimmed(values: readonly string[]): string[] {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))]
}

function wholeNumberBetween(value: number | undefined, min: number, max: number): value is number {
  return value != null && Number.isInteger(value) && value >= min && value <= max
}

/** 约定里第一个不支持的关键字及其所在的节点；只沿 properties 与 items 两处下钻，路径写法与服务端一致。 */
function unsupportedKeyword(node: Record<string, unknown>, path: string): { keyword: string; path: string } | null {
  for (const key of Object.keys(node)) {
    if (!SCHEMA_KEYWORDS.has(key)) return { keyword: key, path }
  }
  const properties = node.properties
  if (isRecord(properties)) {
    for (const [name, property] of Object.entries(properties)) {
      if (!isRecord(property)) continue
      const found = unsupportedKeyword(property, `${path}.properties.${name}`)
      if (found) return found
    }
  }
  const items = node.items
  if (isRecord(items)) return unsupportedKeyword(items, `${path}.items`)
  return null
}

/**
 * 保存技能前本地试解析约定（契约 §6）：须是 JSON 对象，根节点 type 为 object，只含支持的关键字，
 * 紧凑序列化后不超过 32 KiB。服务端保存时还会复核，仍被拒绝时以服务端提示为准。
 */
export function parseSchemaText(text: string, label: string): Checked<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (cause) {
    return { ok: false, error: `${label}不是合法的 JSON：${cause instanceof Error ? cause.message : '无法解析'}` }
  }
  if (!isRecord(parsed)) return { ok: false, error: `${label}须是一个 JSON 对象` }
  if (parsed.type !== 'object') return { ok: false, error: `${label}的根节点须是 "type": "object"` }
  const unsupported = unsupportedKeyword(parsed, '$')
  if (unsupported) return { ok: false, error: `${label}含不支持的关键字 ${unsupported.keyword}（位置 ${unsupported.path}）` }
  if (utf8Length(JSON.stringify(parsed)) > SCHEMA_MAX_BYTES) return { ok: false, error: `${label}序列化后超过 32 KiB` }
  return { ok: true, request: parsed }
}

// ---- 结构化技能 ----

export interface SkillForm {
  skillId: string
  name: string
  description: string
  /** 输入与输出约定的 JSON 文本。 */
  inputSchema: string
  outputSchema: string
  maxInputBytes: number | undefined
  enabled: boolean
}

const EMPTY_SCHEMA_TEXT = '{\n  "type": "object",\n  "properties": {}\n}'

/** 新建技能的空白表单；两份约定给出只含根节点的样例。 */
export function emptySkillForm(): SkillForm {
  return {
    skillId: '', name: '', description: '', inputSchema: EMPTY_SCHEMA_TEXT, outputSchema: EMPTY_SCHEMA_TEXT,
    maxInputBytes: MAX_INPUT_BYTES_DEFAULT, enabled: true,
  }
}

export function skillFormFromView(skill: A2aSkillView): SkillForm {
  return {
    skillId: skill.skillId, name: skill.name, description: skill.description,
    inputSchema: JSON.stringify(skill.inputSchema, null, 2), outputSchema: JSON.stringify(skill.outputSchema, null, 2),
    maxInputBytes: skill.maxInputBytes, enabled: skill.enabled,
  }
}

/** 技能标识的错误：匹配 [a-z0-9_-]{1,64}，且不能用保留的 task。 */
export function skillIdError(skillId: string): string {
  if (!SKILL_ID_PATTERN.test(skillId)) return '技能标识须由 1 到 64 位小写字母、数字、下划线或短横线组成'
  if (skillId === RESERVED_SKILL_ID) return 'task 是文本任务的保留标识，结构化技能不能使用'
  return ''
}

/** 技能保存请求里除标识与版本外的字段。 */
export interface SkillFields {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema: Record<string, unknown>
  maxInputBytes: number
  enabled: boolean
}

/**
 * 保存技能前的本地检查（契约 §6）。新建时检查表单里的标识；修改时标识不可改，以已有记录为准。
 * 输入与输出约定在本地试解析，不合规时不发请求。服务端保存时还会复核，仍被拒绝时以服务端提示为准。
 */
export function skillFields(form: SkillForm, existing?: Pick<A2aSkillView, 'skillId'>): Checked<SkillFields> {
  const idError = skillIdError((existing?.skillId ?? form.skillId).trim())
  if (idError) return { ok: false, error: idError }
  const name = form.name.trim()
  if (!name) return { ok: false, error: '请填写技能名称' }
  if (name.length > 100) return { ok: false, error: '技能名称不超过 100 字符' }
  const description = form.description.trim()
  if (description.length > 1000) return { ok: false, error: '技能说明不超过 1000 字符' }
  const input = parseSchemaText(form.inputSchema, '输入约定')
  if (!input.ok) return input
  const output = parseSchemaText(form.outputSchema, '输出约定')
  if (!output.ok) return output
  const maxInputBytes = form.maxInputBytes
  if (!wholeNumberBetween(maxInputBytes, MAX_INPUT_BYTES_MIN, MAX_INPUT_BYTES_MAX)) {
    return { ok: false, error: `输入大小上限须是 ${MAX_INPUT_BYTES_MIN} 到 ${MAX_INPUT_BYTES_MAX} 之间的整数` }
  }
  return { ok: true, request: { name, description, inputSchema: input.request, outputSchema: output.request, maxInputBytes, enabled: form.enabled } }
}

/** 新建技能的请求体（不含请求键）。 */
export function skillCreateRequest(skillId: string, fields: SkillFields): Omit<A2aSkillCreateRequest, 'requestKey'> {
  return { skillId: skillId.trim(), ...fields }
}

/** 修改技能的请求体（不含请求键）：带技能的当前版本，标识取路径上的原标识。 */
export function skillUpdateRequest(version: number, fields: SkillFields): Omit<A2aSkillUpdateRequest, 'requestKey'> {
  return { expectedVersion: version, ...fields }
}

/** 输入上限的字节数写成 KiB：65536 是 64 KiB，不是整千字节的写原字节数。 */
export function byteSize(bytes: number): string {
  return bytes % 1024 === 0 ? `${bytes / 1024} KiB` : `${bytes} B`
}

// ---- 服务设置 ----

export interface ServiceForm {
  operatorUser: string
  /** 选中的范围，写成「业务线编码/环境」。 */
  scope: string
  allowText: boolean
  allowData: boolean
  allowedTools: string[]
  blockingWaitSeconds: number
}

/** 与 agentPresentation 的 scopeKey 同一写法；这里不引入它的运行时依赖，模块可直接用 node --test 加载。 */
export const scopeKey = (scope: A2aScope): string => `${scope.businessLineCode}/${scope.environmentCode}`

export function scopeFromKey(key: string): A2aScope {
  const [businessLineCode, environmentCode] = key.split('/')
  return { businessLineCode, environmentCode }
}

/** 未建立服务时的表单：取服务端给出的默认值，经办人缺省为当前登录人。 */
export function emptyServiceForm(currentUser: string): ServiceForm {
  return {
    operatorUser: currentUser, scope: '', allowText: false, allowData: false, allowedTools: [], blockingWaitSeconds: BLOCKING_SECONDS_DEFAULT,
  }
}

/** 服务设置表单：已建立的服务取服务端当前值；未建立时是可编辑的默认值。 */
export function serviceForm(service: A2aServiceView, currentUser: string): ServiceForm {
  return {
    operatorUser: service.operatorUser || currentUser,
    scope: service.configured && service.scope ? scopeKey(service.scope) : '',
    allowText: service.allowText,
    allowData: service.allowData,
    allowedTools: [...service.allowedTools],
    blockingWaitSeconds: service.blockingWaitSeconds || BLOCKING_SECONDS_DEFAULT,
  }
}

/** 保存服务设置前的本地检查与请求体（不含请求键）：已建立的服务带版本，首次保存不带。开启的条件由服务端在开启时校验。 */
export function serviceRequest(form: ServiceForm, service: Pick<A2aServiceView, 'configured' | 'version'>): Checked<Omit<A2aServiceSaveRequest, 'requestKey' | 'reason'>> {
  const operatorUser = form.operatorUser.trim()
  if (!operatorUser) return { ok: false, error: '请填写经办人' }
  if (operatorUser.length > 100) return { ok: false, error: '经办人不超过 100 字符' }
  if (!form.scope) return { ok: false, error: '请选择范围' }
  // 数字输入框清空后是 null，类型上是 number，这里一并拦下
  if (!wholeNumberBetween(form.blockingWaitSeconds, 1, 60)) return { ok: false, error: '阻塞等待时限须是 1 到 60 的整数' }
  const settings = {
    operatorUser,
    scope: scopeFromKey(form.scope),
    allowText: form.allowText,
    allowData: form.allowData,
    allowedTools: [...form.allowedTools],
    blockingWaitSeconds: form.blockingWaitSeconds,
  }
  const version = service.configured ? service.version : null
  return { ok: true, request: version == null ? settings : { expectedVersion: version, ...settings } }
}

function sameItems(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every(item => right.includes(item))
}

/** 表单与服务端当前值是否还有差异；有未保存的修改时不去开启或停用。 */
export function serviceFormDirty(form: ServiceForm, service: A2aServiceView, currentUser: string): boolean {
  const saved = serviceForm(service, currentUser)
  return form.operatorUser.trim() !== saved.operatorUser
    || form.scope !== saved.scope
    || form.allowText !== saved.allowText
    || form.allowData !== saved.allowData
    || !sameItems(form.allowedTools, saved.allowedTools)
    || form.blockingWaitSeconds !== saved.blockingWaitSeconds
}

/** Agent Card 预览：对外公开的卡片原文，格式化成两格缩进的 JSON；没有卡片时为空串。 */
export function cardPreview(card: Record<string, unknown> | null | undefined): string {
  return card ? JSON.stringify(card, null, 2) : ''
}

/** 卡片里登记的技能标识，按卡片顺序列出；task 代表文本任务。 */
export function cardSkillIds(card: Record<string, unknown> | null | undefined): string[] {
  const skills = card?.skills
  if (!Array.isArray(skills)) return []
  return skills
    .filter((skill): skill is Record<string, unknown> => isRecord(skill))
    .map(skill => skill.id)
    .filter((id): id is string => typeof id === 'string' && id !== '')
}

// ---- 调用凭据 ----

export interface CredentialForm {
  name: string
  expireDays: number | undefined
  dailyQuota: number | undefined
  /** 可访问的服务标识；本服务必选。 */
  serviceIds: string[]
}

/** 新建凭据的表单：有效期 90 天、每日 100 个任务，本服务默认选中。 */
export function emptyCredentialForm(ownServiceId: string | null | undefined): CredentialForm {
  return {
    name: '', expireDays: CREDENTIAL_EXPIRE_DAYS_DEFAULT, dailyQuota: CREDENTIAL_DAILY_QUOTA_DEFAULT,
    serviceIds: ownServiceId ? [ownServiceId] : [],
  }
}

/** 新建凭据前的本地检查与请求体（不含请求键）。 */
export function credentialRequest(form: CredentialForm): Checked<Omit<A2aCredentialCreateRequest, 'requestKey'>> {
  const name = form.name.trim()
  if (!name) return { ok: false, error: '请填写凭据名称' }
  if (name.length > 100) return { ok: false, error: '凭据名称不超过 100 字符' }
  if (!wholeNumberBetween(form.expireDays, 1, 365)) return { ok: false, error: '有效期须是 1 到 365 天的整数' }
  if (!wholeNumberBetween(form.dailyQuota, 1, 10000)) return { ok: false, error: '每日任务配额须是 1 到 10000 的整数' }
  const serviceIds = uniqueTrimmed(form.serviceIds)
  if (!serviceIds.length) return { ok: false, error: '可访问的服务至少选一个' }
  return { ok: true, request: { name, expireDays: form.expireDays, dailyQuota: form.dailyQuota, serviceIds } }
}

/** 服务端时间是 UTC 且不带时区标记（LocalDateTime）；带偏移或 Z 的原样解析。无效值返回 null，写法同 agentPresentation 的 localTime。 */
export function parseServerTime(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

export type CredentialState = 'ACTIVE' | 'REVOKED' | 'EXPIRED'
export const credentialStateLabels: Record<CredentialState, string> = { ACTIVE: '有效', REVOKED: '已吊销', EXPIRED: '已过期' }

/** 凭据的状态：已吊销优先，其次看过期。 */
export function credentialState(credential: Pick<A2aCredentialView, 'revokedAt' | 'expiresAt'>, now: Date = new Date()): CredentialState {
  if (credential.revokedAt) return 'REVOKED'
  const expiresAt = parseServerTime(credential.expiresAt)
  return expiresAt && expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'ACTIVE'
}

export function credentialTagType(state: CredentialState): 'success' | 'info' | 'danger' {
  if (state === 'ACTIVE') return 'success'
  return state === 'REVOKED' ? 'info' : 'danger'
}

/** 可访问服务的展示：本服务写「本服务」，其余服务写标识。 */
export function credentialServiceText(serviceIds: readonly string[], ownServiceId: string | null | undefined): string {
  return serviceIds.map(id => id === ownServiceId ? '本服务' : id).join('、')
}

// ---- 文案 ----

export const taskStatusLabels: Record<A2aTaskView['status'], string> = {
  SUBMITTED: '已提交', WORKING: '处理中', COMPLETED: '已完成', FAILED: '失败', CANCELED: '已取消',
}
/** 模式文案：入站任务与员工委派共用。 */
export const modeLabels: Record<A2aMode, string> = { TEXT: '文本', DATA: '结构化' }
export const taskDirectionLabels: Record<A2aTaskView['direction'], string> = { INBOUND: '入站' }
/** 入站任务的失败原因代码（契约 §3.4）；代码之外的值原样显示。 */
export const taskErrorReasonLabels: Record<string, string> = {
  RUN_FAILED: '运行失败', EMPTY_RESULT: '回复为空', INVALID_RESULT: '结果不符合约定', TIMEOUT: '超时', SERVICE_DISABLED: '服务已停用',
}

export function taskTagType(status: A2aTaskView['status']): 'success' | 'danger' | 'info' | 'warning' {
  if (status === 'COMPLETED') return 'success'
  if (status === 'FAILED') return 'danger'
  if (status === 'WORKING') return 'warning'
  return 'info'
}

/** 近期任务的结果摘要：取服务端给的结果；失败时取脱敏后的错误，没有错误文本时取原因。 */
export function taskSummary(task: Pick<A2aTaskView, 'status' | 'result' | 'errorText' | 'errorReason'>): string {
  if (task.result) return task.result
  if (task.status !== 'FAILED') return ''
  return task.errorText || (task.errorReason ? taskErrorReasonLabels[task.errorReason] || task.errorReason : '') || '失败，未返回错误详情'
}

export const delegationStatusLabels: Record<A2aDelegationView['status'], string> = {
  SENDING: '发送中', SENT: '已送达', INPUT_REQUIRED: '待补充输入', COMPLETED: '已完成', FAILED: '失败',
  CANCELED: '已取消', REJECTED: '被拒绝', UNKNOWN: '结果未知', MANUAL: '人工核对',
}
export const delegationStatuses = Object.keys(delegationStatusLabels) as A2aDelegationView['status'][]

export function delegationTagType(status: A2aDelegationView['status']): 'success' | 'danger' | 'info' | 'warning' | 'primary' {
  if (status === 'COMPLETED') return 'success'
  if (status === 'FAILED' || status === 'REJECTED') return 'danger'
  if (status === 'CANCELED') return 'info'
  if (status === 'SENDING' || status === 'SENT') return 'primary'
  return 'warning'
}

/** 结果未定的两种委派提供「核对」；平台不重发。 */
export function delegationRecoverable(status: A2aDelegationView['status']): boolean {
  return status === 'UNKNOWN' || status === 'MANUAL'
}

/** 委派记录的结果摘要：取服务端给的结果，没有结果时取脱敏后的错误。 */
export function delegationSummary(row: Pick<A2aDelegationView, 'result' | 'errorText'>): string {
  return row.result || row.errorText || ''
}

export function recoverTaskIdError(taskId: string): string {
  const value = taskId.trim()
  if (!value) return '请填写对端的任务号'
  if (value.length > 100) return '任务号不超过 100 字符'
  return ''
}

/** 找回请求体（不含请求键）：先按 recoverTaskIdError 检查。 */
export function recoverRequest(taskId: string): Omit<A2aRecoverRequest, 'requestKey'> {
  return { taskId: taskId.trim() }
}

// ---- 委派授权 ----

export interface GrantForm {
  agentId: string
  allowText: boolean
  allowData: boolean
  skills: string[]
  dailyLimit: number | undefined
  validUntil: Date | undefined
  enabled: boolean
  reason: string
}

export function emptyGrantForm(): GrantForm {
  return {
    agentId: '', allowText: false, allowData: false, skills: [], dailyLimit: GRANT_DAILY_LIMIT_DEFAULT,
    validUntil: undefined, enabled: true, reason: '',
  }
}

export function grantFormFromView(grant: A2aGrantView): GrantForm {
  return {
    agentId: grant.agentId, allowText: grant.allowText, allowData: grant.allowData, skills: [...grant.skills],
    dailyLimit: grant.dailyLimit, validUntil: parseServerTime(grant.validUntil) ?? undefined, enabled: grant.enabled, reason: '',
  }
}

/** 授权保存请求里除版本外的字段；validUntil 是 ISO 时刻。 */
export interface GrantFields {
  agentId: string
  allowText: boolean
  allowData: boolean
  skills: string[]
  dailyLimit: number
  validUntil: string
  enabled: boolean
  reason?: string
}

/** 建立或修改授权前的本地检查：员工 ID 去空白，有效截止转成 ISO 时刻，技能去空白去重。 */
export function grantFields(form: GrantForm): Checked<GrantFields> {
  const agentId = form.agentId.trim()
  if (!agentId) return { ok: false, error: '请填写员工 ID' }
  if (agentId.length > 64) return { ok: false, error: '员工 ID 不超过 64 字符' }
  if (!wholeNumberBetween(form.dailyLimit, 1, 1000)) return { ok: false, error: '每日上限须是 1 到 1000 的整数' }
  if (!form.validUntil || Number.isNaN(form.validUntil.getTime())) return { ok: false, error: '请选择有效截止时间' }
  const skills = uniqueTrimmed(form.skills)
  if (skills.some(skill => skill.length > 64)) return { ok: false, error: '技能标识不超过 64 字符' }
  return {
    ok: true,
    request: {
      agentId, allowText: form.allowText, allowData: form.allowData, skills, dailyLimit: form.dailyLimit,
      validUntil: form.validUntil.toISOString(), enabled: form.enabled, reason: form.reason.trim() || undefined,
    },
  }
}

/** 建立授权的请求体（不含请求键）。 */
export function grantCreateRequest(fields: GrantFields): Omit<A2aGrantCreateRequest, 'requestKey'> {
  return { ...fields }
}

/** 修改授权的请求体（不含请求键）：带授权的当前版本。 */
export function grantUpdateRequest(version: number, fields: GrantFields): Omit<A2aGrantUpdateRequest, 'requestKey'> {
  return { expectedVersion: version, ...fields }
}

export function grantModeLabels(grant: Pick<A2aGrantView, 'allowText' | 'allowData'>): string[] {
  const modes: string[] = []
  if (grant.allowText) modes.push('文本')
  if (grant.allowData) modes.push('结构化')
  return modes
}

/** 治理开启时，允许文本但还没经另一名管理员确认的授权只允许结构化任务；页面标「待确认」并给出确认入口。 */
export function grantTextPending(grant: Pick<A2aGrantView, 'allowText' | 'textConfirmed'>, governanceOn: boolean): boolean {
  return governanceOn && grant.allowText && !grant.textConfirmed
}

/** 对端的「允许数字员工委派」：沿用原保存请求的字段，只翻转这一项，请求键由调用方加。 */
export function peerDelegationRequest(
  peer: { id: string; version: number; teamId: string; alias: string; enabled: boolean },
  delegationEnabled: boolean,
): { expectedVersion: number; teamId: string; alias: string; enabled: boolean; delegationEnabled: boolean } {
  return { expectedVersion: peer.version, teamId: peer.teamId, alias: peer.alias, enabled: peer.enabled, delegationEnabled }
}

// ---- 请求键与一次性明文 ----

/** 请求键：与协作写接口同一做法，取一个随机 UUID。 */
export const newRequestKey = (): string => crypto.randomUUID()

export interface IntentKey { fingerprint: string; key: string }

/**
 * 请求键跟随业务意图：内容不变的重试沿用原键，服务端据此去重，重复的写入不会落两次；
 * 内容变了才取新键（同一请求键配不同内容会被服务端拒绝）。body 不含请求键本身。
 */
export function intentKey(previous: IntentKey | null | undefined, body: object, next: () => string = newRequestKey): IntentKey {
  const fingerprint = JSON.stringify(body)
  if (previous?.fingerprint === fingerprint) return previous
  return { fingerprint, key: next() }
}

/** 按动作名保管请求键：同一动作内容不变的重试沿用原键，写入成功后清除，下次保存取新键。 */
export function intentKeys() {
  const intents = new Map<string, IntentKey>()
  return {
    key(action: string, body: object): string {
      const intent = intentKey(intents.get(action), body)
      intents.set(action, intent)
      return intent.key
    },
    done(action: string) { intents.delete(action) },
  }
}

/**
 * 一次性明文：调用凭据的明文只在创建响应里出现一次，之后服务端只给前缀。
 * 明文只留在组件内存里，关闭对话框、离开页面或切换账号即清除；清除之后迟到的创建响应不能再填回。
 */
export function useOneTimeSecret() {
  const issued = shallowRef<A2aCredentialCreated | null>(null)
  let generation = 0
  return {
    issued,
    /** 发起创建时取的代号；响应回来时与当时一致才展示明文。 */
    ticket: () => generation,
    reveal(result: A2aCredentialCreated, ticket: number): boolean {
      if (ticket !== generation) return false
      issued.value = result
      return true
    },
    /** 关闭对话框、离开页面或切换账号：清除明文，并让在途的创建响应作废。 */
    dismiss: () => { generation++; issued.value = null },
  }
}
