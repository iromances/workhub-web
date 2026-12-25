<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { bindAgentIntegrationIdentity, bindAgentIntegrationManually, fetchAgent, fetchAgentIntegrationBindings, fetchAgentIntegrationIdentities, fetchAgents, unbindAgentIntegrationIdentity } from '@/api/agent'
import { fetchSystemUsers } from '@/api/system'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentIntegrationBindingItem, AgentIntegrationIdentities, AgentIntegrationIdentity, AgentIntegrationUnmappedUser } from '@/types/agent'
import type { SysUser } from '@/types/system'
import { filterIntegrationBindings, integrationAccountLabel, integrationBindingStatusLabels, integrationBindingTagType, integrationIdentitySourceLabels, integrationOnlineText, integrationRunModeLabels, integrationStatusLabel, integrationUserLabel, isIntegrationUnsupported, manualBindAgents, manualBindFailure, manualBindRequest, validateManualBind } from './agentIntegration'
import { errorText, localTime } from './agentPresentation'

/**
 * Agent 接入管理（REQ-f28567e3 一期，Design §2.5）：全部绑定、平台用户与 WorkHub 账号的对应、试点期的手工绑定入口。
 * 菜单和页面入口由 agent:integration:manage 决定（路由守卫），没有这个权限时页面不发请求；各项校验都在服务端。
 * 地址带 ?agentId= 时（配置页「Agent 接入」分区的「手工绑定」入口）直接进「手工绑定」并选中该员工。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('agent:integration:manage'))
const canOpenAgent = computed(() => auth.hasPermission('agent:view'))
const requestedAgentId = computed(() => String(route.query.agentId || ''))
const activeTab = ref(requestedAgentId.value ? 'MANUAL' : 'BINDINGS')
/** 后端还没升级：接口不存在，返回 404。两个列表任一个遇到，整页就显示「暂不可用」。 */
const unsupported = ref(false)
let active = true
let initialized = false

// ---- 绑定列表 ----
const bindings = ref<AgentIntegrationBindingItem[]>([])
const bindingsLoading = ref(false)
const bindingsError = ref('')
const bindingKeyword = ref('')
const bindingStatus = ref('')
const filteredBindings = computed(() => filterIntegrationBindings(bindings.value, bindingKeyword.value, bindingStatus.value))
let bindingsEpoch = 0

async function loadBindings() {
  const epoch = ++bindingsEpoch
  bindingsLoading.value = true
  bindingsError.value = ''
  try {
    const result = await fetchAgentIntegrationBindings()
    if (epoch !== bindingsEpoch || !active) return
    bindings.value = result.items
  } catch (cause) {
    // 读取失败保留错误原因，不显示成「没有绑定」
    if (epoch !== bindingsEpoch) return
    bindings.value = []
    if (isIntegrationUnsupported(cause)) unsupported.value = true
    else bindingsError.value = errorText(cause)
  } finally { if (epoch === bindingsEpoch) bindingsLoading.value = false }
}

/** 从绑定列表进入该员工的配置页，Agent 接入状态在那里。 */
function openAgent(agentId: string) {
  if (canOpenAgent.value) void router.push({ name: 'agent-settings', params: { agentId } })
}

// ---- 账号对应 ----
const identities = ref<AgentIntegrationIdentities | null>(null)
const identitiesLoading = ref(false)
const identitiesError = ref('')
const mappingOpen = ref(false)
const mappingUser = ref<AgentIntegrationUnmappedUser | null>(null)
const mappingUsername = ref('')
const mappingError = ref('')
const mappingSaving = ref(false)
/**
 * WorkHub 账号的候选：下拉里按姓名或账号搜索（服务端一页最多 100 条）。
 * 读不到账号列表时（没有账号查看权限或服务异常）改成直接输入账号名。
 */
const accountOptions = ref<SysUser[]>([])
const accountsLoading = ref(false)
const accountsFailed = ref(false)
const mappedAccounts = computed(() => new Set(identities.value?.mapped.map(item => item.username) ?? []))
let identitiesEpoch = 0
let accountEpoch = 0

async function loadIdentities() {
  const epoch = ++identitiesEpoch
  identitiesLoading.value = true
  identitiesError.value = ''
  try {
    const result = await fetchAgentIntegrationIdentities()
    if (epoch !== identitiesEpoch || !active) return
    identities.value = result
  } catch (cause) {
    if (epoch !== identitiesEpoch) return
    identities.value = null
    if (isIntegrationUnsupported(cause)) unsupported.value = true
    else identitiesError.value = errorText(cause)
  } finally { if (epoch === identitiesEpoch) identitiesLoading.value = false }
}

async function searchAccounts(keyword: string) {
  const epoch = ++accountEpoch
  accountsLoading.value = true
  try {
    const result = await fetchSystemUsers({ keyword: keyword.trim() || undefined, page: 1, pageSize: 100 })
    if (epoch !== accountEpoch) return
    accountOptions.value = result.items
    accountsFailed.value = false
  } catch {
    if (epoch !== accountEpoch) return
    accountOptions.value = []
    accountsFailed.value = true
  } finally { if (epoch === accountEpoch) accountsLoading.value = false }
}

/** 账号选项的文字：显示名（账号名）；已停用或已对应给别的平台用户时标出来，这两类不能选。 */
function accountOptionLabel(user: SysUser): string {
  const note = user.status !== 'ACTIVE' ? '（已停用）' : mappedAccounts.value.has(user.userName) ? '（已对应）' : ''
  return integrationAccountLabel(user.displayName, user.userName) + note
}
function accountOptionDisabled(user: SysUser): boolean {
  return user.status !== 'ACTIVE' || mappedAccounts.value.has(user.userName)
}

function openMapping(user: AgentIntegrationUnmappedUser) {
  mappingUser.value = user
  mappingUsername.value = ''
  mappingError.value = ''
  // 账号候选在下拉展开时由远程搜索读取（首次关键字为空，取第一页）
  accountOptions.value = []
  accountsFailed.value = false
  mappingOpen.value = true
}

async function confirmMapping() {
  const user = mappingUser.value
  if (!user || mappingSaving.value) return
  const username = mappingUsername.value.trim()
  if (!username) {
    mappingError.value = '请选择或输入 WorkHub 账号名'
    return
  }
  mappingSaving.value = true
  mappingError.value = ''
  try {
    const identity = await bindAgentIntegrationIdentity(user.platformUserId, { username })
    ElMessage.success(`已把 ${integrationUserLabel(user.platformDisplayName, user.platformUserId)} 对应到 ${integrationAccountLabel(identity.userDisplayName, identity.username)}`)
    mappingOpen.value = false
    await loadIdentities()
  } catch (cause) { mappingError.value = errorText(cause) }
  finally { mappingSaving.value = false }
}

async function unmapIdentity(identity: AgentIntegrationIdentity) {
  try {
    await ElMessageBox.confirm(`取消后，${integrationUserLabel(identity.platformDisplayName, identity.platformUserId)} 在接入平台里 @ 数字员工时可能因对应不上账号被拒绝。确定取消与「${integrationAccountLabel(identity.userDisplayName, identity.username)}」的对应？`,
      '取消账号对应', { type: 'warning', confirmButtonText: '取消对应', cancelButtonText: '返回' })
    await unbindAgentIntegrationIdentity(identity.platformUserId)
    ElMessage.success('已取消对应')
    await loadIdentities()
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') ElMessage.error(errorText(cause))
  }
}

// ---- 试点期手工绑定 ----
const agents = ref<AgentDefinition[]>([])
const agentsLoading = ref(false)
const agentsError = ref('')
const manualAgentId = ref('')
const manualGateway = ref('')
/** 分身密钥只留在这次输入里：请求发出后、离开页面时清空，任何接口都不回显。 */
const manualToken = ref('')
const manualError = ref('')
const manualBusy = ref(false)
let agentsEpoch = 0
let agentsLoaded = false

/**
 * 手工绑定可选的员工：可见员工取前 100 名。requested 是地址里指定的员工，它可能不在前 100 名里，单独读一次、排在最前并预先选中；
 * 只在第一次打开这个页签时传入，之后的刷新不动当前的选择。
 */
async function loadAgents(requested = '') {
  const epoch = ++agentsEpoch
  agentsLoading.value = true
  agentsError.value = ''
  try {
    const [list, requestedAgent] = await Promise.allSettled([fetchAgents(1, 100), requested ? fetchAgent(requested) : Promise.resolve(null)])
    if (epoch !== agentsEpoch || !active) return
    const picked = requestedAgent.status === 'fulfilled' ? requestedAgent.value : null
    agents.value = manualBindAgents(list.status === 'fulfilled' ? list.value.items : [], picked)
    if (list.status === 'rejected') agentsError.value = `数字员工列表读取失败：${errorText(list.reason)}`
    else if (requested) agentsError.value = picked ? '' : '地址里指定的数字员工不可用，请重新选择'
    if (picked) manualAgentId.value = picked.id
  } finally { if (epoch === agentsEpoch) agentsLoading.value = false }
}

async function bindManually() {
  if (manualBusy.value) return
  const warning = manualAgentId.value ? validateManualBind(manualGateway.value, manualToken.value) : '请选择数字员工'
  if (warning) {
    manualError.value = warning
    return
  }
  const request = manualBindRequest(manualGateway.value, manualToken.value)
  // 密钥只随这一次请求提交：发出后即从输入框清掉，成败都不回显
  manualToken.value = ''
  manualBusy.value = true
  manualError.value = ''
  try {
    const view = await bindAgentIntegrationManually(manualAgentId.value, request)
    ElMessage.success(`已绑定平台 Agent「${view.binding?.platformAgentName || view.agentName}」`)
    manualAgentId.value = ''
    void loadBindings()
  } catch (cause) {
    manualError.value = manualBindFailure(cause, request.token, '绑定未完成，请核对接入地址和密钥后重试')
  } finally { manualBusy.value = false }
}

// ---- 进入、切换与刷新 ----
function refresh() {
  void loadBindings()
  void loadIdentities()
  if (agentsLoaded) void loadAgents()
}

/** 「手工绑定」里的员工列表到第一次打开这个页签时再读；刷新只更新选项，不动正在填写的表单。 */
function ensureAgents() {
  if (agentsLoaded || !canManage.value) return
  agentsLoaded = true
  void loadAgents(requestedAgentId.value)
}
// 离开「手工绑定」页签时清掉还没提交的密钥：密钥只在本次填写期间存在
watch(activeTab, tab => {
  if (tab === 'MANUAL') ensureAgents()
  else manualToken.value = ''
})

async function initialize() {
  if (!canManage.value) return
  await Promise.all([loadBindings(), loadIdentities()])
  initialized = true
  if (activeTab.value === 'MANUAL') ensureAgents()
}
onMounted(initialize)
onActivated(() => { active = true; if (initialized && canManage.value) refresh() })
onDeactivated(() => { active = false; manualToken.value = '' })
// 页面留着没卸载时权限发生了变化：拿到权限后再读取
watch(canManage, value => { if (value && !initialized) void initialize() })
</script>

<template>
  <div class="agent-integration-admin">
    <section class="page-card admin-card">
      <div class="page-header">
        <div><h2>Agent 接入管理</h2></div>
        <div v-if="canManage && !unsupported" class="header-actions">
          <el-button :loading="bindingsLoading || identitiesLoading" @click="refresh">刷新</el-button>
        </div>
      </div>

      <el-alert v-if="!canManage" title="仅持 agent:integration:manage 的管理员可管理 Agent 接入。" type="info" :closable="false" show-icon class="feedback" />
      <el-alert v-else-if="unsupported" title="暂不可用：当前后端版本未提供 Agent 接入管理。" type="info" :closable="false" show-icon class="feedback" />
      <el-tabs v-else v-model="activeTab">
        <el-tab-pane label="绑定" name="BINDINGS">
          <div class="filter-bar">
            <el-input v-model="bindingKeyword" clearable placeholder="按数字员工、归属人或平台 Agent 筛选" class="filter-keyword" />
            <el-select v-model="bindingStatus" class="filter-status">
              <el-option label="全部状态" value="" />
              <el-option v-for="(label, status) in integrationBindingStatusLabels" :key="status" :label="label" :value="status" />
            </el-select>
          </div>
          <el-alert v-if="bindingsError" :title="`绑定列表读取失败：${bindingsError}`" type="error" :closable="false" show-icon class="feedback" />
          <p v-else-if="bindingsLoading && !bindings.length" class="section-hint">正在读取绑定…</p>
          <el-table v-else v-loading="bindingsLoading" :data="filteredBindings" size="small" row-key="agentId">
            <el-table-column label="数字员工" min-width="150">
              <template #default="{ row }">
                <el-link v-if="canOpenAgent" type="primary" @click="openAgent(row.agentId)">{{ row.agentName }}</el-link>
                <span v-else>{{ row.agentName }}</span>
              </template>
            </el-table-column>
            <el-table-column label="归属人" min-width="110"><template #default="{ row }">{{ row.ownerDisplayName || row.ownerUserName || '—' }}</template></el-table-column>
            <el-table-column label="平台 Agent" min-width="170">
              <template #default="{ row }"><span>{{ row.platformAgentName }}</span><code class="integration-id">{{ row.platformAgentId }}</code></template>
            </el-table-column>
            <el-table-column label="运行方式" width="100"><template #default="{ row }">{{ integrationStatusLabel(integrationRunModeLabels, row.runMode) }}</template></el-table-column>
            <el-table-column label="状态" width="96">
              <template #default="{ row }"><el-tag :type="integrationBindingTagType(row.status)" size="small">{{ integrationStatusLabel(integrationBindingStatusLabels, row.status) }}</el-tag></template>
            </el-table-column>
            <el-table-column label="在线" width="80"><template #default="{ row }">{{ integrationOnlineText(row.runMode, row.online) }}</template></el-table-column>
            <el-table-column label="最近心跳" width="170"><template #default="{ row }">{{ localTime(row.lastHeartbeatAt) }}</template></el-table-column>
            <el-table-column label="开放给接入平台" width="130">
              <template #default="{ row }"><el-tag :type="row.shared ? 'success' : 'info'" size="small">{{ row.shared ? '已开放' : '未开放' }}</el-tag></template>
            </el-table-column>
            <el-table-column label="更新时间" width="170"><template #default="{ row }">{{ localTime(row.updatedAt) }}</template></el-table-column>
            <template #empty>还没有绑定。员工在接入平台新建分身后会自动接入，试点期也可以在「手工绑定」里绑定已有的平台 Agent。</template>
          </el-table>
        </el-tab-pane>

        <el-tab-pane label="账号对应" name="IDENTITIES">
          <el-alert v-if="identitiesError" :title="`账号对应读取失败：${identitiesError}`" type="error" :closable="false" show-icon class="feedback" />
          <p v-else-if="identitiesLoading && !identities" class="section-hint">正在读取账号对应…</p>
          <template v-else-if="identities">
            <div class="identity-group">
              <h4 class="group-title">待对应的平台用户</h4>
              <p class="section-hint">在接入平台里 @ 过数字员工、但对不上 WorkHub 账号的人，对应后才能使用。</p>
              <el-table v-if="identities.unmapped.length" v-loading="identitiesLoading" :data="identities.unmapped" size="small" row-key="platformUserId">
                <el-table-column label="平台用户" min-width="200">
                  <template #default="{ row }">
                    <span>{{ integrationUserLabel(row.platformDisplayName, row.platformUserId) }}</span>
                    <code v-if="row.platformDisplayName" class="integration-id">{{ row.platformUserId }}</code>
                  </template>
                </el-table-column>
                <el-table-column label="最近出现" width="170"><template #default="{ row }">{{ localTime(row.lastSeenAt) }}</template></el-table-column>
                <el-table-column label="任务数" width="90" prop="taskCount" />
                <el-table-column label="操作" width="110"><template #default="{ row }"><el-button link type="primary" @click="openMapping(row)">对应账号</el-button></template></el-table-column>
              </el-table>
              <p v-else class="section-hint">没有待对应的平台用户。</p>
            </div>

            <div class="identity-group">
              <h4 class="group-title">已对应</h4>
              <el-table v-if="identities.mapped.length" v-loading="identitiesLoading" :data="identities.mapped" size="small" row-key="platformUserId">
                <el-table-column label="平台用户" min-width="200">
                  <template #default="{ row }">
                    <span>{{ integrationUserLabel(row.platformDisplayName, row.platformUserId) }}</span>
                    <code v-if="row.platformDisplayName" class="integration-id">{{ row.platformUserId }}</code>
                  </template>
                </el-table-column>
                <el-table-column label="平台邮箱" min-width="180" show-overflow-tooltip><template #default="{ row }">{{ row.platformEmail || '—' }}</template></el-table-column>
                <el-table-column label="WorkHub 账号" min-width="170"><template #default="{ row }">{{ integrationAccountLabel(row.userDisplayName, row.username) }}</template></el-table-column>
                <el-table-column label="来源" width="110"><template #default="{ row }">{{ integrationStatusLabel(integrationIdentitySourceLabels, row.source) }}</template></el-table-column>
                <el-table-column label="对应时间" width="170"><template #default="{ row }">{{ localTime(row.boundAt) }}</template></el-table-column>
                <el-table-column label="操作" width="110"><template #default="{ row }"><el-button link type="danger" @click="unmapIdentity(row)">取消对应</el-button></template></el-table-column>
              </el-table>
              <p v-else class="section-hint">还没有对应关系。</p>
            </div>
          </template>
        </el-tab-pane>

        <el-tab-pane label="手工绑定" name="MANUAL">
          <p class="section-hint">试点期使用：平台侧「新建即接入」上线后停用。</p>
          <el-alert v-if="agentsError" :title="agentsError" type="error" :closable="false" show-icon class="feedback" />
          <el-form class="manual-form" label-width="96px" :disabled="manualBusy" @submit.prevent="bindManually">
            <el-form-item label="数字员工" required>
              <el-select v-model="manualAgentId" filterable :loading="agentsLoading" placeholder="选择要绑定到平台 Agent 的数字员工" class="manual-field">
                <el-option v-for="item in agents" :key="item.id" :value="item.id" :label="item.configuration.name + (item.enabled ? '' : '（已停用）')" />
              </el-select>
            </el-form-item>
            <el-form-item label="接入地址" required>
              <el-input v-model="manualGateway" maxlength="255" autocomplete="off" placeholder="在接入平台的分身页面查看，形如 http://<接入平台地址>/agent/v1" class="manual-field" />
            </el-form-item>
            <el-form-item label="接入密钥" required>
              <el-input v-model="manualToken" type="password" autocomplete="new-password" placeholder="在接入平台的分身页面获取；提交后不回显" class="manual-field" />
            </el-form-item>
            <el-alert v-if="manualError" :title="manualError" type="error" :closable="false" show-icon class="feedback" />
            <el-button type="primary" :loading="manualBusy" native-type="submit">绑定</el-button>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </section>

    <el-dialog v-model="mappingOpen" title="对应 WorkHub 账号" width="520px">
      <el-form label-width="110px" @submit.prevent="confirmMapping">
        <el-form-item label="平台用户">
          <span>{{ mappingUser ? integrationUserLabel(mappingUser.platformDisplayName, mappingUser.platformUserId) : '—' }}</span>
          <code v-if="mappingUser?.platformDisplayName" class="integration-id">{{ mappingUser.platformUserId }}</code>
        </el-form-item>
        <el-form-item label="WorkHub 账号" required>
          <el-select
            v-if="!accountsFailed" v-model="mappingUsername" filterable remote :remote-method="searchAccounts" :loading="accountsLoading"
            placeholder="输入姓名或账号搜索并选择" class="account-select"
          >
            <el-option v-for="user in accountOptions" :key="user.id" :value="user.userName" :label="accountOptionLabel(user)" :disabled="accountOptionDisabled(user)" />
          </el-select>
          <template v-else>
            <el-input v-model="mappingUsername" placeholder="输入 WorkHub 账号名" class="account-select" />
            <p class="section-hint">账号列表读取失败，可以直接输入账号名。</p>
          </template>
        </el-form-item>
        <el-alert v-if="mappingError" :title="mappingError" type="error" :closable="false" show-icon class="feedback" />
      </el-form>
      <template #footer>
        <el-button @click="mappingOpen = false">取消</el-button>
        <el-button type="primary" :loading="mappingSaving" @click="confirmMapping">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.agent-integration-admin { display: grid; gap: 20px; }
.admin-card { padding: 22px; }
.page-header { align-items: center; gap: 12px; }
.header-actions { display: flex; gap: 8px; }
h2 { margin: 0; }
.section-hint { margin: 6px 0 0; color: #6b7280; font-size: 12px; }
.feedback { margin: 0 0 12px; }
.filter-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.filter-keyword { width: 320px; }
.filter-status { width: 140px; }
.integration-id { margin-left: 8px; color: #6b7280; font-size: 12px; }
.identity-group + .identity-group { margin-top: 18px; padding-top: 16px; border-top: 1px dashed #e4eaee; }
.group-title { margin: 0; font-size: 13px; }
.identity-group .section-hint { margin: 4px 0 10px; }
.manual-form { max-width: 640px; margin-top: 12px; }
.manual-field, .account-select { width: 100%; }
@media (max-width: 800px) { .admin-card { padding: 14px; } }
</style>
