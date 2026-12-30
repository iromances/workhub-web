import type { TestCaseFilter, TestCaseForm, TestCaseResponse, TestCaseStep, TestModuleResponse } from '@/types/test'

/**
 * 用例库页的纯逻辑（REQ-e28a2785）：左侧「业务线 → 系统 → 模块树」、选中节点对应的筛选、用例表单的校验与转换。
 * 不依赖任何运行时库，供 node --test 直接断言。
 */

export const PRIORITY_OPTIONS = [
  { value: 'P0', label: 'P0 主流程' },
  { value: 'P1', label: 'P1 核心' },
  { value: 'P2', label: 'P2 一般' },
  { value: 'P3', label: 'P3 边角' },
]

export const CASE_TYPE_OPTIONS = [
  { value: 'FUNCTION', label: '功能' },
  { value: 'API', label: '接口' },
  { value: 'UI', label: '界面' },
  { value: 'PERFORMANCE', label: '性能' },
  { value: 'SECURITY', label: '安全' },
]

export const CASE_STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  IN_REVIEW: '评审中',
  REVIEWED: '已评审',
  DEPRECATED: '废弃',
}

export const CASE_SOURCE_LABELS: Record<string, string> = {
  MANUAL: '手工',
  IMPORT: '导入',
  AI: 'AI 生成',
}

export const REVIEW_STATUS_LABELS: Record<string, string> = {
  OPEN: '进行中',
  CLOSED: '已结束',
}

export const CONCLUSION_LABELS: Record<string, string> = {
  PENDING: '未评',
  PASS: '通过',
  REJECT: '有问题',
}

export const MAX_STEPS = 20

export type LibraryNodeKind = 'line' | 'system' | 'module'

export interface LibraryNode {
  key: string
  kind: LibraryNodeKind
  label: string
  businessLineCode: string
  systemName: string | null
  moduleId: number | null
  /** 模块在树里的层数，一到四；业务线和系统节点是 0。 */
  depth: number
  caseCount: number
  version: number
  children: LibraryNode[]
}

/** 模块树接口给的是按业务线、系统分好组的整棵树。 */
export interface LibrarySource {
  businessLines: { code: string; name: string }[]
  systems: Record<string, string[]>
  modules: Record<string, TestModuleResponse[]>
}

/** 左侧「业务线 → 系统 → 模块树」。节点上的数字是直接挂在这一级的在用用例数，和「不含下级」时右侧列表的条数一致。 */
export function buildLibraryTree(source: LibrarySource, leafCounts: Record<string, number> = {}): LibraryNode[] {
  return [...source.businessLines]
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
    .map((line) => {
      const systems = [...(source.systems[line.code] ?? [])].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      return {
        key: `line:${line.code}`,
        kind: 'line',
        label: line.name,
        businessLineCode: line.code,
        systemName: null,
        moduleId: null,
        depth: 0,
        caseCount: leafCounts[`${line.code}::`] ?? 0,
        version: 0,
        children: systems.map((system) => ({
          key: `system:${line.code}:${system}`,
          kind: 'system',
          label: system,
          businessLineCode: line.code,
          systemName: system,
          moduleId: null,
          depth: 0,
          caseCount: leafCounts[`${line.code}::${system}`] ?? 0,
          version: 0,
          children: (source.modules[line.code] ?? [])
            .filter((module) => module.systemName === system)
            .map((module) => toLibraryNode(module)),
        })),
      }
    })
}

function toLibraryNode(module: TestModuleResponse): LibraryNode {
  return {
    key: `module:${module.id}`,
    kind: 'module',
    label: module.moduleName,
    businessLineCode: module.businessLineCode,
    systemName: module.systemName,
    moduleId: module.id,
    depth: module.depth,
    caseCount: module.caseCount,
    version: module.version,
    children: (module.children ?? []).map(toLibraryNode),
  }
}

/** 模块自己和全部下级的编号。 */
export function descendantIds(node: LibraryNode): number[] {
  const ids: number[] = []
  if (node.moduleId !== null) ids.push(node.moduleId)
  for (const child of node.children) ids.push(...descendantIds(child))
  return ids
}

/** 选中某个节点后，右侧列表的筛选条件。 */
export function filterForNode(node: LibraryNode, includeChildren: boolean): TestCaseFilter {
  if (node.kind === 'module') {
    return { businessLineCode: node.businessLineCode, moduleIds: includeChildren ? descendantIds(node) : [node.moduleId!] }
  }
  // 业务线和系统：不勾「含下级」就只看直接挂在这一级的用例
  return node.kind === 'system'
    ? { businessLineCode: node.businessLineCode, systemName: node.systemName!, leafLevel: !includeChildren }
    : { businessLineCode: node.businessLineCode, leafLevel: !includeChildren }
}

/** 新建用例、导入 Excel 时的默认归属。 */
export function targetOfNode(node: LibraryNode | null): { businessLineCode: string; systemName: string; moduleId: number | null } {
  if (!node) return { businessLineCode: '', systemName: '', moduleId: null }
  return { businessLineCode: node.businessLineCode, systemName: node.systemName ?? '', moduleId: node.moduleId }
}

/** 归属的文字：业务线 / 系统 / 模块路径。 */
export function ownershipLabel(item: { systemName: string; modulePath: string | null }): string {
  const parts = [item.systemName, item.modulePath].filter((part) => part && part.trim())
  return parts.length ? parts.join(' / ') : '业务线级'
}

export function blankStep(): TestCaseStep {
  return { no: 0, action: '', expected: '' }
}

export function blankForm(businessLineCode: string, ownerUserName: string): TestCaseForm {
  return {
    businessLineCode,
    systemName: '',
    moduleId: null,
    title: '',
    preconditions: '',
    steps: [blankStep()],
    expectedResult: '',
    dataRequirements: '',
    priority: 'P1',
    caseType: 'FUNCTION',
    ownerUserName,
  }
}

export function formFromResponse(item: TestCaseResponse): TestCaseForm {
  return {
    businessLineCode: item.businessLineCode,
    systemName: item.systemName ?? '',
    moduleId: item.moduleId ? item.moduleId : null,
    title: item.title,
    preconditions: item.preconditions ?? '',
    steps: item.steps.length ? item.steps.map((step) => ({ no: step.no, action: step.action, expected: step.expected ?? '' })) : [blankStep()],
    expectedResult: item.expectedResult ?? '',
    dataRequirements: item.dataRequirements ?? '',
    priority: item.priority,
    caseType: item.caseType,
    ownerUserName: item.ownerUserName ?? '',
  }
}

/** 提交前整理步骤：去掉两头空白，丢掉没写操作的空行，按顺序重新编号。 */
export function normalizeSteps(steps: TestCaseStep[]): TestCaseStep[] {
  return steps
    .map((step) => ({ action: step.action.trim(), expected: step.expected.trim() }))
    .filter((step) => step.action)
    .map((step, index) => ({ no: index + 1, action: step.action, expected: step.expected }))
}

/** 表单校验，返回给用户看的第一条错误；没有错误返回 null。 */
export function validateCaseForm(form: TestCaseForm): string | null {
  if (!form.businessLineCode) return '请选择业务线'
  if (!form.title.trim()) return '请填写用例标题'
  if (form.title.trim().length > 300) return '用例标题最多 300 字'
  const steps = normalizeSteps(form.steps)
  if (!steps.length) return '操作步骤至少要有一步'
  if (steps.length > MAX_STEPS) return `操作步骤最多 ${MAX_STEPS} 步`
  if (steps.some((step) => step.action.length > 1000)) return '单步操作最多 1000 字'
  if (steps.some((step) => step.expected.length > 1000)) return '单步预期最多 1000 字'
  return null
}

export function stepsAsText(steps: TestCaseStep[]): string {
  return steps.map((step) => `${step.no}. ${step.action}`).join('\n')
}

/** 请求失败时给用户看的一句话：后端 400 / 403 的 message 原样用。 */
export function testErrorText(error: unknown, fallback: string): string {
  const failure = error as { isAxiosError?: boolean; message?: unknown; response?: { data?: { message?: unknown } } | null } | null
  const message = failure?.response?.data?.message
  if (typeof message === 'string' && message.trim()) return message
  if (failure?.isAxiosError) return fallback
  return typeof failure?.message === 'string' && failure.message ? failure.message : fallback
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
