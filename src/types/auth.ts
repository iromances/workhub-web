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

/** 企业微信登录回调：企微跳回回调页时带来的凭证和发起登录时下发的 state */
export interface WecomLoginRequest {
  code: string
  state: string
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
