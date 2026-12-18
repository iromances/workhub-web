export interface SysUser {
  id: number
  userName: string
  displayName: string
  email?: string
  mobile?: string
  wecomUserid?: string
  avatarUrl?: string
  status: string
  mustChangePassword: boolean
  loginFailCount: number
  lockedUntil?: string
  lastLoginAt?: string
  lastLoginIp?: string
  roleCodes: string[]
  createdAt?: string
  updatedAt?: string
}

export interface SysUserSaveRequest {
  userName: string
  displayName: string
  email?: string
  mobile?: string
  wecomUserid?: string
  avatarUrl?: string
  status?: string
}

export interface SysUserCreateResponse {
  user: SysUser
  initialPassword: string
}

/** 管理员为指定账号设置新密码；mustChangePassword 缺省按 true 处理 */
export interface SysUserPasswordRequest {
  newPassword: string
  mustChangePassword?: boolean
}

export type SysUserHistoryCategory = 'LOGIN' | 'PROFILE' | 'STATUS' | 'ROLE' | 'PASSWORD' | 'OTHER'

export interface SysUserHistoryChange {
  label: string
  /** 为空表示这条记录是创建时的初始值 */
  before?: string | null
  after: string
}

export interface SysUserHistory {
  category: SysUserHistoryCategory
  action: string
  title: string
  changes: SysUserHistoryChange[]
  /** 没有字段级前后值时的说明：登录失败原因、存量审计描述等 */
  description?: string | null
  operatorUserName: string
  ip?: string | null
  userAgent?: string | null
  occurredAt: string
}

export interface WecomLinkRequest {
  /** 正在编辑的账号，占用校验时排除自身 */
  userId?: number
  mobile?: string
  email?: string
}

/** LINKED：已匹配；NOT_FOUND：未匹配到成员；SKIPPED：手机号和邮箱都为空。未配置、无权限、占用冲突等按请求错误返回 */
export interface WecomLinkResult {
  status: 'LINKED' | 'NOT_FOUND' | 'SKIPPED'
  userid?: string | null
  message?: string | null
}

export interface SysRole {
  id: number
  roleCode: string
  roleName: string
  roleType: string
  enabled: boolean
  builtIn: boolean
  remark?: string
  createdAt?: string
  updatedAt?: string
}

export interface SysRoleSaveRequest {
  roleCode: string
  roleName: string
  enabled?: boolean
  remark?: string
}

export interface SysPermission {
  permissionCode: string
  permissionName: string
  permissionType: string
  parentCode?: string
  routePath?: string
  sortOrder: number
  enabled: boolean
  children?: SysPermission[]
}

export interface SysLoginLog {
  id: number
  userName: string
  loginResult: string
  failReason?: string
  ip?: string
  userAgent?: string
  occurredAt: string
}

export interface SysOperationLog {
  id: number
  operatorUserName: string
  permissionCode?: string
  actionType: string
  targetType: string
  targetId?: string
  beforeSnapshot?: string
  afterSnapshot?: string
  result: string
  errorMessage?: string
  ip?: string
  occurredAt: string
}
