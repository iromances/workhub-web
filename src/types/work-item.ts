import type { IntakeProcessInfo } from './intakeProcessInfo'
import type { WecomAttachmentNotice } from './wecom-approval'

export interface ProjectSummary {
  id: number
  businessLineCode: string
  businessLineName: string
  businessLine: string
  code: string
  name: string
  type: string
  group: string
  ownerUserName: string
  status: string
}

export interface ProjectDetail extends ProjectSummary {
  description: string | null
  createdAt: string
  updatedAt: string
}

export interface ProjectGroup {
  id: number
  businessLineCode: string
  businessLineName: string
  groupName: string
  gitlabGroupName: string | null
  supportedEnvironments: string[]
  accessConfigs: ProjectGroupAccessConfig[]
  description: string | null
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export type ProjectGroupEndpointType = 'OPERATIONS' | 'CLIENT' | 'GATEWAY' | 'OTHER'

export interface ProjectGroupAccessConfig {
  id: number | null
  environmentCode: string
  endpointType: ProjectGroupEndpointType
  endpointName: string
  endpointUrl: string
  pathPrefix: string | null
  loginUsername: string | null
  loginPasswordConfigured: boolean
  sortOrder: number
  enabled: boolean
  createdAt: string | null
  updatedAt: string | null
}

export interface ProjectInvolvedSystem {
  id: number
  systemScope: 'PROJECT_GROUP' | 'BUSINESS_LINE' | 'MIDDLE_PLATFORM'
  businessLineCode: string
  businessLine: string
  projectGroup: string
  systemName: string
  description: string | null
  enabled: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface UserOption {
  userName: string
  displayName: string | null
  projectGroup: string | null
}

export interface DeveloperResource {
  id: number
  userName: string
  displayName: string
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface DeveloperResourceSaveRequest {
  userName: string
  displayName: string
  enabled: boolean
  remark?: string
}

export interface WorkItemSummary {
  id: number
  no: string
  title: string
  type: string
  projectName: string
  ownerUserName: string
  status: string
  priority: string
}

export interface IntakeRelatedWorkItem {
  id: number
  no: string
  title: string
  type: string
  projectName: string
  ownerUserName: string
  status: string
  priority: string
  draftIndex: number | null
  relationType: string
}

/**
 * 需求的阶段处理人与当前登录人可做的动作（REQ-d4ba7da5）。
 * `allowedActions` 取值是 `nextAction` 的动作码、`ROLLBACK_STAGE`、`PAUSE`、`RESUME`、`CLOSE_REQUIREMENT`；
 * `handlerRole` 取值 `APPLICANT`、`DEV_OWNER`、`TEST_OWNER`、`ANY`。不带当前登录人的接口（搜索、看板）里整个字段为空。
 */
/** 某个阶段动作由谁处理；角色为 ANY 时不限人，账号为空。 */
export interface IntakeStageActionHandler {
  role: string
  roleName: string | null
  userNames: string[] | null
  displayNames: string[] | null
}

export interface IntakeStageActions {
  allowedActions: string[]
  nextAction: string | null
  handlerRole: string | null
  handlerRoleName: string | null
  handlerUserNames: string[] | null
  handlerDisplayNames: string[] | null
  /** 当前登录人有阶段代操作权限。 */
  override: boolean
  /**
   * 当前阶段适用的每个动作由谁处理（动作码 → 处理人）。回退、暂停、关闭的处理人可能与下一步不同，
   * 给置灰按钮写提示时按动作取；旧后端不带这个字段时退回只看下一步的处理人。
   */
  actionHandlers?: Record<string, IntakeStageActionHandler> | null
}

export type IntakeAnalysisPhase = 'CLARIFICATION' | 'DEVELOPMENT'

export interface IntakeSummary {
  id: number
  sourceType: string
  sourceChannel: string
  senderName: string
  developmentOwnerUserName: string | null
  receivedAt: string
  demandStatus: string
  proposerName: string | null
  approvalCode: string | null
  submittedTime: string | null
  requirementType: string | null
  priority: string | null
  developmentBranchName: string | null
  zentaoUrl: string | null
  department: string | null
  requirementName: string | null
  requirementSummary: string | null
  businessLine: string | null
  businessLineCode: string | null
  remark: string | null
  totalEstimatedEffort: string | null
  developmentEstimatedEffort: string | null
  testingEstimatedEffort: string | null
  plannedDueDate: string | null
  plannedDevelopmentStartDate: string | null
  plannedTestingStartDate: string | null
  plannedReleaseDate: string | null
  developmentStartedDate: string | null
  actualEffort: string | null
  testingStartedDate: string | null
  actualCompletedTime: string | null
  scheduledAcceptanceDate: string | null
  actualTestingEffort: string | null
  actualTestingCompletedDate: string | null
  acceptanceTime: string | null
  releasedTime: string | null
  projectHint: string | null
  involvedSystems: string[]
  enrichmentStatus: string | null
  status: string
  convertedWorkItemId: number | null
  activeTodoCount: number
  /** 提出人账号；老需求为空。 */
  applicantUserName?: string | null
  /** 测试负责人账号；提测确认或收录时写入，没有为空。 */
  testOwnerUserName?: string | null
  /** 当前登录人可做的阶段动作与当前处理人；旧后端或不带当前登录人的接口里为空，页面退回按权限与阶段判断。 */
  analysisPhase?: IntakeAnalysisPhase | null
  aiDevelopmentAnalysisEnabled?: boolean
  stageActions?: IntakeStageActions | null
}

export type DemandTypeFilter = 'ALL' | 'DEVELOPMENT' | 'OPERATIONS'

export interface DashboardDemandTypeOption {
  value: DemandTypeFilter
  label: string
}

export interface IntakeDashboardStageCard {
  key: string
  label: string
  statuses: string[]
  note: string
  className: string
  tagClass: string
  value: number
}

export interface IntakeDashboardBusinessLineStats {
  businessLineCode: string | null
  businessLine: string
  notStartedCount: number
  developingCount: number
  testingCount: number
  pendingReleaseCount: number
  pausedCount: number
  totalCount: number
  demandCount: number
  demandRatio: number
}

export interface IntakeDashboardDemand {
  id: number
  title: string
  businessLine: string
  businessLineCode: string | null
  demandStatus: string
  requirementType: string
  approvalCode: string
  proposerName: string
  receivedAt: string
  note: string
  groupLabel: string
  groupTagClass: string
}

export interface ProjectProgressReportSummary {
  key: string
  label: string
  value: number
  statuses: string[]
}

export interface ProjectProgressReportDemandBase {
  id: number
  title: string
  businessLine: string
  demandStatus: string
  approvalCode: string
  proposerName: string
  receivedAt: string
  /** 业务线编码；旧后端不带，报告里仍是名称。 */
  businessLineCode?: string | null
}

export interface ProjectProgressReportDateItem {
  label: string
  value: string
}

export interface ProjectProgressReportDemand extends ProjectProgressReportDemandBase {
  dateItems?: ProjectProgressReportDateItem[] | null
}

export interface ProjectProgressReportReleasedDemand extends ProjectProgressReportDemandBase {
  requirementType?: string | null
  releasedTime: string
}

export interface ProjectProgressReport {
  title: string
  generatedAt: string
  statusNote: string
  summary: ProjectProgressReportSummary[]
  weeklyReleasedDemands: ProjectProgressReportReleasedDemand[]
  pendingReleaseDemands: ProjectProgressReportDemand[]
}

export interface IntakeDashboard {
  demandType: DemandTypeFilter
  demandTypeLabel: string
  businessLineRecordsCount: number
  demandCards: IntakeDashboardStageCard[]
  businessLineStats: IntakeDashboardBusinessLineStats[]
  highlightedDemands: IntakeDashboardDemand[]
  progressReport: ProjectProgressReport
}

export type IntakeBoardGroupBy = 'demandOwner' | 'taskOwner'

export interface IntakeBoardRequirement {
  id: number
  requirementName: string | null
  approvalCode: string | null
  demandStatus: string
  requirementType: string | null
  priority: string | null
  businessLine: string | null
  businessLineCode: string | null
  taskCount: number
  totalEstimatedEffort: string | null
  actualEffort: string | null
  startDate: string | null
  dueDate: string | null
  ownedTaskCount: number
  ownedEstimatedEffort: string | null
}

export interface IntakeBoardPerson {
  userName: string | null
  displayName: string
  requirementCount: number
  totalEstimatedEffort: string | null
  requirements: IntakeBoardRequirement[]
}

export interface IntakeBoard {
  groupBy: IntakeBoardGroupBy
  includeClosed: boolean
  people: IntakeBoardPerson[]
}

export interface IntakeRequirementFolder {
  intakeId: number
  basePath: string
  folderName: string
  folderPath: string
  opened: boolean
}

export interface IntakeAttachment {
  id: number
  category: string
  fileName: string
  contentType: string | null
  downloadUrl: string
  previewable: boolean
  createdAt: string
}

export interface IntakeStructuredField {
  label: string
  value: string
}

export interface IntakeSqlDraft {
  dialect: string | null
  sql: string | null
  explanation: string | null
  parameters: string[]
  assumptions: string[]
  questions: string[]
  riskWarnings: string[]
  generatedAt: string | null
  generator: string | null
}

export interface DevelopmentWorkItemDraft {
  title: string
  description: string | null
  requirementChangePoint: string | null
  taskType: string | null
  targetResources: string[]
  changePoints: string[]
  systemTags: string[]
  evidenceRefs: string[]
  confidence: string | null
  moduleName: string | null
  relatedFiles: string[]
  estimatedEffort: string | null
  ownerUserName: string | null
  priority: string | null
  plannedStartDate: string | null
  plannedEndDate: string | null
  dependency: string | null
  risk: string | null
}

export interface DevelopmentAnalysisDraft {
  status: string | null
  businessLine: string | null
  projectGroup: string | null
  projectId: number | null
  projectName: string | null
  repositoryUrl: string | null
  requirementRawPath: string | null
  requirementWikiPath: string | null
  requirementWikiUrl: string | null
  summary: string | null
  requirementChangePoints: string[]
  impactedModules: string[]
  risks: string[]
  questions: string[]
  developerPool: string[]
  workItems: DevelopmentWorkItemDraft[]
  totalEstimatedEffort: string | null
  developmentEstimatedEffort: string | null
  testingEstimatedEffort: string | null
  plannedDueDate: string | null
  plannedDevelopmentStartDate: string | null
  plannedTestingStartDate: string | null
  plannedTestingEndDate: string | null
  plannedReleaseDate: string | null
  zentaoSyncStatus: string | null
  zentaoSyncMessage: string | null
  generatedAt: string | null
  generator: string | null
  sddDocuments: IntakeSddDocuments | null
}

export interface IntakeSddDocuments {
  sddProposal: string | null
  sddDesign: string | null
  sddTasks: string | null
}

export interface IntakeAiDevelopment {
  intakeId: number
  developmentBranch: string | null
  agentId: string | null
  /** 需求 AI 开发在数字员工上的会话（来源 INTAKE_DEV）；重试在同一会话追加一轮。 */
  agentConversationId: string | null
  executionStatus: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | string
  executionMessage: string | null
  updatedAt: string | null
}

export interface SubmitTestFinding {
  title: string
  severity: 'HIGH' | 'MEDIUM' | 'LOW' | string
  description: string | null
  evidence: string | null
}

export interface IntakeSubmitTestReview {
  intakeId: number
  reviewStatus: 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' | 'SKIPPED' | string
  reviewMessage: string | null
  conclusion: string | null
  summary: string | null
  findings: SubmitTestFinding[]
  humanConfirmedBy: string | null
  humanConfirmedAt: string | null
  zentaoTestTaskNo: string | null
  zentaoTestTaskUrl: string | null
  jenkinsEnvironmentCode: string | null
  jenkinsBuildNumber: number | null
  jenkinsBuildUrl: string | null
  jenkinsBuildStatus: string | null
  updatedAt: string | null
}

export interface DevelopmentAnalysisResponse {
  id: number
  intakeId: number
  status: string
  message: string | null
  errorStack?: string | null
  retryable: boolean
  startedAt: string | null
  finishedAt: string | null
  draft: DevelopmentAnalysisDraft | null
  createdAt: string
  updatedAt: string
}

export interface IntakeClarificationItem {
  index: number
  itemType: 'QUESTION' | 'RISK'
  title: string
  description: string | null
  evidence: string | null
  status: 'PENDING' | 'RESPONDED' | 'ACKNOWLEDGED'
  responseText: string | null
  respondedBy: string | null
  respondedAt: string | null
}

export interface IntakeClarificationAnalysisResponse {
  id: number
  intakeId: number
  status: string
  message: string | null
  retryable: boolean
  startedAt: string | null
  finishedAt: string | null
  items: IntakeClarificationItem[]
  createdAt: string
  updatedAt: string
}

export interface IntakeStructuredData {
  category: string | null
  approvalTitle: string | null
  proposerName: string | null
  developmentOwnerUserName: string | null
  approvalCode: string | null
  submittedTime: string | null
  requirementType: string | null
  developmentBranchName: string | null
  zentaoUrl: string | null
  requirementName: string | null
  requirementSummary: string | null
  department: string | null
  businessLine: string | null
  businessLineCode: string | null
  remark: string | null
  plannedDueDate: string | null
  plannedDevelopmentStartDate: string | null
  plannedTestingStartDate: string | null
  plannedReleaseDate: string | null
  developmentStartedDate: string | null
  actualEffort: string | null
  testingStartedDate: string | null
  actualCompletedTime: string | null
  scheduledAcceptanceDate: string | null
  actualTestingEffort: string | null
  actualTestingCompletedDate: string | null
  acceptanceTime: string | null
  releasedTime: string | null
  closedTime: string | null
  closeReason: string | null
  projectHint: string | null
  fields: IntakeStructuredField[]
  attachmentSummaries?: unknown[]
  sqlDraft: IntakeSqlDraft | null
}

export interface IntakeTaskBreakdownItem {
  taskName: string
  estimatedEffort: string | null
  ownerUserName: string | null
  status: string | null
  notes: string | null
}

export interface IntakeAIDraft {
  titleSuggestion: string | null
  descriptionSuggestion: string | null
  typeSuggestion: string | null
  prioritySuggestion: string | null
  suggestedProjectCode: string | null
  acceptanceCriteriaSuggestion: string | null
  taskBreakdownSuggestions: IntakeTaskBreakdownItem[]
  provider: string | null
  model: string | null
  rawResponse: string | null
}

export interface IntakeDetail {
  processInfo?: IntakeProcessInfo | null
  id: number
  sourceType: string
  sourceChannel: string
  externalMessageId: string | null
  senderName: string
  developmentOwnerUserName: string | null
  developmentStandard: string | null
  receivedAt: string
  aiAgentId?: string | null
  demandStatus: string
  pausePreviousDemandStatus: string | null
  pauseReason: string | null
  pauseDate: string | null
  rawContent: string
  structuredData: IntakeStructuredData | null
  involvedSystems: string[]
  relatedWorkItems: IntakeRelatedWorkItem[]
  histories: IntakeHistory[]
  status: string
  enrichmentStatus: string | null
  enrichmentErrorSummary: string | null
  enrichmentUpdatedAt: string | null
  aiDraft: IntakeAIDraft | null
  attachments: IntakeAttachment[]
  attachmentNotices?: WecomAttachmentNotice[]
  todos: IntakeTodo[]
  convertedWorkItemId: number | null
  createdAt: string
  updatedAt: string
  /** 提出人账号；老需求为空。 */
  applicantUserName?: string | null
  /** 测试负责人账号；提测确认或收录时写入，没有为空。 */
  testOwnerUserName?: string | null
  /** 当前登录人可做的阶段动作与当前处理人；旧后端里为空，页面退回按权限与阶段判断。 */
  analysisPhase?: IntakeAnalysisPhase | null
  aiDevelopmentAnalysisEnabled?: boolean
  stageActions?: IntakeStageActions | null
}

export interface IntakeTodo {
  id: number
  intakeId: number
  title: string
  content: string | null
  status: string
  assigneeUserName: string | null
  plannedAt: string | null
  completedAt: string | null
  processResult: string | null
  createdAt: string
  updatedAt: string
  screenshots: IntakeAttachment[]
}

export interface IntakeTodoCreateRequest {
  title: string
  content?: string | null
  assigneeUserName?: string | null
  plannedAt?: string | null
}

export interface IntakeTodoUpdateRequest {
  title: string
  content?: string | null
  assigneeUserName?: string | null
  plannedAt?: string | null
}

export interface IntakeTodoStatusRequest {
  status: string
  processResult?: string | null
  completedAt?: string | null
}

export interface IntakeCreateRequest {
  senderName: string
  developmentOwnerUserName: string
  sourceChannel?: string
  receivedAt?: string
  rawContent: string
}

export interface IntakeBusinessLineUpdateRequest {
  businessLine?: string
  businessLineCode?: string
}

export interface IntakeStageActionRequest {
  action: string
  plannedDueDate?: string
  plannedDevelopmentStartDate?: string
  plannedTestingStartDate?: string
  plannedReleaseDate?: string
  actualEffort?: string
  actualCompletedTime?: string
  scheduledAcceptanceDate?: string
  actualTestingEffort?: string
  actualTestingCompletedDate?: string
  acceptanceTime?: string
  occurredAt?: string
  aiClarificationEnabled?: boolean
  aiDevelopmentAnalysisEnabled?: boolean
  aiDevelopmentEnabled?: boolean
  closeReason?: string
  /** REQ-e28a2785：「测试通过」被测试门禁拦下时填的放行理由（至少 5 个字） */
  testWaiverReason?: string
}

export interface IntakeHistory {
  id: number
  actionType: string
  actionSummary: string
  detailText: string | null
  operatorUserName: string
  createdAt: string
}


export interface WorkItemFollowUp {
  id: number
  content: string
  operatorUserName: string
  createdAt: string
}

export interface WorkItemDetail {
  id: number
  no: string
  projectId: number
  projectName: string
  sprintId: number | null
  sprintName: string | null
  releaseId: number | null
  releaseName: string | null
  type: string
  title: string
  description: string | null
  sourceType: string
  sourceChannel: string
  priority: string
  urgency: string | null
  status: string
  creatorUserName: string
  ownerUserName: string
  followerUserName: string
  proposerName: string | null
  acceptanceCriteria: string | null
  plannedStartAt: string | null
  plannedEndAt: string | null
  finishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WorkItemUpdateRequest {
  title: string
  description?: string
  priority: string
  urgency?: string
  proposerName?: string
  acceptanceCriteria?: string
  plannedStartAt?: string | null
  plannedEndAt?: string | null
}

export interface WorkItemCreateRequest extends WorkItemUpdateRequest {
  projectId: number
  sprintId?: number | null
  releaseId?: number | null
  type: string
  sourceType: string
  sourceChannel: string
  ownerUserName: string
  followerUserName: string
}

export interface WorkItemAssignRequest {
  ownerUserName: string
  followerUserName: string
  reason?: string
}

export interface WorkItemFollowUpRequest {
  content: string
}

export interface WorkItemTransitionRequest {
  toStatus: string
  reason?: string
}

export interface WorkItemTransition {
  id: number
  fromStatus: string
  toStatus: string
  reason: string | null
  operatorUserName: string
  createdAt: string
}

export interface SysConfigItem {
  id: number
  configGroup: string
  configKey: string
  configName: string
  valueType: string
  value: string | null
  enabled: boolean
  remark: string | null
  createdAt: string
  updatedAt: string
}

export interface SysConfigSaveRequest {
  configGroup: string
  configKey: string
  configName: string
  valueType: string
  value?: string
  enabled?: boolean
  remark?: string
}
