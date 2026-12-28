<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createAgentA2aCredential, createAgentA2aSkill, deleteAgentA2aSkill, fetchAgentA2aCredentials, fetchAgentA2aService,
  fetchAgentA2aSkills, fetchAgentA2aTasks, revokeAgentA2aCredential, saveAgentA2aService, setAgentA2aServiceEnabled,
  updateAgentA2aSkill,
} from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentOptions } from '@/types/agent'
import type { A2aCredentialView, A2aScope, A2aServiceView, A2aSkillView, A2aTaskView } from '@/types/agentA2a'
import { copyTextToClipboard } from '@/views/system/userManagement'
import { scopeText } from './agentOrganization'
import { errorText, localTime } from './agentPresentation'
import {
  MAX_INPUT_BYTES_MAX, MAX_INPUT_BYTES_MIN, byteSize, cardPreview, cardSkillIds, credentialRequest, credentialServiceText,
  credentialState, credentialStateLabels, credentialTagType, emptyCredentialForm, emptyServiceForm, emptySkillForm, intentKeys, modeLabels,
  scopeKey, serviceForm, serviceFormDirty, serviceRequest, skillCreateRequest, skillFields, skillFormFromView,
  skillUpdateRequest, taskDirectionLabels, taskErrorReasonLabels, taskStatusLabels, taskSummary, taskTagType, useOneTimeSecret,
} from './agentA2a'
import type { CredentialForm, ServiceForm, SkillForm } from './agentA2a'

/**
 * 员工配置页的第四个区块「A2A 服务」（REQ-79894896）：服务设置、结构化技能、调用凭据与近期入站任务。
 * 页面只收集与展示：权限、开启条件、约定与规则都由服务端校验，失败原因用服务端提示；约定文本在保存前本地试解析。
 * 只读条件与配置页一致（归属人或持 agent:manage）。凭据明文只在创建后展示一次，关闭对话框即清除。
 */
const props = defineProps<{ agent: AgentDefinition; lineScopes?: AgentOptions['scopes']; disabled?: boolean }>()
const auth = useAuthStore()
/** 近期任务默认取最近 10 条，总数更多时用分页器翻看。 */
const TASK_PAGE_SIZE = 10

const service = shallowRef<A2aServiceView | null>(null)
const serviceError = ref('')
const serviceLoading = ref(false)
const form = ref<ServiceForm>(emptyServiceForm(''))
const saveError = ref('')
const skills = shallowRef<A2aSkillView[]>([])
const skillsError = ref('')
const credentials = shallowRef<A2aCredentialView[]>([])
const credentialsError = ref('')
const tasks = shallowRef<A2aTaskView[]>([])
const tasksError = ref('')
const taskPage = ref(1)
const taskTotal = ref(0)
const detailsLoading = ref(false)
/** 进行中的动作名；同一时间只提交一个写入。 */
const busy = ref('')
const secret = useOneTimeSecret()

const dirty = computed(() => !!service.value && serviceFormDirty(form.value, service.value, auth.userName))
/** 业务线名称的对照，由配置页随员工选项带入；没有时范围写「编码/环境」。 */
const lines = computed(() => props.lineScopes ?? [])
/** 本服务的内部标识：凭据清单里据此把本服务写成「本服务」，新建凭据时默认选中。 */
const ownServiceId = computed(() => service.value?.serviceId ?? null)
/** 范围候选项来自服务端；服务当前的范围已不在清单里（例如业务线停用）时补一项，保存时原样回传。 */
const scopeOptions = computed<A2aScope[]>(() => {
  const current = service.value
  if (!current) return []
  const scopes = current.options.scopes
  const own = current.scope
  return own && !scopes.some(item => scopeKey(item) === scopeKey(own)) ? [own, ...scopes] : scopes
})

/** 请求键跟随业务意图：内容不变的重试沿用原键，服务端据此去重；写入成功或内容变化后换新键。 */
const keys = intentKeys()

/** 读取绑定当前这一次加载；刷新或离开页面后，迟到的响应一律丢弃。 */
let epoch = 0
let dormant = false

async function loadSkills(current: number) {
  try {
    const rows = await fetchAgentA2aSkills(props.agent.id)
    if (current === epoch) { skills.value = rows; skillsError.value = '' }
  } catch (cause) { if (current === epoch) skillsError.value = errorText(cause) }
}
async function loadCredentials(current: number) {
  try {
    const rows = await fetchAgentA2aCredentials(props.agent.id)
    if (current === epoch) { credentials.value = rows; credentialsError.value = '' }
  } catch (cause) { if (current === epoch) credentialsError.value = errorText(cause) }
}
async function loadTasks(page: number, current: number) {
  taskPage.value = page
  try {
    const result = await fetchAgentA2aTasks(props.agent.id, { page, size: TASK_PAGE_SIZE })
    if (current === epoch) { tasks.value = result.items; taskTotal.value = result.total; tasksError.value = '' }
  } catch (cause) { if (current === epoch) tasksError.value = errorText(cause) }
}
function clearDetails() {
  skills.value = []
  credentials.value = []
  tasks.value = []
  taskTotal.value = 0
  taskPage.value = 1
  skillsError.value = credentialsError.value = tasksError.value = ''
}
async function loadDetails() {
  const current = epoch
  detailsLoading.value = true
  // 三份清单各自报错：一份读不到不影响其余的显示
  await Promise.all([loadSkills(current), loadCredentials(current), loadTasks(taskPage.value, current)])
  if (current === epoch) detailsLoading.value = false
}

/** 读取服务设置；已建立时一并读取技能、凭据与近期任务。读取失败显示服务端的原因，不显示成「未配置」。 */
async function loadService() {
  const current = ++epoch
  // 刷新同一员工时保留正在填写的表单，不覆盖未保存的修改
  const keepDraft = dirty.value
  serviceLoading.value = true
  try {
    const view = await fetchAgentA2aService(props.agent.id)
    if (current !== epoch) return
    service.value = view
    if (!keepDraft) form.value = serviceForm(view, auth.userName)
    serviceError.value = ''
    saveError.value = ''
    if (view.configured) { await loadDetails(); return }
  } catch (cause) {
    if (current !== epoch) return
    serviceError.value = errorText(cause)
    // 刷新失败时保留已显示的设置与正在填写的表单，只提示原因；第一次就读不到时没有可显示的内容
    if (!service.value) clearDetails()
    return
  } finally {
    if (current === epoch) serviceLoading.value = false
  }
  if (current === epoch) clearDetails()
}

/** 写接口都返回最新的服务设置；保存后表单按服务端返回的值回填，去掉首尾空白这类差异。 */
function applySaved(view: A2aServiceView) {
  service.value = view
  form.value = serviceForm(view, auth.userName)
}

async function saveService() {
  const view = service.value
  if (!view || busy.value || props.disabled) return
  const draft = serviceRequest(form.value, view)
  if (!draft.ok) { saveError.value = draft.error; return }
  const action = 'service'
  const requestKey = keys.key(action, draft.request)
  busy.value = action
  saveError.value = ''
  try {
    const saved = await saveAgentA2aService(props.agent.id, { ...draft.request, requestKey })
    keys.done(action)
    applySaved(saved)
    ElMessage.success(view.configured ? '服务设置已保存' : '服务设置已保存，服务码已生成')
    // 首次保存后才能读取技能、凭据与任务
    if (!view.configured) { clearDetails(); await loadDetails() }
  } catch (cause) {
    // 版本冲突等原因以服务端提示为准；点「刷新」读到最新版本，未保存的输入会保留
    saveError.value = errorText(cause)
  } finally { busy.value = '' }
}

/** 开启或停用。开启的条件由服务端逐项校验，原因在提示里；表单有未保存的修改时开关不可用。 */
async function toggleService() {
  if (!service.value?.configured || service.value.version == null || busy.value || props.disabled || dirty.value) return
  const enabling = !service.value.enabled
  if (!enabling) {
    try {
      await ElMessageBox.confirm('停用后服务地址与 Agent Card 立即不可访问，尚未开始的入站任务会按失败收尾。确认停用？', '停用 A2A 服务', { type: 'warning' })
    } catch { return }
  }
  const view = service.value
  if (!view?.configured || view.version == null || busy.value) return
  const action = enabling ? 'enable' : 'disable'
  const body = { expectedVersion: view.version }
  const requestKey = keys.key(action, body)
  busy.value = action
  try {
    const saved = await setAgentA2aServiceEnabled(props.agent.id, enabling, { ...body, requestKey })
    keys.done(action)
    applySaved(saved)
    ElMessage.success(enabling ? 'A2A 服务已开启' : 'A2A 服务已停用')
  } catch (cause) {
    ElMessage.error(errorText(cause))
    // 版本过期等失败后重新读取，拿到最新版本号再试
    void loadService()
  } finally { busy.value = '' }
}

// ---- 结构化技能 ----
const skillDialog = ref(false)
const editingSkill = shallowRef<A2aSkillView | null>(null)
const skillForm = ref<SkillForm>(emptySkillForm())
const skillError = ref('')

function openSkillDialog(skill?: A2aSkillView) {
  editingSkill.value = skill ?? null
  skillForm.value = skill ? skillFormFromView(skill) : emptySkillForm()
  skillError.value = ''
  skillDialog.value = true
}

async function saveSkill() {
  const existing = editingSkill.value
  if (busy.value || props.disabled) return
  // 两份约定在保存前本地试解析；不合规时不发请求，原因显示在对话框里
  const draft = skillFields(skillForm.value, existing ?? undefined)
  if (!draft.ok) { skillError.value = draft.error; return }
  const skillId = existing?.skillId ?? skillForm.value.skillId
  const action = existing ? `skill:update:${skillId}` : 'skill:create'
  const body = () => existing
    ? skillUpdateRequest(existing.version, draft.request)
    : skillCreateRequest(skillId, draft.request)
  const requestKey = keys.key(action, body())
  busy.value = 'skill'
  skillError.value = ''
  try {
    skills.value = existing
      ? await updateAgentA2aSkill(props.agent.id, existing.skillId, { ...skillUpdateRequest(existing.version, draft.request), requestKey })
      : await createAgentA2aSkill(props.agent.id, { ...skillCreateRequest(skillId, draft.request), requestKey })
    keys.done(action)
    skillDialog.value = false
    ElMessage.success(existing ? '技能已保存' : '技能已创建')
  } catch (cause) { skillError.value = errorText(cause) } finally { busy.value = '' }
}

async function removeSkill(skill: A2aSkillView) {
  if (busy.value || props.disabled) return
  try {
    await ElMessageBox.confirm(`删除技能「${skill.name}」（${skill.skillId}）后，外部调用方不能再按它提交结构化任务。确认删除？`, '删除结构化技能', { type: 'warning' })
  } catch { return }
  const action = `skill:delete:${skill.skillId}`
  const body = { expectedVersion: skill.version }
  const requestKey = keys.key(action, body)
  busy.value = action
  try {
    skills.value = await deleteAgentA2aSkill(props.agent.id, skill.skillId, { ...body, requestKey })
    keys.done(action)
    ElMessage.success('技能已删除')
  } catch (cause) {
    ElMessage.error(errorText(cause))
    void loadSkills(epoch)
  } finally { busy.value = '' }
}

// ---- 调用凭据 ----
const credentialDialog = ref(false)
const credentialForm = ref<CredentialForm>(emptyCredentialForm(null))
const credentialError = ref('')

function openCredentialDialog() {
  credentialForm.value = emptyCredentialForm(ownServiceId.value)
  credentialError.value = ''
  credentialDialog.value = true
}

async function createCredential() {
  if (busy.value || props.disabled) return
  const own = ownServiceId.value
  if (own && !credentialForm.value.serviceIds.includes(own)) { credentialError.value = '可访问的服务须包含本服务'; return }
  const draft = credentialRequest(credentialForm.value)
  if (!draft.ok) { credentialError.value = draft.error; return }
  const action = 'credential'
  const requestKey = keys.key(action, draft.request)
  const ticket = secret.ticket()
  busy.value = action
  credentialError.value = ''
  try {
    const result = await createAgentA2aCredential(props.agent.id, { ...draft.request, requestKey })
    keys.done(action)
    credentialDialog.value = false
    // 离开页面后迟到的响应不再展示明文；凭据已建好，清单里能看到并可以吊销
    if (!secret.reveal(result, ticket)) ElMessage.warning('凭据已创建，但页面已离开，明文没有展示。请吊销它后重新创建')
    await loadCredentials(epoch)
  } catch (cause) { credentialError.value = errorText(cause) } finally { busy.value = '' }
}

async function revokeCredential(row: A2aCredentialView) {
  if (busy.value || props.disabled || row.revokedAt) return
  try {
    await ElMessageBox.confirm(`吊销「${row.name}」（${row.tokenPrefix}）后，使用此凭据的调用方将立即无法访问。确认吊销？`, '吊销调用凭据', { type: 'warning' })
  } catch { return }
  const action = `revoke:${row.id}`
  busy.value = action
  try {
    credentials.value = await revokeAgentA2aCredential(props.agent.id, row.id, { requestKey: keys.key(action, { id: row.id }) })
    keys.done(action)
    // 正在展示的明文属于这条凭据时一并清除
    if (secret.issued.value?.credential.id === row.id) secret.dismiss()
    ElMessage.success('凭据已吊销')
  } catch (cause) { ElMessage.error(errorText(cause)) } finally { busy.value = '' }
}

// ---- 近期任务 ----
function refreshTasks() { void loadTasks(taskPage.value, epoch) }
function changeTaskPage(page: number) { void loadTasks(page, epoch) }

async function copy(text: string, done: string) {
  try {
    await copyTextToClipboard(text)
    ElMessage.success(done)
  } catch {
    ElMessage.warning('浏览器不允许访问剪贴板，请选中内容后手动复制')
  }
}

function reloadAll() { void loadService() }
onMounted(reloadAll)
onActivated(() => { if (dormant) { dormant = false; reloadAll() } })
// 页面被 KeepAlive 停用或卸载：丢弃在途的读取，并清除还没关闭的明文
onDeactivated(() => { dormant = true; epoch++; secret.dismiss() })
onBeforeUnmount(() => { epoch++; secret.dismiss() })
// 切换账号后不再展示上一次创建的明文
watch([() => auth.token, () => auth.userName], () => secret.dismiss(), { flush: 'sync' })
// 基本配置保存后，员工的授权范围或启停可能变化：重读服务设置，刷新可选项
watch([() => props.agent.version, () => props.agent.enabled], () => { if (!dormant) void loadService() })
</script>

<template>
  <div v-loading="serviceLoading" class="a2a">
    <el-alert v-if="serviceError" type="error" :closable="false" show-icon class="feedback" :title="`A2A 服务读取失败：${serviceError}`">
      <template v-if="!service" #default>
        <el-button link type="primary" @click="reloadAll">重试</el-button>
      </template>
    </el-alert>

    <template v-if="service">
      <el-alert v-if="!service.options.entryEnabled" title="对外入口未打开，服务暂不可访问" type="info" :closable="false" show-icon class="feedback" />

      <section class="a2a-group">
        <div class="group-head">
          <h4 class="group-title">服务设置</h4>
          <el-button :loading="serviceLoading" @click="reloadAll">刷新</el-button>
        </div>
        <div class="inline">
          <span class="inline-label">启用服务</span>
          <el-switch :model-value="service.enabled" :disabled="disabled || !service.configured || dirty || !!busy"
            :loading="busy === 'enable' || busy === 'disable'" aria-label="启用 A2A 服务" @change="toggleService" />
          <el-tag :type="service.enabled ? 'success' : 'info'" size="small">{{ service.enabled ? '已开启' : service.configured ? '已停用' : '未配置' }}</el-tag>
          <span v-if="!service.configured" class="field-hint">保存服务设置后可以开启，首次保存会生成服务码。</span>
          <span v-else-if="dirty" class="field-hint">有未保存的修改，请先保存再开启或停用。</span>
          <span v-else-if="!service.enabled" class="field-hint">开启后对外提供服务地址与 Agent Card。</span>
        </div>
        <div v-if="service.enabled && service.serviceUrl" class="inline">
          <span class="inline-label">服务地址</span>
          <code>{{ service.serviceUrl }}</code>
          <el-button link type="primary" @click="copy(service.serviceUrl, '服务地址已复制')">复制</el-button>
          <details v-if="service.card" class="card">
            <summary>Agent Card 预览（对外公开）</summary>
            <p class="field-hint">技能　{{ cardSkillIds(service.card).join('、') || '无' }}</p>
            <pre>{{ cardPreview(service.card) }}</pre>
          </details>
        </div>
        <div v-if="service.configured && service.serviceId" class="inline">
          <span class="inline-label">服务标识</span>
          <code>{{ service.serviceId }}</code>
          <el-button link type="primary" @click="copy(service.serviceId, '服务标识已复制')">复制</el-button>
          <span class="field-hint">给其他员工的服务新建调用凭据、要一并放行本服务时，填这个标识。</span>
        </div>
        <el-alert v-if="saveError" :title="saveError" type="error" :closable="false" show-icon class="feedback" />
        <el-form label-width="120px" :disabled="disabled || !!busy" class="service-form" @submit.prevent="saveService">
          <el-form-item label="经办人" required>
            <el-input v-model="form.operatorUser" maxlength="100" placeholder="持 agent:task:operate 的在用用户名" />
          </el-form-item>
          <el-form-item label="范围" required>
            <el-select v-model="form.scope" filterable placeholder="选择一个业务线与环境" no-data-text="该员工没有可选的授权范围">
              <el-option v-for="item in scopeOptions" :key="scopeKey(item)" :value="scopeKey(item)"
                :label="scopeText(item.businessLineCode, item.environmentCode, lines)" />
            </el-select>
          </el-form-item>
          <el-form-item label="模式">
            <el-checkbox v-model="form.allowText">文本</el-checkbox>
            <el-checkbox v-model="form.allowData">结构化</el-checkbox>
            <span class="field-hint">至少开放一种模式才能开启，由服务端在开启时校验。</span>
          </el-form-item>
          <el-form-item label="放行工具">
            <el-select v-model="form.allowedTools" multiple filterable clearable collapse-tags collapse-tags-tooltip no-data-text="没有可放行的只读工具"
              placeholder="默认不放行任何工具">
              <el-option v-for="tool in service.options.tools" :key="tool.name" :value="tool.name" :label="tool.name">
                <span>{{ tool.name }}</span><span class="option-hint">{{ tool.description }}</span>
              </el-option>
            </el-select>
          </el-form-item>
          <el-form-item label="阻塞等待时限">
            <el-input-number v-model="form.blockingWaitSeconds" :min="1" :max="60" :step="1" />
            <span class="unit">秒。外部调用不要求立即返回时，最多等待这么久。</span>
          </el-form-item>
          <el-form-item v-if="!disabled">
            <el-button type="primary" :loading="busy === 'service'" native-type="submit">{{ service.configured ? '保存设置' : '保存并生成服务码' }}</el-button>
          </el-form-item>
        </el-form>
      </section>

      <p v-if="!service.configured" class="field-hint">保存服务设置后，可以维护结构化技能与调用凭据。</p>
      <template v-else>
        <section class="a2a-group">
          <div class="group-head">
            <h4 class="group-title">结构化技能</h4>
            <el-button v-if="!disabled" :disabled="!!busy" @click="openSkillDialog()">新建技能</el-button>
          </div>
          <el-alert v-if="skillsError" :title="`结构化技能读取失败：${skillsError}`" type="error" :closable="false" show-icon class="feedback" />
          <el-table v-else v-loading="detailsLoading" :data="skills" size="small" empty-text="还没有结构化技能">
            <el-table-column label="标识" min-width="150"><template #default="{ row }"><code>{{ row.skillId }}</code></template></el-table-column>
            <el-table-column prop="name" label="名称" min-width="120" show-overflow-tooltip />
            <el-table-column prop="description" label="说明" min-width="220" show-overflow-tooltip />
            <el-table-column label="输入上限" width="96"><template #default="{ row }">{{ byteSize(row.maxInputBytes) }}</template></el-table-column>
            <el-table-column label="状态" width="80">
              <template #default="{ row }"><el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '已启用' : '已停用' }}</el-tag></template>
            </el-table-column>
            <el-table-column v-if="!disabled" label="操作" width="110">
              <template #default="{ row }">
                <el-button link type="primary" :disabled="!!busy" @click="openSkillDialog(row)">编辑</el-button>
                <el-button link type="danger" :disabled="!!busy" @click="removeSkill(row)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </section>

        <section class="a2a-group">
          <div class="group-head">
            <h4 class="group-title">调用凭据</h4>
            <el-button v-if="!disabled" :disabled="!!busy || !ownServiceId" @click="openCredentialDialog">新建凭据</el-button>
          </div>
          <el-alert v-if="!ownServiceId" type="info" :closable="false" show-icon class="feedback"
            title="服务端没有返回服务标识，暂不能新建凭据；凭据清单里的服务只显示标识。" />
          <el-alert v-if="credentialsError" :title="`调用凭据读取失败：${credentialsError}`" type="error" :closable="false" show-icon class="feedback" />
          <el-table v-else v-loading="detailsLoading" :data="credentials" row-key="id" size="small" empty-text="还没有调用凭据">
            <el-table-column prop="name" label="名称" min-width="130" show-overflow-tooltip />
            <el-table-column prop="tokenPrefix" label="凭据前缀" width="160" />
            <el-table-column label="可访问服务" min-width="180" show-overflow-tooltip>
              <template #default="{ row }">{{ credentialServiceText(row.serviceIds, ownServiceId) }}</template>
            </el-table-column>
            <el-table-column label="今日 / 每日配额" width="126"><template #default="{ row }">{{ row.usedToday }} / {{ row.dailyQuota }}</template></el-table-column>
            <el-table-column label="到期时间" width="168"><template #default="{ row }">{{ localTime(row.expiresAt) }}</template></el-table-column>
            <el-table-column label="最近使用" width="168"><template #default="{ row }">{{ row.lastUsedAt ? localTime(row.lastUsedAt) : '从未使用' }}</template></el-table-column>
            <el-table-column label="状态" width="84">
              <template #default="{ row }">
                <el-tag :type="credentialTagType(credentialState(row))" size="small">{{ credentialStateLabels[credentialState(row)] }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column v-if="!disabled" label="操作" width="72">
              <template #default="{ row }">
                <el-button v-if="!row.revokedAt" link type="danger" :disabled="!!busy" @click="revokeCredential(row)">吊销</el-button>
              </template>
            </el-table-column>
          </el-table>
        </section>

        <section class="a2a-group">
          <div class="group-head">
            <h4 class="group-title">近期任务</h4>
            <el-button :loading="detailsLoading" @click="refreshTasks">刷新</el-button>
          </div>
          <el-alert v-if="tasksError" :title="`近期任务读取失败：${tasksError}`" type="error" :closable="false" show-icon class="feedback" />
          <el-table v-else v-loading="detailsLoading" :data="tasks" size="small" empty-text="还没有入站任务">
            <el-table-column label="方向" width="68"><template #default="{ row }">{{ taskDirectionLabels[row.direction as A2aTaskView['direction']] || row.direction }}</template></el-table-column>
            <el-table-column label="模式" width="84"><template #default="{ row }">{{ modeLabels[row.mode as A2aTaskView['mode']] || row.mode }}</template></el-table-column>
            <el-table-column label="技能" min-width="130" show-overflow-tooltip><template #default="{ row }">{{ row.skillId || '—' }}</template></el-table-column>
            <el-table-column label="状态" width="88">
              <template #default="{ row }"><el-tag :type="taskTagType(row.status)" size="small">{{ taskStatusLabels[row.status as A2aTaskView['status']] || row.status }}</el-tag></template>
            </el-table-column>
            <el-table-column label="时间" width="176">
              <template #default="{ row }">
                <span>受理 {{ localTime(row.acceptedAt) }}</span>
                <span v-if="row.finishedAt" class="field-hint">结束 {{ localTime(row.finishedAt) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="结果摘要" min-width="240" show-overflow-tooltip>
              <template #default="{ row }">
                <el-tag v-if="row.status === 'FAILED' && row.errorReason" type="danger" size="small" class="inline-tag">{{ taskErrorReasonLabels[row.errorReason] || row.errorReason }}</el-tag>
                {{ taskSummary(row) || '—' }}
              </template>
            </el-table-column>
          </el-table>
          <el-pagination v-if="taskTotal > TASK_PAGE_SIZE" v-model:current-page="taskPage" :total="taskTotal" :page-size="TASK_PAGE_SIZE"
            layout="total, prev, pager, next" @current-change="changeTaskPage" />
        </section>
      </template>
    </template>

    <p v-else-if="!serviceError && !serviceLoading" class="field-hint">正在读取 A2A 服务…</p>

    <el-dialog v-model="skillDialog" :title="editingSkill ? '编辑结构化技能' : '新建结构化技能'" width="min(760px, 94vw)"
      :close-on-click-modal="false" :close-on-press-escape="busy !== 'skill'" :show-close="busy !== 'skill'" @closed="skillError = ''">
      <el-alert v-if="skillError" :title="skillError" type="error" :closable="false" show-icon class="feedback" />
      <el-form label-width="110px" :disabled="busy === 'skill'">
        <el-form-item label="技能标识" required>
          <el-input v-model="skillForm.skillId" :disabled="!!editingSkill" maxlength="64" placeholder="小写字母、数字、下划线或短横线，例如 alert-summary" />
          <span v-if="editingSkill" class="field-hint">技能标识保存后不能修改。</span>
        </el-form-item>
        <el-form-item label="名称" required><el-input v-model="skillForm.name" maxlength="100" placeholder="给调用方和员工看的名称" /></el-form-item>
        <el-form-item label="说明"><el-input v-model="skillForm.description" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="1000" placeholder="这个技能做什么，最多 1000 字" /></el-form-item>
        <el-form-item label="输入约定" required>
          <el-input v-model="skillForm.inputSchema" class="schema" type="textarea" :autosize="{ minRows: 6, maxRows: 20 }" spellcheck="false" />
        </el-form-item>
        <el-form-item label="输出约定" required>
          <el-input v-model="skillForm.outputSchema" class="schema" type="textarea" :autosize="{ minRows: 6, maxRows: 20 }" spellcheck="false" />
        </el-form-item>
        <p class="dialog-hint">两份约定都是 JSON 对象，根节点写 "type": "object"。只支持 type、properties、required、items、enum、additionalProperties（布尔值）、minLength、maxLength、minimum、maximum、minItems、maxItems、description；不支持 pattern、$ref 和组合关键字。保存前在本地试解析，保存时服务端还会复核。</p>
        <el-form-item label="输入大小上限">
          <el-input-number v-model="skillForm.maxInputBytes" :min="MAX_INPUT_BYTES_MIN" :max="MAX_INPUT_BYTES_MAX" :step="1024" />
          <span class="unit">字节，结构化任务输入序列化后的上限。</span>
        </el-form-item>
        <el-form-item label="启用"><el-switch v-model="skillForm.enabled" /><span class="unit">停用后外部不能再按这个技能提交任务。</span></el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="busy === 'skill'" @click="skillDialog = false">取消</el-button>
        <el-button type="primary" :loading="busy === 'skill'" @click="saveSkill">{{ editingSkill ? '保存修改' : '创建技能' }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="credentialDialog" title="新建调用凭据" width="min(560px, 94vw)"
      :close-on-click-modal="false" :close-on-press-escape="busy !== 'credential'" :show-close="busy !== 'credential'" @closed="credentialError = ''">
      <el-alert v-if="credentialError" :title="credentialError" type="error" :closable="false" show-icon class="feedback" />
      <el-form label-width="120px" :disabled="busy === 'credential'">
        <el-form-item label="名称" required><el-input v-model="credentialForm.name" maxlength="100" placeholder="凭据的用途，例如 巡检系统" /></el-form-item>
        <el-form-item label="有效期">
          <el-input-number v-model="credentialForm.expireDays" :min="1" :max="365" :step="1" /><span class="unit">天</span>
        </el-form-item>
        <el-form-item label="每日任务配额">
          <el-input-number v-model="credentialForm.dailyQuota" :min="1" :max="10000" :step="10" /><span class="unit">个任务 / 天</span>
        </el-form-item>
        <el-form-item label="可访问服务" required>
          <el-select v-model="credentialForm.serviceIds" class="services" multiple filterable allow-create default-first-option
            placeholder="本服务默认选中；还要放行其他服务时，填它的服务标识后回车">
            <el-option v-if="ownServiceId" :value="ownServiceId" label="本服务" disabled />
          </el-select>
        </el-form-item>
        <p class="dialog-hint">明文凭据只在创建后显示这一次，之后平台只保留前缀。</p>
      </el-form>
      <template #footer>
        <el-button :disabled="busy === 'credential'" @click="credentialDialog = false">取消</el-button>
        <el-button type="primary" :loading="busy === 'credential'" @click="createCredential">创建凭据</el-button>
      </template>
    </el-dialog>

    <el-dialog v-if="secret.issued.value" :model-value="true" title="调用凭据已创建" width="min(620px, 94vw)"
      :close-on-click-modal="false" :close-on-press-escape="false" :show-close="false" @close="secret.dismiss()">
      <el-alert type="warning" :closable="false" show-icon class="feedback"
        title="明文凭据只显示这一次，关闭后不会再出现，平台只保留前缀。请立即复制并妥善保存。" />
      <div class="secret-line">
        <code>{{ secret.issued.value.token }}</code>
        <el-button type="primary" @click="copy(secret.issued.value.token, '凭据已复制')">复制凭据</el-button>
      </div>
      <p class="field-hint">名称 {{ secret.issued.value.credential.name }} · 前缀 {{ secret.issued.value.credential.tokenPrefix }}</p>
      <template #footer>
        <el-button type="primary" @click="secret.dismiss()">我已保存，关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.a2a { display: grid; gap: 14px; min-height: 40px; }
.a2a-group + .a2a-group, .a2a-group + p, p + .a2a-group { padding-top: 14px; border-top: 1px dashed #e4eaee; }
.group-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
.group-title { margin: 0; font-size: 13px; }
.inline { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin-bottom: 10px; font-size: 13px; }
.inline-label { min-width: 56px; color: #6b7280; font-size: 12px; }
.field-hint { margin: 0; color: #6b7280; font-size: 12px; }
.feedback { margin: 0; }
.service-form { max-width: 760px; }
.service-form .el-select { width: 100%; }
.service-form .el-form-item + .el-form-item { margin-top: 16px; }
.unit { margin-left: 10px; color: #6b7280; font-size: 12px; }
.option-hint { margin-left: 8px; color: #6b7280; font-size: 12px; }
code, pre, .schema :deep(.el-textarea__inner) { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
code { overflow-wrap: anywhere; user-select: all; }
.card { flex-basis: 100%; }
.card pre { margin: 6px 0 0; padding: 10px 12px; max-height: 320px; overflow: auto; border: 1px solid #eef2f5; border-radius: 8px; background: #fafbfc; white-space: pre-wrap; line-height: 1.5; }
.dialog-hint { margin: 0 0 14px; color: #6b7280; font-size: 12px; line-height: 1.6; }
.services { width: 100%; }
.secret-line { display: flex; align-items: center; gap: 10px; margin: 14px 0 8px; }
.secret-line code { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 6px; background: var(--el-fill-color-light); }
.inline-tag { margin-right: 6px; }
.el-pagination { margin-top: 10px; }
</style>
