import type { AgentConfiguration, AgentConfigurationModel, AgentOptions } from '@/types/agent'
import { businessLineLabel } from '../../constants/businessLine'

/** 只在用户主动选模型或档位后产生，和员工原有的完整模型标识分开。 */
export interface ModelSelection {
  model: string
  reasoningLevel: string | null
}

/** 切换模型时取该模型的默认档位，不沿用上一模型的档位。 */
export function selectModel(model: AgentConfigurationModel): ModelSelection {
  const { name, reasoningLevels, defaultReasoningLevel } = model
  const reasoningLevel = defaultReasoningLevel && reasoningLevels.includes(defaultReasoningLevel)
    ? defaultReasoningLevel : reasoningLevels[0] ?? null
  return { model: name, reasoningLevel }
}

/** 刷新可能移除已选模型或档位，不能自动替换用户刚选的值。 */
export function availableSelection(model: AgentConfigurationModel | undefined, selection: ModelSelection) {
  if (!model || selection.model !== model.name) return false
  return selection.reasoningLevel === null
    ? model.reasoningLevels.length === 0
    : model.reasoningLevels.includes(selection.reasoningLevel)
}

/** 未改模型时，即使目录未加载或原模型已下线，也按原值保存，保留旧员工的继承行为。 */
export function modelFields(original: AgentConfiguration | undefined, selection: ModelSelection | null) {
  if (selection) return { providerConfigId: null, ...selection }
  if (!original) throw new Error('请选择模型')
  const { providerConfigId, model, reasoningLevel } = original
  return { providerConfigId, model, reasoningLevel }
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
