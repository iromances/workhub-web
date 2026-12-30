import type { TestCaseFilter, TestCaseReuseResponse, TestPointCoverage } from '@/types/test'

/**
 * 需求「测试」页签的纯逻辑（REQ-e28a2785）：提测审核状态的文字、测试点覆盖的文字、「按系统复用」勾选后要查哪些用例。
 */

export const SUBMIT_REVIEW_LABELS: Record<string, string> = {
  PENDING: '待审核',
  RUNNING: '审核中',
  PASSED: '通过',
  FAILED: '未通过',
  SKIPPED: '已人工跳过',
}

export const POINT_STATUS_LABELS: Record<string, string> = {
  PENDING: '待确认',
  CONFIRMED: '已确认',
  IGNORED: '已忽略',
}

export const SCENE_LABELS: Record<string, string> = {
  NORMAL: '正常',
  ABNORMAL: '异常',
  BOUNDARY: '边界',
}

export const RISK_LABELS: Record<string, string> = {
  HIGH: '高',
  MEDIUM: '中',
  LOW: '低',
  UNKNOWN: '未知',
}

/** 覆盖情况的一句话。没有已确认的测试点时不显示百分比。 */
export function coverageText(coverage: TestPointCoverage | null | undefined): string {
  if (!coverage) return '还没有测试点'
  if (!coverage.confirmed) return `已确认的测试点还没有；待确认 ${coverage.pending} 条`
  return `已确认 ${coverage.confirmed} 个测试点，${coverage.covered} 个已有用例，覆盖 ${coverage.coverageRate ?? 0}%`
}

/** 复用对话框里的勾选。 */
export interface ReuseSelection {
  /** 直接挂在业务线下的用例。 */
  businessLineLevel: boolean
  /** 直接挂在这些系统下的用例。 */
  systemLevel: string[]
  /** 勾选的模块。 */
  moduleIds: number[]
  /** 模块要不要带上它的下级。 */
  includeChildren: boolean
  /** 只带回归集（P0、P1）。 */
  regressionOnly: boolean
}

export function emptyReuseSelection(): ReuseSelection {
  return { businessLineLevel: false, systemLevel: [], moduleIds: [], includeChildren: false, regressionOnly: true }
}

/** 某个系统和它全部下级的编号。下级的原始路径以「本模块原始路径 + 本模块编号 + /」开头。 */
export function moduleWithDescendants(moduleId: number, modules: TestCaseReuseResponse['systems'][number]['modules']): number[] {
  const module = modules.find((item) => item.moduleId === moduleId)
  if (!module) return [moduleId]
  const prefix = `${module.ancestorPath}${module.moduleId}/`
  return [moduleId, ...modules.filter((item) => item.ancestorPath.startsWith(prefix)).map((item) => item.moduleId)]
}

/**
 * 勾选之后要查的用例条件。回归集要 P0 和 P1 两个优先级，接口一次只认一个，所以同一个节点拆成两条。
 */
export function reuseQueries(candidates: TestCaseReuseResponse, selection: ReuseSelection): TestCaseFilter[] {
  const base: Omit<TestCaseFilter, 'priority'>[] = []
  if (selection.businessLineLevel) {
    base.push({ businessLineCode: candidates.businessLineCode, leafLevel: true })
  }
  for (const systemName of selection.systemLevel) {
    base.push({ businessLineCode: candidates.businessLineCode, systemName, leafLevel: true })
  }
  for (const system of candidates.systems) {
    for (const moduleId of selection.moduleIds) {
      if (!system.modules.some((module) => module.moduleId === moduleId)) continue
      base.push({
        businessLineCode: candidates.businessLineCode,
        systemName: system.systemName,
        moduleIds: selection.includeChildren ? moduleWithDescendants(moduleId, system.modules) : [moduleId],
      })
    }
  }
  const priorities = selection.regressionOnly ? ['P0', 'P1'] : ['']
  return base.flatMap((spec) => priorities.map((priority) => (priority ? { ...spec, priority } : spec)))
}
