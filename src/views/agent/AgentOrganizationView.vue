<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { addAgentSubordinate, fetchAgent, fetchAgentOptions, fetchAgentOrganization, fetchAgents, removeAgentRelation } from '@/api/agent'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentOptions, AgentOrganization, AgentOrgTaskView, AgentRelationView } from '@/types/agent'
import { businessLineOptions, initialOrganizationAgent, orgTaskStatusLabels, orgTaskSubject, relationScopeText, relationScopeUnavailable, scopeText, subordinateCandidates, subordinateRequest } from './agentOrganization'
import { errorText, localTime } from './agentPresentation'

/**
 * 组织关系（REQ-16c4487d）：从员工配置页移出来的独立菜单，与「数字员工」并列，都挂在「Agent团队」目录下。
 * 说明员工之间的责任分工：顶部选员工，下面是该员工的下属、上级与近期组织任务；校验与权限在服务端，
 * 可见性同员工详情（归属人或 agent:manage）。带 ?agentId= 进入时选中该员工（配置页的入口就是这样跳来的），
 * 没带或该员工不在可见列表里时选列表第一个，选中结果写回地址。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('agent:manage'))
const canOpenConversation = computed(() => auth.hasPermission('agent:task:view'))
const agentId = computed(() => String(route.query.agentId || ''))
const agent = ref<AgentDefinition | null>(null)
const isOwner = computed(() => !!agent.value && agent.value.ownerName === auth.userName)
/** 与原配置页区块同一口径：员工归属人或持 agent:manage 才读取和维护组织关系。 */
const canEdit = computed(() => canManage.value || isOwner.value)
let active = true
let initialized = false
/** 可见员工列表是否已读到。地址里的员工要等列表就绪后再读，才知道它在不在可见列表里。 */
let listReady = false

// ---- 员工列表与选项 ----
const agents = ref<AgentDefinition[]>([])
const options = ref<AgentOptions>({ providers: [], scopes: [] })
const agentsLoading = ref(false)
const agentsError = ref('')
const optionsError = ref('')
let listEpoch = 0

const selectedId = computed({
  get: () => agentId.value,
  set: (value: string) => { void router.replace({ name: 'agent-organization', query: { agentId: value } }) },
})

async function loadAgents() {
  const epoch = ++listEpoch
  agentsLoading.value = true
  agentsError.value = ''
  try {
    const [list, agentOptions] = await Promise.allSettled([fetchAgents(1, 100), fetchAgentOptions()])
    if (epoch !== listEpoch || !active) return
    // 业务线选项读不到不影响查看关系：添加下属时仍可以不限定业务线
    if (agentOptions.status === 'fulfilled') {
      options.value = agentOptions.value
      optionsError.value = ''
    } else {
      optionsError.value = errorText(agentOptions.reason)
    }
    if (list.status === 'rejected') {
      agentsError.value = errorText(list.reason)
      return
    }
    agents.value = list.value.items
    listReady = true
    const selected = initialOrganizationAgent(agents.value, agentId.value)
    if (selected !== agentId.value) {
      // 换了员工：由 agentId 的监听去读取
      await router.replace({ name: 'agent-organization', query: selected ? { agentId: selected } : {} })
    } else {
      await loadAgent()
    }
  } finally {
    if (epoch === listEpoch) agentsLoading.value = false
  }
}

// ---- 当前员工与它的组织关系 ----
const organization = ref<AgentOrganization | null>(null)
const organizationError = ref('')
const organizationLoading = ref(false)
const agentError = ref('')
const relationBusyId = ref('')
const candidateId = ref('')
const lineCode = ref('')
const duty = ref('')
const adding = ref(false)
const addError = ref('')
let agentEpoch = 0
let organizationEpoch = 0
// 外壳不再提供员工：这里自己读，员工就绪后再读组织关系
const agentReady = computed(() => !!agent.value && agent.value.id === agentId.value)
const selectedCandidate = computed(() => agents.value.find(item => item.id === candidateId.value) || null)
const lineOptions = computed(() => selectedCandidate.value ? businessLineOptions(selectedCandidate.value, options.value) : [])
const subordinateOptions = computed(() => subordinateCandidates(agents.value, agentId.value))

function resetForm() {
  candidateId.value = ''
  lineCode.value = ''
  duty.value = ''
  addError.value = ''
}
watch(candidateId, () => { lineCode.value = '' })

async function loadOrganization() {
  if (!agentReady.value || !canEdit.value) return
  const epoch = ++organizationEpoch
  organizationLoading.value = true
  try {
    const result = await fetchAgentOrganization(agentId.value)
    if (epoch !== organizationEpoch || !active) return
    organization.value = result
    organizationError.value = ''
  } catch (cause) {
    // 读取失败保留错误原因，不显示成「没有关系」
    if (epoch !== organizationEpoch) return
    organizationError.value = errorText(cause)
  } finally { if (epoch === organizationEpoch) organizationLoading.value = false }
}

async function loadAgent() {
  // 换员工：上一名员工迟到的响应（含它的组织关系）一律丢弃
  const epoch = ++agentEpoch
  organizationEpoch++
  const id = agentId.value
  // 换员工时清掉上一名员工的显示和表单；刷新同一员工时保留，避免闪动
  if (agent.value?.id !== id) {
    agent.value = null
    organization.value = null
    resetForm()
  }
  organizationError.value = ''
  organizationLoading.value = false
  agentError.value = ''
  if (!id) return
  try {
    const result = await fetchAgent(id)
    if (epoch !== agentEpoch || !active) return
    agent.value = result
    // 非归属人且无 agent:manage 只给只读提示，不读取组织关系
    if (!(canManage.value || result.ownerName === auth.userName)) return
    await loadOrganization()
  } catch (cause) {
    if (epoch === agentEpoch) agentError.value = errorText(cause)
  }
}
// 列表就绪后地址里的员工才变化时读取；首次进入和刷新由 loadAgents 在列表就绪后触发
watch(agentId, () => { if (listReady) void loadAgent() })

async function addSubordinate() {
  addError.value = ''
  if (!selectedCandidate.value) {
    addError.value = '请选择要添加的下属员工'
    return
  }
  adding.value = true
  try {
    await addAgentSubordinate(agentId.value, subordinateRequest(selectedCandidate.value.id, lineCode.value, duty.value))
    resetForm()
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
function refresh() {
  void loadAgents()
}

async function initialize() {
  await loadAgents()
  initialized = true
}
onMounted(initialize)
onActivated(() => { active = true; if (initialized) void loadAgents() })
onDeactivated(() => { active = false })
</script>

<template>
  <div class="agent-organization">
    <section class="page-card organization-card">
      <div class="page-header">
        <div class="header-main">
          <h2>组织关系</h2>
          <p class="description">
            说明员工之间的责任分工：上级可以读取直接下属的巡检报告、向下属派发任务并收到结果回报，下属可以向上级汇报。关系不改变员工自身的业务线；
            跨归属人的关系由持 agent:manage 的管理员配置。
          </p>
        </div>
        <div class="header-actions">
          <el-select v-model="selectedId" filterable placeholder="选择数字员工" :loading="agentsLoading" :disabled="!agents.length" class="agent-select">
            <el-option v-for="item in agents" :key="item.id" :value="item.id" :label="item.configuration.name + (item.enabled ? '' : '（已停用）')" />
          </el-select>
          <el-button :loading="agentsLoading || organizationLoading" @click="refresh">刷新</el-button>
        </div>
      </div>

      <el-alert v-if="agentsError" :title="`数字员工列表读取失败：${agentsError}`" type="error" :closable="false" show-icon class="feedback" />
      <p v-else-if="agentsLoading && !agents.length" class="section-hint">正在读取数字员工列表…</p>
      <p v-else-if="!agents.length" class="section-hint">没有可查看的数字员工。</p>

      <template v-if="agentId">
        <p v-if="agentReady && !canEdit" class="section-hint">仅员工归属人或管理员可查看和维护组织关系。</p>
        <el-alert v-else-if="agentError" :title="`员工读取失败：${agentError}`" type="error" :closable="false" show-icon class="feedback" />
        <el-alert v-else-if="organizationError" :title="`组织关系读取失败：${organizationError}`" type="error" :closable="false" show-icon class="feedback" />
        <template v-else-if="organization">
          <el-alert v-if="optionsError" :title="`业务线选项读取失败：${optionsError}。添加下属时暂只能选择不限业务线。`" type="warning" :closable="false" show-icon class="feedback" />
          <div class="relation-group">
            <h4 class="group-title">下属</h4>
            <ul v-if="organization.subordinates.length" class="relation-list">
              <li v-for="view in organization.subordinates" :key="view.relationId" class="relation-item">
                <div class="relation-main">
                  <span class="relation-name">{{ view.name }}</span>
                  <el-tag v-if="!view.enabled" type="info" size="small">已停用</el-tag>
                  <span class="relation-scope">业务线 {{ relationScopeText(view, options.scopes) }}</span>
                  <el-tag v-if="relationScopeUnavailable(view)" type="warning" size="small">不在该员工当前的业务线里</el-tag>
                  <span v-if="view.duty" class="relation-duty">职责：{{ view.duty }}</span>
                </div>
                <el-button link type="danger" :loading="relationBusyId === view.relationId" @click="removeRelation(view)">解除</el-button>
              </li>
            </ul>
            <p v-else class="section-hint">还没有下属。</p>

            <el-form class="relation-form" label-width="80px" @submit.prevent="addSubordinate">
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
                    <el-option v-for="line in lineOptions" :key="line.code" :value="line.code" :label="businessLineLabel(line.code, line.name)" />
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
                  <span class="relation-scope">业务线 {{ relationScopeText(view, options.scopes) }}</span>
                  <el-tag v-if="relationScopeUnavailable(view)" type="warning" size="small">不在该员工当前的业务线里</el-tag>
                  <span v-if="view.duty" class="relation-duty">职责：{{ view.duty }}</span>
                </div>
                <el-button link type="danger" :loading="relationBusyId === view.relationId" @click="removeRelation(view)">解除</el-button>
              </li>
            </ul>
            <p v-else class="section-hint">没有上级。上级关系由上级员工添加：在上方切换到上级员工后添加下属，这里只展示和解除。</p>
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
              <el-table-column label="范围" min-width="140"><template #default="{ row }">{{ row.scope ? scopeText(row.scope.businessLineCode, row.scope.environmentCode, options.scopes) : '—' }}</template></el-table-column>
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
        <p v-else-if="!agentReady" class="section-hint">正在读取员工信息…</p>
        <p v-else class="section-hint">正在读取组织关系…</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.agent-organization { display: grid; gap: 20px; }
.organization-card { padding: 22px; }
.page-header { align-items: flex-start; flex-wrap: wrap; }
.header-main { flex: 1; min-width: 0; }
.header-actions { display: flex; flex-shrink: 0; gap: 8px; }
.header-actions .el-button + .el-button { margin-left: 0; }
.agent-select { width: 240px; }
h2 { margin: 0; }
.description { margin: 8px 0 0; color: #6b7280; font-size: 13px; }
.section-hint { margin: 6px 0 0; color: #6b7280; font-size: 12px; }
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
@media (max-width: 900px) { .relation-fields { grid-template-columns: 1fr; } .header-actions { width: 100%; } .agent-select { flex: 1; } }
@media (max-width: 800px) { .organization-card { padding: 14px; } }
</style>
