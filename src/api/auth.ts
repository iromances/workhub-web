import type {
  ChangePasswordRequest,
  LoginRequest,
  LoginResponse,
  UpdateProfileRequest,
  UserProfileResponse,
  WecomLoginRequest,
} from '@/types/auth'
import type { ApiResponse } from '@/types/http'

import http from './http'

export async function login(request: LoginRequest): Promise<LoginResponse> {
  const response = await http.post<ApiResponse<LoginResponse>>('/auth/login', request)
  return response.data.data
}

/** 企业微信扫码登录是否已启用（wecom.login 配置齐全） */
export async function fetchWecomLoginEnabled(): Promise<boolean> {
  const response = await http.get<ApiResponse<{ enabled: boolean }>>('/auth/wecom/status')
  return response.data.data.enabled
}

/** 取企业微信 Web 登录链接，页面拿到后整页跳转 */
export async function fetchWecomAuthorizeUrl(): Promise<string> {
  const response = await http.get<ApiResponse<{ url: string }>>('/auth/wecom/authorize')
  return response.data.data.url
}

export async function loginWithWecom(request: WecomLoginRequest): Promise<LoginResponse> {
  const response = await http.post<ApiResponse<LoginResponse>>('/auth/wecom/login', request)
  return response.data.data
}

export async function fetchCurrentUser(): Promise<UserProfileResponse> {
  const response = await http.get<ApiResponse<UserProfileResponse>>('/auth/me')
  return response.data.data
}

export async function changePassword(request: ChangePasswordRequest): Promise<void> {
  await http.post<ApiResponse<void>>('/auth/change-password', request)
}

export async function updateProfile(request: UpdateProfileRequest): Promise<UserProfileResponse> {
  const response = await http.put<ApiResponse<UserProfileResponse>>('/auth/me', request)
  return response.data.data
}

export async function uploadProfileAvatar(file: File): Promise<UserProfileResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const response = await http.post<ApiResponse<UserProfileResponse>>('/auth/me/avatar', formData)
  return response.data.data
}
