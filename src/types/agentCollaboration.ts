export interface Capability {
  enabled: boolean
  manage?: boolean
  operate?: boolean
  dispatch?: boolean
  assistance?: boolean
  governance?: boolean
  a2a?: boolean
}
export interface Scope { businessLineCode: string; environmentCode: string }
export interface Grant { subjectType: 'USER' | 'AGENT'; subjectId: string; scope: Scope; actions: string[]; validUntil?: string }
export interface Team {
  zoneId?:string
  id: string; name: string; kind: string; leaderAgentId: string; takeoverUser: string | null
  version: number; parentId?:string; autoReview?:boolean; enabled: boolean; validUntil: string; grants: Grant[]; myGrants: Grant[]
}
export interface Plan { version:number; deadlineMinutes:number; scheduleVersion:number; initialFrom:string; id: string; teamId: string; agentId: string; scope: Scope; zoneId: string; enabled: boolean; nextTrigger: string; requiredChecks: string[] }
export interface Artifact {
  id: string; version: number; hash: string; deliveredAt: string; gaps: string[]
  decision: string | null; reason: string | null
  snapshot: { ticketId?:string; baselineDigest?:string; taskId?:string; checks: Record<string,string>; findingCount: number; from: string; to: string }
}
export interface Item {
  priority?: 'HIGH' | 'NORMAL' | 'LOW'
  allowedActions?:string[]
  id: string; version: number; teamId: string; kind: string; scope: Scope; objective: string
  status: string; reviewState: string; dueAt: string; originalDueAt: string; attemptState: string
  assigneeAgentId: string; reviewerAgentId: string; overdue: boolean; late: boolean
  activeArtifactId: string | null; firstDeliveredAt: string | null
}
export interface Detail extends Item {
  canReconcileRemote?: boolean
  remoteTasks?:{watch_status?:string;next_at?:string;attempt_id:string;peer_id:string;task_id:string|null}[]
  canHold?:boolean; holdEvidence?:boolean; tickets?:{id:string; ticket_no:string; status:string}[]
  assistTargets?:string[]; parentId?:string; children?:Item[]; expired?:boolean; allowedActions: string[]; requiredChecks: string[]; artifacts: Artifact[]
  attempts: {id:string; sequenceNo:number; status:string; agentId:string; dueAt:string}[]
  window: {from:string; to:string}
}
export interface Digest {
  teamName?:string
  prior?:Pick<Digest,'version'|'cutoffAt'|'summary'> | null
  id: string; teamId: string; version: number; cutoffAt: string
  generatedAt?:string; lines?:{id:string;riskOwner?:string;failedChecks?:string[];gaps?:string[];findingCount?:number;scope:Scope;objective:string;deadline:string;delivery?:string;accepted?:string;carry:boolean}[]
  carry?: {id:string; delivery?:string}[]
  summary: { due:number; delivered:number; accepted:number; late:number; missing:string[] }
}
export interface Page<T> { items:T[]; total:number; page:number; size:number }
export interface Receipt { approvalId?:string; id:string; version:number; status:string; traceId:string }
export interface Notice { id:string; version:number; eventType:string; itemId:string; information?:boolean; readAt?:string; handledAt?:string }
