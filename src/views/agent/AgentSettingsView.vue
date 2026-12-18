<script setup lang="ts">
import { computed, inject, onMounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { addAgentSubordinate, fetchAgentOptions, fetchAgentOrganization, fetchAgentSchedule, fetchAgents, removeAgentRelation, setAgentScheduleEnabled } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentOptions, AgentOrganization, AgentOrgTaskView, AgentRelationView, AgentScheduleView } from '@/types/agent'
import AgentConfigForm from './AgentConfigForm.vue'
import { businessLineOptions, orgTaskStatusLabels, orgTaskSubject, relationScopeText, relationScopeUnavailable, subordinateCandidates, subordinateRequest } from './agentOrganization'
import { errorText, localTime, scopeKey } from './agentPresentation'

/**
 * 配置子页：基本配置（名称、描述、授权范围、模型、预警）、定时与组织关系。定时挂在员工上——周期和每次要执行的内容由数字员工在对话里设置，
 * 这里只展示并支持暂停与恢复；非归属人且无 agent:manage 时只读。
 * 组织关系（REQ-2f35ccc2）说明责任分工：这里添加下属、解除关系、查看上级与近期组织任务；校验与权限在服务端。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const canEdit = inject<Ref<boolean>>('workspaceCanEdit', ref(false))
const agentId = computed(() => String(route.params.agentId || ''))
const canViewSchedule = computed(() => auth.hasPermission('agent:task:view'))
const canToggleSchedule = computed(() => canEdit.value && auth.hasPermission('agent:task:operate'))
const canOpenConversation = computed(() => auth.hasPermission('agent:task:view'))

const options = ref<AgentOptions>({ providers: [], scopes: [] })
const schedule = ref<AgentScheduleView | null>(null)
const scheduleError = ref('')
const scheduleBusy = ref(false)
const loading = ref(false)
const configForm = ref<InstanceType<typeof AgentConfigForm> | null>(null)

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

// ---- 组织关系 ----
const organization = ref<AgentOrganization | null>(null)
const organizationError = ref('')
const organizationLoading = ref(false)
const relationBusyId = ref('')
const candidates = ref<AgentDefinition[]>([])
const candidateId = ref('')
const lineCode = ref('')
const duty = ref('')
const adding = ref(false)
const addError = ref('')
const selectedCandidate = computed(() => candidates.value.find(item => item.id === candidateId.value) || null)
const lineOptions = computed(() => selectedCandidate.value ? businessLineOptions(selectedCandidate.value, options.value) : [])
const subordinateOptions = computed(() => subordinateCandidates(candidates.value, agentId.value))
// 外壳先于本页读员工；员工就绪后再读组织关系（可见性取决于归属人）
const agentReady = computed(() => !!agent.value && agent.value.id === agentId.value)

async function loadOrganization() {
  if (!agentReady.value || !canEdit.value) {
    organization.value = null
    organizationError.value = ''
    return
  }
  organizationLoading.value = true
  try {
    const [result, list] = await Promise.all([fetchAgentOrganization(agentId.value), fetchAgents(1, 100)])
    organization.value = result
    candidates.value = list.items
    organizationError.value = ''
  } catch (cause) {
    // 读取失败保留错误原因，不显示成「没有关系」
    organizationError.value = errorText(cause)
  } finally { organizationLoading.value = false }
}
watch(candidateId, () => { lineCode.value = '' })
watch(agentReady, ready => { if (ready) void loadOrganization() }, { immediate: true })

async function addSubordinate() {
  addError.value = ''
  if (!selectedCandidate.value) {
    addError.value = '请选择要添加的下属员工'
    return
  }
  adding.value = true
  try {
    await addAgentSubordinate(agentId.value, subordinateRequest(selectedCandidate.value.id, lineCode.value, duty.value))
    candidateId.value = ''
    lineCode.value = ''
    duty.value = ''
    ElMessage.success('已添加下属')
    await loadOrganization()
  } catch (cause) { addError.value = errorText(cause) }
  finally { adding.value = false }
}
async function removeRelation(view: AgentRelationView) {
  relationBusyId.value = view.relationId
  try {
    await ElMessageBox.confirm(`解除后，这段关系上未结束的组织任务会按失败收尾。确定解除与「${view.name}」的关系？`, '解除组织关系', { type: 'warning' })
    await removeAgentRelation(agentId.value, view.relationId)
    ElMessage.success('已解除组织关系')
    await loadOrganization()
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') ElMessage.error(errorText(cause))
  } finally { relationBusyId.value = '' }
}
function openConversation(conversationId: string | null) {
  if (conversationId && canOpenConversation.value) void router.push({ name: 'agent-conversations', params: { agentId: agentId.value, conversationId } })
}
function statusTagType(status: AgentOrgTaskView['status']): 'success' | 'danger' | 'info' | 'warning' {
  if (status === 'SUCCEEDED') return 'success'
  if (status === 'FAILED') return 'danger'
  if (status === 'CANCELLED') return 'info'
  return 'warning'
}

onMounted(load)
</script>

<template>
  <div class="agent-settings" v-loading="loading">
    <el-alert v-if="!canEdit" title="仅员工归属人或管理员可修改配置，当前为只读。" type="info" :closable="false" show-icon class="feedback" />
    <p v-if="agent" class="settings-meta">归属人 {{ agent.ownerName }} · {{ agent.enabled ? '已启用' : '已停用' }} · 更新于 {{ localTime(agent.updatedAt) }}</p>

    <section class="settings-section">
      <header class="section-head">
        <div><h3>基本配置</h3><p class="section-hint">名称、描述、授权范围与模型；保存后下一轮对话即按新配置执行。</p></div>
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

    <section class="settings-section">
      <header class="section-head">
        <div>
          <h3>组织关系</h3>
          <p class="section-hint">
            说明员工之间的责任分工：上级可以读取直接下属的巡检报告、向下属派发任务并收到结果回报，下属可以向上级汇报。关系不改变员工自身的授权范围；
            跨归属人的关系由持 agent:manage 的管理员配置。
          </p>
        </div>
        <el-button v-if="agentReady && canEdit" :loading="organizationLoading" @click="loadOrganization">刷新</el-button>
      </header>
      <p v-if="agentReady && !canEdit" class="section-hint">仅员工归属人或管理员可查看和维护组织关系。</p>
      <el-alert v-else-if="organizationError" :title="`组织关系读取失败：${organizationError}`" type="error" :closable="false" show-icon class="feedback" />
      <template v-else-if="organization">
        <div class="relation-group">
          <h4 class="group-title">下属</h4>
          <ul v-if="organization.subordinates.length" class="relation-list">
            <li v-for="view in organization.subordinates" :key="view.relationId" class="relation-item">
              <div class="relation-main">
                <span class="relation-name">{{ view.name }}</span>
                <el-tag v-if="!view.enabled" type="info" size="small">已停用</el-tag>
                <span class="relation-scope">范围 {{ relationScopeText(view) }}</span>
                <el-tag v-if="relationScopeUnavailable(view)" type="warning" size="small">不在该员工当前授权范围内</el-tag>
                <span v-if="view.duty" class="relation-duty">职责：{{ view.duty }}</span>
              </div>
              <el-button v-if="canEdit" link type="danger" :loading="relationBusyId === view.relationId" @click="removeRelation(view)">解除</el-button>
            </li>
          </ul>
          <p v-else class="section-hint">还没有下属。</p>

          <el-form v-if="canEdit" class="relation-form" label-width="80px" @submit.prevent="addSubordinate">
            <el-alert v-if="addError" :title="addError" type="error" :closable="false" show-icon class="feedback" />
            <div class="relation-fields">
              <el-form-item label="下属员工" required>
                <el-select v-model="candidateId" filterable placeholder="选择员工" :disabled="adding">
                  <el-option v-for="item in subordinateOptions" :key="item.id" :value="item.id" :disabled="!item.enabled"
                             :label="item.configuration.name + (item.enabled ? '' : '（已停用）')" />
                </el-select>
              </el-form-item>
              <el-form-item label="业务线">
                <el-select v-model="lineCode" clearable placeholder="不限业务线" :disabled="adding || !selectedCandidate">
                  <el-option v-for="line in lineOptions" :key="line.code" :value="line.code" :label="line.name" />
                </el-select>
              </el-form-item>
              <el-form-item label="职责说明">
                <el-input v-model="duty" maxlength="200" placeholder="写给双方看的职责说明，可不填" :disabled="adding" />
              </el-form-item>
            </div>
            <el-button type="primary" plain :loading="adding" :disabled="!selectedCandidate" native-type="submit">添加下属</el-button>
            <span class="section-hint relation-hint">下属须是你有权管理的员工；限定业务线时，这段关系只覆盖该业务线。</span>
          </el-form>
        </div>

        <div class="relation-group">
          <h4 class="group-title">上级</h4>
          <ul v-if="organization.superiors.length" class="relation-list">
            <li v-for="view in organization.superiors" :key="view.relationId" class="relation-item">
              <div class="relation-main">
                <span class="relation-name">{{ view.name }}</span>
                <el-tag v-if="!view.enabled" type="info" size="small">已停用</el-tag>
                <span class="relation-scope">范围 {{ relationScopeText(view) }}</span>
                <el-tag v-if="relationScopeUnavailable(view)" type="warning" size="small">不在该员工当前授权范围内</el-tag>
                <span v-if="view.duty" class="relation-duty">职责：{{ view.duty }}</span>
              </div>
              <el-button v-if="canEdit" link type="danger" :loading="relationBusyId === view.relationId" @click="removeRelation(view)">解除</el-button>
            </li>
          </ul>
          <p v-else class="section-hint">没有上级。上级关系在上级员工的配置页里添加，这里只展示和解除。</p>
        </div>

        <div class="relation-group">
          <h4 class="group-title">近期组织任务</h4>
          <el-table v-if="organization.tasks.length" :data="organization.tasks" size="small" class="task-table">
            <el-table-column label="方向" width="104"><template #default="{ row }">{{ orgTaskSubject(row) }}</template></el-table-column>
            <el-table-column label="对方" min-width="130">
              <template #default="{ row }">{{ row.counterpart.name }}<el-tag v-if="!row.counterpart.enabled" type="info" size="small" class="inline-tag">已停用</el-tag></template>
            </el-table-column>
            <el-table-column label="标题" min-width="220">
              <template #default="{ row }">
                <el-link v-if="row.conversationId && canOpenConversation" type="primary" @click="openConversation(row.conversationId)">{{ row.title }}</el-link>
                <span v-else>{{ row.title }}</span>
              </template>
            </el-table-column>
            <el-table-column label="范围" min-width="140"><template #default="{ row }">{{ row.scope ? scopeKey(row.scope) : '—' }}</template></el-table-column>
            <el-table-column label="状态" width="150">
              <template #default="{ row }">
                <el-tag :type="statusTagType(row.status)" size="small">{{ orgTaskStatusLabels[row.status as AgentOrgTaskView['status']] || row.status }}</el-tag>
                <el-tag v-if="row.overdue" type="danger" size="small" class="inline-tag">已逾期</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="结果摘要" min-width="220"><template #default="{ row }">{{ row.resultPreview || '—' }}</template></el-table-column>
            <el-table-column label="创建时间" width="170"><template #default="{ row }">{{ localTime(row.createdAt) }}</template></el-table-column>
          </el-table>
          <p v-else class="section-hint">还没有组织任务。上级在对话里派发任务、下属汇报后，会出现在这里。</p>
        </div>
      </template>
      <p v-else-if="agentReady && canEdit" class="section-hint">正在读取组织关系…</p>
    </section>
  </div>
</template>

<style scoped>
.agent-settings { display: grid; gap: 22px; }
.settings-meta { margin: 0; color: #6b7280; font-size: 12px; }
.settings-section { border: 1px solid #e4eaee; border-radius: 12px; padding: 18px 20px; background: #fff; }
.section-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 14px; flex-wrap: wrap; }
.section-head h3 { margin: 0; font-size: 15px; }
.section-hint { margin: 6px 0 0; color: #6b7280; font-size: 12px; }
.section-actions { display: flex; gap: 8px; }
.section-actions .el-button + .el-button { margin-left: 0; }
.schedule-instruction { margin: 0; white-space: pre-wrap; line-height: 1.65; }
.feedback { margin: 0 0 12px; }
.relation-group + .relation-group { margin-top: 18px; padding-top: 16px; border-top: 1px dashed #e4eaee; }
.group-title { margin: 0 0 10px; font-size: 13px; }
.relation-list { margin: 0; padding: 0; list-style: none; display: grid; gap: 8px; }
.relation-item { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; border: 1px solid #eef2f5; border-radius: 8px; background: #fafbfc; }
.relation-main { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; font-size: 13px; }
.relation-name { font-weight: 600; }
.relation-scope, .relation-duty { color: #6b7280; font-size: 12px; }
.relation-form { margin-top: 14px; }
.relation-fields { display: grid; grid-template-columns: 1.2fr 1fr 1.6fr; gap: 0 16px; }
.relation-form .el-select { width: 100%; }
.relation-hint { margin-left: 10px; }
.task-table { width: 100%; }
.inline-tag { margin-left: 6px; }
@media (max-width: 900px) { .relation-fields { grid-template-columns: 1fr; } }
</style>
