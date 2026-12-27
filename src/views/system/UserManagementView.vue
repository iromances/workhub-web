<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import {
  createSystemUser,
  fetchLinkedWecomProfiles,
  fetchSystemRoles,
  fetchSystemUserHistory,
  fetchSystemUserRoleIds,
  fetchSystemUsers,
  fetchWecomCandidates,
  resetSystemUserPassword,
  resolveWecomUserLink,
  syncWecomContacts,
  updateSystemUser,
  updateSystemUserPassword,
  updateSystemUserRoles,
  updateSystemUserStatus,
} from '@/api/system'
import { useAuthStore } from '@/stores/auth'
import type {
  SysRole,
  SysUser,
  SysUserHistory,
  SysUserSaveRequest,
  WecomCandidate,
  WecomSyncResult,
} from '@/types/system'
import {
  candidateText,
  enrichLinkedUsers,
  needsWecomProfile,
  copyTextToClipboard,
  formatDateTime,
  passwordChangeError,
  requestMessage,
  syncActionLabel,
  syncPreviewTruncated,
  syncSummary,
  wecomActiveLabel,
  wecomLinkFailure,
  wecomLinkNotice,
  type LinkNotice,
} from './userManagement'

const PINYIN_USER_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9._-]*$/
/** 「其他操作」不单独提供筛选项，包含在「全部」里 */
const HISTORY_CATEGORIES = [
  { label: '全部', value: 'ALL' },
  { label: '登录', value: 'LOGIN' },
  { label: '账号信息', value: 'PROFILE' },
  { label: '状态', value: 'STATUS' },
  { label: '角色', value: 'ROLE' },
  { label: '密码', value: 'PASSWORD' },
]

const authStore = useAuthStore()
const loading = ref(false)
const submitting = ref(false)
const roleDialogVisible = ref(false)
const userDialogVisible = ref(false)
const oneTimePasswordVisible = ref(false)
const passwordDialogVisible = ref(false)
const historyDialogVisible = ref(false)
const users = ref<SysUser[]>([])
const total = ref(0)
const roles = ref<SysRole[]>([])
const editingUser = ref<SysUser | null>(null)
const roleEditingUser = ref<SysUser | null>(null)
const selectedRoleIds = ref<number[]>([])
const oneTimePassword = ref('')
const oneTimePasswordNotice = ref<LinkNotice | null>(null)
const passwordUser = ref<SysUser | null>(null)
const historyUser = ref<SysUser | null>(null)
const historyLoading = ref(false)
const historyCategory = ref('ALL')
const historyItems = ref<SysUserHistory[]>([])
const historyTotal = ref(0)
const wecomSyncing = ref(false)
const wecomUnlinked = ref(false)
const candidates = ref<WecomCandidate[]>([])
const syncDialogVisible = ref(false)
const syncResult = ref<WecomSyncResult | null>(null)
const syncLoading = ref(false)
const syncApplying = ref(false)
const filters = reactive({
  keyword: '',
  status: '',
})
const pagination = reactive({
  page: 1,
  pageSize: 20,
})
const historyPagination = reactive({
  page: 1,
  pageSize: 10,
})
const form = reactive<SysUserSaveRequest>({
  userName: '',
  displayName: '',
  email: '',
  mobile: '',
  wecomUserid: '',
  avatarUrl: '',
  status: 'ACTIVE',
})
const passwordForm = reactive({
  newPassword: '',
  confirmPassword: '',
  mustChangePassword: true,
})

const roleOptions = computed(() => roles.value.map((role) => ({
  label: `${role.roleName} (${role.roleCode})`,
  value: role.id,
})))

const canCreate = computed(() => authStore.hasAnyPermission(['system:user:create', 'system:user:manage']))
const canUpdate = computed(() => authStore.hasAnyPermission(['system:user:update', 'system:user:manage']))
const canUpdateStatus = computed(() => authStore.hasAnyPermission(['system:user:status', 'system:user:manage']))
const canResetPassword = computed(() => authStore.hasAnyPermission(['system:user:reset-password', 'system:user:manage']))
const canAssignRole = computed(() => authStore.hasAnyPermission(['system:user:assign-role', 'system:user:manage']))
const canManage = computed(() => authStore.hasPermission('system:user:manage'))

/** 慢请求不阻塞账号列表。切页或刷新后不再把上一次请求的资料写到当前页。 */
async function loadLinkedProfiles(current: SysUser[]) {
  const ids = current.filter(needsWecomProfile).map((user) => user.id)
  if (!ids.length) return
  try {
    const profiles = await fetchLinkedWecomProfiles(ids)
    if (users.value === current && profiles.length) users.value = enrichLinkedUsers(current, profiles)
  } catch {
    // 企微暂不可用或后端尚未升级时保留已关联标识，在职与否保持未知。
  }
}

async function loadUsers() {
  loading.value = true
  try {
    const page = await fetchSystemUsers({
      keyword: filters.keyword || undefined,
      status: filters.status || undefined,
      wecomUnlinked: wecomUnlinked.value || undefined,
      page: pagination.page,
      pageSize: pagination.pageSize,
    })
    users.value = page.items
    total.value = page.total
    void loadLinkedProfiles(users.value)
  } catch (error) {
    ElMessage.error('加载账号失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

/** 改查询条件后回到第 1 页 */
function searchUsers() {
  pagination.page = 1
  loadUsers()
}

function handlePageChange(page: number) {
  pagination.page = page
  loadUsers()
}

function handlePageSizeChange(pageSize: number) {
  pagination.pageSize = pageSize
  pagination.page = 1
  loadUsers()
}

async function loadRoles() {
  roles.value = await fetchSystemRoles()
}

function resetForm() {
  editingUser.value = null
  form.userName = ''
  form.displayName = ''
  form.email = ''
  form.mobile = ''
  form.wecomUserid = ''
  form.avatarUrl = ''
  form.status = 'ACTIVE'
}

function openCreate() {
  resetForm()
  userDialogVisible.value = true
}

function openEdit(row: SysUser) {
  editingUser.value = row
  form.userName = row.userName
  form.displayName = row.displayName
  form.email = row.email || ''
  form.mobile = row.mobile || ''
  form.wecomUserid = row.wecomUserid || ''
  form.avatarUrl = row.avatarUrl || ''
  form.status = row.status
  candidates.value = []
  userDialogVisible.value = true
  if (canUpdate.value && !row.wecomUserid) {
    void loadCandidates(row.id)
  }
}

/** 账号还没有关联企微时，看看通讯录里有没有能对上的成员；没有（含重名）就不提示。 */
async function loadCandidates(id: number) {
  try {
    candidates.value = await fetchWecomCandidates(id)
  } catch (error) {
    console.error(error)
  }
}

function useCandidate(candidate: WecomCandidate) {
  form.wecomUserid = candidate.userid
  ElMessage.success(`已填入企业微信用户 ${candidate.userid}，保存后生效`)
}

/** 先只拿计划给管理员过目：将建号、将停用、建议关联的数量和明细，确认后才真正执行。 */
async function openSyncPreview() {
  syncLoading.value = true
  syncDialogVisible.value = true
  syncResult.value = null
  try {
    syncResult.value = await syncWecomContacts(true)
  } catch (error) {
    syncDialogVisible.value = false
    ElMessage.error(requestMessage(error, '企微通讯录同步失败'))
    console.error(error)
  } finally {
    syncLoading.value = false
  }
}

async function applySync() {
  syncApplying.value = true
  try {
    syncResult.value = await syncWecomContacts(false)
    ElMessage.success('企微通讯录已同步')
    await loadUsers()
  } catch (error) {
    ElMessage.error(requestMessage(error, '企微通讯录同步失败'))
    console.error(error)
  } finally {
    syncApplying.value = false
  }
}

function syncTagType(action: string): 'success' | 'warning' | 'danger' | 'info' {
  if (action === 'CREATE') return 'success'
  if (action === 'DISABLE' || action === 'WOULD_DISABLE') return 'danger'
  return action === 'SUGGEST_LINK' ? 'warning' : 'info'
}

async function submitUser() {
  if (!form.userName?.trim() || !form.displayName?.trim()) {
    ElMessage.warning('请填写用户名和昵称')
    return
  }
  if (!editingUser.value && !PINYIN_USER_NAME_PATTERN.test(form.userName.trim())) {
    ElMessage.warning('用户名必须使用拼音或英文账号格式')
    return
  }
  submitting.value = true
  try {
    if (editingUser.value) {
      await updateSystemUser(editingUser.value.id, normalizeUserRequest())
      ElMessage.success('账号已保存')
      userDialogVisible.value = false
    } else {
      oneTimePasswordNotice.value = null
      if (!form.wecomUserid?.trim()) {
        oneTimePasswordNotice.value = await autoLinkWecomUser()
      }
      const result = await createSystemUser(normalizeUserRequest())
      oneTimePassword.value = result.initialPassword
      oneTimePasswordVisible.value = true
      ElMessage.success('账号已创建')
      userDialogVisible.value = false
    }
    await loadUsers()
  } catch (error) {
    ElMessage.error(requestMessage(error, '保存账号失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

/** 新建账号未填企业微信用户 ID 时先按手机号/邮箱解析；解析失败不影响创建，只把原因提示出来。 */
async function autoLinkWecomUser(): Promise<LinkNotice | null> {
  try {
    const link = await resolveWecomUserLink({
      mobile: form.mobile?.trim() || undefined,
      email: form.email?.trim() || undefined,
    })
    if (link.status === 'LINKED' && link.userid) {
      form.wecomUserid = link.userid
    }
    return wecomLinkNotice(link)
  } catch (error) {
    console.error(error)
    return wecomLinkFailure(requestMessage(error, '企微匹配失败'))
  }
}

/** 按表单里当前的手机号/邮箱解析并回填，点「保存」后才写入账号。 */
async function syncWecomUserid() {
  const mobile = form.mobile?.trim()
  const email = form.email?.trim()
  if (!mobile && !email) {
    ElMessage.warning('请先填写手机号或邮箱')
    return
  }
  wecomSyncing.value = true
  try {
    const link = await resolveWecomUserLink({ userId: editingUser.value?.id, mobile, email })
    if (link.status === 'LINKED' && link.userid) {
      form.wecomUserid = link.userid
      ElMessage.success(`已匹配企业微信用户 ${link.userid}，保存后生效`)
    } else {
      ElMessage.warning(link.message || '未找到匹配的企业微信成员')
    }
  } catch (error) {
    ElMessage.error(requestMessage(error, '同步企业微信用户失败'))
    console.error(error)
  } finally {
    wecomSyncing.value = false
  }
}

async function toggleStatus(row: SysUser) {
  const nextStatus = row.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE'
  try {
    await updateSystemUserStatus(row.id, nextStatus)
    ElMessage.success('账号状态已更新')
    await loadUsers()
  } catch (error) {
    ElMessage.error(requestMessage(error, '更新账号状态失败'))
    console.error(error)
  }
}

async function resetPassword(row: SysUser) {
  try {
    await ElMessageBox.confirm(`确认重置 ${row.displayName} 的密码？`, '重置密码', { type: 'warning' })
    oneTimePassword.value = await resetSystemUserPassword(row.id)
    oneTimePasswordNotice.value = null
    oneTimePasswordVisible.value = true
    ElMessage.success('密码已重置')
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(requestMessage(error, '重置密码失败'))
      console.error(error)
    }
  }
}

function openChangePassword(row: SysUser) {
  passwordUser.value = row
  passwordForm.newPassword = ''
  passwordForm.confirmPassword = ''
  passwordForm.mustChangePassword = true
  passwordDialogVisible.value = true
}

async function submitPassword() {
  if (!passwordUser.value) {
    return
  }
  const problem = passwordChangeError(passwordForm.newPassword, passwordForm.confirmPassword)
  if (problem) {
    ElMessage.warning(problem)
    return
  }
  submitting.value = true
  try {
    await updateSystemUserPassword(passwordUser.value.id, {
      newPassword: passwordForm.newPassword,
      mustChangePassword: passwordForm.mustChangePassword,
    })
    ElMessage.success('密码已修改')
    passwordDialogVisible.value = false
  } catch (error) {
    ElMessage.error(requestMessage(error, '修改密码失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function openRoles(row: SysUser) {
  roleEditingUser.value = row
  await loadRoles()
  selectedRoleIds.value = await fetchSystemUserRoleIds(row.id)
  roleDialogVisible.value = true
}

async function submitRoles() {
  if (!roleEditingUser.value) {
    return
  }
  submitting.value = true
  try {
    await updateSystemUserRoles(roleEditingUser.value.id, selectedRoleIds.value)
    ElMessage.success('账号角色已保存')
    roleDialogVisible.value = false
    await loadUsers()
  } catch (error) {
    ElMessage.error(requestMessage(error, '保存账号角色失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function openHistory(row: SysUser) {
  historyUser.value = row
  historyCategory.value = 'ALL'
  historyDialogVisible.value = true
  await loadHistory(1)
}

async function loadHistory(page = historyPagination.page) {
  if (!historyUser.value) {
    return
  }
  historyLoading.value = true
  try {
    const pageResult = await fetchSystemUserHistory(historyUser.value.id, {
      category: historyCategory.value,
      page,
      pageSize: historyPagination.pageSize,
    })
    historyItems.value = pageResult.items
    historyTotal.value = pageResult.total
    historyPagination.page = page
  } catch (error) {
    ElMessage.error(requestMessage(error, '加载账号历史失败'))
    console.error(error)
  } finally {
    historyLoading.value = false
  }
}

async function copyPassword() {
  try {
    await copyTextToClipboard(oneTimePassword.value)
    ElMessage.success('一次性密码已复制')
  } catch (error) {
    ElMessage.error('复制失败，请手动复制')
    console.error(error)
  }
}

/** 复制按钮不可用时点一下就能全选，直接用快捷键复制。 */
function selectPassword(event: Event) {
  if (event.target instanceof HTMLInputElement) {
    event.target.select()
  }
}

function normalizeUserRequest(): SysUserSaveRequest {
  return {
    userName: form.userName.trim(),
    displayName: form.displayName.trim(),
    email: form.email?.trim() || undefined,
    mobile: form.mobile?.trim() || undefined,
    wecomUserid: form.wecomUserid?.trim() || undefined,
    avatarUrl: form.avatarUrl?.trim() || undefined,
    status: form.status || 'ACTIVE',
  }
}

onMounted(async () => {
  await Promise.all([loadUsers(), loadRoles()])
})
</script>

<template>
  <div class="page-card table-card">
    <el-form inline class="filter-form" @submit.prevent="searchUsers">
      <el-form-item label="关键字">
        <el-input v-model="filters.keyword" clearable placeholder="用户名 / 昵称" @keyup.enter="searchUsers" @clear="searchUsers" />
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="filters.status" clearable style="width: 140px" @change="searchUsers">
          <el-option label="启用" value="ACTIVE" />
          <el-option label="停用" value="DISABLED" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="wecomUnlinked" @change="searchUsers">仅看未关联企微</el-checkbox>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="searchUsers">查询</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增账号</el-button>
        <el-button v-if="canManage" :loading="syncLoading" @click="openSyncPreview">同步企微通讯录</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="users">
      <el-table-column prop="userName" label="用户名" width="130" />
      <el-table-column prop="displayName" label="昵称" width="120" show-overflow-tooltip />
      <el-table-column label="状态" width="80">
        <template #default="{ row }">
          <el-tag :type="row.status === 'ACTIVE' ? 'success' : 'info'">{{ row.status === 'ACTIVE' ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="角色" min-width="170">
        <template #default="{ row }">
          <el-tag v-for="role in row.roleCodes" :key="role" class="role-tag" size="small">{{ role }}</el-tag>
          <span v-if="!row.roleCodes?.length">-</span>
        </template>
      </el-table-column>
      <el-table-column label="部门" min-width="150" show-overflow-tooltip>
        <template #default="{ row }">{{ row.departmentNames?.length ? row.departmentNames.join('、') : '-' }}</template>
      </el-table-column>
      <el-table-column label="职位" width="130" show-overflow-tooltip>
        <template #default="{ row }">{{ row.position || '-' }}</template>
      </el-table-column>
      <el-table-column label="企微" width="84">
        <template #default="{ row }">
          <el-tag v-if="row.wecomActive === 'ACTIVE'" size="small" type="success">{{ wecomActiveLabel(row.wecomActive) }}</el-tag>
          <el-tag v-else-if="row.wecomActive === 'LEFT'" size="small" type="danger">{{ wecomActiveLabel(row.wecomActive) }}</el-tag>
          <span v-else>{{ wecomActiveLabel(row.wecomActive, row.wecomUserid) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="最后登录" width="160">
        <template #default="{ row }">{{ formatDateTime(row.lastLoginAt) }}</template>
      </el-table-column>
      <el-table-column label="登录 IP" width="120">
        <template #default="{ row }">{{ row.lastLoginIp || '-' }}</template>
      </el-table-column>
      <el-table-column label="操作" width="330" fixed="right">
        <template #default="{ row }">
          <div class="op-actions">
            <el-button v-if="canUpdate" link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button v-if="canAssignRole" link type="primary" @click="openRoles(row)">角色</el-button>
            <el-button v-if="canResetPassword" link type="primary" @click="openChangePassword(row)">修改密码</el-button>
            <el-button v-if="canResetPassword" link type="primary" @click="resetPassword(row)">重置密码</el-button>
            <el-button link type="primary" @click="openHistory(row)">历史</el-button>
            <el-button v-if="canUpdateStatus" link :type="row.status === 'ACTIVE' ? 'warning' : 'success'" @click="toggleStatus(row)">
              {{ row.status === 'ACTIVE' ? '停用' : '启用' }}
            </el-button>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <div class="pagination-wrap">
      <el-pagination
        :current-page="pagination.page"
        :page-size="pagination.pageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="handlePageChange"
        @size-change="handlePageSizeChange"
      />
    </div>
  </div>

  <el-dialog v-model="userDialogVisible" :title="editingUser ? '编辑账号' : '新增账号'" width="560px">
    <el-form label-position="top">
      <el-form-item label="用户名">
        <el-input
          v-model="form.userName"
          :disabled="Boolean(editingUser)"
          placeholder="例如 zhangsan"
        />
      </el-form-item>
      <el-form-item label="昵称">
        <el-input v-model="form.displayName" />
      </el-form-item>
      <el-form-item label="邮箱">
        <el-input v-model="form.email" />
      </el-form-item>
      <el-form-item label="手机号">
        <el-input v-model="form.mobile" />
      </el-form-item>
      <el-form-item label="企业微信用户 ID">
        <el-input
          v-model="form.wecomUserid"
          :placeholder="editingUser ? '可点击同步，按手机号或邮箱匹配' : '留空则保存时按手机号或邮箱自动关联'"
        >
          <template #append>
            <el-button :loading="wecomSyncing" @click="syncWecomUserid">同步</el-button>
          </template>
        </el-input>
        <div v-if="!form.wecomUserid && candidates.length" class="wecom-candidate">
          <span>通讯录里能对上的企微成员：</span>
          <el-button v-for="candidate in candidates" :key="candidate.userid" link type="primary" @click="useCandidate(candidate)">
            {{ candidateText(candidate) }}（使用该成员）
          </el-button>
        </div>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="form.status" style="width: 100%">
          <el-option label="启用" value="ACTIVE" />
          <el-option label="停用" value="DISABLED" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="userDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitUser">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="syncDialogVisible"
    :title="syncResult?.dryRun ? '同步企微通讯录 - 预览' : '同步企微通讯录 - 结果'"
    width="720px"
  >
    <div v-loading="syncLoading || syncApplying" class="sync-body">
      <template v-if="syncResult">
        <ul class="sync-summary">
          <li v-for="line in syncSummary(syncResult)" :key="line">{{ line }}</li>
        </ul>
        <el-alert
          v-for="warning in syncResult.warnings"
          :key="warning"
          :title="warning"
          type="warning"
          :closable="false"
          show-icon
          class="sync-warning"
        />
        <el-alert
          v-if="syncResult.dryRun && !syncResult.created && !syncResult.disabled && !syncResult.suggestedLinks && !syncResult.warnings.length"
          title="没有任何变化，执行后不会改动账号。"
          type="info"
          :closable="false"
          show-icon
          class="sync-warning"
        />
        <el-table v-if="syncResult.preview.length" :data="syncResult.preview" max-height="360">
          <el-table-column label="动作" width="170">
            <template #default="{ row }">
              <el-tag :type="syncTagType(row.action)" size="small">{{ syncActionLabel(row.action) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="name" label="企微姓名" width="120" show-overflow-tooltip />
          <el-table-column prop="userid" label="企微 userid" min-width="180" show-overflow-tooltip />
        </el-table>
        <p v-if="syncPreviewTruncated(syncResult)" class="sync-truncated">
          变更较多，明细只列出前 {{ syncResult.preview.length }} 条；数量以上方汇总为准。
        </p>
      </template>
    </div>
    <template #footer>
      <template v-if="syncResult?.dryRun">
        <el-button @click="syncDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="syncApplying" @click="applySync">确认执行</el-button>
      </template>
      <el-button v-else @click="syncDialogVisible = false">关闭</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="passwordDialogVisible" :title="`修改密码 - ${passwordUser?.displayName ?? ''}（${passwordUser?.userName ?? ''}）`" width="460px">
    <el-form label-position="top">
      <el-form-item label="新密码">
        <el-input v-model="passwordForm.newPassword" type="password" show-password />
      </el-form-item>
      <el-form-item label="确认新密码">
        <el-input v-model="passwordForm.confirmPassword" type="password" show-password @keyup.enter="submitPassword" />
      </el-form-item>
      <el-checkbox v-model="passwordForm.mustChangePassword">首次登录须修改密码</el-checkbox>
    </el-form>
    <template #footer>
      <el-button @click="passwordDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitPassword">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="roleDialogVisible" title="分配角色" width="520px">
    <el-select v-model="selectedRoleIds" multiple filterable style="width: 100%">
      <el-option v-for="role in roleOptions" :key="role.value" :label="role.label" :value="role.value" />
    </el-select>
    <template #footer>
      <el-button @click="roleDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitRoles">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="oneTimePasswordVisible" title="一次性密码" width="460px">
    <el-alert
      v-if="oneTimePasswordNotice"
      :title="oneTimePasswordNotice.text"
      :type="oneTimePasswordNotice.type"
      :closable="false"
      show-icon
      class="password-notice"
    />
    <el-input :model-value="oneTimePassword" readonly @click="selectPassword">
      <template #append>
        <el-button @click="copyPassword">复制</el-button>
      </template>
    </el-input>
  </el-dialog>

  <el-dialog v-model="historyDialogVisible" :title="`账号历史 - ${historyUser?.displayName ?? ''}（${historyUser?.userName ?? ''}）`" width="880px">
    <el-radio-group v-model="historyCategory" size="small" class="history-filter" @change="loadHistory(1)">
      <el-radio-button v-for="option in HISTORY_CATEGORIES" :key="option.value" :value="option.value">
        {{ option.label }}
      </el-radio-button>
    </el-radio-group>
    <el-table v-loading="historyLoading" :data="historyItems" max-height="440">
      <el-table-column label="时间" width="170">
        <template #default="{ row }">{{ formatDateTime(row.occurredAt) }}</template>
      </el-table-column>
      <el-table-column prop="title" label="类型" width="130" />
      <el-table-column label="内容" min-width="320">
        <template #default="{ row }">
          <div v-if="row.changes?.length" class="history-changes">
            <div v-for="change in row.changes" :key="change.label" class="history-change">
              <span class="change-label">{{ change.label }}</span>
              <template v-if="change.before">
                <span class="change-before">{{ change.before }}</span>
                <span class="change-arrow">→</span>
              </template>
              <span v-else class="change-initial">初始值</span>
              <span class="change-after">{{ change.after }}</span>
            </div>
          </div>
          <span v-else>{{ row.description || '-' }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="operatorUserName" label="操作人" width="120" show-overflow-tooltip />
      <el-table-column label="IP" width="140">
        <template #default="{ row }">
          <el-tooltip v-if="row.userAgent" :content="row.userAgent" placement="top">
            <span>{{ row.ip || '-' }}</span>
          </el-tooltip>
          <span v-else>{{ row.ip || '-' }}</span>
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-wrap">
      <el-pagination
        :current-page="historyPagination.page"
        :page-size="historyPagination.pageSize"
        :total="historyTotal"
        size="small"
        background
        layout="total, prev, pager, next"
        @current-change="loadHistory"
      />
    </div>
  </el-dialog>
</template>

<style scoped>
.table-card {
  padding: 24px;
}

.filter-form {
  margin-top: 16px;
}

.role-tag {
  margin-right: 6px;
}

/* 六个操作按钮收紧间距，整列 330px，常见屏宽下不必横向滚动 */
.op-actions .el-button + .el-button {
  margin-left: 8px;
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.password-notice {
  margin-bottom: 12px;
}

.wecom-candidate {
  width: 100%;
  margin-top: 6px;
  line-height: 1.6;
}

.sync-body {
  min-height: 120px;
}

.sync-summary {
  margin: 0 0 12px;
  padding-left: 18px;
  line-height: 1.8;
}

.sync-warning {
  margin-bottom: 10px;
}

.sync-truncated {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.history-filter {
  margin-bottom: 12px;
}

.history-changes {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.change-label {
  margin-right: 6px;
}

.change-before,
.change-initial,
.change-arrow {
  color: var(--el-text-color-secondary);
}

.change-before {
  text-decoration: line-through;
}

.change-initial {
  margin-right: 6px;
}

.change-arrow {
  margin: 0 6px;
}

.change-after {
  color: var(--el-color-primary);
}
</style>
