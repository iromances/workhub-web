<script setup lang="ts">
import { computed, inject, onActivated, onDeactivated, onMounted, ref, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { fetchAgentIntegrationBinding, fetchAgentIntegrationTasks, setAgentIntegrationShared } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentIntegrationBindingView, AgentIntegrationTask } from '@/types/agent'
import { integrationBindingStatusLabels, integrationBindingTagType, integrationGroupsText, integrationOnlineText, integrationRequesterText, integrationRunModeLabels, integrationStatusLabel, integrationTaskFailureText, integrationTaskStatusLabels, integrationTaskTagType, isIntegrationUnsupported } from './agentIntegration'
import { errorText, localTime } from './agentPresentation'

/**
 * 配置页「Agent 接入」分区的正文（REQ-f28567e3 一期，Design §2.5）：数字员工与平台 Agent 的绑定状态、最近任务和「开放给接入平台」开关。
 * 状态对归属人和 agent:manage 可见；开关只有归属人或 agent:integration:manage 能改；任务列表需要 agent:task:view。校验都在服务端。
 * 后端还没升级（接口 404）时显示「暂不可用」，不影响配置页的其他分区。
 */
const props = defineProps<{ agentId: string }>()
const router = useRouter()
const auth = useAuthStore()
const isOwner = inject<Ref<boolean>>('workspaceIsOwner', ref(false))
const canToggleShared = computed(() => isOwner.value || auth.hasPermission('agent:integration:manage'))
const canBindManually = computed(() => auth.hasPermission('agent:integration:manage'))
const canViewTasks = computed(() => auth.hasPermission('agent:task:view'))

const TASK_PAGE_SIZE = 10
const binding = ref<AgentIntegrationBindingView | null>(null)
const loading = ref(false)
/** 后端还没升级：接口不存在，返回 404。 */
const unsupported = ref(false)
const loadError = ref('')
const sharedBusy = ref(false)
const tasks = ref<AgentIntegrationTask[]>([])
const taskTotal = ref(0)
const taskPage = ref(1)
const tasksLoading = ref(false)
const tasksError = ref('')
let epoch = 0
let taskEpoch = 0
let active = true
let initialized = false

async function loadTasks() {
  const current = ++taskEpoch
  tasksLoading.value = true
  tasksError.value = ''
  try {
    const page = await fetchAgentIntegrationTasks(props.agentId, taskPage.value, TASK_PAGE_SIZE)
    if (current !== taskEpoch || !active) return
    tasks.value = page.items
    taskTotal.value = page.total
  } catch (cause) {
    // 任务读取失败不影响绑定状态的显示，单独给出原因
    if (current !== taskEpoch) return
    tasksError.value = errorText(cause)
  } finally { if (current === taskEpoch) tasksLoading.value = false }
}

async function load() {
  if (!props.agentId) return
  const current = ++epoch
  loading.value = true
  loadError.value = ''
  unsupported.value = false
  try {
    binding.value = await fetchAgentIntegrationBinding(props.agentId)
    if (current !== epoch || !active) return
    initialized = true
    if (canViewTasks.value) await loadTasks()
  } catch (cause) {
    if (current !== epoch) return
    binding.value = null
    tasks.value = []
    if (isIntegrationUnsupported(cause)) unsupported.value = true
    else loadError.value = errorText(cause)
  } finally { if (current === epoch) loading.value = false }
}

async function changeTaskPage(page: number) {
  taskPage.value = page
  await loadTasks()
}

/** 开关只在服务端确认后才变：请求失败时保持原状态并提示原因。 */
async function toggleShared(value: boolean | string | number) {
  if (!binding.value || sharedBusy.value) return
  sharedBusy.value = true
  try {
    binding.value = await setAgentIntegrationShared(props.agentId, value === true)
    ElMessage.success(value === true ? '已开放给接入平台' : '已停止开放给接入平台')
  } catch (cause) { ElMessage.error(errorText(cause)) }
  finally { sharedBusy.value = false }
}

/** 试点期的手工绑定入口在 Agent 接入管理页，带上这名员工过去。 */
function openManualBind() {
  void router.push({ name: 'agent-integration', query: { agentId: props.agentId } })
}

defineExpose({ refresh: load, loading })
onMounted(load)
onActivated(() => { active = true; if (initialized) void load() })
onDeactivated(() => { active = false })
</script>

<template>
  <el-alert v-if="unsupported" title="暂不可用：当前后端版本未提供 Agent 接入。" type="info" :closable="false" show-icon />
  <el-alert v-else-if="loadError" :title="`Agent 接入状态读取失败：${loadError}`" type="error" :closable="false" show-icon>
    <el-button link type="primary" @click="load">重试</el-button>
  </el-alert>
  <p v-else-if="!binding" class="integration-hint">正在读取 Agent 接入状态…</p>
  <div v-else v-loading="loading" class="integration-panel">
    <template v-if="binding.binding">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="平台 Agent">
          <span class="integration-name">{{ binding.binding.platformAgentName }}</span>
          <code class="integration-id">{{ binding.binding.platformAgentId }}</code>
          <el-tag v-if="binding.binding.status !== 'ACTIVE'" :type="integrationBindingTagType(binding.binding.status)" size="small" class="integration-tag">
            {{ integrationStatusLabel(integrationBindingStatusLabels, binding.binding.status) }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="运行方式">{{ integrationStatusLabel(integrationRunModeLabels, binding.binding.runMode) }}</el-descriptions-item>
        <el-descriptions-item label="在线状态">{{ integrationOnlineText(binding.binding.runMode, binding.binding.online) }}</el-descriptions-item>
        <el-descriptions-item label="最后心跳">{{ localTime(binding.binding.lastHeartbeatAt) }}</el-descriptions-item>
        <el-descriptions-item label="所在群" :span="2">{{ integrationGroupsText(binding.binding.groups) || '尚未加入群' }}</el-descriptions-item>
        <el-descriptions-item label="绑定时间" :span="2">{{ localTime(binding.binding.boundAt) }}</el-descriptions-item>
      </el-descriptions>
      <p v-if="binding.binding.status === 'TOKEN_INVALID'" class="integration-hint">分身密钥已失效，WorkHub 已停止为它发心跳和接任务。</p>
      <p v-else-if="binding.binding.status === 'REMOVED'" class="integration-hint">分身已在接入平台里删除，这条绑定不再使用。</p>
      <p v-else-if="binding.binding.runMode === 'LOCAL'" class="integration-hint">本机运行：分身由员工本机的客户端运行，WorkHub 不发心跳、不接任务。</p>
    </template>
    <div v-else class="integration-guide">
      <p class="integration-hint">由员工在接入平台新建分身后自动接入。</p>
      <el-button v-if="canBindManually" link type="primary" @click="openManualBind">手工绑定</el-button>
    </div>

    <div class="integration-shared">
      <el-switch :model-value="binding.shared" :disabled="!canToggleShared || sharedBusy" :loading="sharedBusy" aria-label="开放给接入平台" @change="toggleShared" />
      <span class="integration-shared-label">开放给接入平台</span>
      <span class="integration-hint">开启后，这个数字员工会出现在其他员工的可用员工清单里，可以绑定到他们的平台 Agent。</span>
      <span v-if="!canToggleShared" class="integration-hint">仅归属人或 Agent 接入管理员可修改。</span>
    </div>

    <template v-if="canViewTasks">
      <h4 class="integration-subtitle">最近任务</h4>
      <el-alert v-if="tasksError" :title="`任务读取失败：${tasksError}`" type="error" :closable="false" show-icon />
      <el-table v-else v-loading="tasksLoading" :data="tasks" size="small" row-key="id" class="integration-tasks">
        <el-table-column label="时间" width="165"><template #default="{ row }">{{ localTime(row.createdAt) }}</template></el-table-column>
        <el-table-column label="群" min-width="120" show-overflow-tooltip><template #default="{ row }">{{ row.platformGroupName || '—' }}</template></el-table-column>
        <el-table-column label="发起人" min-width="100"><template #default="{ row }">{{ integrationRequesterText(row) }}</template></el-table-column>
        <el-table-column label="触发消息" min-width="220" show-overflow-tooltip prop="triggerText" />
        <el-table-column label="状态" width="110">
          <template #default="{ row }"><el-tag :type="integrationTaskTagType(row.status)" size="small">{{ integrationStatusLabel(integrationTaskStatusLabels, row.status) }}</el-tag></template>
        </el-table-column>
        <el-table-column label="失败原因" min-width="160" show-overflow-tooltip><template #default="{ row }">{{ integrationTaskFailureText(row) || '—' }}</template></el-table-column>
        <template #empty>还没有平台任务。群成员在接入平台里 @ 这个分身后，任务会出现在这里。</template>
      </el-table>
      <el-pagination v-if="taskTotal > TASK_PAGE_SIZE" :current-page="taskPage" :total="taskTotal" :page-size="TASK_PAGE_SIZE" layout="total, prev, pager, next" class="integration-pager" @current-change="changeTaskPage" />
    </template>
  </div>
</template>

<style scoped>
.integration-panel { display: grid; gap: 14px; }
.integration-hint { margin: 0; color: #6b7280; font-size: 12px; }
.integration-name { margin-right: 8px; font-weight: 600; }
.integration-id { margin-right: 8px; color: #6b7280; font-size: 12px; }
.integration-tag { margin-left: 8px; }
.integration-guide { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.integration-shared { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.integration-shared-label { font-size: 13px; font-weight: 600; }
.integration-subtitle { margin: 4px 0 0; font-size: 13px; }
.integration-tasks { width: 100%; }
.integration-pager { margin-top: 10px; justify-content: flex-end; }
</style>
