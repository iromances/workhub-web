export type IterationTicketSeverity = 'P0' | 'P1' | 'P2' | 'P3'

export type IterationTicketStatus =
  | 'PENDING_DEV'
  | 'DEVELOPING'
  | 'DEVELOPMENT_COMPLETED'
  | 'TESTING'
  | 'PENDING_ACCEPTANCE'
  | 'PENDING_RELEASE'
  | 'RELEASED'
  | 'CLOSED'

export type IterationTicketAction =
  | 'START_DEV'
  | 'MARK_DEV_COMPLETED'
  | 'SUBMIT_TEST'
  | 'TEST_PASS'
  | 'TEST_REJECT'
  | 'ACCEPT_PASS'
  | 'ACCEPT_REJECT'
  | 'RELEASE_DONE'
  | 'ROLLBACK_STAGE'
  | 'CLOSE'
  | 'REOPEN'

export type IterationTicketAttributionStatus = 'VERIFIED' | 'REPORTED' | 'NONE'

/** 巡检自动建单带出的「问题引入人」线索：线索来自巡检报告，带提交时平台经 GitLab 复核作者与提交时间。 */
export interface IterationTicketIntroducer {
  repository: string | null
  file: string | null
  line: number | null
  commit: string | null
  /** ISO 8601，如 2026-11-28T17:42:10.000+08:00 */
  committedAt: string | null
  authorName: string | null
  authorEmail: string | null
  relatedRequirement: string | null
  basis: string | null
  /** VERIFIED：提交经 GitLab 复核；REPORTED：仅有报告值，未能复核；NONE：没有责任人线索。 */
  attributionStatus: IterationTicketAttributionStatus
  /** 作者对上的 WorkHub 账号；对不上为 null（工单不指派，只显示疑似引入人）。 */
  matchedUserName: string | null
  matchedDisplayName: string | null
}

/** 工单的一轮复查（REQ-8537152e）：进入待上线、已上线时各自动起一轮；status 为 QUEUED、RUNNING、RESOLVED、UNRESOLVED、FAILED。 */
export interface TicketRecheck {
  id: number
  ticketId: number
  /** 触发点：工单当时进入的状态（PENDING_RELEASE、RELEASED）。 */
  triggerStatus: string
  runId: string | null
  agentId: string | null
  conversationId: string | null
  status: string
  /** 复查结论：报告里那条发现的标题与分析。 */
  summary: string | null
  failureReason: string | null
  startedAt: string
  /** 判为已解决时就是复查通过时间。 */
  finishedAt: string | null
  /** 判为未解决或没有完成时通知责任人的时间。 */
  notifiedAt: string | null
  createdAt: string
}

/** 一张工单的复查情况；backflowProposed 表示它的签名已经起草成应检项的提议（停用，等人确认）。 */
export interface TicketRecheckView {
  ticketId: number
  count: number
  /** 最近一次复查通过的时间。 */
  passedAt: string | null
  /** 第一次复查通过（恢复）的时间。 */
  recoveredAt: string | null
  backflowProposed: boolean
  items: TicketRecheck[]
}

/** 工单闭环信息（REQ-8537152e）：没有配置通报策略的工单没有到期时间，升级级别恒为 0。 */
export interface IterationTicketSla {
  assessmentId?: number | null
  firstSeenAt?: string | null
  firstSeenSource?: 'SIGNAL' | 'REPORT' | 'CREATED_AT' | null
  initialSeverity?: IterationTicketSeverity | null
  peakSeverity?: IterationTicketSeverity | null
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  /** 响应时限到期时间（UTC）：到期仍未确认即升级到备值班与业务负责人。 */
  respondDueAt: string | null
  /** 解决时限到期时间（UTC）：到期仍未解决即升级到平台负责人。 */
  resolveDueAt: string | null
  /** 0 未升级；1 响应超时；2 解决超时。 */
  escalationLevel: number
  lastEscalatedAt: string | null
  closedAt: string | null
}

export interface IterationTicketLog {
  id: number
  actionType: string
  fromStatus: string | null
  toStatus: string | null
  operatorUserName: string
  note: string | null
  createdAt: string
}

export interface IterationTicket {
  id: number
  ticketNo: string
  title: string
  severity: IterationTicketSeverity
  status: IterationTicketStatus
  statusLabel: string
  businessLineCode: string
  businessLineName: string
  environmentCode: string
  /** 所属系统：项目管理「涉及系统」清单里的系统名；同名系统可挂多条业务线。 */
  systemName: string | null
  /** AGENT_PATROL：数字员工巡检报告自动建单（v2.2）；AGENT_CHAT：会话中按需建单；MANUAL：页面手工新建。 */
  sourceType: 'AGENT_CHAT' | 'AGENT_PATROL' | 'MANUAL'
  sourceAgentId: string | null
  sourceAgentName: string | null
  sourceConversationId: string | null
  sourceRunId: string | null
  sourceReportId: string | null
  signature: string | null
  problemSummary: string | null
  /** 巡检详情从当前关联报告读取，旧接口或无法核实时可缺省。 */
  readonly impactSummary?: string | null
  evidenceSummary: string | null
  rootCause: string | null
  fixSuggestion: string | null
  devOwner: string | null
  testOwner: string | null
  acceptanceOwner: string | null
  releaseOwner: string | null
  autoDevEnabled: boolean
  repoName: string | null
  branchName: string | null
  commitSha: string | null
  mrUrl: string | null
  devSummary: string | null
  devAgentId: string | null
  devConversationId: string | null
  devAiStatus: string | null
  devCompletedAt: string | null
  testEnvCode: string | null
  autoTestReviewEnabled: boolean
  aiReviewStatus: string | null
  aiReviewSummary: string | null
  aiReviewFindingsJson: string | null
  autoZentaoEnabled: boolean
  zentaoTestTaskNo: string | null
  zentaoTestTaskUrl: string | null
  autoJenkinsEnabled: boolean
  jenkinsJobName: string | null
  jenkinsBuildUrl: string | null
  jenkinsBuildStatus: string | null
  testResult: string | null
  testSummary: string | null
  testedAt: string | null
  autoAcceptanceEnabled: boolean
  acceptanceAgentId: string | null
  acceptanceConversationId: string | null
  acceptanceResult: string | null
  acceptanceSummary: string | null
  acceptedAt: string | null
  autoReleaseCheckEnabled: boolean
  releaseVersion: string | null
  releaseSummary: string | null
  releasedAt: string | null
  releaseCheckAgentId: string | null
  releaseCheckConversationId: string | null
  closedReason: string | null
  createdBy: string
  version: number
  createdAt: string
  updatedAt: string
  /** 巡检自动建单：同一问题被发现的累计次数（非巡检来源恒为 1）与最近一次发现时间。 */
  occurrenceCount: number
  lastSeenAt: string | null
  /** 问题引入人线索与核实结果；没有线索或非巡检来源为 null。 */
  introducer: IterationTicketIntroducer | null
  allowedActions: IterationTicketAction[]
  logs: IterationTicketLog[]
  sla: IterationTicketSla
}

export interface IterationTicketPage {
  total: number
  page: number
  pageSize: number
  items: IterationTicket[]
  statusCounts: Record<string, number>
}

export interface IterationTicketSystemOption {
  systemName: string
  /** BUSINESS_LINE：业务线自有系统；MIDDLE_PLATFORM：各业务线共享的中台系统。 */
  systemScope: 'BUSINESS_LINE' | 'MIDDLE_PLATFORM'
  /** 中台系统为空串。 */
  businessLineCode: string
  businessLineName: string
}

export interface IterationTicketOptions {
  businessLines: { code: string; name: string; environments: string[]; p3Environments?: string[] }[]
  users: { userName: string; displayName: string }[]
  agents: { id: string; name: string; businessLineCodes: string[] }[]
  jenkinsBindings: {
    id: string
    name: string
    businessLineCode: string
    environmentCode: string
    systemName: string
    jobName: string
  }[]
  /** 启用的涉及系统（含中台系统），供「系统」筛选与建单/编辑按业务线联动选择。 */
  systems: IterationTicketSystemOption[]
}

export interface IterationTicketQuery {
  status?: string
  openOnly?: boolean
  nature?: string
  handlingStatus?: string
  overdue?: boolean
  asOf?: string
  /** 仅限 openOnly=true，默认排除已上线。 */
  includeReleased?: boolean
  businessLineCode?: string
  environmentCode?: string
  systemName?: string
  severity?: string
  sourceType?: string
  owner?: string
  keyword?: string
  /** 按研发负责人（账号名）精确筛选。 */
  devOwner?: string
  /** 只看未指派研发负责人的工单。 */
  devUnassigned?: boolean
  /** 按工单编号精确筛选（信号事件等入口跳转时带入）。 */
  ticketId?: number
  page?: number
  pageSize?: number
}

export interface IterationTicketCreatePayload {
  title: string
  severity: IterationTicketSeverity
  businessLineCode: string
  environmentCode?: string
  problemSummary?: string
  evidenceSummary?: string
  rootCause?: string
  fixSuggestion?: string
  devOwner?: string
  testOwner?: string
  acceptanceOwner?: string
  releaseOwner?: string
  repoName?: string
  branchName?: string
  systemName?: string
}

export interface IterationTicketUpdatePayload {
  expectedVersion: number
  title?: string
  severity?: IterationTicketSeverity
  environmentCode?: string
  problemSummary?: string
  evidenceSummary?: string
  rootCause?: string
  fixSuggestion?: string
  devOwner?: string
  testOwner?: string
  acceptanceOwner?: string
  releaseOwner?: string
  repoName?: string
  branchName?: string
  commitSha?: string
  mrUrl?: string
  devSummary?: string
  testEnvCode?: string
  testSummary?: string
  acceptanceSummary?: string
  releaseVersion?: string
  releaseSummary?: string
  systemName?: string
}

export interface IterationTicketTransitionPayload {
  resolveSignal?: boolean
  expectedVersion: number
  action: IterationTicketAction
  targetStatus?: string
  note?: string
  devOwner?: string
  testOwner?: string
  acceptanceOwner?: string
  releaseOwner?: string
  autoAiDev?: boolean
  devAgentId?: string
  repoName?: string
  branchName?: string
  commitSha?: string
  mrUrl?: string
  devSummary?: string
  testEnvCode?: string
  autoAiReview?: boolean
  forceConfirm?: boolean
  autoCreateZentao?: boolean
  zentaoUrl?: string
  autoTriggerJenkins?: boolean
  jenkinsBindingId?: string
  testSummary?: string
  autoAiAcceptance?: boolean
  acceptanceAgentId?: string
  acceptanceSummary?: string
  autoPostReleaseCheck?: boolean
  releaseCheckAgentId?: string
  releaseVersion?: string
  releaseSummary?: string
}

export interface IterationTicketAiTriggerPayload {
  expectedVersion: number
  stage: 'DEV' | 'ACCEPTANCE' | 'POST_RELEASE_CHECK'
  agentId?: string
  branchName?: string
  extraInstruction?: string
}
