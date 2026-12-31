import http from './http'
import type { ApiResponse } from '@/types/http'
import type {
  TestDeployment, TestDeploymentBinding, TestDeploymentCatalog, TestDeploymentRequest,
  TestReleaseBoard, TestTaskReceipt, TestTaskResolution,
} from '@/types/test-deployment'

const path = (id: number) => `/intake/${id}/test-deployments`

export async function fetchTestBindings(id: number) {
  return (await http.get<ApiResponse<TestDeploymentBinding[]>>(`${path(id)}/bindings`)).data.data
}

export async function fetchTestCatalog(id: number) {
  return (await http.get<ApiResponse<TestDeploymentCatalog>>(`${path(id)}/catalog`)).data.data
}

export async function fetchTestDeployments(id: number, page = 1) {
  return (await http.get<ApiResponse<TestDeployment[]>>(path(id), { params: { page } })).data.data
}

export async function submitTestDeployment(id: number, request: TestDeploymentRequest) {
  return (await http.post<ApiResponse<TestDeployment>>(path(id), request, { timeout: 180000 })).data.data
}

export async function submitTestBatch(id: number, deployments: TestDeploymentRequest[]) {
  return (await http.post<ApiResponse<TestDeployment[]>>(`${path(id)}/batch`, { deployments }, { timeout: 180000 })).data.data
}

export async function fetchReleaseBoard(id: number) {
  return (await http.get<ApiResponse<TestReleaseBoard>>(`${path(id)}/board`)).data.data
}

export async function confirmDeploymentHealth(id: number, deploymentId: string, note: string) {
  return (await http.post<ApiResponse<TestReleaseBoard>>(`${path(id)}/${encodeURIComponent(deploymentId)}/health`, { note })).data.data
}

export async function fetchTestTaskReceipt(id: number) {
  return (await http.get<ApiResponse<TestTaskReceipt | null>>(`${path(id)}/zentao-receipt`)).data.data
}

export async function reconcileTestTask(id: number, evidence: TestTaskResolution) {
  return (await http.post<ApiResponse<TestTaskReceipt>>(`${path(id)}/zentao-receipt`, evidence)).data.data
}
