import type { McpCapabilityGroupSummary } from '@/types/mcp'

import {
  buildRolePolicyToolSelection,
  getGroupSelectionState,
  resolveInitialSelectedTools,
  selectAllReadOnlyTools,
  toggleGroupTools,
  toggleSingleTool,
} from './mcpRolePolicyTools'

let checks = 0
function equal(actual: unknown, expected: unknown, message: string) {
  checks += 1
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  }
}

const sampleGroups: McpCapabilityGroupSummary[] = [
  {
    code: 'DISCOVERY',
    displayName: '基础元信息与指引',
    description: '目标目录与上下文',
    writeGroup: false,
    internalAgentOnly: false,
    tools: [
      { toolName: 'list_mcp_targets', capabilityGroup: 'DISCOVERY', displayName: '发现目标目录', writeOperation: false, internalAgentOnly: false, defaultRiskLevel: 'LOW' },
      { toolName: 'get_business_line_context', capabilityGroup: 'DISCOVERY', displayName: '获取业务线上下文', writeOperation: false, internalAgentOnly: false, defaultRiskLevel: 'LOW' },
      { toolName: 'get_mcp_approval_result', capabilityGroup: 'DISCOVERY', displayName: '查询人工二次授权结果', writeOperation: false, internalAgentOnly: false, defaultRiskLevel: 'LOW' },
    ],
  },
  {
    code: 'DATABASE_READ',
    displayName: '数据库只读',
    description: '受控只读 SQL',
    writeGroup: false,
    internalAgentOnly: false,
    tools: [
      { toolName: 'run_readonly_query', capabilityGroup: 'DATABASE_READ', displayName: '执行受控只读 SQL 查询', writeOperation: false, internalAgentOnly: false, defaultRiskLevel: 'MEDIUM' },
    ],
  },
  {
    code: 'WRITE_AND_EXTERNAL',
    displayName: '写操作与外部动作',
    description: '写操作',
    writeGroup: true,
    internalAgentOnly: false,
    tools: [
      { toolName: 'sync_gitlab_group_repositories', capabilityGroup: 'WRITE_AND_EXTERNAL', displayName: '同步代码仓库', writeOperation: true, internalAgentOnly: false, defaultRiskLevel: 'HIGH' },
      { toolName: 'send_wecom_robot_markdown', capabilityGroup: 'WRITE_AND_EXTERNAL', displayName: '发企微群消息', writeOperation: true, internalAgentOnly: false, defaultRiskLevel: 'HIGH' },
    ],
  },
  {
    code: 'INTERNAL_AGENT_ONLY',
    displayName: '数字员工内部专用',
    description: '永不外放',
    writeGroup: true,
    internalAgentOnly: true,
    tools: [
      { toolName: 'memory_save', capabilityGroup: 'INTERNAL_AGENT_ONLY', displayName: '保存记忆', writeOperation: true, internalAgentOnly: true, defaultRiskLevel: 'HIGH' },
    ],
  },
]

equal(
  resolveInitialSelectedTools(sampleGroups, {
    capabilityGroups: ['DISCOVERY', 'INTERNAL_AGENT_ONLY'],
    allowedToolsOverride: ['run_readonly_query', 'memory_save'],
    deniedTools: ['get_business_line_context'],
  }),
  ['list_mcp_targets', 'get_mcp_approval_result', 'run_readonly_query'],
  'resolveInitialSelectedTools 展开分组、并入 override 并剔除 denied 与内部工具',
)

const partialPayload = buildRolePolicyToolSelection(sampleGroups, ['list_mcp_targets', 'run_readonly_query'])
equal(
  partialPayload,
  {
    capabilityGroups: ['DISCOVERY', 'DATABASE_READ'],
    allowedToolsOverride: [],
    deniedTools: ['get_business_line_context', 'get_mcp_approval_result'],
    allowWriteTools: false,
  },
  'buildRolePolicyToolSelection 将组内未选工具写入 deniedTools',
)
equal(
  resolveInitialSelectedTools(sampleGroups, partialPayload),
  ['list_mcp_targets', 'run_readonly_query'],
  '序列化后再次还原与勾选完全一致',
)

const writePayload = buildRolePolicyToolSelection(sampleGroups, ['list_mcp_targets', 'sync_gitlab_group_repositories'])
equal(writePayload.allowWriteTools, true, '勾选任意写工具时 allowWriteTools 为 true')
equal(writePayload.capabilityGroups, ['DISCOVERY', 'WRITE_AND_EXTERNAL'], '写分组纳入 capabilityGroups')
equal(
  writePayload.deniedTools,
  ['get_business_line_context', 'get_mcp_approval_result', 'send_wecom_robot_markdown'],
  '写分组内未选写工具写入 deniedTools',
)

equal(
  getGroupSelectionState(sampleGroups[0]!, []),
  { checked: false, indeterminate: false, selectedCount: 0, totalCount: 3 },
  '未选态',
)
equal(
  getGroupSelectionState(sampleGroups[0]!, ['list_mcp_targets']),
  { checked: false, indeterminate: true, selectedCount: 1, totalCount: 3 },
  '半选态',
)
equal(
  getGroupSelectionState(sampleGroups[0]!, ['list_mcp_targets', 'get_business_line_context', 'get_mcp_approval_result']),
  { checked: true, indeterminate: false, selectedCount: 3, totalCount: 3 },
  '全选态',
)

const afterAdd = toggleGroupTools(sampleGroups, 'DISCOVERY', ['run_readonly_query'], true)
equal(
  afterAdd,
  ['list_mcp_targets', 'get_business_line_context', 'get_mcp_approval_result', 'run_readonly_query'],
  '整组全选不影响其它组',
)
equal(toggleGroupTools(sampleGroups, 'DISCOVERY', afterAdd, false), ['run_readonly_query'], '整组取消不影响其它组')

equal(
  selectAllReadOnlyTools(sampleGroups),
  ['list_mcp_targets', 'get_business_line_context', 'get_mcp_approval_result', 'run_readonly_query'],
  '全选只读工具跳过写分组和内部专用分组',
)

let cur: string[] = []
cur = toggleSingleTool(sampleGroups, cur, 'list_mcp_targets', true)
cur = toggleSingleTool(sampleGroups, cur, 'run_readonly_query', true)
equal(cur, ['list_mcp_targets', 'run_readonly_query'], '跨分组连续勾选单工具不互相覆盖')
cur = toggleSingleTool(sampleGroups, cur, 'list_mcp_targets', false)
equal(cur, ['run_readonly_query'], '取消单工具仅移除目标项')

console.log(`mcpRolePolicyTools checks passed: ${checks}`)
