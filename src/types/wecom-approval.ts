export type WecomTemplateType = 'DEVELOPMENT' | 'OPERATIONS'

export interface WecomApprovalQuery {
  templateType?: WecomTemplateType
  alreadyImported?: boolean
  startTime: number
  endTime: number
  cursor?: string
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

export interface WecomApprovalPage {
  items: WecomApprovalSummary[]
  nextCursor: string | null
}

export interface WecomApprovalPreview {
  summary: WecomApprovalSummary
  department: string
  fields: Array<{ label: string; value: string }>
  opinions: string[]
  comments: string[]
  attachments: string[]
  fingerprint: string
}

export interface WecomApprovalImport {
  approvalCode: string
  fingerprint: string
  businessLineCode: string
  developmentOwnerUserName: string
  developmentStandard?: string
  aiAgentId?: string
}
