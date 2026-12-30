/** AI 生成任务与 TestHub 桥接导入（REQ-e28a2785，Design 3.5 ②③⑤）。 */
import type { TestCasePriority, TestCaseType } from './test'

/** 出测试点 / 出用例。 */
export type TestGenerationType = 'TEST_POINT' | 'TEST_CASE'
export type TestGenerationStatus = 'PENDING' | 'RUNNING' | 'SUCCESS' | 'FAILED'

/** 模型给的测试点，还没落库。 */
export interface GeneratedTestPoint {
  title: string
  description: string | null
  moduleName: string | null
  requirementSource: string | null
  sceneType: string | null
  riskLevel: string | null
}

/** 模型给的用例，还没落库。`testPointRef` 是它对应的测试点（标题或序号）。 */
export interface GeneratedCase {
  testPointRef: string | null
  title: string
  moduleName: string | null
  priority: TestCasePriority | string | null
  caseType: TestCaseType | string | null
  preconditions: string | null
  steps: { action: string; expected: string | null }[]
  expectedResult: string | null
  dataRequirements: string | null
}

export interface TestGenerationResult {
  /** 建议向需求方澄清的问题 */
  clarifyQuestions: string[]
  /** 需求里没写但测试必须覆盖的风险 */
  hiddenRisks: string[]
  coverageSummary: string | null
  /** 出测试点的任务才有 */
  testPoints: GeneratedTestPoint[]
  /** 出用例的任务才有 */
  cases: GeneratedCase[]
}

export interface TestGenerationTask {
  id: number
  intakeId: number
  taskType: TestGenerationType | string
  status: TestGenerationStatus | string
  /** 这次实际用到的技能 */
  skillIds: number[]
  /** 没有解析到任何可用技能时的说明；用到了就是空 */
  skillNote: string | null
  result: TestGenerationResult | null
  errorMessage: string | null
  confirmedCount: number | null
  confirmedBy: string | null
  confirmedAt: string | null
  createdBy: string
  createdAt: string | null
}

export interface TestGenerationConfirmResult {
  /** 实际落库的条数 */
  createdCount: number
  /** 确认了几条 */
  confirmedCount: number
}

export interface TestHubImportCase {
  origin: string
  title: string
  preconditions: string | null
  steps: { no: number; action: string; expected: string | null }[]
  expectedResult: string | null
  dataRequirements: string | null
  priority: string | null
  caseType: string | null
}

export interface TestHubImportResult {
  /** 这次是不是只预览 */
  preview: boolean
  /** TestHub 里读到的条数 */
  total: number
  imported: number
  /** 以前导入过、按来源编号跳过的条数 */
  skipped: number
  failed: number
  failures: { title: string; reason: string }[]
  /** 预览时给页面看的前若干条 */
  sample: TestHubImportCase[]
}
