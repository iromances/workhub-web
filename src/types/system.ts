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
  /** 优先使用企微通讯录镜像，已关联但暂无镜像时可由只读查询补充 */
  position?: string | null
  departmentNames?: string[]
  /** ACTIVE 在职，LEFT 最近一轮同步没有返回，NONE 还没同步到 */
  wecomActive?: 'ACTIVE' | 'LEFT' | 'NONE'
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

/** 企微在职成员的展示资料，供账号关联和已绑定账号的只读查询使用 */
export interface WecomCandidate {
  userid: string
  name: string
  position?: string | null
  departmentNames?: string[]
}

export type WecomSyncAction = 'CREATE' | 'DISABLE' | 'SUGGEST_LINK' | 'MANUAL' | 'WOULD_DISABLE'

export interface WecomSyncPreview {
  userid: string
  name: string
  action: WecomSyncAction | string
}

/** 企微通讯录一轮同步的计划或结果；dryRun 为 true 时没有写库 */
export interface WecomSyncResult {
  dryRun: boolean
  departmentCount: number
  memberCount: number
  created: number
  disabled: number
  suggestedLinks: number
  warnings: string[]
  preview: WecomSyncPreview[]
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
  /** DIR 目录、MENU 菜单、BUTTON 按钮 */
  permissionType: string
  parentCode?: string
  routePath?: string
  sortOrder: number
  enabled: boolean
  /** 仅菜单使用：false 表示可以按路由访问、不进侧边栏 */
  visible?: boolean
  /** 迁移脚本写入的为 true，页面新建的为 false；内置项不能删除、不能改编码 */
  builtIn?: boolean
  remark?: string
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

export interface SysPermissionSaveRequest {
  /** 创建后不能修改；修改时可以不传 */
  permissionCode?: string
  permissionName: string
  /** 只在新增时生效 */
  permissionType: string
  parentCode?: string
  routePath?: string
  visible?: boolean
  sortOrder?: number
  remark?: string
}

export interface SysPermissionSortOrder {
  permissionCode: string
  sortOrder: number
}

export interface PermissionMatrixRole {
  id: number
  roleCode: string
  roleName: string
  enabled: boolean
  builtIn: boolean
  /** 启用且未删除的账号数 */
  userCount: number
  /** 只有超级管理员为 true：固定拥有全部权限，不能修改 */
  locked: boolean
}

export interface PermissionMatrix {
  permissions: SysPermission[]
  roles: PermissionMatrixRole[]
  /** 键是角色 id，值是该角色当前的全部授权编码，包含树外的历史编码 */
  grants: Record<string, string[]>
}
