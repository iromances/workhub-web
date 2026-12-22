import type { AgentOptions, AgentScope } from '@/types/agent'
import { businessLineLabel } from '../../constants/businessLine'

/** 「模型」下拉的一项：对应一条接入配置，显示它配好的默认模型（REQ-33693caf）。 */
export interface AgentModelChoice {
  /** 接入配置 ID，提交时作为 providerConfigId。 */
  value: number
  /** 主文案：接入配置的默认模型；未配置时为空串。 */
  model: string
  /** 次要文案：接入配置名称。 */
  providerName: string
  /** 接入配置是否启用。 */
  enabled: boolean
  /** 可选：接入配置启用且配置了默认模型。 */
  selectable: boolean
  /** 占位项：员工原来绑定的接入配置已被删除，只为让人看懂现状，不对应任何接入配置。 */
  placeholder?: boolean
}

/**
 * 模型选项：每条接入配置一项，按后端返回顺序。停用或没配默认模型的接入配置留在列表里但不可选，
 * 让人看得到系统里有哪些接入配置、为什么不能选。
 */
export function modelChoices(providers: AgentOptions['providers'] | undefined): AgentModelChoice[] {
  return (providers ?? []).map(item => {
    const model = item.defaultModel?.trim() || ''
    return { value: item.id, model, providerName: item.name, enabled: item.enabled, selectable: item.enabled && !!model }
  })
}

/** 岗位编码翻成岗位名称；字典里没有（已停用或删除）时回退为编码，未设置返回空串。 */
export function positionLabel(code: string | null | undefined, positions: AgentOptions['positions'] | undefined): string {
  const trimmed = code?.trim()
  if (!trimmed) return ''
  return positions?.find(item => item.code === trimmed)?.name?.trim() || trimmed
}

/** 「业务线」下拉的一项：一条业务线在一个环境里。值是「业务线编码/环境」，与员工配置里的 scopes 一一对应。 */
export interface BusinessLineScopeOption { value: string; label: string }

/**
 * 「业务线」下拉的选项：启用业务线的每个环境一项，显示「名称（编码） / 环境」。
 * 一条选项就是一个「业务线 + 环境」，员工配置里存的就是这样的组合。
 */
export function businessLineScopeOptions(lines: AgentOptions['scopes'] | undefined): BusinessLineScopeOption[] {
  return (lines ?? []).flatMap(line => line.environments.map(environment => ({
    value: `${line.businessLineCode}/${environment}`,
    label: `${businessLineLabel(line.businessLineCode, line.businessLineName)} / ${environment}`,
  })))
}

/**
 * 员工负责的业务线，给列表用：去重后的「名称（编码）」，顿号分隔，顺序跟随员工的配置；
 * 业务线已不在启用列表里时按编码显示，不丢信息；未限定（空数组）返回「不限」。
 */
export function businessLineText(scopes: AgentScope[] | null | undefined, lines: AgentOptions['scopes'] | undefined): string {
  if (!scopes?.length) return '不限'
  const seen = new Set<string>()
  const names: string[] = []
  for (const scope of scopes) {
    if (seen.has(scope.businessLineCode)) continue
    seen.add(scope.businessLineCode)
    const line = lines?.find(item => item.businessLineCode === scope.businessLineCode)
    names.push(line ? businessLineLabel(line.businessLineCode, line.businessLineName) : scope.businessLineCode)
  }
  return names.join('、')
}
