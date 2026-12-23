import type { IntakeAttachment } from '@/types/work-item'

/** 需求单与审批（REQ-d4ba7da5）。账号与显示名。 */
export interface IntakeUserRef {
  userName: string
  displayName: string
}

/** 需求单的状态：审批中、已通过、已驳回、已撤回。 */
export type IntakeRequestStatus = 'APPROVING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN'

/** 需求单列表的一行；「我提的」「待我审批」「我已处理的」三个范围共用。 */
export interface IntakeRequestSummary {
  id: number
  requestNo: string
  requirementType: string
  title: string
  subsidiary: string
  businessLineCode: string
  businessLineName: string | null
  devOwnerUserName: string
  devOwnerName: string | null
  qualityOwnerUserName: string | null
  qualityOwnerName: string | null
  expectedDate: string | null
  estimatedEffort: string | null
  etcBusiness: boolean | null
  applicantUserName: string
  applicantName: string | null
  status: IntakeRequestStatus
  roundCount: number
  currentNodeSeq: number | null
  currentNodeName: string | null
  intakeId: number | null
  submittedAt: string
  updatedAt: string
}

/** 轮次里一个节点的状态。 */
export type IntakeRequestNodeStatus = 'WAITING' | 'APPROVING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'

export interface IntakeRequestNode {
  seq: number
  name: string
  approveMode: 'OR' | 'AND'
  approverSource: 'FIXED' | 'DEV_OWNER'
  status: IntakeRequestNodeStatus
  startedAt: string | null
  finishedAt: string | null
  approvers: IntakeUserRef[]
}

/** 处理记录的动作：提交、重新提交、同意、驳回、撤回。 */
export type IntakeRequestDecisionAction = 'SUBMIT' | 'RESUBMIT' | 'APPROVE' | 'REJECT' | 'WITHDRAW'

export interface IntakeRequestDecision {
  id: number
  nodeSeq: number | null
  nodeName: string | null
  userName: string
  displayName: string | null
  action: IntakeRequestDecisionAction
  opinion: string | null
  createdAt: string
}

/** 需求单的一轮审批。 */
export interface IntakeRequestRound {
  roundNo: number
  flowId: number
  status: IntakeRequestStatus
  currentNodeSeq: number | null
  submittedAt: string
  finishedAt: string | null
  nodes: IntakeRequestNode[]
  decisions: IntakeRequestDecision[]
}

/** 提出人看到的研发进度：审批通过并生成需求后才有，各字段没有的为空。 */
export interface IntakeRequestProgress {
  demandStatus: string | null
  requirementType: string | null
  requirementName: string | null
  developmentOwnerUserName: string | null
  developmentOwnerName: string | null
  testOwnerUserName: string | null
  testOwnerName: string | null
  totalEstimatedEffort: string | null
  actualEffort: string | null
  developmentStartedDate: string | null
  actualCompletedTime: string | null
  releasedTime: string | null
}

/** 详情里当前登录人能做的动作。 */
export type IntakeRequestAllowedAction = 'WITHDRAW' | 'RESUBMIT' | 'APPROVE' | 'REJECT'

/** 需求单详情：列表的全部字段，加正文、附件、审批轮次、研发进度、可做的动作。 */
export interface IntakeRequestDetail extends IntakeRequestSummary {
  summary: string
  remark: string | null
  attachments: IntakeAttachment[]
  rounds: IntakeRequestRound[]
  progress: IntakeRequestProgress | null
  allowedActions: IntakeRequestAllowedAction[]
}

/** 新建与重新提交的表单字段。文件走 FormData 的 files，重新提交另带 keepAttachmentIds。 */
export interface IntakeRequestFormValues {
  requirementType: string
  title: string
  summary: string
  subsidiary: string
  businessLineCode: string
  devOwnerUserName: string
  qualityOwnerUserName: string
  expectedDate: string
  estimatedEffort: string
  etcBusiness: boolean | null
  remark: string
}

/** 三个列表范围。 */
export type IntakeRequestScope = 'mine' | 'pending' | 'handled'
