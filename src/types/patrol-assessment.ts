/** 分级快照、处置和投递使用服务端口径。证据仅保留有权查看的引用。 */
export type PatrolLevel = 'P0' | 'P1' | 'P2' | 'P3'
export type PatrolAction = 'VERIFY' | 'ACK' | 'START' | 'PROGRESS' | 'ASSIGN' | 'CONTROL' | 'SCHEDULE'
  | 'CONVERT' | 'FOLLOW_UP' | 'REQUEST_DOWNGRADE' | 'APPROVE_DOWNGRADE' | 'REQUEST_EXTENSION' | 'APPROVE_BUSINESS'
  | 'APPROVE_SYSTEM' | 'REJECT_CHANGE' | 'RECHECK' | 'RETRY_RECHECK' | 'REVIEW' | 'RETURN' | 'CONFIRM'
  | 'TERMINATE' | 'REOPEN' | 'NEW_ROUND' | 'RESTORE_ROUND' | 'CONFIRM_DELIVERY' | 'POSTMORTEM'

export interface PatrolGrade {
  ruleVersion: string
  assessedAt: string
  nature?: string
  suggestedSeverity?: string
  currentSeverity?: PatrolLevel
  alertSeverity?: PatrolLevel
  matchedRules: { rule: string; severity: string; basis: string }[]
  missingFacts: string[]
  reason: string
  evidenceRefs: string[]
  latestStartAt?: string
  failureAt?: string
  waitSeconds?: number | null
  nextEvaluateAt?: string
  immediate: boolean
  observation: boolean
  requiresReview: boolean
}

export interface PatrolTiming {
  respondDueAt?: string
  startDueAt?: string
  progressDueAt?: string
  controlDueAt?: string
  fixDueAt?: string
  submitDueAt?: string
  planDueAt?: string
  calendarMissing: boolean
  calendarVersion?: string
  progressMinutes?: number
}

export interface PatrolRoute {
  policyVersion: string
  matchedScope: string
  channels: string[]
  recipients: string[]
  backups: string[]
  gaps: string[]
  suppressHours: number
  overdueReminderMinutes?: number | null
  targetType?: string
}

export interface PatrolPreview {
  grade: PatrolGrade
  timing: PatrolTiming
  route: PatrolRoute
}

/** 仅保留当前级别生效时的命中，不使用最近一次试算或预警建议。 */
export interface SeverityBasis {
  severity: PatrolLevel
  hits: PatrolGrade['matchedRules']
  assessedAt?: string
  ruleVersion?: string
  downgraded: boolean
  approvalReason?: string
  latestSeverity?: PatrolLevel
}

export interface TicketSeverity {
  id: number
  businessLineCode: string
  environmentCode: string
  signature: string | null
  severity: PatrolLevel
  sourceType: string
  initialSeverity?: PatrolLevel | null
  problemSummary?: string | null
  assessmentId?: number | null
  severityBasis?: SeverityBasis
}

export interface PatrolItem {
  severityBasis?: SeverityBasis
  id: number
  version: number
  businessLineCode: string
  environmentCode: string
  title: string
  nature?: string
  verificationStatus: string
  needsVerification: boolean
  handlingStatus: string
  currentSeverity?: PatrolLevel
  alertSeverity?: PatrolLevel
  owner?: string
  detectedAt: string
  nextDueAt?: string
  latestStartAt?: string
  nextAction?: string
  ticketId?: number
  incidentId?: number
  reason?: string
  allowedActions: PatrolAction[]
}

export interface PatrolPage {
  total: number
  items: PatrolItem[]
  counts: { total: number; pending: number; unclaimed: number; improvements: number; overdue: number
    missedStarts: number; immediate: number; dueSoon: number; rechecks: number; unscheduled: number }
  asOf: string
  timeZone: string
  ruleVersion: string
  mode: string
}

export interface PatrolQuery {
  businessLineCode?: string
  environmentCode?: string
  severity?: string
  handlingStatus?: string
  nature?: string
  mine?: boolean
  overdue?: boolean
  includeClosed?: boolean
  ticketId?: number
  incidentId?: number
  incidentIds?: number[]
  lane?: string
  page?: number
  pageSize?: number
}

export interface PatrolRisk {
  nature?: string
  actualImpact?: string
  potentialImpact?: string
  likelihood30d?: string
  protection?: string
  failureAt?: string
  actionMinutes?: number
  validationMinutes?: number
  bufferMinutes?: number
  validUntil?: string
  firstImpactAt?: string
  imminentEvidenceKey?: string
  evidenceKeys: string[]
  forcedFacts?: { code: string; evidenceKey: string }[]
  standardRevision?: number
  ruleEvidence?: { ruleId: string; evidenceKey: string; reason: string }[]
  capacity?: { remaining: number; netGrowth: number; unit: string; windowSeconds: number; sampledAt: string }
  normal?: { noLoss: boolean; noFailurePath: boolean; reason: string; from: string; to: string }
}

export interface PatrolAssessment extends Omit<PatrolItem, 'allowedActions'> {
  activeKey: number
  alertAllowed: boolean
  signature: string
  restrictedKey?: string
  roundNo: number
  previousId?: number
  previousTicketId?: number
  predecessorTicketId?: number
  runId?: string
  findingKey?: string
  domain: string
  signalCount: number
  verificationCount: number
  recurrenceCount: number
  suggestedSeverity?: string
  initialSeverity?: string
  peakSeverity?: string
  firstImpactAt?: string
  acknowledgedAt?: string
  acknowledgedBy?: string
  startedAt?: string
  nextUpdateAt?: string
  controlledAt?: string
  submittedAt?: string
  resolvedAt?: string
  closedAt?: string
  reviewDueAt?: string
  verifyDueAt?: string
  responseOverdue: boolean
  actionOverdue: boolean
  remediationOverdue: boolean
  overdueOnUpgrade: boolean
  evidenceRefs: string[]
  trustedFacts: string[]
  grade?: PatrolGrade
  timing: PatrolTiming
  route?: PatrolRoute
  risk?: PatrolRisk
  control?: { evidence: string; remainingRisk: string; until: string; expiryAlert: string; permanentOwner: string; permanentDueAt: string }
  plan?: { iteration: string; owner: string; acceptanceAt: string }
  pendingChange?: { type: string; requester: string; reason: string; severity?: string; targetDate?: string; businessApprover?: string; systemApprover?: string }
  lastProgress?: string
  reviewer?: string
  reviewerEvidence?: string
  confirmer?: string
  postmortem?: string
  fixVersion?: string
  fixEvidence?: string
  acceptanceCriteria?: string
}

export interface PatrolReceipt {
  id: number
  channel: string
  target: string
  kind: string
  status: string
  attemptCount: number
  receipt?: string
  sentAt?: string
  nextAttemptAt?: string
}

export interface PatrolAttempt {
  id: number
  attemptNo: number
  triggerPoint: string
  fixVersion: string
  targetEnv: string
  status: string
  resultSummary?: string
  evidenceRefs?: string
  requestedBy: string
  createdAt: string
  completedAt?: string
}

export interface PatrolDetail {
  severityBasis?: SeverityBasis
  assessment: PatrolAssessment
  allowedActions: PatrolAction[]
  history: { version: number; actor: string; action: string; reason?: string; at: string; levelBefore?: string
    levelAfter?: string; status: string; policyVersion: string; ruleVersion: string; ticketId?: number }[]
  deliveries: PatrolReceipt[]
  attempts: PatrolAttempt[]
  mode: string
  evidenceAvailable: boolean
}

export interface PatrolDecisionNote {
  findingKey: string
  assessmentId: number
  version: number
  currentSeverity?: string
  alertSeverity?: string
  handlingStatus: string
  action: string
  assessedAt: string
  reason: string
  ruleVersion: string
  matchedRules: string[]
}

export interface PatrolActionResult {
  id: number
  version: number
  handlingStatus: string
  ticketId?: number
  attemptId?: number
  restoredId?: number
}

export interface PatrolMetrics {
  businessLineCode: string
  environmentCode: string
  ruleVersion: string
  active: number
  pending: number
  responseOverdue: number
  missedStarts: number
  undelivered: number
  unknownReceipts: number
  drift: number
  returned: number
  recurrences: number
  firstAlertSeconds?: number | null
}
