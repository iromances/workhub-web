export interface TestDeploymentRequest {
  bindingId: string
  intakeIds: number[]
  previousId?: string
  sourceBranch?: string
  mergeBranch?: string
  publicBranches?: Record<string, string>
  retryOriginal?: boolean
}

/** 旧环境任务部署在主机上，platform、jobParameters 可为空。 */
export interface TestDeploymentBinding {
  id: string
  businessLineCode: string
  systemName: string
  environmentCode: string
  jobName: string
  deployTarget: string
  serverAddress: string
  publicBranch: string
  projectPath?: string | null
  instanceId?: string | null
  baseUrl?: string | null
  enabled?: boolean
  platform?: 'VM' | 'K8S' | null
  jobParameters?: TestDeploymentJobParameters | null
  policy?: {
    publicGroup?: string | null
    cooldownSeconds?: number | null
    publicRepositories?: Record<string, string> | null
    healthStage?: string | null
    sharedWith?: string[] | null
    allowAdditional?: boolean
  } | null
}

export interface TestDeploymentJobParameters {
  branch?: string | null
  environment?: string | null
  publicBranches?: Record<string, string> | null
  fixed?: Record<string, string> | null
}

export interface TestDeploymentCatalog {
  businessLineCode: string
  developmentBranch: string | null
  systems: string[]
  bindings: TestDeploymentBinding[]
}

export interface TestDeployment {
  id: string
  intakeId: number
  status: string
  buildNumber: number | null
  buildUrl: string | null
  actualSha: string | null
  message: string | null
  createdAt: string
  requestedBy?: string
  item?: TestReleaseSystem['item'] | null
  plan: {
    binding: TestDeploymentBinding
    branch: string
    expectedSha: string | null
    previousId?: string | null
    actualPublicShas?: Record<string, string> | null
    sources: { intakeId: number; name: string; branch: string; sha: string }[]
    choice?: {
      businessLineCode: string
      developmentBranch: string
      sourceBranch: string
      mergeBranch: string | null
      publicBranches: Record<string, string>
      publicShas: Record<string, string>
      retryOriginal: boolean
    } | null
  }
}

export interface TestReleaseSystem {
  deployment: TestDeployment
  item: {
    batchId: string
    cycleId: string
    systemName: string
    resourceKey: string | null
    gapSeconds: number
    healthStatus: string
    healthBy: string | null
    healthNote: string | null
    healthAt: string | null
  }
  status: string
  reason: string
  canRetryOriginal: boolean
}

export interface TestReleaseBoard {
  cycleId: string | null
  status: string
  readyCount: number
  systems: TestReleaseSystem[]
}

export interface TestTaskReceipt {
  attemptId: string | null
  state: 'SENDING' | 'SUCCESS' | 'RETRY' | 'UNKNOWN'
  taskNo: string | null
  taskUrl: string | null
  operatorName: string | null
  updatedAt: string | null
  note: string | null
  canReconcile: boolean
}

export interface TestTaskResolution {
  attemptId: string
  taskNo?: string
  confirmedAbsent: boolean
  note: string
}
