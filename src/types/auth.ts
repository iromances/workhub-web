import type { MenuItem } from '@/types/menu'

export interface LoginRequest {
  username: string
  password: string
}

export interface LoginResponse {
  token: string
  userName: string
  displayName?: string
  avatarUrl?: string
  mustChangePassword?: boolean
  roles?: string[]
  permissions?: string[]
  /** 后端下发的侧边栏菜单树 */
  menus?: MenuItem[]
}

export interface UserProfileResponse {
  userName: string
  displayName: string
  avatarUrl?: string
  mustChangePassword: boolean
  roles: string[]
  permissions: string[]
  menus?: MenuItem[]
}

export interface UpdateProfileRequest {
  displayName: string
}

export interface ChangePasswordRequest {
  oldPassword: string
  newPassword: string
}
