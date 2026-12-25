<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { fetchAgentOptions, fetchAgents, setAgentEnabled, deleteAgent } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentOptions } from '@/types/agent'
import AgentConfigDialog from './AgentConfigDialog.vue'
import { errorText } from './agentPresentation'
import { positionLabel } from './agentModelChoice'

/** 数字员工列表：行点击或「进入」跳对话页；行内「记忆」「配置」跳对应子页；创建入口对 agent:view 开放（归属自己）；工单中心从这里进入。 */
import { readCollaboration } from '@/api/agentCollaboration'
import type { Capability } from '@/types/agentCollaboration'
const collaboration = ref(false)
async function refreshCapability() {
  collaboration.value = false
  try { collaboration.value = (await readCollaboration<Capability>('capabilities')).enabled }
  catch { collaboration.value = false }
}
onMounted(refreshCapability)
const router = useRouter()
const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('agent:manage'))
const canViewTasks = computed(() => auth.hasPermission('agent:task:view'))
const options = ref<AgentOptions>({ providers: [], scopes: [] })
const agents = ref<AgentDefinition[]>([])
const agentPage = ref(1)
const agentTotal = ref(0)
const loading = ref(false)
const error = ref('')
const configOpen = ref(false)
const editing = ref<AgentDefinition | null>(null)
let active = true
let initialized = false
let agentEpoch = 0

function ownedBy(row: AgentDefinition) { return row.ownerName === auth.userName }
function enterWorkspace(row: AgentDefinition) {
  void router.push({ name: 'agent-conversations', params: { agentId: row.id } })
}
function openMemory(row: AgentDefinition) {
  void router.push({ name: 'agent-memory', params: { agentId: row.id } })
}
function openSettings(row: AgentDefinition) {
  void router.push({ name: 'agent-settings', params: { agentId: row.id } })
}
async function loadAgents() {
  const epoch = ++agentEpoch
  loading.value = true
  error.value = ''
  try {
    const result = await fetchAgents(agentPage.value)
    if (epoch !== agentEpoch || !active) return
    agents.value = result.items
    agentTotal.value = result.total
  } catch (cause) { if (epoch === agentEpoch) error.value = errorText(cause) }
  finally { if (epoch === agentEpoch) loading.value = false }
}
async function initialize() {
  const result = await Promise.allSettled([loadAgents(), fetchAgentOptions()])
  if (result[1].status === 'fulfilled') options.value = result[1].value
  else error.value = errorText(result[1].reason)
  initialized = true
}
function configure(agent: AgentDefinition | null) { editing.value = agent; configOpen.value = true }
async function agentSaved() {
  agentPage.value = 1
  await loadAgents()
}
async function toggle(agent: AgentDefinition) {
  if (!agent.enabled) {
    try { await setAgentEnabled(agent, true); ElMessage.success('Agent 已启用'); await loadAgents() }
    catch (cause) { error.value = errorText(cause) }
    return
  }
  try { await ElMessageBox.confirm('停用后不再开始新的对话轮次，并向正在执行的轮次发出停止请求。', `停用 ${agent.configuration.name}`, { type: 'warning', confirmButtonText: '停用', cancelButtonText: '取消' }) }
  catch { return }
  try { await setAgentEnabled(agent, false); ElMessage.success('Agent 已停用，正在执行的轮次会尽快停止'); await loadAgents() }
  catch (cause) { error.value = errorText(cause) }
}
async function removeAgent(agent: AgentDefinition) {
  try {
    await ElMessageBox.confirm('将删除该数字员工及其全部会话、消息、对话轮次、正式报告与工单（保留审计）；须已停用，存在启用中的定时或未结束的轮次时会被拒绝。', `删除 ${agent.configuration.name}`, { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch { return }
  try {
    await deleteAgent(agent)
    ElMessage.success('Agent 已删除')
    await loadAgents()
  } catch (cause) { ElMessage.error(errorText(cause)) }
}
onMounted(initialize)
onActivated(() => { active = true; if (initialized) void loadAgents() })
onDeactivated(() => { active = false })
</script>

<template>
  <div class="agent-workbench">
    <section class="page-card agent-card">
      <div class="page-header"><div><h2>数字员工</h2></div><div class="header-actions"><el-button v-if="collaboration" @click="router.push('/agents/collaboration')">协作工作台</el-button><el-button @click="initialize">刷新</el-button><el-button type="primary" @click="configure(null)">创建 Agent</el-button></div></div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="feedback" />
      <el-table v-loading="loading" :data="agents" row-key="id" @row-click="enterWorkspace">
        <el-table-column label="Agent" min-width="190"><template #default="{ row }">
          <div class="agent-name"><strong>{{ row.configuration.name }}</strong><el-tag v-if="row.employeeType === 'PLATFORM'" size="small" type="warning" effect="plain">平台</el-tag></div>
          <p v-if="row.employeeType === 'PLATFORM' && row.scheduleEnabled" class="queue-hint">该数字员工对全员开放，所有人共用它的执行名额，同时进行的对话多了需要排队</p>
        </template></el-table-column>
        <el-table-column label="岗位" min-width="110"><template #default="{ row }">{{ positionLabel(row.configuration.position, options.positions) || '—' }}</template></el-table-column>
        <el-table-column label="状态" width="90"><template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '已启用' : '已停用' }}</el-tag></template></el-table-column>
        <el-table-column label="操作" width="350" fixed="right"><template #default="{ row }">
          <el-button v-if="canViewTasks" link type="primary" @click.stop="enterWorkspace(row)">进入</el-button>
          <el-button v-if="canViewTasks" link type="primary" @click.stop="openMemory(row)">记忆</el-button>
          <el-button v-if="canManage || ownedBy(row)" link type="primary" @click.stop="openSettings(row)">配置</el-button>
          <el-button v-if="canManage" link :type="row.enabled ? 'warning' : 'success'" @click.stop="toggle(row)">{{ row.enabled ? '停用' : '启用' }}</el-button>
          <el-button v-if="canManage" link type="danger" @click.stop="removeAgent(row)">删除</el-button>
        </template></el-table-column>
        <template #empty><el-empty description="尚未配置 Agent" :image-size="70"><el-button type="primary" @click="configure(null)">创建第一个 Agent</el-button></el-empty></template>
      </el-table>
      <el-pagination v-model:current-page="agentPage" :total="agentTotal" :page-size="20" layout="total, prev, pager, next" @current-change="loadAgents" />
    </section>
    <AgentConfigDialog v-model="configOpen" :agent="editing" :options="options" @saved="agentSaved" />
  </div>
</template>

<style scoped>
.agent-workbench { display: grid; gap: 20px; }
.agent-card { padding: 22px; }
.page-header { align-items: center; gap: 12px; }
.header-actions { display: flex; gap: 8px; }
.header-actions .el-button + .el-button { margin-left: 0; }
h2 { margin: 0; }
.feedback { margin: 14px 0; }
.agent-name { display: flex; align-items: center; gap: 8px; }
.queue-hint { margin: 4px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.5; }
.el-pagination { margin-top: 18px; justify-content: flex-end; }
:deep(.el-table__row) { cursor: pointer; }
@media (max-width: 800px) { .page-header { flex-direction: column; align-items: flex-start; } .agent-card { padding: 14px; } }
</style>
