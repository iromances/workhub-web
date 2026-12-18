<script setup lang="ts">
import type { ElTree } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onDeactivated, onMounted, reactive, ref } from 'vue'

import {
  fetchMcpCapabilities,
  fetchMcpRolePolicy,
  saveMcpRolePolicy,
} from '@/api/mcp'
import { fetchProjectGroups } from '@/api/project'
import {
  createSystemRole,
  deleteSystemRole,
  fetchSystemPermissions,
  fetchSystemRolePermissions,
  fetchSystemRoles,
  updateSystemRole,
  updateSystemRolePermissions,
  updateSystemRoleStatus,
} from '@/api/system'
import { useAuthStore } from '@/stores/auth'
import type { McpCapabilityGroupSummary, McpRolePolicySaveRequest } from '@/types/mcp'
import type { SysPermission, SysRole, SysRoleSaveRequest } from '@/types/system'
import type { ProjectGroup } from '@/types/work-item'

import {
  buildRolePolicyToolSelection,
  getGroupSelectionState,
  resolveInitialSelectedTools,
  selectAllReadOnlyTools,
  toggleGroupTools,
  toggleSingleTool,
  visibleExternalTools,
} from './mcpRolePolicyTools'
import { canDisplayRolePermissions, changeRolePermission, sameRolePermissions } from './rolePermissions'

const authStore = useAuthStore()
const loading = ref(false)
const submitting = ref(false)
const roleDialogVisible = ref(false)
const permissionDialogVisible = ref(false)
const mcpPolicyDialogVisible = ref(false)
const mcpPolicyLoading = ref(false)
const mcpPolicySubmitting = ref(false)
const roles = ref<SysRole[]>([])
const permissions = ref<SysPermission[]>([])
const mcpCapabilities = ref<McpCapabilityGroupSummary[]>([])
const businessLines = ref<ProjectGroup[]>([])
const editingRole = ref<SysRole | null>(null)
const permissionEditingRole = ref<SysRole | null>(null)
const mcpPolicyEditingRole = ref<SysRole | null>(null)
const permissionTreeRef = ref<InstanceType<typeof ElTree>>()
const originalPermissionCodes = ref<string[]>([])
const checkedPermissionCodes = ref<string[]>([])
const permissionLoading = ref(false)
const permissionSaving = ref(false)
let permissionRequest = 0
const selectedMcpTools = ref<string[]>([])
const mcpPolicyForm = reactive<McpRolePolicySaveRequest>({
  enabled: false,
  capabilityGroups: [],
  allowedToolsOverride: [],
  deniedTools: [],
  businessLineScope: 'MEMBER_ONLY',
  businessLineCodes: [],
  allowProdEnv: false,
  allowWriteTools: false,
  clientTiers: ['INTERNAL_CLIENT', 'EXTERNAL_CLOUD_AI'],
  remark: '',
})
const filters = reactive({
  keyword: '',
})
const form = reactive<SysRoleSaveRequest>({
  roleCode: '',
  roleName: '',
  enabled: true,
  remark: '',
})

const treeProps = {
  label: 'permissionName',
  children: 'children',
}

const canCreate = computed(() => authStore.hasAnyPermission(['system:role:create', 'system:role:manage']))
const canUpdate = computed(() => authStore.hasAnyPermission(['system:role:update', 'system:role:manage']))
const canUpdateStatus = computed(() => authStore.hasAnyPermission(['system:role:status', 'system:role:manage']))
const canDelete = computed(() => authStore.hasAnyPermission(['system:role:delete', 'system:role:manage']))
const canAssignPermission = computed(() => authStore.hasAnyPermission(['system:role:assign-permission', 'system:role:manage']))
const canAssignMcpPolicy = computed(() =>
  authStore.hasAnyPermission(['system:role:assign-permission', 'system:role:manage', 'ops:mcp-governance:manage', 'ops:mcp-resource:manage']),
)
const externalCapabilityGroups = computed(() => mcpCapabilities.value.filter((g) => !g.internalAgentOnly))
const selectedMcpToolSet = computed(() => new Set(selectedMcpTools.value))
const totalExternalToolCount = computed(() =>
  externalCapabilityGroups.value.reduce((sum, group) => sum + visibleExternalTools(group).length, 0),
)

function handleToggleCapabilityGroup(groupCode: string, checked: string | number | boolean) {
  selectedMcpTools.value = toggleGroupTools(
    externalCapabilityGroups.value,
    groupCode,
    selectedMcpTools.value,
    Boolean(checked),
  )
}

function handleToggleSingleMcpTool(toolName: string, checked: string | number | boolean) {
  selectedMcpTools.value = toggleSingleTool(
    externalCapabilityGroups.value,
    selectedMcpTools.value,
    toolName,
    Boolean(checked),
  )
}

function handleSelectAllReadOnlyMcpTools() {
  selectedMcpTools.value = selectAllReadOnlyTools(externalCapabilityGroups.value)
}

function handleClearAllMcpTools() {
  selectedMcpTools.value = []
}

async function loadRoles() {
  loading.value = true
  try {
    roles.value = await fetchSystemRoles({ keyword: filters.keyword || undefined })
  } catch (error) {
    ElMessage.error('加载角色失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

function resetForm() {
  editingRole.value = null
  form.roleCode = ''
  form.roleName = ''
  form.enabled = true
  form.remark = ''
}

function openCreate() {
  resetForm()
  roleDialogVisible.value = true
}

function openEdit(row: SysRole) {
  editingRole.value = row
  form.roleCode = row.roleCode
  form.roleName = row.roleName
  form.enabled = row.enabled
  form.remark = row.remark || ''
  roleDialogVisible.value = true
}

async function submitRole() {
  if (!form.roleCode.trim() || !form.roleName.trim()) {
    ElMessage.warning('请填写角色编码和角色名称')
    return
  }
  submitting.value = true
  try {
    const request = normalizeRoleRequest()
    if (editingRole.value) {
      await updateSystemRole(editingRole.value.id, request)
    } else {
      await createSystemRole(request)
    }
    ElMessage.success('角色已保存')
    roleDialogVisible.value = false
    await loadRoles()
  } catch (error) {
    ElMessage.error('保存角色失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function toggleRole(row: SysRole) {
  try {
    await updateSystemRoleStatus(row.id, !row.enabled)
    ElMessage.success('角色状态已更新')
    await loadRoles()
  } catch (error) {
    ElMessage.error('更新角色状态失败')
    console.error(error)
  }
}

async function removeRole(row: SysRole) {
  try {
    await ElMessageBox.confirm(`确认删除角色 ${row.roleName}？`, '删除角色', { type: 'warning' })
    await deleteSystemRole(row.id)
    ElMessage.success('角色已删除')
    await loadRoles()
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('删除角色失败')
      console.error(error)
    }
  }
}

async function openPermissions(row: SysRole) {
  if (permissionDialogVisible.value || permissionSaving.value) return
  const request = ++permissionRequest
  permissionEditingRole.value = row
  permissionLoading.value = true
  permissionDialogVisible.value = true
  try {
    const [tree, codes] = await Promise.all([fetchSystemPermissions(), fetchSystemRolePermissions(row.id)])
    if (request !== permissionRequest) return
    if (!canDisplayRolePermissions(tree, codes)) {
      closePermissions()
      ElMessage.error('权限树与角色授权不匹配，请刷新后重新打开')
      return
    }
    permissions.value = tree
    originalPermissionCodes.value = codes
    checkedPermissionCodes.value = [...codes]
  } catch {
    if (request !== permissionRequest) return
    closePermissions()
    ElMessage.error('加载角色权限失败，请重新打开')
  } finally {
    if (request === permissionRequest) permissionLoading.value = false
  }
}

function closePermissions() {
  if (!permissionEditingRole.value) return
  permissionRequest++
  permissionDialogVisible.value = false
  permissionEditingRole.value = null
  permissionLoading.value = false
  permissions.value = []
  originalPermissionCodes.value = []
  checkedPermissionCodes.value = []
}

onDeactivated(closePermissions)

function handlePermissionCheck(node: SysPermission, state: { checkedKeys: Array<string | number> }) {
  const code = node.permissionCode
  checkedPermissionCodes.value = changeRolePermission(
    permissions.value, checkedPermissionCodes.value, code, state.checkedKeys.includes(code),
  )
  permissionTreeRef.value?.setCheckedKeys(checkedPermissionCodes.value)
}

async function submitPermissions() {
  const role = permissionEditingRole.value
  if (!role || permissionLoading.value || permissionSaving.value || !permissionTreeRef.value) return
  const request = permissionRequest
  const selected = [...checkedPermissionCodes.value]
  permissionSaving.value = true
  try {
    // 后端按角色全量替换。提交前复核编辑期间是否已有其他人修改。
    const latest = await fetchSystemRolePermissions(role.id)
    if (request !== permissionRequest) return
    if (!Array.isArray(latest) || !sameRolePermissions(originalPermissionCodes.value, latest)) {
      ElMessage.warning('该角色的权限已变更，请重新打开后核对')
      closePermissions()
      return
    }
    const saved = await updateSystemRolePermissions(role.id, selected)
    if (!Array.isArray(saved) || !sameRolePermissions(selected, saved)) {
      ElMessage.warning('返回的权限与所选项不一致，请重新打开核对')
      closePermissions()
      return
    }
    ElMessage.success('角色权限已保存')
    closePermissions()
  } catch {
    ElMessage.error('未能确认保存结果，请重新打开核对角色权限')
    closePermissions()
  } finally {
    permissionSaving.value = false
  }
}

async function openMcpPolicy(row: SysRole) {
  mcpPolicyEditingRole.value = row
  mcpPolicyDialogVisible.value = true
  mcpPolicyLoading.value = true
  try {
    const [policy, caps, lines] = await Promise.all([
      fetchMcpRolePolicy(row.id),
      mcpCapabilities.value.length ? Promise.resolve(mcpCapabilities.value) : fetchMcpCapabilities(),
      businessLines.value.length ? Promise.resolve(businessLines.value) : fetchProjectGroups().catch(() => [] as ProjectGroup[]),
    ])
    mcpCapabilities.value = caps
    businessLines.value = lines
    mcpPolicyForm.enabled = policy.enabled
    mcpPolicyForm.capabilityGroups = [...(policy.capabilityGroups || [])]
    mcpPolicyForm.allowedToolsOverride = [...(policy.allowedToolsOverride || [])]
    mcpPolicyForm.deniedTools = [...(policy.deniedTools || [])]
    selectedMcpTools.value = resolveInitialSelectedTools(caps, policy)
    mcpPolicyForm.businessLineScope = policy.businessLineScope || 'MEMBER_ONLY'
    mcpPolicyForm.businessLineCodes = [...(policy.businessLineCodes || [])]
    mcpPolicyForm.allowProdEnv = policy.allowProdEnv
    mcpPolicyForm.allowWriteTools = policy.allowWriteTools
    mcpPolicyForm.clientTiers = policy.clientTiers?.length
      ? [...policy.clientTiers]
      : ['INTERNAL_CLIENT', 'EXTERNAL_CLOUD_AI']
    mcpPolicyForm.remark = policy.remark || ''
  } catch (error) {
    ElMessage.error('加载角色 MCP 授权策略失败')
    console.error(error)
  } finally {
    mcpPolicyLoading.value = false
  }
}

async function submitMcpPolicy() {
  if (!mcpPolicyEditingRole.value) return
  if (mcpPolicyForm.enabled && mcpPolicyForm.businessLineScope === 'SPECIFIED' && !mcpPolicyForm.businessLineCodes.length) {
    ElMessage.warning('业务线范围为「指定业务线」时，请至少选择一条业务线')
    return
  }
  const serializedTools = buildRolePolicyToolSelection(externalCapabilityGroups.value, selectedMcpTools.value)
  mcpPolicySubmitting.value = true
  try {
    await saveMcpRolePolicy(mcpPolicyEditingRole.value.id, {
      enabled: mcpPolicyForm.enabled,
      capabilityGroups: serializedTools.capabilityGroups,
      allowedToolsOverride: serializedTools.allowedToolsOverride,
      deniedTools: serializedTools.deniedTools,
      businessLineScope: mcpPolicyForm.businessLineScope,
      businessLineCodes: [...mcpPolicyForm.businessLineCodes],
      allowProdEnv: mcpPolicyForm.allowProdEnv,
      allowWriteTools: serializedTools.allowWriteTools,
      clientTiers: [...mcpPolicyForm.clientTiers],
      remark: mcpPolicyForm.remark?.trim() || undefined,
    })
    ElMessage.success(`角色「${mcpPolicyEditingRole.value.roleName}」的 MCP 授权已保存`)
    mcpPolicyDialogVisible.value = false
  } catch (error) {
    ElMessage.error('保存角色 MCP 授权失败')
    console.error(error)
  } finally {
    mcpPolicySubmitting.value = false
  }
}

function normalizeRoleRequest(): SysRoleSaveRequest {
  return {
    roleCode: form.roleCode.trim(),
    roleName: form.roleName.trim(),
    enabled: form.enabled,
    remark: form.remark?.trim() || undefined,
  }
}

function permissionTypeLabel(type: string) {
  if (type === 'MENU') {
    return '菜单'
  }
  if (type === 'BUTTON') {
    return '按钮'
  }
  return '接口'
}

function permissionTypeTag(type: string) {
  if (type === 'MENU') {
    return 'success'
  }
  if (type === 'BUTTON') {
    return 'primary'
  }
  return 'info'
}

onMounted(loadRoles)
</script>

<template>
  <div class="page-card table-card">
    <el-form inline class="filter-form" @submit.prevent="loadRoles">
      <el-form-item label="关键字">
        <el-input v-model="filters.keyword" clearable placeholder="角色编码 / 名称" @keyup.enter="loadRoles" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="loadRoles">查询</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增角色</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="roles">
      <el-table-column prop="roleCode" label="角色编码" width="180" />
      <el-table-column prop="roleName" label="角色名称" width="160" />
      <el-table-column label="内置" width="90">
        <template #default="{ row }">
          <el-tag :type="row.builtIn ? 'warning' : 'info'">{{ row.builtIn ? '内置' : '自定义' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" min-width="220" show-overflow-tooltip />
      <el-table-column label="操作" width="320" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canAssignPermission" link type="primary" @click="openPermissions(row)">权限</el-button>
          <el-button v-if="canAssignMcpPolicy" link type="success" @click="openMcpPolicy(row)">MCP 授权</el-button>
          <el-button v-if="canUpdateStatus" link :type="row.enabled ? 'warning' : 'success'" @click="toggleRole(row)">
            {{ row.enabled ? '停用' : '启用' }}
          </el-button>
          <el-button v-if="canDelete && !row.builtIn" link type="danger" @click="removeRole(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <el-dialog v-model="roleDialogVisible" title="角色" width="560px">
    <el-form label-position="top">
      <el-form-item label="角色编码">
        <el-input v-model="form.roleCode" :disabled="Boolean(editingRole?.builtIn)" />
      </el-form-item>
      <el-form-item label="角色名称">
        <el-input v-model="form.roleName" />
      </el-form-item>
      <el-form-item label="启用">
        <el-switch v-model="form.enabled" />
      </el-form-item>
      <el-form-item label="备注">
        <el-input v-model="form.remark" type="textarea" :rows="3" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="roleDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitRole">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="permissionDialogVisible"
    :title="`配置权限 · ${permissionEditingRole?.roleName || ''}`"
    width="680px"
    :show-close="!permissionSaving"
    :close-on-click-modal="false"
    :close-on-press-escape="!permissionSaving"
    @close="closePermissions"
  >
    <el-skeleton v-if="permissionLoading" animated :rows="5" />
    <template v-else-if="permissionEditingRole">
      <el-alert
        type="info" show-icon :closable="false"
        title="勾选菜单不会授予下级操作。勾选操作会补选上级菜单，取消菜单会清除其下全部权限。"
      />
      <el-tree
        ref="permissionTreeRef"
        class="permission-tree"
        :data="permissions"
        :props="treeProps"
        node-key="permissionCode"
        :default-checked-keys="originalPermissionCodes"
        check-strictly
        show-checkbox
        default-expand-all
        :inert="permissionSaving"
        @check="handlePermissionCheck"
      >
        <template #default="{ data }">
          <span class="permission-node">
            <span class="permission-node-name">{{ data.permissionName }}</span>
            <el-tag class="permission-node-type" size="small" :type="permissionTypeTag(data.permissionType)" effect="plain">
              {{ permissionTypeLabel(data.permissionType) }}
            </el-tag>
            <span class="permission-node-code">{{ data.permissionCode }}</span>
          </span>
        </template>
      </el-tree>
    </template>
    <template #footer>
      <span v-if="!permissionLoading" class="permission-count">已选 {{ checkedPermissionCodes.length }} 项权限</span>
      <el-button :disabled="permissionSaving" @click="closePermissions">取消</el-button>
      <el-button type="primary" :disabled="permissionLoading" :loading="permissionSaving" @click="submitPermissions">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="mcpPolicyDialogVisible"
    :title="`角色 MCP 开放能力授权 · ${mcpPolicyEditingRole?.roleName || ''}`"
    width="860px"
    top="5vh"
    class="mcp-policy-dialog"
  >
    <el-form v-loading="mcpPolicyLoading" label-position="top">
      <el-alert
        type="info"
        :closable="false"
        show-icon
        style="margin-bottom: 14px"
        title="按角色统一管控外部 AI 可调用的企业集成与 WorkHub 能力；写操作受「开放治理与风控」全局写开关硬控制（默认关闭）。"
      />
      <el-form-item label="允许该角色通过外部 AI（OAuth / PAT）访问 MCP">
        <el-switch v-model="mcpPolicyForm.enabled" active-text="已开通" inactive-text="未开通" />
      </el-form-item>

      <el-form-item label="可用能力分组与具体 MCP 工具" class="mcp-tools-form-item">
        <div class="mcp-tools-toolbar">
          <span class="mcp-tools-summary">
            已选 <strong>{{ selectedMcpTools.length }}</strong> / {{ totalExternalToolCount }} 个工具
          </span>
          <div class="mcp-tools-actions">
            <el-button link type="primary" size="small" @click="handleSelectAllReadOnlyMcpTools">全选只读工具</el-button>
            <el-button link type="info" size="small" @click="handleClearAllMcpTools">清空</el-button>
          </div>
        </div>

        <div class="mcp-group-list">
          <div
            v-for="group in externalCapabilityGroups"
            :key="group.code"
            class="mcp-group-card"
            :class="{ 'is-write-group': group.writeGroup }"
          >
            <div class="mcp-group-card-head">
              <div class="mcp-group-card-title">
                <el-checkbox
                  :model-value="getGroupSelectionState(group, selectedMcpTools).checked"
                  :indeterminate="getGroupSelectionState(group, selectedMcpTools).indeterminate"
                  @change="handleToggleCapabilityGroup(group.code, $event)"
                >
                  <span class="mcp-group-name">{{ group.displayName }}</span>
                </el-checkbox>
                <el-tag v-if="group.writeGroup" size="small" type="danger" effect="light">写（全局关闭）</el-tag>
                <span class="mcp-group-desc">{{ group.description }}</span>
              </div>
              <span
                class="mcp-group-count"
                :class="{ 'is-active': getGroupSelectionState(group, selectedMcpTools).selectedCount > 0 }"
              >
                {{ getGroupSelectionState(group, selectedMcpTools).selectedCount }} / {{ getGroupSelectionState(group, selectedMcpTools).totalCount }}
              </span>
            </div>

            <div class="mcp-tool-grid">
              <div
                v-for="tool in visibleExternalTools(group)"
                :key="tool.toolName"
                class="mcp-tool-item"
                :class="{ 'is-checked': selectedMcpToolSet.has(tool.toolName) }"
              >
                <el-checkbox
                  :model-value="selectedMcpToolSet.has(tool.toolName)"
                  class="mcp-tool-checkbox"
                  @change="handleToggleSingleMcpTool(tool.toolName, $event)"
                >
                  <div class="mcp-tool-meta">
                    <div class="mcp-tool-title-row">
                      <span class="mcp-tool-label">{{ tool.displayName }}</span>
                      <el-tag
                        v-if="tool.toolName === 'get_mcp_approval_result'"
                        size="small"
                        type="info"
                        effect="plain"
                      >
                        有授权时自动附带
                      </el-tag>
                      <el-tag v-else-if="tool.writeOperation" size="small" type="danger" effect="plain">写</el-tag>
                      <el-tag v-else-if="tool.defaultRiskLevel === 'MEDIUM'" size="small" type="warning" effect="plain">中风险</el-tag>
                    </div>
                    <div class="mcp-tool-code">{{ tool.toolName }}</div>
                  </div>
                </el-checkbox>
              </div>
            </div>
          </div>
        </div>
      </el-form-item>

      <el-form-item label="业务线数据范围">
        <el-radio-group v-model="mcpPolicyForm.businessLineScope">
          <el-radio value="MEMBER_ONLY">仅员工所属业务线（默认，复用业务线成员关系）</el-radio>
          <el-radio value="SPECIFIED">指定业务线</el-radio>
          <el-radio value="ALL">全部业务线</el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="mcpPolicyForm.businessLineScope === 'SPECIFIED'" label="选择指定业务线" required>
        <el-select v-model="mcpPolicyForm.businessLineCodes" multiple filterable style="width: 100%" placeholder="请选择业务线">
          <el-option
            v-for="line in businessLines"
            :key="line.businessLineCode"
            :label="`${line.businessLineName} (${line.businessLineCode})`"
            :value="line.businessLineCode"
          />
        </el-select>
      </el-form-item>

      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="允许访问生产环境（PROD）资源与日志">
            <el-switch v-model="mcpPolicyForm.allowProdEnv" active-text="允许" inactive-text="禁止" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="允许接入的 AI 客户端等级">
            <el-checkbox-group v-model="mcpPolicyForm.clientTiers">
              <el-checkbox label="INTERNAL_CLIENT" value="INTERNAL_CLIENT">内网/本地客户端</el-checkbox>
              <el-checkbox label="EXTERNAL_CLOUD_AI" value="EXTERNAL_CLOUD_AI">外部云端 AI</el-checkbox>
            </el-checkbox-group>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="备注">
        <el-input v-model="mcpPolicyForm.remark" type="textarea" :rows="2" placeholder="说明该角色的 MCP 授权口径" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="mcpPolicyDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="mcpPolicySubmitting" @click="submitMcpPolicy">保存 MCP 授权</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.table-card {
  padding: 24px;
}

.filter-form {
  margin-top: 16px;
}

.permission-tree {
  max-height: 52vh;
  margin-top: 12px;
  overflow: auto;
}

.permission-count {
  margin-right: 16px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.permission-node {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.permission-node-name {
  min-width: 120px;
}

.permission-node-code {
  color: #909399;
  font-size: 12px;
}

.mcp-tools-form-item :deep(.el-form-item__content) {
  display: block;
}

.mcp-tools-toolbar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.mcp-tools-summary {
  font-size: 13px;
  color: #475569;
}

.mcp-tools-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.mcp-group-list {
  width: 100%;
  max-height: 360px;
  overflow-y: auto;
  padding-right: 4px;
  box-sizing: border-box;
}

.mcp-group-card {
  display: block;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #ffffff;
  overflow: hidden;
}

.mcp-group-card + .mcp-group-card {
  margin-top: 10px;
}

.mcp-group-card.is-write-group {
  border-color: #fecaca;
}

.mcp-group-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  background: #f8fafc;
  border-bottom: 1px solid #eef2f7;
}

.mcp-group-card.is-write-group .mcp-group-card-head {
  background: #fef2f2;
  border-bottom-color: #fee2e2;
}

.mcp-group-card-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.mcp-group-name {
  font-weight: 600;
  color: #1e293b;
}

.mcp-group-desc {
  font-size: 12px;
  color: #64748b;
}

.mcp-group-count {
  flex-shrink: 0;
  font-size: 12px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}

.mcp-group-count.is-active {
  color: #2563eb;
  font-weight: 600;
}

.mcp-tool-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 10px 12px;
}

.mcp-tool-item {
  border: 1px solid #eef2f7;
  border-radius: 6px;
  padding: 8px 10px;
  background: #ffffff;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.mcp-tool-item.is-checked {
  border-color: #bfdbfe;
  background: #f0f7ff;
}

.mcp-tool-checkbox {
  width: 100%;
  height: auto;
  align-items: flex-start;
  margin-right: 0;
}

.mcp-tool-checkbox :deep(.el-checkbox__input) {
  margin-top: 3px;
}

.mcp-tool-checkbox :deep(.el-checkbox__label) {
  flex: 1;
  min-width: 0;
  white-space: normal;
  line-height: 1.4;
}

.mcp-tool-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mcp-tool-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.mcp-tool-label {
  font-size: 13px;
  color: #1e293b;
  font-weight: 500;
}

.mcp-tool-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: #64748b;
  word-break: break-all;
}

@media (max-width: 720px) {
  .mcp-tool-grid {
    grid-template-columns: 1fr;
  }
}
</style>
