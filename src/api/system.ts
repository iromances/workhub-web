import type { ApiResponse, PageResponse } from '@/types/http'
import type {
  PermissionMatrix,
  SysLoginLog,
  SysOperationLog,
  SysPermission,
  SysPermissionSaveRequest,
  SysPermissionSortOrder,
  SysRole,
  SysRoleSaveRequest,
  SysUser,
  SysUserCreateResponse,
  SysUserHistory,
  SysUserPasswordRequest,
  SysUserSaveRequest,
  WecomCandidate,
  WecomLinkRequest,
  WecomLinkResult,
  WecomSyncResult,
} from '@/types/system'

import http from './http'

/** 账号列表分页查询，page 从 1 起 */
export async function fetchSystemUsers(params?: {
  keyword?: string
  status?: string
  /** 只看还没有关联企微的账号 */
  wecomUnlinked?: boolean
  page?: number
  pageSize?: number
}): Promise<PageResponse<SysUser>> {
  const response = await http.get<ApiResponse<PageResponse<SysUser>>>('/system/users', { params })
  return response.data.data
}

/** 只读补充当前页账号已绑定的在职资料，不触发同步、建号或停用。 */
export async function fetchLinkedWecomProfiles(ids: number[]): Promise<WecomCandidate[]> {
  const response = await http.get<ApiResponse<WecomCandidate[]>>('/system/users/wecom-profiles', {
    params: { ids: ids.join(',') },
  })
  return response.data.data
}

export async function createSystemUser(request: SysUserSaveRequest): Promise<SysUserCreateResponse> {
  const response = await http.post<ApiResponse<SysUserCreateResponse>>('/system/users', request)
  return response.data.data
}

export async function updateSystemUser(id: number, request: SysUserSaveRequest): Promise<SysUser> {
  const response = await http.put<ApiResponse<SysUser>>(`/system/users/${id}`, request)
  return response.data.data
}

export async function updateSystemUserPassword(id: number, request: SysUserPasswordRequest): Promise<void> {
  await http.post<ApiResponse<void>>(`/system/users/${id}/password`, request)
}

export async function updateSystemUserStatus(id: number, status: string): Promise<SysUser> {
  const response = await http.post<ApiResponse<SysUser>>(`/system/users/${id}/status`, { status })
  return response.data.data
}

export async function resetSystemUserPassword(id: number): Promise<string> {
  const response = await http.post<ApiResponse<{ oneTimePassword: string }>>(`/system/users/${id}/password/reset`)
  return response.data.data.oneTimePassword
}

/** 账号历史分页：category 取 ALL、LOGIN、PROFILE、STATUS、ROLE、PASSWORD、OTHER */
export async function fetchSystemUserHistory(
  id: number,
  params?: { category?: string; page?: number; pageSize?: number },
): Promise<PageResponse<SysUserHistory>> {
  const response = await http.get<ApiResponse<PageResponse<SysUserHistory>>>(`/system/users/${id}/history`, { params })
  return response.data.data
}

/** 按手机号或邮箱解析企业微信 userid，只读不写库 */
export async function resolveWecomUserLink(request: WecomLinkRequest): Promise<WecomLinkResult> {
  const response = await http.post<ApiResponse<WecomLinkResult>>('/system/users/wecom-link/resolve', request)
  return response.data.data
}

/** 可以关联到这个账号的企微成员候选，只读；已关联、重名或没有匹配时为空 */
export async function fetchWecomCandidates(id: number): Promise<WecomCandidate[]> {
  const response = await http.get<ApiResponse<WecomCandidate[]>>(`/system/users/${id}/wecom-candidates`)
  return response.data.data
}

/** 同步企微通讯录。dryRun=true 只返回计划（将建号、将停用、建议关联），不写库 */
export async function syncWecomContacts(dryRun: boolean): Promise<WecomSyncResult> {
  const response = await http.post<ApiResponse<WecomSyncResult>>('/system/users/wecom-sync', null, { params: { dryRun } })
  return response.data.data
}

export async function fetchSystemUserRoleIds(id: number): Promise<number[]> {
  const response = await http.get<ApiResponse<number[]>>(`/system/users/${id}/roles`)
  return response.data.data
}

export async function updateSystemUserRoles(id: number, roleIds: number[]): Promise<number[]> {
  const response = await http.put<ApiResponse<number[]>>(`/system/users/${id}/roles`, { roleIds })
  return response.data.data
}

export async function fetchSystemRoles(params?: { keyword?: string; enabled?: boolean }): Promise<SysRole[]> {
  const response = await http.get<ApiResponse<PageResponse<SysRole>>>('/system/roles', { params })
  return response.data.data.items
}

export async function createSystemRole(request: SysRoleSaveRequest): Promise<SysRole> {
  const response = await http.post<ApiResponse<SysRole>>('/system/roles', request)
  return response.data.data
}

export async function updateSystemRole(id: number, request: SysRoleSaveRequest): Promise<SysRole> {
  const response = await http.put<ApiResponse<SysRole>>(`/system/roles/${id}`, request)
  return response.data.data
}

export async function updateSystemRoleStatus(id: number, enabled: boolean): Promise<SysRole> {
  const response = await http.post<ApiResponse<SysRole>>(`/system/roles/${id}/status`, { enabled })
  return response.data.data
}

export async function deleteSystemRole(id: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/system/roles/${id}`)
}

export async function fetchSystemPermissions(params?: { includeDisabled?: boolean }): Promise<SysPermission[]> {
  const response = await http.get<ApiResponse<SysPermission[]>>('/system/permissions', { params })
  return response.data.data
}

export async function fetchSystemRolePermissions(id: number): Promise<string[]> {
  const response = await http.get<ApiResponse<string[]>>(`/system/roles/${id}/permissions`)
  return response.data.data
}

export async function updateSystemRolePermissions(id: number, permissionCodes: string[]): Promise<string[]> {
  const response = await http.put<ApiResponse<string[]>>(`/system/roles/${id}/permissions`, { permissionCodes })
  return response.data.data
}

export async function fetchLoginLogs(params?: { userName?: string; loginResult?: string; limit?: number }): Promise<SysLoginLog[]> {
  const response = await http.get<ApiResponse<PageResponse<SysLoginLog>>>('/system/audits/login', { params })
  return response.data.data.items
}

export async function fetchOperationLogs(params?: {
  operatorUserName?: string
  permissionCode?: string
  result?: string
  limit?: number
}): Promise<SysOperationLog[]> {
  const response = await http.get<ApiResponse<PageResponse<SysOperationLog>>>('/system/audits/operations', { params })
  return response.data.data.items
}

export async function fetchPermissionMatrix(params?: { includeDisabled?: boolean }): Promise<PermissionMatrix> {
  const response = await http.get<ApiResponse<PermissionMatrix>>('/system/permission-matrix', { params })
  return response.data.data
}

/** 改矩阵里的一个单元格；返回更新后该角色的全部授权编码。 */
export async function grantRolePermission(roleId: number, permissionCode: string, granted: boolean): Promise<string[]> {
  const response = await http.put<ApiResponse<{ permissionCodes: string[] }>>(
    `/system/roles/${roleId}/permissions/${encodeURIComponent(permissionCode)}`,
    { granted },
  )
  return response.data.data.permissionCodes
}

export async function createSystemPermission(request: SysPermissionSaveRequest): Promise<SysPermission> {
  const response = await http.post<ApiResponse<SysPermission>>('/system/permissions', request)
  return response.data.data
}

export async function updateSystemPermission(permissionCode: string, request: SysPermissionSaveRequest): Promise<SysPermission> {
  const response = await http.put<ApiResponse<SysPermission>>(
    `/system/permissions/${encodeURIComponent(permissionCode)}`,
    request,
  )
  return response.data.data
}

export async function updateSystemPermissionStatus(permissionCode: string, enabled: boolean): Promise<SysPermission> {
  const response = await http.put<ApiResponse<SysPermission>>(
    `/system/permissions/${encodeURIComponent(permissionCode)}/status`,
    { enabled },
  )
  return response.data.data
}

export async function updateSystemPermissionSortOrders(orders: SysPermissionSortOrder[]): Promise<void> {
  await http.put<ApiResponse<void>>('/system/permissions/sort-order', { orders })
}

export async function deleteSystemPermission(permissionCode: string): Promise<void> {
  await http.delete<ApiResponse<void>>(`/system/permissions/${encodeURIComponent(permissionCode)}`)
}
