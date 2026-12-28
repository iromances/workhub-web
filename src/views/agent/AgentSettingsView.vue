<script setup lang="ts">
import { computed, inject, onMounted, ref, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { fetchAgentOptions, fetchAgentSchedule, setAgentScheduleEnabled } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentOptions, AgentScheduleView } from '@/types/agent'
import AgentConfigForm from './AgentConfigForm.vue'
import AgentIntegrationBindingPanel from './AgentIntegrationBindingPanel.vue'
import AgentA2AView from './AgentA2AView.vue'
import { errorText, localTime } from './agentPresentation'

/**
 * 配置子页：基本配置（名称、岗位、业务线、描述、模型与推理强度）、定时与 A2A 服务。定时挂在员工上——周期和每次要执行的内容由数字员工在对话里设置，
 * 这里只展示并支持暂停与恢复；非归属人且无 agent:manage 时只读。
 * 组织关系（REQ-2f35ccc2）已移到独立菜单「Agent团队 → 组织关系」（REQ-16c4487d），这里只留入口并带上该员工。
 * Agent 接入（REQ-f28567e3）是第四个分区，正文与读取在 AgentIntegrationBindingPanel。
 * A2A 服务（REQ-79894896）在第五个区块，仅在有管理员工的权限时加载。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const canEdit = inject<Ref<boolean>>('workspaceCanEdit', ref(false))
const agentId = computed(() => String(route.params.agentId || ''))
const canViewSchedule = computed(() => auth.hasPermission('agent:task:view'))
const canToggleSchedule = computed(() => canEdit.value && auth.hasPermission('agent:task:operate'))
const canOpenOrganization = computed(() => auth.hasPermission('agent:org:view'))

const options = ref<AgentOptions>({ providers: [], scopes: [] })
const schedule = ref<AgentScheduleView | null>(null)
const scheduleError = ref('')
const scheduleBusy = ref(false)
const loading = ref(false)
const configForm = ref<InstanceType<typeof AgentConfigForm> | null>(null)
const integrationPanel = ref<InstanceType<typeof AgentIntegrationBindingPanel> | null>(null)

async function loadSchedule() {
  try {
    schedule.value = await fetchAgentSchedule(agentId.value)
    scheduleError.value = ''
  } catch (cause) { scheduleError.value = errorText(cause) }
}
async function load() {
  if (!agentId.value) return
  loading.value = true
  try {
    const [optionsResult] = await Promise.all([fetchAgentOptions(), loadSchedule()])
    options.value = optionsResult
  } catch (cause) { scheduleError.value = errorText(cause) }
  finally { loading.value = false }
}
function onAgentSaved(updated: AgentDefinition) {
  // 外壳持有的员工信息同步刷新（标题、状态等）
  if (agent.value && updated.id === agent.value.id) agent.value = updated
}
async function toggleSchedule() {
  if (!schedule.value) return
  scheduleBusy.value = true
  try {
    schedule.value = await setAgentScheduleEnabled(agentId.value, { expectedVersion: schedule.value.version, enabled: !schedule.value.enabled })
    ElMessage.success(schedule.value.enabled ? '定时已恢复' : '定时已暂停')
  } catch (cause) {
    ElMessage.error(errorText(cause))
    // 版本过期（到点执行会让定时版本前进）等失败后重新读取，拿到最新版本号再试
    void loadSchedule()
  } finally { scheduleBusy.value = false }
}

/** 跳到组织关系页并选中该员工；员工读取完成前入口不出现。 */
function openOrganization() {
  if (agent.value) void router.push({ name: 'agent-organization', query: { agentId: agent.value.id } })
}

onMounted(load)
</script>

<template>
  <div class="agent-settings" v-loading="loading">
    <el-alert v-if="!canEdit" title="仅员工归属人或管理员可修改配置，当前为只读。" type="info" :closable="false" show-icon class="feedback" />
    <p v-if="agent" class="settings-meta">归属人 {{ agent.ownerName }} · {{ agent.enabled ? '已启用' : '已停用' }} · 更新于 {{ localTime(agent.updatedAt) }}</p>

    <section class="settings-section">
      <header class="section-head">
        <div><h3>基本配置</h3><p class="section-hint">模型和推理强度将作为员工的默认设置，已单独设置的会话沿用会话选择。</p></div>
        <el-button v-if="canEdit" type="primary" :loading="configForm?.saving" @click="configForm?.submit()">保存配置</el-button>
      </header>
      <AgentConfigForm v-if="agent" ref="configForm" :agent="agent" :options="options" :disabled="!canEdit" @saved="onAgentSaved" />
      <p v-else class="section-hint">正在读取员工信息…</p>
    </section>

    <section v-if="canViewSchedule" class="settings-section">
      <header class="section-head">
        <div>
          <h3>定时</h3>
          <p class="section-hint">到点时平台新开一个会话，按定时指令执行，过程和报告都留在会话里。周期和每次要执行的内容，在对话里直接告诉数字员工（例如“每天早上 9 点汇总昨天的账务差异”）。</p>
        </div>
        <div v-if="canToggleSchedule" class="section-actions">
          <el-button :loading="scheduleBusy" @click="loadSchedule">刷新</el-button>
          <el-button v-if="schedule?.cronExpression" :type="schedule.enabled ? 'warning' : 'success'" :loading="scheduleBusy" @click="toggleSchedule">
            {{ schedule.enabled ? '暂停定时' : '恢复定时' }}
          </el-button>
        </div>
      </header>
      <el-alert v-if="scheduleError" :title="`定时读取失败：${scheduleError}`" type="error" :closable="false" show-icon class="feedback" />
      <el-descriptions v-else-if="schedule?.cronExpression" :column="1" border>
        <el-descriptions-item label="状态">
          <el-tag :type="schedule.enabled ? 'success' : 'info'">{{ schedule.enabled ? '已启用' : '已暂停' }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="定时指令"><p class="schedule-instruction">{{ schedule.instruction || '未设置' }}</p></el-descriptions-item>
        <el-descriptions-item label="周期">{{ schedule.cronExpression }}（{{ schedule.zoneId }}）</el-descriptions-item>
        <el-descriptions-item label="下次执行">{{ schedule.enabled && schedule.nextRunAt ? localTime(schedule.nextRunAt) : '—' }}</el-descriptions-item>
        <el-descriptions-item label="上次执行">{{ schedule.lastScheduledAt ? localTime(schedule.lastScheduledAt) : '尚未执行过' }}</el-descriptions-item>
      </el-descriptions>
      <p v-else-if="schedule" class="section-hint">尚未设置定时。</p>
      <p v-else class="section-hint">正在读取定时…</p>
    </section>

    <section v-if="canOpenOrganization" class="settings-section">
      <header class="section-head">
        <div>
          <h3>组织关系</h3>
          <p class="section-hint">上下级关系在「Agent团队 → 组织关系」里维护：上级可以读取直接下属的巡检报告、向下属派发任务并收到结果回报，下属可以向上级汇报。</p>
        </div>
        <el-button v-if="agent" @click="openOrganization">维护组织关系</el-button>
      </header>
    </section>

    <!-- REQ-f28567e3：Agent 接入。后端还没升级时正文显示「暂不可用」，不影响上面的分区 -->
    <section class="settings-section">
      <header class="section-head">
        <div>
          <h3>Agent 接入</h3>
          <p class="section-hint">员工在接入平台里新建数字分身后自动接入。绑定后分身由 WorkHub 运行，群成员 @ 它时由这个数字员工回答。</p>
        </div>
        <div class="section-actions">
          <el-button :loading="integrationPanel?.loading" @click="integrationPanel?.refresh()">刷新</el-button>
        </div>
      </header>
      <AgentIntegrationBindingPanel ref="integrationPanel" :agent-id="agentId" />
    </section>

    <section class="settings-section">
      <header class="section-head">
        <div>
          <h3>A2A 服务</h3>
          <p class="section-hint">把这名员工发布为 A2A 服务：外部系统凭调用凭据提交文本或结构化任务，任务作为员工的一轮运行执行，范围、记忆与工具都按服务设置约束。权限与开启条件由服务端校验。</p>
        </div>
      </header>
      <AgentA2AView v-if="agent && canEdit" :agent="agent" :line-scopes="options.scopes" :disabled="!canEdit" />
      <p v-else-if="agent" class="section-hint">仅员工归属人或管理员可查看和管理 A2A 服务。</p>
      <p v-else class="section-hint">正在读取员工信息…</p>
    </section>
  </div>
</template>

<style scoped>
.agent-settings { display: grid; gap: 22px; }
.settings-meta { margin: 0; color: #6b7280; font-size: 12px; }
.settings-section { border: 1px solid #e4eaee; border-radius: 12px; padding: 18px 20px; background: #fff; }
.section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 14px; flex-wrap: wrap; }
.section-head:last-child { margin-bottom: 0; }
.section-head h3 { margin: 0; font-size: 15px; }
.section-hint { margin: 6px 0 0; color: #6b7280; font-size: 12px; }
.section-actions { display: flex; gap: 8px; }
.section-actions .el-button + .el-button { margin-left: 0; }
.schedule-instruction { margin: 0; white-space: pre-wrap; line-height: 1.65; }
.feedback { margin: 0 0 12px; }
</style>
