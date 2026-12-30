import type { ApiResponse } from '@/types/http'
import type {
  TestGenerationConfirmResult,
  TestGenerationTask,
  TestGenerationType,
  TestHubImportResult,
} from '@/types/testGeneration'

import http from './http'

/** 发起一次生成。同一需求同一类型有未结束的任务时，后端直接返回那条，不重复发起。 */
export async function startTestGeneration(payload: {
  intakeId: number
  taskType: TestGenerationType
  /** 出用例时要用的、已确认的测试点 */
  testPointIds: number[]
  /** 临时加选的技能 */
  skillIds: number[]
}): Promise<TestGenerationTask> {
  const response = await http.post<ApiResponse<TestGenerationTask>>('/test/generations', payload)
  return response.data.data
}

/** 这个需求某一类型最近的一次生成任务（用来接着上次看），没有时返回空。 */
export async function fetchLatestTestGeneration(intakeId: number, taskType: TestGenerationType): Promise<TestGenerationTask | null> {
  const response = await http.get<ApiResponse<TestGenerationTask | null>>('/test/generations/latest', { params: { intakeId, taskType } })
  return response.data.data
}

export async function fetchTestGeneration(id: number): Promise<TestGenerationTask> {
  const response = await http.get<ApiResponse<TestGenerationTask>>(`/test/generations/${id}`)
  return response.data.data
}

/** 确认采用：只有选中的条目落库，没选中的只留在任务里。 */
export async function confirmTestGeneration(
  id: number,
  payload: { indexes: number[]; systemName?: string | null; moduleId?: number | null },
): Promise<TestGenerationConfirmResult> {
  const response = await http.post<ApiResponse<TestGenerationConfirmResult>>(`/test/generations/${id}/confirm`, payload)
  return response.data.data
}

/**
 * 从 TestHub 一次性导入 AI 用例。账号密码只在这一次请求里用，后端不落库、不写日志。
 * `previewOnly` 为真时只读回来给页面看，不写用例库。
 */
export async function importFromTestHub(payload: {
  baseUrl: string
  username: string
  password: string
  project?: string | null
  businessLineCode: string
  systemName?: string | null
  moduleId?: number | null
  intakeId?: number | null
  previewOnly: boolean
}): Promise<TestHubImportResult> {
  const response = await http.post<ApiResponse<TestHubImportResult>>('/test/imports/testhub', payload)
  return response.data.data
}
