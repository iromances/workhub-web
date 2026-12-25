/** 测试领域（REQ-e28a2785）：模块树、用例、测试点、评审、需求测试汇总。 */

export interface TestCaseStep {
  no: number
  action: string
  expected: string
}

export type TestCaseStatus = 'DRAFT' | 'IN_REVIEW' | 'REVIEWED' | 'DEPRECATED'
export type TestCasePriority = 'P0' | 'P1' | 'P2' | 'P3'
export type TestCaseType = 'FUNCTION' | 'API' | 'UI' | 'PERFORMANCE' | 'SECURITY'

export interface TestCaseForm {
  businessLineCode: string
  systemName: string
  moduleId: number | null
  title: string
  preconditions: string
  steps: TestCaseStep[]
  expectedResult: string
  dataRequirements: string
  priority: TestCasePriority | ''
  caseType: TestCaseType | ''
  ownerUserName: string
}

export interface LinkedIntake {
  intakeId: number
  linkType: 'NEW' | 'REUSE' | string
  title: string | null
}

export interface TestCaseResponse {
  id: number
  caseNo: string
  businessLineCode: string
  systemName: string
  moduleId: number
  modulePath: string | null
  title: string
  preconditions: string | null
  steps: TestCaseStep[]
  expectedResult: string | null
  dataRequirements: string | null
  priority: TestCasePriority
  caseType: TestCaseType
  status: TestCaseStatus
  source: 'MANUAL' | 'IMPORT' | 'AI' | string
  origin: string | null
  ownerUserName: string
  linkedIntakes: LinkedIntake[]
  version: number
  createdBy: string
  createdAt: string | null
  updatedBy: string | null
  updatedAt: string | null
}

export interface TestCaseFieldChange {
  field: string
  label: string
  before: unknown
  after: unknown
}

export interface TestCaseHistoryResponse {
  id: number
  caseId: number
  actionType: string
  changeSummary: string
  changes: TestCaseFieldChange[]
  operatorUserName: string
  createdAt: string
}

export interface TestCaseFilter {
  businessLineCode: string
  systemName?: string
  moduleIds?: number[]
  leafLevel?: boolean
  intakeId?: number
  status?: string
  priority?: string
  caseType?: string
  keyword?: string
  page?: number
  pageSize?: number
}

export interface TestCaseImportResult {
  successCount: number
  failureCount: number
  failures: { row: number; reason: string }[]
}

export interface TestModuleResponse {
  id: number
  businessLineCode: string
  systemName: string
  parentId: number
  moduleName: string
  path: string
  depth: number
  sortOrder: number
  status: 'ENABLED' | 'DISABLED' | string
  caseCount: number
  version: number
  createdAt: string | null
  updatedAt: string | null
  children: TestModuleResponse[]
}

export interface TestModuleImportResult {
  intakeId: number
  involvedSystems: string[]
  created: { systemName: string; moduleName: string; moduleId: number }[]
  existing: { systemName: string; moduleName: string; moduleId: number }[]
}

export type TestPointStatus = 'PENDING' | 'CONFIRMED' | 'IGNORED'

export interface TestPointResponse {
  id: number
  intakeId: number
  title: string
  description: string | null
  moduleName: string | null
  requirementSource: string | null
  sceneType: 'NORMAL' | 'ABNORMAL' | 'BOUNDARY' | string
  riskLevel: 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN' | string
  status: TestPointStatus | string
  caseId: number | null
  caseNo: string | null
  caseTitle: string | null
  source: string
  origin: string | null
  sortOrder: number
  createdBy: string
  createdAt: string | null
  updatedAt: string | null
}

export interface TestPointCoverage {
  intakeId: number
  pending: number
  confirmed: number
  ignored: number
  covered: number
  coverageRate: number | null
}

export interface TestCaseReuseModule {
  moduleId: number
  parentId: number
  /** 只含祖先的原始路径；下级的原始路径以「本模块原始路径 + 编号 + /」开头。 */
  ancestorPath: string
  moduleName: string
  /** 给人看的「上级 / 自己」。 */
  path: string
  total: number
  regression: number
}

export interface TestCaseReuseResponse {
  intakeId: number
  businessLineCode: string
  businessLineLevelCount: number
  systems: { systemName: string; systemLevelCount: number; modules: TestCaseReuseModule[] }[]
}

export type ReviewConclusion = 'PENDING' | 'PASS' | 'REJECT'

export interface TestReviewSummary {
  id: number
  reviewNo: string
  title: string
  status: 'OPEN' | 'CLOSED' | string
  reviewers: string[]
  caseCount: number
  concludedCount: number
  createdBy: string
  createdAt: string | null
  closedBy: string | null
  closedAt: string | null
}

export interface TestReviewCaseItem {
  caseId: number
  caseNo: string | null
  caseTitle: string | null
  caseStatus: string | null
  conclusions: { reviewerUserName: string; conclusion: ReviewConclusion | string; comment: string | null; reviewedAt: string | null }[]
}

export interface TestReviewDetail {
  review: TestReviewSummary
  cases: TestReviewCaseItem[]
  comments: { id: number; caseId: number; authorUserName: string; content: string; createdAt: string | null }[]
}

export interface TestOverviewResponse {
  intakeId: number
  requirementName: string | null
  requirementType: string | null
  businessLineCode: string | null
  demandStatus: string | null
  testOwnerUserName: string | null
  plannedTestingStartDate: string | null
  testingStartedDate: string | null
  actualTestingCompletedDate: string | null
  testingEstimatedEffort: string | null
  actualTestingEffort: string | null
  involvedSystems: string[]
  pointCoverage: TestPointCoverage
  newCaseCount: number
  reuseCaseCount: number
}

export interface TestOptionsResponse {
  businessLines: { code: string; name: string }[]
  users: { userName: string; displayName: string }[]
}
