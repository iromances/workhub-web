import type { AxiosResponse } from 'axios'
import http from './http'
import type { ApiResponse } from '@/types/http'

/** 个人 AI 密钥（REQ-d3447596）：登录即可，只操作本人的密钥。明文只在提交请求时使用，响应里只有掩码。 */
export type PersonalAiKeySource = 'PUBLIC' | 'OWNER' | 'HOST' | 'PROVIDER' | 'NONE'

export interface PersonalAiKeyEmployee {
  id: string
  name: string
  enabled: boolean
  /** 这个私有员工当前使用的密钥来源；归属人登记个人密钥后，名下的私有员工都会变成 OWNER。 */
  aiKeySource: PersonalAiKeySource
}

export interface PersonalAiKeyContext {
  configured: boolean
  mask: string | null
  updatedAt: string | null
  lastUsedAt: string | null
  version: number
  publicKeyConfigured: boolean
  /** 已保存的公共 AI 密钥的掩码（末 4 位）；未填写时为 null。明文不出接口。 */
  publicKeyMask: string | null
  privateEmployees: PersonalAiKeyEmployee[]
}

export interface PersonalAiKeyTestResult {
  ok: boolean
  /** 连接失败时为 null。 */
  statusCode: number | null
  providerName: string
  model: string
  durationMs: number
  message: string
}

async function unwrap<T>(call: Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  const response = await call
  if (response.data.code !== 0) throw new Error(response.data.message || '操作未完成')
  return response.data.data
}

const base = '/ai/personal-key'

export const fetchPersonalAiKey = () => unwrap(http.get<ApiResponse<PersonalAiKeyContext>>(base))
export const savePersonalAiKey = (apiKey: string) => unwrap(http.put<ApiResponse<PersonalAiKeyContext>>(base, { apiKey }))
export const deletePersonalAiKey = () => unwrap(http.delete<ApiResponse<{ affectedCount: number }>>(base))
/** 验证草稿密钥：向 AIServer 发一条最小请求并返回状态码，不保存。 */
export const testPersonalAiKey = (apiKey: string) => unwrap(http.post<ApiResponse<PersonalAiKeyTestResult>>(`${base}/test`, { apiKey }))
/** 验证已保存的公共 AI 密钥：服务端直接用库里那把发最小请求，页面上不用把明文再带回来。 */
export const testSavedPublicKey = () => unwrap(http.post<ApiResponse<PersonalAiKeyTestResult>>(`${base}/public-key/test`))
