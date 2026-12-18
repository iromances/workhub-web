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
