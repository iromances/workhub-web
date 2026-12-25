/** 测试轮次（REQ-e28a2785）：一个需求的一轮测试——选一批用例、执行、记结果、出报告。 */
import type { IntakeAttachment } from '@/types/work-item'
import type { TestCaseStep } from '@/types/test'

export type TestRoundType = 'SMOKE' | 'FUNCTION' | 'REGRESSION'
export type TestRoundStatus = 'OPEN' | 'CLOSED'
export type TestExecuteStatus = 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'
/** PENDING 是还没出结果；ERROR 是执行出错，不算失败、不生成缺陷。 */
export type TestRoundResult = 'PENDING' | 'PASS' | 'FAIL' | 'BLOCKED' | 'SKIPPED' | 'ERROR'

export interface TestRoundCounts {
  total: number
  pass: number
  fail: number
  blocked: number
  skipped: number
  error: number
  pending: number
  /** 这一轮提出来、还没关闭的缺陷 */
  openTickets: number
}

export interface TestRoundSummary {
  id: number
  roundNo: string
  intakeId: number
  businessLineCode: string | null
  /** 这个需求的第几轮 */
  seqNo: number
  title: string
  roundType: TestRoundType | string
  environmentCode: string | null
  status: TestRoundStatus | string
  /** 自动执行开关，默认关 */
  autoExecuteEnabled: boolean
  executeStatus: TestExecuteStatus | null
  executeAgentId: string | null
  executeRunId: string | null
  executeSummary: string | null
  /** 「测试通过」被拦时填的理由 */
  waiverReason: string | null
  closedBy: string | null
  closedAt: string | null
  createdBy: string
  createdAt: string | null
  version: number
  counts: TestRoundCounts
}

export interface TestRoundCase {
  id: number
  roundId: number
  caseId: number
  caseNo: string
  caseTitle: string
  priority: string
  caseType: string
  preconditions: string | null
  steps: TestCaseStep[]
  expectedResult: string | null
  /** 归属的显示文本，例如「saps / 对账单管理 / 对账单」 */
  ownership: string | null
  assigneeUserName: string | null
  result: TestRoundResult | string
  resultSource: 'HUMAN' | 'AGENT' | null
  /** 员工回写时给的理由；人工改了结果也留着 */
  aiReason: string | null
  agentRunId: string | null
  ticketId: number | null
  ticketNo: string | null
  remark: string | null
  testedBy: string | null
  testedAt: string | null
  evidence: IntakeAttachment[]
  version: number
}

export interface TestRoundReportTickets {
  total: number
  open: number
  /** 按严重程度（P0–P3）的总数 */
  bySeverity: Record<string, number>
}

export interface TestRoundReport {
  roundNo: string
  title: string
  roundType: string
  environmentCode: string | null
  startedAt: string | null
  closedAt: string | null
  total: number
  pass: number
  fail: number
  blocked: number
  skipped: number
  error: number
  /** 没出结果就关闭的，按未执行计 */
  notRun: number
  /** 通过 ÷（通过 + 失败）；分母为 0 时是空 */
  passRate: number | null
  tickets: TestRoundReportTickets
  failures: { caseNo: string; title: string; remark: string | null }[]
  errors: { caseNo: string; title: string; reason: string | null }[]
  summary: string
}

export interface TestRoundDetail extends TestRoundSummary {
  cases: TestRoundCase[]
  report: TestRoundReport | null
  /** 这次执行临时加选的技能 */
  skillIds: number[]
}

/** 「测试通过」门禁的预检结果。 */
export interface TestGateResult {
  allowed: boolean
  roundCount: number
  latestRoundOpen: boolean
  /** 拦住去路的工单号 */
  blockingTickets: string[]
  reasons: string[]
  /** 被拦的原因能不能靠填理由放行 */
  waiverAllowed: boolean
  waived: boolean
  waiverReason: string | null
}

export interface TestExecuteAgent {
  id: string
  name: string
}

export interface TestExecutionProgress {
  executeStatus: TestExecuteStatus | null
  totalCount: number
  reportedCount: number
  pendingCount: number
  agentId: string | null
  summary: string | null
  /** 这一轮的开关 */
  roundEnabled: boolean
  /** 全局开关（配置项 test.autoExecute.enabled） */
  globallyEnabled: boolean
  /** 可以交给她执行的数字员工：启用的、岗位是测试的、授权了这个业务线和环境的、并且是我的或有权限管理的 */
  agents: TestExecuteAgent[]
  /** 一个可用员工都没有时，说明原因 */
  hint?: string | null
}
