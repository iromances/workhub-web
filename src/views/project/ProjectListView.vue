<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  createProject,
  createProjectGroup,
  createProjectInvolvedSystem,
  deleteProject,
  deleteProjectGroup,
  deleteProjectInvolvedSystem,
  fetchProjectInvolvedSystems,
  fetchProjectDetail,
  fetchProjectGroupPage,
  fetchProjectGroups,
  fetchProjectPage,
  syncProjectGroupInvolvedSystemsFromGit,
  updateProject,
  updateProjectGroup,
  updateProjectInvolvedSystem,
} from '@/api/project'
import { businessLineLabel } from '@/constants/businessLine'
import { supportedEnvironmentPresets, toEnvironmentOptions } from '@/constants/environment'
import { useAuthStore } from '@/stores/auth'
import type { ProjectGroup, ProjectGroupEndpointType, ProjectInvolvedSystem, ProjectSummary } from '@/types/work-item'

interface BusinessLineAccessConfigForm {
  environmentCode: string
  endpointType: ProjectGroupEndpointType
  endpointName: string
  endpointUrl: string
  pathPrefix: string
  loginUsername: string
  loginPassword: string
  loginPasswordConfigured: boolean
  enabled: boolean
}

const authStore = useAuthStore()
const route = useRoute()
const loading = ref(false)
const submitting = ref(false)
const syncingProjectGroupSystems = ref(false)
const projects = ref<ProjectSummary[]>([])
const total = ref(0)
const projectGroups = ref<ProjectGroup[]>([])
const businessLines = ref<ProjectGroup[]>([])
const businessLineTotal = ref(0)
const middlePlatformSystems = ref<ProjectInvolvedSystem[]>([])
const projectGroupSystems = ref<ProjectInvolvedSystem[]>([])
const createDialogVisible = ref(false)
const groupDialogVisible = ref(false)
const systemDialogVisible = ref(false)
const projectGroupSystemDialogVisible = ref(false)
const editingProjectId = ref<number | null>(null)
const editingGroupId = ref<number | null>(null)
const editingSystemId = ref<number | null>(null)
const currentSystemProjectGroupId = ref<number | null>(null)
const currentSystemProjectGroup = ref('')
const filters = reactive({
  keyword: '',
  businessLine: '',
  status: '',
})
const pagination = reactive({
  page: 1,
  pageSize: 10,
})
const businessLinePagination = reactive({
  page: 1,
  pageSize: 10,
})
const createForm = reactive({
  code: '',
  name: '',
  type: '业务项目',
  group: '',
  ownerUserName: '',
  status: '进行中',
  description: '',
})
const groupForm = reactive({
  groupName: '',
  gitlabGroupName: '',
  description: '',
  supportedEnvironments: [] as string[],
  accessConfigs: [] as BusinessLineAccessConfigForm[],
})
const groupEnvironmentOptions = computed(() => toEnvironmentOptions(groupForm.supportedEnvironments))
const supportedEnvironmentOptions = toEnvironmentOptions(supportedEnvironmentPresets)
const endpointTypeOptions: Array<{ label: string; value: ProjectGroupEndpointType }> = [
  { label: '运营端', value: 'OPERATIONS' },
  { label: '客户端', value: 'CLIENT' },
  { label: '网关', value: 'GATEWAY' },
  { label: '其他', value: 'OTHER' },
]
const systemForm = reactive({
  systemScope: 'MIDDLE_PLATFORM' as ProjectInvolvedSystem['systemScope'],
  projectGroup: '',
  systemName: '',
  description: '',
  enabled: true,
  sortOrder: 0,
})

const currentSection = computed(() => {
  if (route.name === 'project-business-lines') {
    return 'business-lines'
  }
  if (route.name === 'project-systems') {
    return 'systems'
  }
  return 'projects'
})
const canCreateProject = computed(() => authStore.hasAnyPermission(['project:project:create', 'project:project:manage']))
const canUpdateProject = computed(() => authStore.hasAnyPermission(['project:project:update', 'project:project:manage']))
const canDeleteProject = computed(() => authStore.hasAnyPermission(['project:project:delete', 'project:project:manage']))
const canCreateBusinessLine = computed(() => authStore.hasAnyPermission(['project:business-line:create', 'project:business-line:manage']))
const canUpdateBusinessLine = computed(() => authStore.hasAnyPermission(['project:business-line:update', 'project:business-line:manage']))
const canDeleteBusinessLine = computed(() => authStore.hasAnyPermission(['project:business-line:delete', 'project:business-line:manage']))
const canSyncBusinessLineSystems = computed(() => authStore.hasAnyPermission(['project:business-line:sync-system', 'project:business-line:manage']))
const canViewBusinessLineSystems = computed(() => authStore.hasAnyPermission(['project:system:view', 'project:system:manage', 'project:business-line:manage']))
const canCreateSystem = computed(() => authStore.hasAnyPermission(['project:system:create', 'project:system:manage', 'project:business-line:manage']))
const canUpdateSystem = computed(() => authStore.hasAnyPermission(['project:system:update', 'project:system:manage', 'project:business-line:manage']))
const canDeleteSystem = computed(() => authStore.hasAnyPermission(['project:system:delete', 'project:system:manage', 'project:business-line:manage']))

async function loadProjects() {
  loading.value = true
  try {
    const response = await fetchProjectPage({
      keyword: filters.keyword || undefined,
      businessLine: filters.businessLine || undefined,
      status: filters.status || undefined,
      page: pagination.page,
      pageSize: pagination.pageSize,
    })
    projects.value = response.items
    total.value = response.total
  } catch (error) {
    ElMessage.error('加载项目列表失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  pagination.page = 1
  loadProjects()
}

function handlePageChange(page: number) {
  pagination.page = page
  loadProjects()
}

function handlePageSizeChange(pageSize: number) {
  pagination.pageSize = pageSize
  pagination.page = 1
  loadProjects()
}

async function loadProjectGroups() {
  try {
    projectGroups.value = await fetchProjectGroups()
  } catch (error) {
    ElMessage.error('加载业务线失败')
    console.error(error)
  }
}

async function loadBusinessLines() {
  try {
    const response = await fetchProjectGroupPage({
      page: businessLinePagination.page,
      pageSize: businessLinePagination.pageSize,
    })
    businessLines.value = response.items
    businessLineTotal.value = response.total
  } catch (error) {
    ElMessage.error('加载业务线失败')
    console.error(error)
  }
}

function handleBusinessLinePageChange(page: number) {
  businessLinePagination.page = page
  loadBusinessLines()
}

function handleBusinessLinePageSizeChange(pageSize: number) {
  businessLinePagination.pageSize = pageSize
  businessLinePagination.page = 1
  loadBusinessLines()
}

async function loadMiddlePlatformSystems() {
  try {
    middlePlatformSystems.value = await fetchProjectInvolvedSystems({
      systemScope: 'MIDDLE_PLATFORM',
    })
  } catch (error) {
    ElMessage.error('加载中台系统清单失败')
    console.error(error)
  }
}

async function loadProjectGroupSystems(projectGroup: string) {
  try {
    projectGroupSystems.value = await fetchProjectInvolvedSystems({
      systemScope: 'PROJECT_GROUP',
      projectGroup,
    })
  } catch (error) {
    ElMessage.error('加载业务线系统清单失败')
    console.error(error)
  }
}

function resetCreateForm() {
  editingProjectId.value = null
  createForm.code = ''
  createForm.name = ''
  createForm.type = '业务项目'
  createForm.group = ''
  createForm.ownerUserName = authStore.userName || ''
  createForm.status = '进行中'
  createForm.description = ''
}

function openCreateDialog() {
  resetCreateForm()
  createDialogVisible.value = true
}

async function openEditDialog(project: ProjectSummary) {
  resetCreateForm()
  try {
    const detail = await fetchProjectDetail(project.id)
    editingProjectId.value = detail.id
    createForm.code = detail.code
    createForm.name = detail.name
    createForm.type = detail.type
    createForm.group = detail.businessLineCode || detail.group
    createForm.ownerUserName = detail.ownerUserName
    createForm.status = detail.status
    createForm.description = detail.description || ''
    createDialogVisible.value = true
  } catch (error) {
    ElMessage.error('加载项目详情失败')
    console.error(error)
  }
}

function openGroupDialog() {
  editingGroupId.value = null
  groupForm.groupName = ''
  groupForm.gitlabGroupName = ''
  groupForm.description = ''
  groupForm.supportedEnvironments = ['DEV', 'TEST', 'PROD']
  groupForm.accessConfigs = []
  groupDialogVisible.value = true
}

function openGroupEditDialog(group: ProjectGroup) {
  editingGroupId.value = group.id
  groupForm.groupName = group.groupName
  groupForm.gitlabGroupName = group.gitlabGroupName || ''
  groupForm.description = group.description || ''
  groupForm.supportedEnvironments = [...(group.supportedEnvironments || [])]
  groupForm.accessConfigs = group.accessConfigs.map((item) => ({
    environmentCode: item.environmentCode,
    endpointType: item.endpointType,
    endpointName: item.endpointName,
    endpointUrl: item.endpointUrl,
    pathPrefix: item.pathPrefix || '',
    loginUsername: item.loginUsername || '',
    loginPassword: '',
    loginPasswordConfigured: Boolean(item.loginPasswordConfigured),
    enabled: item.enabled,
  }))
  groupDialogVisible.value = true
}

function defaultEndpointName(endpointType: ProjectGroupEndpointType) {
  return endpointTypeOptions.find((item) => item.value === endpointType)?.label || ''
}

function addBusinessLineAccessConfig() {
  groupForm.accessConfigs.push({
    environmentCode: groupForm.supportedEnvironments[0] || '',
    endpointType: 'OPERATIONS',
    endpointName: '运营端',
    endpointUrl: '',
    pathPrefix: '',
    loginUsername: '',
    loginPassword: '',
    loginPasswordConfigured: false,
    enabled: true,
  })
}

function removeBusinessLineAccessConfig(index: number) {
  groupForm.accessConfigs.splice(index, 1)
}

function handleEndpointTypeChange(item: BusinessLineAccessConfigForm) {
  if (!item.endpointName.trim() || endpointTypeOptions.some((option) => option.label === item.endpointName)) {
    item.endpointName = defaultEndpointName(item.endpointType)
  }
  if (item.endpointType !== 'GATEWAY') {
    item.pathPrefix = ''
  }
}

function formatAccessConfigSummary(group: ProjectGroup) {
  if (!group.accessConfigs.length) {
    return '未配置'
  }
  const environmentCount = new Set(group.accessConfigs.map((item) => item.environmentCode)).size
  return `${group.accessConfigs.length} 项 / ${environmentCount} 个环境`
}

function resolveErrorMessage(error: unknown, fallback: string) {
  const maybeAxios = error as { response?: { data?: { message?: string } }; message?: string }
  return maybeAxios.response?.data?.message || maybeAxios.message || fallback
}

function resetSystemForm(scope: 'PROJECT_GROUP' | 'MIDDLE_PLATFORM', projectGroup = '') {
  editingSystemId.value = null
  systemForm.systemScope = scope
  systemForm.projectGroup = projectGroup
  systemForm.systemName = ''
  systemForm.description = ''
  systemForm.enabled = true
  systemForm.sortOrder = 0
}

function openMiddleSystemDialog() {
  resetSystemForm('MIDDLE_PLATFORM')
  systemDialogVisible.value = true
}

function openSystemEditDialog(system: ProjectInvolvedSystem) {
  editingSystemId.value = system.id
  systemForm.systemScope = system.systemScope
  systemForm.projectGroup = system.businessLineCode || system.projectGroup
  systemForm.systemName = system.systemName
  systemForm.description = system.description || ''
  systemForm.enabled = system.enabled
  systemForm.sortOrder = system.sortOrder
  systemDialogVisible.value = true
}

async function openProjectGroupSystemsDialog(group: ProjectGroup) {
  currentSystemProjectGroupId.value = group.id
  currentSystemProjectGroup.value = group.businessLineCode
  projectGroupSystemDialogVisible.value = true
  await loadProjectGroupSystems(group.businessLineCode)
}

function openProjectGroupSystemCreateDialog() {
  resetSystemForm('PROJECT_GROUP', currentSystemProjectGroup.value)
  systemDialogVisible.value = true
}

async function syncCurrentProjectGroupSystemsFromGit() {
  if (!currentSystemProjectGroupId.value) {
    ElMessage.warning('请先选择业务线')
    return
  }
  syncingProjectGroupSystems.value = true
  try {
    projectGroupSystems.value = await syncProjectGroupInvolvedSystemsFromGit(currentSystemProjectGroupId.value)
    ElMessage.success('Git 系统清单已同步')
  } catch (error) {
    ElMessage.error('同步 Git 系统清单失败')
    console.error(error)
  } finally {
    syncingProjectGroupSystems.value = false
  }
}

function formatBusinessLine(project: ProjectSummary) {
  return businessLineLabel(project.businessLineCode.trim(), project.businessLineName.trim()) || '-'
}

/** 业务线清单弹窗与涉及系统表单里的业务线：按编码取本页已加载的业务线名称，写「名称（编码）」；取不到名称时是编码。 */
function businessLineText(code: string) {
  const line = projectGroups.value.find((item) => item.businessLineCode === code)
    || businessLines.value.find((item) => item.businessLineCode === code)
  return businessLineLabel(code, line?.businessLineName)
}

function formatProjectGroupOption(item: ProjectGroup) {
  return `${businessLineLabel(item.businessLineCode, item.businessLineName)} / ${item.gitlabGroupName || '未配置 GitLab 组'}`
}

async function submitCreate() {
  if (!createForm.code.trim() || !createForm.name.trim() || !createForm.type.trim() || !createForm.group.trim() || !createForm.ownerUserName.trim()) {
    ElMessage.warning('请填写完整的项目编码、项目名称、类型、业务线和负责人')
    return
  }
  submitting.value = true
  try {
    const payload = {
      code: createForm.code.trim(),
      name: createForm.name.trim(),
      type: createForm.type.trim(),
      group: createForm.group.trim(),
      ownerUserName: createForm.ownerUserName.trim(),
      status: createForm.status.trim(),
      description: createForm.description.trim() || undefined,
    }
    if (editingProjectId.value) {
      await updateProject(editingProjectId.value, payload)
      ElMessage.success('项目已更新')
    } else {
      await createProject(payload)
      ElMessage.success('项目已创建')
    }
    createDialogVisible.value = false
    await loadProjects()
  } catch (error) {
    ElMessage.error('新增项目失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function handleDeleteProject(project: ProjectSummary) {
  try {
    await ElMessageBox.confirm(`确定删除项目“${project.name}”吗？已有业务数据引用的项目不会被删除。`, '删除项目', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
    await deleteProject(project.id)
    ElMessage.success('项目已删除')
    await loadProjects()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error('删除项目失败')
      console.error(error)
    }
  }
}

function normalizeSupportedEnvironmentCodes(codes: string[]) {
  const normalized: string[] = []
  for (const code of codes) {
    const value = code.trim().toUpperCase()
    if (value && !normalized.includes(value)) {
      normalized.push(value)
    }
  }
  groupForm.supportedEnvironments = normalized
}

async function submitGroupCreate() {
  if (!groupForm.groupName.trim()) {
    ElMessage.warning('请填写业务线名称')
    return
  }
  if (!groupForm.supportedEnvironments.length) {
    ElMessage.warning('请至少配置一个支持环境')
    return
  }
  const invalidAccessConfig = groupForm.accessConfigs.find((item) => (
    !item.environmentCode.trim()
    || !item.endpointUrl.trim()
    || (item.endpointType === 'OTHER' && !item.endpointName.trim())
  ))
  if (invalidAccessConfig) {
    ElMessage.warning('请完整填写访问地址的环境、名称和 URL')
    return
  }
  if (groupForm.accessConfigs.some((item) => !groupForm.supportedEnvironments.includes(item.environmentCode.trim().toUpperCase()))) {
    ElMessage.warning('访问地址的环境必须在支持环境列表内，请调整后再保存')
    return
  }
  submitting.value = true
  try {
    const payload = {
      groupName: groupForm.groupName.trim(),
      gitlabGroupName: groupForm.gitlabGroupName.trim() || undefined,
      description: groupForm.description.trim() || undefined,
      enabled: true,
      supportedEnvironments: groupForm.supportedEnvironments,
      accessConfigs: groupForm.accessConfigs.map((item, index) => ({
        environmentCode: item.environmentCode.trim().toUpperCase(),
        endpointType: item.endpointType,
        endpointName: item.endpointName.trim() || defaultEndpointName(item.endpointType),
        endpointUrl: item.endpointUrl.trim(),
        pathPrefix: item.endpointType === 'GATEWAY' ? item.pathPrefix.trim() || null : null,
        loginUsername: item.loginUsername.trim() || null,
        loginPassword: item.loginPassword.trim() || undefined,
        sortOrder: index * 10,
        enabled: item.enabled,
      })),
    }
    if (editingGroupId.value) {
      await updateProjectGroup(editingGroupId.value, payload)
      ElMessage.success('业务线已更新')
    } else {
      await createProjectGroup(payload)
      ElMessage.success('业务线已创建')
    }
    groupDialogVisible.value = false
    await Promise.all([loadProjectGroups(), loadBusinessLines()])
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, editingGroupId.value ? '更新业务线失败' : '新增业务线失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function handleDeleteGroup(group: ProjectGroup) {
  try {
    await ElMessageBox.confirm(`确定删除业务线“${businessLineLabel(group.businessLineCode, group.businessLineName)}”吗？已有项目或成员引用的业务线不会被删除。`, '删除业务线', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
    await deleteProjectGroup(group.id)
    ElMessage.success('业务线已删除')
    await Promise.all([loadProjectGroups(), loadBusinessLines()])
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error('删除业务线失败')
      console.error(error)
    }
  }
}

async function submitSystem() {
  if (!systemForm.systemName.trim()) {
    ElMessage.warning('请填写系统名称')
    return
  }
  if (systemForm.systemScope === 'PROJECT_GROUP' && !systemForm.projectGroup.trim()) {
    ElMessage.warning('业务线系统必须指定业务线')
    return
  }
  submitting.value = true
  try {
    const payload = {
      systemScope: systemForm.systemScope,
      projectGroup: systemForm.systemScope === 'PROJECT_GROUP' ? systemForm.projectGroup.trim() : undefined,
      systemName: systemForm.systemName.trim(),
      description: systemForm.description.trim() || undefined,
      enabled: systemForm.enabled,
      sortOrder: systemForm.sortOrder || 0,
    }
    if (editingSystemId.value) {
      await updateProjectInvolvedSystem(editingSystemId.value, payload)
      ElMessage.success('涉及系统已更新')
    } else {
      await createProjectInvolvedSystem(payload)
      ElMessage.success('涉及系统已创建')
    }
    systemDialogVisible.value = false
    if (systemForm.systemScope === 'PROJECT_GROUP') {
      await loadProjectGroupSystems(systemForm.projectGroup)
    } else {
      await loadMiddlePlatformSystems()
    }
  } catch (error) {
    ElMessage.error('保存涉及系统失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function handleDeleteSystem(system: ProjectInvolvedSystem) {
  try {
    await ElMessageBox.confirm(`确定删除涉及系统“${system.systemName}”吗？已被研发任务使用的系统不能删除。`, '删除涉及系统', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
    await deleteProjectInvolvedSystem(system.id)
    ElMessage.success('涉及系统已删除')
    if (system.systemScope === 'PROJECT_GROUP') {
      await loadProjectGroupSystems(system.businessLineCode || system.projectGroup)
    } else {
      await loadMiddlePlatformSystems()
    }
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error('删除涉及系统失败')
      console.error(error)
    }
  }
}

onMounted(async () => {
  await Promise.all([loadProjectGroups(), loadBusinessLines(), loadProjects(), loadMiddlePlatformSystems()])
})
</script>

<template>
  <div v-if="currentSection === 'projects'" class="page-card table-card">
    <div v-if="canCreateProject" class="page-header page-header-end">
      <div class="header-actions">
        <el-button type="primary" @click="openCreateDialog">新增项目</el-button>
      </div>
    </div>

    <el-form inline @submit.prevent="handleSearch">
      <el-form-item label="关键字">
        <el-input
          v-model="filters.keyword"
          placeholder="按项目名称或编码搜索"
          clearable
          @keyup.enter="handleSearch"
        />
      </el-form-item>
      <el-form-item label="业务线">
        <el-select v-model="filters.businessLine" placeholder="业务线" clearable filterable style="width: 220px">
          <el-option
            v-for="item in projectGroups"
            :key="item.id"
            :label="formatProjectGroupOption(item)"
            :value="item.businessLineCode"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="filters.status" placeholder="状态" clearable style="width: 160px">
          <el-option label="规划中" value="规划中" />
          <el-option label="进行中" value="进行中" />
          <el-option label="已关闭" value="已关闭" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleSearch">查询</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="projects">
      <el-table-column label="业务线" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">
          {{ formatBusinessLine(row) }}
        </template>
      </el-table-column>
      <el-table-column label="项目" min-width="280" show-overflow-tooltip>
        <template #default="{ row }">
          <div class="project-cell">
            <span class="project-cell-name">{{ row.name }}</span>
            <span class="project-cell-code">{{ row.code }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="type" label="类型" width="120" />
      <el-table-column prop="ownerUserName" label="负责人" width="120" />
      <el-table-column prop="status" label="状态" width="120" />
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdateProject" link type="primary" @click="openEditDialog(row)">编辑</el-button>
          <el-button v-if="canDeleteProject" link type="danger" @click="handleDeleteProject(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pagination-wrap">
      <el-pagination
        :current-page="pagination.page"
        :page-size="pagination.pageSize"
        :page-sizes="[10, 20, 50]"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="handlePageChange"
        @size-change="handlePageSizeChange"
      />
    </div>
  </div>

  <el-dialog v-model="createDialogVisible" :title="editingProjectId ? '编辑项目' : '新增项目'" width="560px">
    <el-form label-position="top">
      <el-form-item label="项目编码">
        <el-input v-model="createForm.code" placeholder="例如 WORKHUB-SERVER" />
      </el-form-item>
      <el-form-item label="项目名称">
        <el-input v-model="createForm.name" placeholder="请输入项目名称" />
      </el-form-item>
      <el-form-item label="项目类型">
        <el-select v-model="createForm.type" style="width: 100%">
          <el-option label="业务项目" value="业务项目" />
          <el-option label="平台项目" value="平台项目" />
          <el-option label="运维项目" value="运维项目" />
        </el-select>
      </el-form-item>
      <el-form-item label="业务线">
        <el-select v-model="createForm.group" filterable allow-create default-first-option style="width: 100%" placeholder="请选择或输入项目所属业务线">
          <el-option
            v-for="item in projectGroups"
            :key="item.id"
            :label="formatProjectGroupOption(item)"
            :value="item.businessLineCode"
          >
            <div class="project-group-option">
              <span class="project-group-option-name">{{ businessLineLabel(item.businessLineCode, item.businessLineName) }}</span>
              <span class="project-group-option-meta">{{ item.gitlabGroupName || '未配置 GitLab 组' }}</span>
            </div>
          </el-option>
        </el-select>
      </el-form-item>
      <el-form-item label="负责人">
        <el-input v-model="createForm.ownerUserName" placeholder="请输入负责人用户名" />
      </el-form-item>
      <el-form-item label="项目状态">
        <el-select v-model="createForm.status" style="width: 100%">
          <el-option label="规划中" value="规划中" />
          <el-option label="进行中" value="进行中" />
          <el-option label="已关闭" value="已关闭" />
        </el-select>
      </el-form-item>
      <el-form-item label="描述">
        <el-input v-model="createForm.description" type="textarea" :rows="4" placeholder="可选，补充项目说明" />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="createDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitCreate">保存</el-button>
    </template>
  </el-dialog>

  <div v-if="currentSection === 'business-lines'" class="page-card table-card project-group-card">
    <div class="dialog-toolbar">
      <el-button v-if="canCreateBusinessLine" @click="openGroupDialog">新增业务线</el-button>
    </div>
    <el-table :data="businessLines">
      <el-table-column label="业务线" min-width="180">
        <template #default="{ row }">
          {{ businessLineLabel(row.businessLineCode, row.businessLineName) }}
        </template>
      </el-table-column>
      <el-table-column prop="gitlabGroupName" label="GitLab 组名" min-width="220" show-overflow-tooltip />
      <el-table-column label="访问配置" min-width="160">
        <template #default="{ row }">
          {{ formatAccessConfigSummary(row) }}
        </template>
      </el-table-column>
      <el-table-column prop="description" label="说明" min-width="240" show-overflow-tooltip />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          {{ row.enabled ? '启用' : '停用' }}
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdateBusinessLine" link type="primary" @click="openGroupEditDialog(row)">编辑</el-button>
          <el-button v-if="canViewBusinessLineSystems" link type="primary" @click="openProjectGroupSystemsDialog(row)">系统</el-button>
          <el-button v-if="canDeleteBusinessLine" link type="danger" @click="handleDeleteGroup(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pagination-wrap">
      <el-pagination
        :current-page="businessLinePagination.page"
        :page-size="businessLinePagination.pageSize"
        :page-sizes="[10, 20, 50]"
        :total="businessLineTotal"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="handleBusinessLinePageChange"
        @size-change="handleBusinessLinePageSizeChange"
      />
    </div>
  </div>

  <div v-if="currentSection === 'systems'" class="page-card table-card project-group-card">
    <div v-if="canCreateSystem" class="section-header section-header-end">
      <el-button @click="openMiddleSystemDialog">新增中台系统</el-button>
    </div>
    <el-table :data="middlePlatformSystems">
      <el-table-column prop="systemName" label="系统名称" min-width="180" />
      <el-table-column prop="description" label="说明" min-width="240" show-overflow-tooltip />
      <el-table-column prop="sortOrder" label="排序" width="90" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          {{ row.enabled ? '启用' : '停用' }}
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdateSystem" link type="primary" @click="openSystemEditDialog(row)">编辑</el-button>
          <el-button v-if="canDeleteSystem" link type="danger" @click="handleDeleteSystem(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <el-dialog
    v-model="groupDialogVisible"
    :title="editingGroupId ? '编辑业务线' : '新增业务线'"
    width="960px"
    class="business-line-dialog"
  >
    <el-form label-position="top">
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="业务线名称">
            <el-input v-model="groupForm.groupName" placeholder="例如 数智金融" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="GitLab 组名">
            <el-input v-model="groupForm.gitlabGroupName" placeholder="例如 digital-finance 或 group/subgroup" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="说明">
        <el-input v-model="groupForm.description" type="textarea" :rows="2" placeholder="可选" />
      </el-form-item>
      <el-form-item label="支持环境">
        <el-select
          v-model="groupForm.supportedEnvironments"
          multiple
          filterable
          allow-create
          default-first-option
          placeholder="选择或输入大写环境编码，如 DEV、FAT"
          style="width: 100%"
          @change="normalizeSupportedEnvironmentCodes"
        >
          <el-option
            v-for="option in supportedEnvironmentOptions"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </el-form-item>
      <div class="access-config-section">
        <div class="access-config-header">
          <div>
            <strong>访问地址与网关</strong>
            <p>可按环境维护运营端、客户端、网关及其他入口。</p>
          </div>
          <el-button @click="addBusinessLineAccessConfig">新增地址</el-button>
        </div>
        <el-table
          :data="groupForm.accessConfigs"
          size="small"
          class="access-config-table"
          empty-text="暂未配置访问地址"
        >
          <el-table-column label="环境" min-width="80">
            <template #default="{ row }">
              <el-select v-model="row.environmentCode" size="small" placeholder="环境">
                <el-option v-for="option in groupEnvironmentOptions" :key="option.value" :label="option.label" :value="option.value" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="类型" min-width="86">
            <template #default="{ row }">
              <el-select v-model="row.endpointType" size="small" placeholder="类型" @change="handleEndpointTypeChange(row)">
                <el-option v-for="option in endpointTypeOptions" :key="option.value" :label="option.label" :value="option.value" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="地址名称" min-width="104">
            <template #default="{ row }">
              <el-input v-model="row.endpointName" size="small" placeholder="名称" />
            </template>
          </el-table-column>
          <el-table-column label="地址" min-width="200">
            <template #default="{ row }">
              <el-input v-model="row.endpointUrl" size="small" placeholder="https://example.com" />
            </template>
          </el-table-column>
          <el-table-column label="网关前缀" min-width="96">
            <template #default="{ row }">
              <el-input
                v-if="row.endpointType === 'GATEWAY'"
                v-model="row.pathPrefix"
                size="small"
                placeholder="/asset-api"
              />
              <span v-else class="access-prefix-placeholder">—</span>
            </template>
          </el-table-column>
          <el-table-column label="登录账号" min-width="96">
            <template #default="{ row }">
              <el-input v-model="row.loginUsername" size="small" placeholder="可选" clearable />
            </template>
          </el-table-column>
          <el-table-column label="登录密码" min-width="130">
            <template #default="{ row }">
              <el-input
                v-model="row.loginPassword"
                size="small"
                type="password"
                show-password
                :placeholder="row.loginPasswordConfigured ? '留空则不修改' : '可选'"
              />
            </template>
          </el-table-column>
          <el-table-column label="启用" width="48" align="center">
            <template #default="{ row }">
              <el-switch v-model="row.enabled" size="small" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="48" align="center">
            <template #default="{ $index }">
              <el-button link type="danger" size="small" @click="removeBusinessLineAccessConfig($index)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </el-form>
    <template #footer>
      <el-button @click="groupDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitGroupCreate">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="projectGroupSystemDialogVisible" :title="`业务线系统清单 - ${businessLineText(currentSystemProjectGroup)}`" width="760px">
    <div class="dialog-toolbar">
      <el-button v-if="canSyncBusinessLineSystems" :loading="syncingProjectGroupSystems" @click="syncCurrentProjectGroupSystemsFromGit">从 Git 同步</el-button>
      <el-button v-if="canCreateSystem" type="primary" @click="openProjectGroupSystemCreateDialog">新增业务线系统</el-button>
    </div>
    <el-table :data="projectGroupSystems">
      <el-table-column prop="systemName" label="系统名称" min-width="180" />
      <el-table-column prop="description" label="说明" min-width="240" show-overflow-tooltip />
      <el-table-column prop="sortOrder" label="排序" width="90" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          {{ row.enabled ? '启用' : '停用' }}
        </template>
      </el-table-column>
      <el-table-column label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdateSystem" link type="primary" @click="openSystemEditDialog(row)">编辑</el-button>
          <el-button v-if="canDeleteSystem" link type="danger" @click="handleDeleteSystem(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </el-dialog>

  <el-dialog v-model="systemDialogVisible" :title="editingSystemId ? '编辑涉及系统' : '新增涉及系统'" width="520px">
    <el-form label-position="top">
      <el-form-item label="系统范围">
        <el-select v-model="systemForm.systemScope" style="width: 100%" :disabled="Boolean(editingSystemId)">
          <el-option label="业务线系统" value="PROJECT_GROUP" />
          <el-option label="中台系统" value="MIDDLE_PLATFORM" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="systemForm.systemScope === 'PROJECT_GROUP'" label="业务线">
        <el-input :model-value="businessLineText(systemForm.projectGroup)" disabled />
      </el-form-item>
      <el-form-item label="系统名称">
        <el-input v-model="systemForm.systemName" placeholder="例如 用户中心" />
      </el-form-item>
      <el-form-item label="排序">
        <el-input-number v-model="systemForm.sortOrder" :min="0" :step="1" style="width: 100%" />
      </el-form-item>
      <el-form-item label="状态">
        <el-switch v-model="systemForm.enabled" active-text="启用" inactive-text="停用" />
      </el-form-item>
      <el-form-item label="说明">
        <el-input v-model="systemForm.description" type="textarea" :rows="3" placeholder="可选" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="systemDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitSystem">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.table-card {
  padding: 24px;
}

.project-group-card {
  margin-top: 18px;
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.dialog-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 12px;
}

/* el-dialog 根元素不携带本组件 scoped 属性，弹窗容器规则需用 :global 命中 */
:global(.business-line-dialog) {
  --el-dialog-margin-top: 4vh;
  max-height: 82vh;
  display: flex;
  flex-direction: column;
}

:global(.business-line-dialog .el-dialog__header),
:global(.business-line-dialog .el-dialog__footer) {
  flex-shrink: 0;
}

:global(.business-line-dialog .el-dialog__body) {
  flex: 1;
  overflow-y: auto;
}

.access-config-section {
  padding-top: 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.access-config-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: 16px 0 12px;
}

.access-config-header p {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.access-config-table :deep(.el-table__cell) {
  padding: 4px 0;
}

.access-config-table :deep(.cell) {
  padding: 0 6px;
}

.access-prefix-placeholder {
  color: var(--el-text-color-placeholder);
  text-align: center;
}

.header-actions,
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.section-title {
  margin: 0;
  color: #111827;
  font-size: 20px;
}

.section-header-end { justify-content: flex-end; }

.project-group-option {
  display: grid;
  grid-template-columns: minmax(120px, 0.9fr) minmax(140px, 1.1fr);
  gap: 16px;
  align-items: center;
}

.project-group-option-name {
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-group-option-meta {
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-cell {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.project-cell-name {
  min-width: 0;
  color: #111827;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-cell-code {
  flex: 0 0 auto;
  color: #64748b;
  font-size: 12px;
}
</style>
