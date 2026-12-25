export type WecomTemplateType = 'DEVELOPMENT' | 'OPERATIONS'

/** 审批人筛选：「@me」按当前登录人，空串表示全部，其余为企微 userid。 */
export type WecomApproverFilter = '@me' | '' | (string & {})

export interface WecomApprovalQuery {
  templateType?: WecomTemplateType
  alreadyImported?: boolean
  /** 都缺省表示不限时间（REQ-84c3c058：页面上清除了申请时间）。 */
  startTime?: number
  endTime?: number
  cursor?: string
  approverUserid?: string
  mineOnly?: boolean
}

export interface WecomApprovalSummary {
  approvalCode: string
  templateType: WecomTemplateType
  templateName: string
  applyTime: number
  status: number
  applicant: string
  alreadyImported: boolean
}

export interface WecomApprover {
  userid: string
  name: string
}

/** 同步状态。时间为 Unix 秒；从没同步过时 lastFinishedAt 为 null。 */
export interface WecomApprovalSyncState {
  lastFinishedAt: number | null
  lastStatus: string | null
  lastMessage: string | null
  historyComplete: boolean
  historyCoveredUntil: number | null
  running: boolean
}

/** approvers、me、sync 由查本地表的新后端返回；旧后端不返回时为 undefined。 */
export interface WecomApprovalPage {
  items: WecomApprovalSummary[]
  nextCursor: string | null
  approvers?: WecomApprover[]
  me?: WecomApprover | null
  sync?: WecomApprovalSyncState
  /** 调用人没有需求录入权限：服务端已强制只按「我」筛、不返回候选审批人，没绑定企微账号时 items 为空。旧后端不返回。 */
  restricted?: boolean
}

export interface WecomApprovalSyncResult {
  skipped: boolean
  message: string
  finishedAt: number | null
  created: number
  updated: number
  failed: number
  historyComplete: boolean
  historyCoveredUntil: number | null
}

/** 企微明确拒绝整件下载的附件，仅用于展示。position 从 1 开始，按原单排序。 */
export interface WecomAttachmentNotice {
  position: number
  fileName: string
  note: string
}

export interface WecomApprovalPreview {
  summary: WecomApprovalSummary
  department: string
  fields: Array<{ label: string; value: string }>
  opinions: string[]
  comments: string[]
  attachments: string[]
  attachmentNotices?: WecomAttachmentNotice[]
  fingerprint: string
  /** 表单「开发负责人」换算出的 WorkHub 账号；没填、对不上账号或重名时为空。 */
  suggestedOwnerUserName?: string | null
  /** 表单「质量负责人」换算出的 WorkHub 账号；换不上时为空。 */
  suggestedTesterUserName?: string | null
}

export interface WecomApprovalImport {
  approvalCode: string
  fingerprint: string
  businessLineCode: string
  developmentOwnerUserName: string
  developmentStandard?: string
  aiAgentId?: string
}
