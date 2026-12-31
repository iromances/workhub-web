import type { TestDeployment, TestDeploymentBinding, TestDeploymentCatalog, TestDeploymentRequest } from '@/types/test-deployment'

/** 平台字段为空即旧环境任务：进程部署在主机上。 */
export function isKubernetesTarget(binding: Pick<TestDeploymentBinding, 'platform'>): boolean {
 return (binding.platform ?? '').toUpperCase() === 'K8S'
}

/** 下拉里的目标名称：K8s 目标写明命名空间，旧环境目标写明主机。 */
export function testTargetLabel(binding: TestDeploymentBinding): string {
 return isKubernetesTarget(binding)
  ? `${binding.systemName} · ${binding.environmentCode} · K8s ${binding.deployTarget}`
  : `${binding.systemName} · ${binding.environmentCode} · ${binding.serverAddress}`
}

/** 发布确认与提示里的目标说明。 */
export function testTargetSummary(binding: TestDeploymentBinding): string {
 return isKubernetesTarget(binding)
  ? `${binding.systemName} / K8s 命名空间 ${binding.deployTarget}（${binding.environmentCode}）`
  : `${binding.systemName} / ${binding.serverAddress}`
}

/** 只有一个可选目标时直接选中；多个（K8s 与旧环境并存，或同一需求涉及多个系统）时留给用户选择。 */
export function initialTestTargetId(bindings: readonly TestDeploymentBinding[]): string {
 return bindings.length === 1 ? bindings[0]!.id : ''
}

/** 多个目标时的占位提示：K8s 与旧环境并存时点明要选平台，都是同一类目标时只说要选系统。 */
export function testTargetPlaceholder(bindings: readonly TestDeploymentBinding[]): string {
 if (bindings.length <= 1) return ''
 const kubernetes = bindings.some(isKubernetesTarget)
 const legacy = bindings.some((b) => !isKubernetesTarget(b))
 const count = `该环境有 ${bindings.length} 个测试目标`
 if (kubernetes && legacy) return `${count}，请选择发布到 K8s 还是旧环境`
 return kubernetes ? `${count}，请选择要发布到 K8s 的系统` : `${count}，请选择发布目标`
}

export interface SystemChoice {
  name: string
  recommended: boolean
  checked: boolean
  options: TestDeploymentBinding[]
  target: string
  independent: boolean
  source: string
  merge: string
  dependencies: Record<string, string>
  others: number[]
  expanded: boolean
}

export interface ReleaseSelection {
  available: boolean
  count: number
  systems: string[]
  error: string
  requests: TestDeploymentRequest[]
  summaries: string[]
}

export function publicDefaults(binding?: TestDeploymentBinding) {
  if (!binding) return {}
  return { ...(binding.jobParameters?.publicBranches ?? { thctay_public_branch: binding.publicBranch }) }
}

export function targetOf(row: SystemChoice) {
  return row.options.find(option => option.id === row.target)
}

export function chooseTarget(row: SystemChoice, id: string, independent = true) {
  const previous = row.target
  row.target = id
  row.independent = independent
  if (previous !== id) {
    row.dependencies = publicDefaults(targetOf(row))
    // 环境变更可以保留同一仓库下的输入，不能把合测意图带到别的仓库。
    const old = row.options.find(option => option.id === previous)
    if (old && old.projectPath !== targetOf(row)?.projectPath) {
      row.others = []
      row.merge = ''
    }
  }
}

export function inheritEnvironment(rows: SystemChoice[], environment?: string) {
  for (const row of rows) {
    if (row.independent) continue
    const targets = row.options.filter(option => !environment || option.environmentCode.toUpperCase() === environment.toUpperCase())
    chooseTarget(row, initialTestTargetId(targets), false)
  }
}

export function systemChoices(catalog: TestDeploymentCatalog, environment?: string): SystemChoice[] {
  const names = new Set([...catalog.systems, ...catalog.bindings.map(option => option.systemName)])
  const rows = [...names].map<SystemChoice>(name => {
    const options = catalog.bindings.filter(option => option.systemName === name)
    const recommended = catalog.systems.includes(name)
    return {
      name, recommended, options, target: '', checked: recommended && options.length > 0,
      independent: false, source: catalog.developmentBranch ?? '', merge: '', dependencies: {}, others: [], expanded: false,
    }
  })
  inheritEnvironment(rows, environment)
  return rows
}

function choiceError(row: SystemChoice) {
  if (!targetOf(row)) return '请选择环境和发布目标'
  if (!row.source.trim()) return '请填写来源分支'
  if (row.merge.trim() && (!/^test\/.+/.test(row.merge.trim()) || row.merge.trim().startsWith('test/workhub-'))) {
    return '合并目标须为已有的非保护 test/ 分支，不能使用 WorkHub 保留分支'
  }
  if (Object.values(row.dependencies).some(value => !value.trim())) return '请补全 public 分支'
  return ''
}

/** 不输出部分有效的清单，避免一个系统未选目标时静默漏发。 */
export function selectionFor(intakeId: number, rows: SystemChoice[]): ReleaseSelection {
  const selected = rows.filter(row => row.checked)
  const available = rows.some(row => row.options.length > 0)
  const systems = selected.map(row => row.name)
  const invalid = (error: string) => ({ available, systems, count: selected.length, error, requests: [], summaries: [] })
  if (!selected.length) return invalid('请选择需要构建的系统')
  if (selected.length > 20) return invalid('一次最多发布 20 个系统')
  const requests: TestDeploymentRequest[] = []
  const summaries: string[] = []
  for (const row of selected) {
    const error = choiceError(row)
    const target = targetOf(row)
    if (!target || error) return invalid(`${row.name} · ${error}`)
    const dependencies = Object.fromEntries(Object.entries(row.dependencies).map(([name, value]) => [name, value.trim()]))
    requests.push({
      bindingId: target.id, intakeIds: [intakeId, ...row.others], sourceBranch: row.source.trim(),
      mergeBranch: row.merge.trim() || undefined, publicBranches: dependencies,
    })
    const merge = row.merge.trim() || (row.others.length ? '新建合测分支' : '')
    const branches = [row.source.trim(), merge].filter(Boolean).join(' → ')
    const extra = row.others.length ? ` · 合测 #${row.others.join('、#')}` : ''
    const shared = Object.entries(dependencies).map(([key,value]) => `${key}=${value}`).join('、')
    summaries.push([testTargetLabel(target), branches + extra, shared].filter(Boolean).join(' · '))
  }
  return { available, systems, count: selected.length, requests, summaries, error: '' }
}

export function republishRequest(previous: TestDeployment, retryOriginal: boolean): TestDeploymentRequest {
  return { bindingId: previous.plan.binding.id, intakeIds: previous.plan.sources.map(source => source.intakeId),
    previousId: previous.id, retryOriginal }
}

export function isDeploying(status: string) {
  return ['PENDING','PREPARING','SUBMITTING','QUEUED','RUNNING'].includes(status)
}

export function deploymentStatus(status: string) {
  const names: Record<string, string> = {
    EMPTY: '本轮未登记构建', PENDING: '待发布', PREPARING: '准备分支', SUBMITTING: '提交构建', QUEUED: 'Jenkins 排队',
    RUNNING: '发布中', SUCCESS: '版本已核对', FAILED: '发布失败', UNKNOWN: '待核实', ABORTED: '已取消',
    VERSION_MISMATCH: '版本不符', HEALTH: '待健康检查', READY: '可测试', SUPERSEDED: '目标已有新发布',
  }
  return names[status] ?? status
}

export function deploymentError(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
  return message || (error instanceof Error ? error.message : fallback)
}
