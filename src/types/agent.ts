export interface AgentScope { businessLineCode: string; environmentCode: string }
/** 数字员工的配置：名称、描述、模型、推理强度、业务线、岗位。预警级别、预警方式、并行轮次已从数字员工上删除（REQ-33693caf）。 */
export interface AgentConfiguration {
  name: string
  description: string
  providerConfigId: number
  model: string | null
  reasoningLevel?: string | null
  /** 员工负责的业务线与环境；空数组表示不限。 */
  scopes: AgentScope[]
  /** 岗位字典 agentPosition 的编码；可选，未设置为 null（REQ-33693caf）。 */
  position?: string | null
}
/** 新建或主动调整模型时传空 ID，由后端按模型和强度匹配。已保存的员工始终有 ID。 */
export type AgentConfigurationInput = Omit<AgentConfiguration, 'providerConfigId'> & { providerConfigId: number | null }
export interface AgentConfigurationModel {
  name: string
  reasoningLevels: string[]
  defaultReasoningLevel: string | null
}
export interface AgentConfigurationModels {
  models: AgentConfigurationModel[]
  partial: boolean
  currentModel: string | null
  currentReasoningLevel: string | null
  currentAvailable: boolean
}
export type AgentEmployeeType = 'PRIVATE' | 'PLATFORM'

export interface AgentDefinition {
  id: string
  configuration: AgentConfiguration
  enabled: boolean
  ownerName: string
  /** PRIVATE 私有员工：归属人与管理员可用；PLATFORM 平台数字员工：全员可用（REQ-d3447596）。存量员工都是平台数字员工。 */
  employeeType?: AgentEmployeeType
  /** 有启用中的定时。有定时任务的平台数字员工在列表与对话页提示执行名额是全员共用的。 */
  scheduleEnabled?: boolean
  version: number
  createdAt: string
  updatedAt: string
}

/** 对话轮次：数字员工的一次执行，必属于一个会话和一条消息（REQ-c051a911）。 */
export interface AgentRun {
  id: string
  agentId: string
  status: string
  stepCount: number
  elapsedMillis: number
  cancelRequested: boolean
  resultText: string | null
  errorMessage: string | null
  retryAllowed: boolean
  version: number
  createdAt: string
  updatedAt: string
  conversationId: string | null
}
export interface AgentEvent {
  id: string; runId: string; eventKey: string; ordinal: number; kind: string
  payloadJson: string; actor: string; createdAt: string
}
/** 本轮目标与授权范围：入队时按员工配置固化，之后修改员工配置不影响已入队的轮次。 */
export interface AgentRunSpec {
  objective: string
  scopes: AgentScope[]
  reasoningLevel?: string | null
}
/** 轮次详情（过程明细）：运行、配置快照、范围快照、通道绑定与事件。 */
/** 本轮实际使用的密钥来源：PUBLIC 公共 AI 密钥、OWNER 个人 AI 密钥、HOST 服务器 ZCode 配置密钥、PROVIDER 接入配置密钥、NONE 未登记个人密钥（私有员工无法执行）。label 只带掩码。 */
export interface AgentRunAiKey {
  source: 'PUBLIC' | 'OWNER' | 'HOST' | 'PROVIDER' | 'NONE'
  label: string
}

export interface AgentRunDetail {
  run: AgentRun
  configuration: AgentConfiguration
  spec: AgentRunSpec
  providerBinding: { providerConfigId: number; channelType: string; apiProtocol: string | null; configurationVersion: number }
  events: AgentEvent[]
  /** 执行开始后才有；排队中的轮次与本需求之前的轮次为 null。 */
  aiKey: AgentRunAiKey | null
}
export interface AgentOptions {
  providers: { id: number; code: string; name: string; channelType: string; defaultModel: string | null; defaultReasoningLevel?: string | null; enabled: boolean }[]
  scopes: { businessLineCode: string; businessLineName: string; environments: string[] }[]
  /** 岗位字典 agentPosition 的在用项（REQ-33693caf）；旧版后端不返回，使用处按空数组处理。 */
  positions?: { code: string; name: string }[]
}

/** 对话页可选模型与推理强度（REQ-a94537c5，仅 CLI 接入返回列表）。 */
export interface AgentModelReasoningOption {
  value: string
  label: string
}
export interface AgentModelOption {
  model: string
  displayName: string
  isDefault: boolean
  defaultReasoningEffort: string | null
  supportedReasoningEfforts: AgentModelReasoningOption[]
}
export interface AgentModelOptions {
  selectable: boolean
  channelType: string | null
  cliType: string | null
  defaultModel: string | null
  defaultReasoningLevel: string | null
  models: AgentModelOption[]
}
export interface AgentConversationModelUpdate {
  id: string
  model: string | null
  reasoningLevel: string | null
  updatedAt: string
  version: number
}

/** 员工定时（挂在员工上）：周期、时区、错过策略、启停、下次执行时间与定时指令；version 为定时的乐观锁版本。 */
export interface AgentScheduleView {
  mode: 'MANUAL' | 'CRON'
  cronExpression: string | null
  zoneId: string
  misfirePolicy: 'SKIP' | 'RUN_ONCE'
  enabled: boolean
  instruction: string | null
  nextRunAt: string | null
  lastScheduledAt: string | null
  version: number
}
/** 页面只用于暂停与恢复；周期与指令在对话里让数字员工设置。 */
export interface AgentScheduleUpdateRequest { expectedVersion: number; enabled: boolean }

/** ===== 对话式交互与记忆管理（REQ-5e0a9e11，design §3）===== */

/**
 * 会话来源：人工对话、定时执行、需求 AI 开发、迭代工单开发/验收/复查、上级派发、下属汇报、平台任务；
 * 系统发起的会话首条消息由平台写入，之后同样可以追问。
 */
export type AgentConversationSource = 'USER' | 'SCHEDULE' | 'COLLAB' | 'INTAKE_DEV' | 'ISSUE_FIX' | 'TICKET_DEV' | 'TICKET_ACCEPT' | 'TICKET_VERIFY' | 'ORG_TASK' | 'ORG_REPORT' | 'SIGNAL' | 'TICKET_RECHECK' | 'AGENT_TASK'

/** 会话的公共字段；version 为乐观锁版本，删除会话时回传。model/reasoningLevel 为 CLI 接入的会话级覆盖值。 */
export interface AgentConversationInfo {
  id: string
  agentId: string
  title: string
  source: AgentConversationSource
  version: number
  createdAt: string
  updatedAt: string
  model?: string | null
  reasoningLevel?: string | null
}

/** 会话列表项：按最近活动倒序，含进行中轮次标记。 */
export interface AgentConversation extends AgentConversationInfo {
  lastSummary: string | null
  /** 是否有进行中的对话轮次。 */
  running: boolean
  runId: string | null
}

export type AgentMessageRole = 'USER' | 'ASSISTANT'

export interface AgentProcessStep {
  runId: string
  messageId: string
  seq: number
  stepId: string
  order: number
  kind: 'PHASE' | 'SUMMARY' | 'TOOL'
  source: 'SYSTEM' | 'MODEL' | 'CLI' | 'WORKHUB_MCP'
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'DENIED' | 'CANCELLED' | 'UNKNOWN'
  label: string
  tool?: string | null
  startedAt?: string | null
  durationMs?: number | null
  resultSummary?: string | null
  errorCode?: string | null
  truncated: boolean
  parentStepId?: string | null
}

export interface AgentProcessSummary {
  runId: string
  toolCount: number
  summaryCount: number
  hasIssues: boolean
  incomplete: boolean
  elapsedMillis: number
  hasMonitor: boolean
}

export interface AgentProcessPage {
  runId: string
  messageId: string
  steps: AgentProcessStep[]
  nextAfter: number
  through: number
  hasMore: boolean
  incomplete: boolean
  status: string
  elapsedMillis: number
}

export interface AgentChatInput {
  id: string
  runId: string
  ordinal: number
  sender: string
  content: string
  status: 'RECEIVED' | 'SENDING' | 'ACCEPTED' | 'DELIVERED' | 'UNCONFIRMED'
  createdAt: string
}

export interface AgentChatFeedback {
  inputs: AgentChatInput[]
  outcome?: 'BLOCKED' | 'PARTIAL' | null
  reasonCode?: string | null
  notice?: string | null
}

/** 会话消息：ASSISTANT 的 content 在轮次结束后由回复写入，status 按关联轮次合成。 */
export interface AgentConversationMessage {
  feedback?: AgentChatFeedback | null
  id: string
  conversationId: string
  agentId: string
  ordinal: number
  role: AgentMessageRole
  content: string
  runId: string | null
  /** 员工消息的状态由关联轮次合成：REPLYING / COMPLETED / FAILED / STOPPED / INTERRUPTED；用户消息为 null。 */
  status: string | null
  /** 关联轮次已失败或已停止，可重发（仅最后一条员工消息生效）。 */
  retryAllowed: boolean
  /** 本轮提交过正式报告（对话内 submit_report），前端渲染为报告卡片。 */
  reportAvailable: boolean
  errorMessage: string | null
  deliverables: AgentDeliverable[]
  createdAt: string
  /** 模型思维链文本（来自本轮 CHAT_THINKING 事件，无则为空）。 */
  thinking?: string | null
  /** 模型累计思考耗时（毫秒）。 */
  thinkingDurationMs?: number | null
  /** v2 只随消息列表返回聚合信息，展开时按轮次读取公开步骤。 */
  process?: AgentProcessSummary | null
}

/** 会话详情：会话字段平铺；messages 按 ordinal 倒序分页（新→旧），向前翻页用 beforeOrdinal。 */
export interface AgentConversationDetail extends AgentConversationInfo {
  nativeSessionId: string | null
  cliType: string | null
  createdBy: string
  messages: { items: AgentConversationMessage[]; hasMore: boolean }
}

/** 发送或重发的结果：重发时 userMessage 为 null（消息不变，仅换新轮次）。 */
export interface AgentConversationTurn {
  userMessage: AgentConversationMessage | null
  assistantMessage: AgentConversationMessage
  run: AgentRun
}

/** 交付物：员工在会话中经 submit_deliverable 提交的工位文件（T-15 后端契约）。 */
export interface AgentDeliverable {
  id: string
  agentId: string
  runId: string
  messageId: string | null
  filename: string
  contentType: string
  sizeBytes: number
  sha256: string
  description: string | null
  createdAt: string
}

/** 记忆条目：工位记忆目录内的 Markdown 文件（frontmatter 的 name/description/type 加正文）。 */
export interface AgentMemoryEntry {
  name: string
  description: string
  type: string
  content: string
  sizeBytes: number | null
  updatedAt: string | null
}

export interface AgentMemorySaveRequest {
  name: string
  description: string
  type: string
  content: string
}

/** SSE 流上的过程活动（activity 事件与 snapshot 回放共用）。 */
export interface AgentChatActivity {
  kind: string
  label: string
  detail: string | null
}

/** ===== 组织关系（REQ-2f35ccc2）===== */

/** 组织关系视图：agentId、name、enabled 是对方员工；scopes 是这段关系的有效范围。 */
export interface AgentRelationView {
  relationId: string
  agentId: string
  name: string
  enabled: boolean
  /** null 表示不限业务线。 */
  businessLineCode: string | null
  scopes: AgentScope[]
  /** 对方没有限定授权范围，scopes 由启用业务线推出。 */
  unrestricted: boolean
  /** false 表示关系限定的业务线已不在对方当前授权范围内，此时 scopes 为空。 */
  scopeAvailable: boolean
  duty: string | null
}

/** 组织任务视图：direction 为 SENT（该员工发出）或 RECEIVED（该员工收到）；runStatus 是关联轮次的原始状态。 */
export interface AgentOrgTaskView {
  id: string
  kind: 'ASSIGN' | 'REPORT'
  direction: 'SENT' | 'RECEIVED'
  counterpart: { agentId: string; name: string; enabled: boolean }
  /** 汇报任务为 null。 */
  scope: AgentScope | null
  title: string
  status: 'OPEN' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
  runStatus: string | null
  /** due_at 已过且任务未结束。 */
  overdue: boolean
  reportBack: boolean
  createdAt: string
  finishedAt: string | null
  /** 结束后的结果摘要（前 500 字）；未结束时为 null。 */
  resultPreview: string | null
  conversationId: string | null
}

/** 员工的组织关系：上级、下属与最近发出或收到的 10 条组织任务。 */
export interface AgentOrganization {
  superiors: AgentRelationView[]
  subordinates: AgentRelationView[]
  tasks: AgentOrgTaskView[]
  /** 当前登录人能否添加下属与解除关系。 */
  editable: boolean
}

/** 给员工添加下属：路径员工为上级；businessLineCode 为空表示不限业务线；duty 最多 200 字。 */
export interface AgentSubordinateRequest {
  agentId: string
  businessLineCode: string | null
  duty: string | null
}

/** ===== Agent 接入（REQ-f28567e3 一期，登录态接口见 Design §3.4）===== */

/** 分身的运行方式：SERVER 由 WorkHub 服务器发心跳、接任务；LOCAL 由员工本机客户端运行，WorkHub 只建记录，不发心跳、不接任务。 */
export type AgentIntegrationRunMode = 'SERVER' | 'LOCAL'
/** 绑定状态：ACTIVE 正常；TOKEN_INVALID 分身密钥失效，已停止心跳和轮询；REMOVED 分身已在接入平台里删除。 */
export type AgentIntegrationBindingStatus = 'ACTIVE' | 'TOKEN_INVALID' | 'REMOVED'

/** 分身所在的群。 */
export interface AgentIntegrationGroup { id: string; name: string }

/** 数字员工与平台 Agent 的绑定；时间为空表示还没有心跳或没有记录。 */
export interface AgentIntegrationBinding {
  platformAgentId: string
  platformAgentName: string
  runMode: AgentIntegrationRunMode
  status: AgentIntegrationBindingStatus
  /** 45 秒内有心跳。 */
  online: boolean
  lastHeartbeatAt: string | null
  boundAt: string | null
  groups: AgentIntegrationGroup[]
}

/** 员工的 Agent 接入状态：未绑定时 binding 为 null；shared 是数字员工自身的属性（开放给接入平台的所有人使用），与是否已绑定无关。 */
export interface AgentIntegrationBindingView {
  agentId: string
  agentName: string
  shared: boolean
  bound: boolean
  binding: AgentIntegrationBinding | null
}

/**
 * 平台任务的状态（Design §3.5 的任务状态机）。已收到 → 已接单 → 处理中 → 已完成/运行失败/已过期 → 已答复/答复失败；
 * 答复失败重试满 24 小时后记为答复已放弃，不再重试；发起人没对应上账号或没权限时直接已拒绝；同一个平台任务被拉到两次时后一条记为重复。
 */
export type AgentIntegrationTaskStatus =
  | 'RECEIVED' | 'REJECTED' | 'ACCEPTED' | 'QUEUED'
  | 'COMPLETED' | 'FAILED' | 'EXPIRED'
  | 'REPORTED' | 'REPORT_FAILED' | 'REPORT_ABANDONED'
  | 'DUPLICATE'

/** 该员工的平台任务（新的在前）；triggerText 已由服务端截到 200 字，发起人没对应上账号时为空。 */
export interface AgentIntegrationTask {
  id: number
  platformTaskId: string
  platformGroupId: string
  platformGroupName: string
  requesterUserName: string | null
  requesterDisplayName: string | null
  status: AgentIntegrationTaskStatus
  triggerText: string
  modelUsed: string | null
  createdAt: string
  acceptedAt: string | null
  completedAt: string | null
  failureCode: string | null
  failureMessage: string | null
}

/** 全部绑定里的一项（Agent 接入管理页）。 */
export interface AgentIntegrationBindingItem {
  agentId: string
  agentName: string
  ownerUserName: string
  ownerDisplayName: string
  platformAgentId: string
  platformAgentName: string
  runMode: AgentIntegrationRunMode
  status: AgentIntegrationBindingStatus
  online: boolean
  lastHeartbeatAt: string | null
  shared: boolean
  updatedAt: string | null
}
export interface AgentIntegrationBindings { items: AgentIntegrationBindingItem[] }

/** 账号对应的来源：新建分身时带出、管理员手工对应、按邮箱或账号名自动对应。 */
export type AgentIntegrationIdentitySource = 'CREATE' | 'ADMIN' | 'AUTO'

/** 已对应到 WorkHub 账号的平台用户；也是「把平台用户对应到账号」接口的返回（source 为 ADMIN）。 */
export interface AgentIntegrationIdentity {
  platformUserId: string
  platformDisplayName: string
  platformEmail: string | null
  username: string
  userDisplayName: string
  source: AgentIntegrationIdentitySource
  boundAt: string | null
}
/** 待对应的平台用户：在平台任务里出现过、但还没有对应上 WorkHub 账号的发起人标识。 */
export interface AgentIntegrationUnmappedUser {
  platformUserId: string
  platformDisplayName: string | null
  lastSeenAt: string | null
  taskCount: number
}
/** 已对应和待对应的平台用户。 */
export interface AgentIntegrationIdentities {
  mapped: AgentIntegrationIdentity[]
  unmapped: AgentIntegrationUnmappedUser[]
}
/** 把平台用户对应到 WorkHub 账号：username 是账号名。 */
export interface AgentIntegrationIdentityRequest { username: string }

/** 试点期手工绑定的请求：gateway 是分身的 Agent 接入地址，token 是分身密钥，只随请求提交，任何接口都不回显。 */
export interface AgentIntegrationManualBindRequest { gateway: string; token: string }
