/**
 * AI 生成与 TestHub 导入的纯逻辑（REQ-e28a2785）：文案、轮询、勾选、表单校验。不依赖任何运行时库。
 */
import type { GeneratedCase, GeneratedTestPoint, TestGenerationTask, TestHubImportResult } from '@/types/testGeneration'
import type { TestPointResponse } from '@/types/test'

export const GENERATION_TYPE_LABELS: Record<string, string> = {
  TEST_POINT: '测试点',
  TEST_CASE: '用例',
}

export const GENERATION_STATUS_LABELS: Record<string, string> = {
  PENDING: '排队中',
  RUNNING: '生成中',
  SUCCESS: '已生成',
  FAILED: '失败',
}

/** 轮询间隔（毫秒）。到终态返回 null，表示不用再查。 */
export function generationPollDelay(status: string | null | undefined): number | null {
  return status === 'PENDING' || status === 'RUNNING' ? 3000 : null
}

export function isGenerationTerminal(status: string | null | undefined): boolean {
  return status === 'SUCCESS' || status === 'FAILED'
}

/** 确认过一次就不能再确认。 */
export function isGenerationConfirmed(task: Pick<TestGenerationTask, 'confirmedCount'>): boolean {
  return task.confirmedCount !== null && task.confirmedCount !== undefined
}

/** 任务结果里的条目：出测试点给测试点，出用例给用例。没生成成功就是空。 */
export function generationItems(task: Pick<TestGenerationTask, 'taskType' | 'status' | 'result'>): Array<GeneratedTestPoint | GeneratedCase> {
  if (task.status !== 'SUCCESS' || !task.result) return []
  return task.taskType === 'TEST_CASE' ? task.result.cases ?? [] : task.result.testPoints ?? []
}

/** 标题不为空的条目才值得采用。 */
export function adoptable(item: GeneratedTestPoint | GeneratedCase): boolean {
  return typeof item.title === 'string' && item.title.trim().length > 0
}

/** 默认全选能采用的条目。 */
export function defaultSelected(task: Pick<TestGenerationTask, 'taskType' | 'status' | 'result'>): number[] {
  return generationItems(task)
    .map((item, index) => (adoptable(item) ? index : -1))
    .filter((index) => index >= 0)
}

/** 勾选或取消一条，结果保持升序去重。 */
export function toggleIndex(selected: number[], index: number): number[] {
  const next = selected.includes(index) ? selected.filter((item) => item !== index) : [...selected, index]
  return [...new Set(next)].sort((a, b) => a - b)
}

/** 生成成功、还没确认过、至少有一条结果时才能确认采用。 */
export function taskCanConfirm(task: TestGenerationTask): boolean {
  return isGenerationTerminal(task.status) && task.status === 'SUCCESS' && !isGenerationConfirmed(task) && generationItems(task).length > 0
}

/** 任务状态给测试同学看的一句话。 */
export function generationStatusText(task: TestGenerationTask): string {
  if (task.status === 'FAILED') return `生成失败：${task.errorMessage || '原因没有带回来'}`
  if (task.status === 'SUCCESS') {
    const count = generationItems(task).length
    return isGenerationConfirmed(task) ? `已确认采用 ${task.confirmedCount} 条（共生成 ${count} 条）` : `生成了 ${count} 条，勾选后确认采用`
  }
  return GENERATION_STATUS_LABELS[task.status] ?? task.status
}

/** 出用例时能选的测试点：已确认、还没挂用例。 */
export function pointsForCases(points: TestPointResponse[]): TestPointResponse[] {
  return points.filter((point) => point.status === 'CONFIRMED' && !point.caseId)
}

export interface TestHubForm {
  baseUrl: string
  username: string
  password: string
  project: string
  previewOnly: boolean
}

/** TestHub 导入表单的必填校验，返回给用户看的错误；没有错误返回 null。 */
export function testHubFormError(form: TestHubForm, businessLineCode: string | null | undefined): string | null {
  const url = form.baseUrl.trim()
  if (!url) return '请填写 TestHub 地址'
  if (!/^https?:\/\//i.test(url)) return 'TestHub 地址要以 http:// 或 https:// 开头'
  try {
    new URL(url)
  } catch {
    return 'TestHub 地址格式不对'
  }
  if (!form.username.trim()) return '请填写 TestHub 账号'
  if (!form.password) return '请填写 TestHub 密码'
  if (!businessLineCode) return '这个需求没有业务线，不能导入'
  return null
}

/** 地址末尾的斜杠去掉，拼接口路径用。 */
export function testHubBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '')
}

/** 导入结果的一句话。 */
export function testHubResultText(result: TestHubImportResult): string {
  if (result.preview) return `TestHub 里读到 ${result.total} 条，确认后才会导入`
  const failed = result.failed ? `，失败 ${result.failed} 条` : ''
  return `导入 ${result.imported} 条，跳过 ${result.skipped} 条（以前导入过）${failed}`
}
