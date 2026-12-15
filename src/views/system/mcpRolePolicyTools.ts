import type { McpCapabilityGroupSummary, McpRolePolicy } from '@/types/mcp'

export interface GroupSelectionState {
  checked: boolean
  indeterminate: boolean
  selectedCount: number
  totalCount: number
}

export interface SerializedRoleToolSelection {
  capabilityGroups: string[]
  allowedToolsOverride: string[]
  deniedTools: string[]
  allowWriteTools: boolean
}

export function visibleExternalTools(group: McpCapabilityGroupSummary) {
  return (group.tools || []).filter((tool) => !tool.internalAgentOnly)
}

/**
 * 将后端返回的角色 MCP 策略（分组 + 额外放行 - 排除清单）还原为前端具体工具勾选集合。
 */
export function resolveInitialSelectedTools(
  groups: McpCapabilityGroupSummary[],
  policy: Pick<McpRolePolicy, 'capabilityGroups' | 'allowedToolsOverride' | 'deniedTools'>,
): string[] {
  const externalGroups = groups.filter((group) => !group.internalAgentOnly)
  const validToolSet = new Set<string>()
  const toolsByGroup = new Map<string, string[]>()

  for (const group of externalGroups) {
    const toolNames = visibleExternalTools(group).map((tool) => tool.toolName)
    toolsByGroup.set(group.code, toolNames)
    for (const name of toolNames) {
      validToolSet.add(name)
    }
  }

  const selected = new Set<string>()
  for (const groupCode of policy.capabilityGroups || []) {
    for (const toolName of toolsByGroup.get(groupCode) || []) {
      selected.add(toolName)
    }
  }
  for (const toolName of policy.allowedToolsOverride || []) {
    if (validToolSet.has(toolName)) {
      selected.add(toolName)
    }
  }
  for (const toolName of policy.deniedTools || []) {
    selected.delete(toolName)
  }

  // 按目录顺序返回，保证展示和序列化稳定
  const ordered: string[] = []
  for (const group of externalGroups) {
    for (const tool of visibleExternalTools(group)) {
      if (selected.has(tool.toolName)) {
        ordered.push(tool.toolName)
      }
    }
  }
  return ordered
}

/**
 * 将前端勾选的具体工具集合序列化为后端保存结构：
 * - 任一分组有勾选工具，则写入 capabilityGroups（保持 OAuth 授权页分组展示清晰）；
 * - 该分组中未勾选的具体工具写入 deniedTools，确保运行时工具集合与勾选完全一致；
 * - 若勾选了任意写操作工具，则 allowWriteTools=true（仍受全局外部写开关硬控制）。
 */
export function buildRolePolicyToolSelection(
  groups: McpCapabilityGroupSummary[],
  selectedToolNames: Iterable<string>,
): SerializedRoleToolSelection {
  const selected = new Set(selectedToolNames)
  const capabilityGroups: string[] = []
  const deniedTools: string[] = []
  let allowWriteTools = false

  for (const group of groups.filter((item) => !item.internalAgentOnly)) {
    const tools = visibleExternalTools(group)
    if (!tools.length) {
      continue
    }
    const picked = tools.filter((tool) => selected.has(tool.toolName))
    if (!picked.length) {
      continue
    }
    capabilityGroups.push(group.code)
    for (const tool of tools) {
      if (selected.has(tool.toolName)) {
        if (tool.writeOperation) {
          allowWriteTools = true
        }
      } else {
        deniedTools.push(tool.toolName)
      }
    }
  }

  return {
    capabilityGroups,
    allowedToolsOverride: [],
    deniedTools,
    allowWriteTools,
  }
}

export function getGroupSelectionState(
  group: McpCapabilityGroupSummary,
  selectedToolNames: Iterable<string>,
): GroupSelectionState {
  const selected = new Set(selectedToolNames)
  const tools = visibleExternalTools(group)
  const totalCount = tools.length
  if (!totalCount) {
    return { checked: false, indeterminate: false, selectedCount: 0, totalCount: 0 }
  }
  let selectedCount = 0
  for (const tool of tools) {
    if (selected.has(tool.toolName)) {
      selectedCount += 1
    }
  }
  return {
    checked: selectedCount === totalCount,
    indeterminate: selectedCount > 0 && selectedCount < totalCount,
    selectedCount,
    totalCount,
  }
}

export function toggleGroupTools(
  groups: McpCapabilityGroupSummary[],
  groupCode: string,
  currentSelected: Iterable<string>,
  checked: boolean,
): string[] {
  const next = new Set(currentSelected)
  const target = groups.find((group) => group.code === groupCode && !group.internalAgentOnly)
  if (target) {
    for (const tool of visibleExternalTools(target)) {
      if (checked) {
        next.add(tool.toolName)
      } else {
        next.delete(tool.toolName)
      }
    }
  }
  const ordered: string[] = []
  for (const group of groups.filter((item) => !item.internalAgentOnly)) {
    for (const tool of visibleExternalTools(group)) {
      if (next.has(tool.toolName)) {
        ordered.push(tool.toolName)
      }
    }
  }
  return ordered
}

export function toggleSingleTool(
  groups: McpCapabilityGroupSummary[],
  currentSelected: Iterable<string>,
  toolName: string,
  checked: boolean,
): string[] {
  const next = new Set(currentSelected)
  if (checked) {
    next.add(toolName)
  } else {
    next.delete(toolName)
  }
  const ordered: string[] = []
  for (const group of groups.filter((item) => !item.internalAgentOnly)) {
    for (const tool of visibleExternalTools(group)) {
      if (next.has(tool.toolName)) {
        ordered.push(tool.toolName)
      }
    }
  }
  return ordered
}

export function selectAllReadOnlyTools(groups: McpCapabilityGroupSummary[]): string[] {
  const ordered: string[] = []
  for (const group of groups.filter((item) => !item.internalAgentOnly && !item.writeGroup)) {
    for (const tool of visibleExternalTools(group)) {
      if (!tool.writeOperation) {
        ordered.push(tool.toolName)
      }
    }
  }
  return ordered
}
