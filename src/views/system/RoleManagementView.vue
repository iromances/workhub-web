<script setup lang="ts">
import type { ElTree } from 'element-plus'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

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
const checkedPermissionCodes = ref<string[]>([])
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

const permissionData = computed(() => permissions.value)
const canCreate = computed(() => authStore.hasAnyPermission(['system:role:create', 'system:role:manage']))
const canUpdate = computed(() => authStore.hasAnyPermission(['system:role:update', 'system:role:manage']))
const canUpdateStatus = computed(() => authStore.hasAnyPermission(['system:role:status', 'system:role:manage']))
const canDelete = computed(() => authStore.hasAnyPermission(['system:role:delete', 'system:role:manage']))
const canAssignPermission = computed(() => authStore.hasAnyPermission(['system:role:assign-permission', 'system:role:manage']))
const canAssignMcpPolicy = computed(() =>
  authStore.hasAnyPermission(['system:role:assign-permission', 'system:role:manage', 'ops:mcp-governance:manage', 'ops:mcp-resource:manage']),
)
const externalCapabilityGroups = computed(() => mcpCapabilities.value.filter((g) => !g.internalAgentOnly))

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

async function loadPermissions() {
  permissions.value = await fetchSystemPermissions()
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
  permissionEditingRole.value = row
  await loadPermissions()
  checkedPermissionCodes.value = await fetchSystemRolePermissions(row.id)
  permissionDialogVisible.value = true
  requestAnimationFrame(() => {
    permissionTreeRef.value?.setCheckedKeys(checkedPermissionCodes.value)
  })
}

async function submitPermissions() {
  if (!permissionEditingRole.value) {
    return
  }
  submitting.value = true
  try {
    const checked = permissionTreeRef.value?.getCheckedKeys(false).map(String) || []
    const halfChecked = permissionTreeRef.value?.getHalfCheckedKeys().map(String) || []
    await updateSystemRolePermissions(permissionEditingRole.value.id, [...new Set([...checked, ...halfChecked])])
    ElMessage.success('角色权限已保存')
    permissionDialogVisible.value = false
  } catch (error) {
    ElMessage.error('保存角色权限失败')
    console.error(error)
  } finally {
    submitting.value = false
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
  mcpPolicySubmitting.value = true
  try {
    await saveMcpRolePolicy(mcpPolicyEditingRole.value.id, {
      enabled: mcpPolicyForm.enabled,
      capabilityGroups: [...mcpPolicyForm.capabilityGroups],
      allowedToolsOverride: [...(mcpPolicyForm.allowedToolsOverride || [])],
      deniedTools: [...(mcpPolicyForm.deniedTools || [])],
      businessLineScope: mcpPolicyForm.businessLineScope,
      businessLineCodes: [...mcpPolicyForm.businessLineCodes],
      allowProdEnv: mcpPolicyForm.allowProdEnv,
      allowWriteTools: mcpPolicyForm.allowWriteTools,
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

onMounted(async () => {
  await Promise.all([loadRoles(), loadPermissions()])
})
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

  <el-dialog v-model="permissionDialogVisible" title="配置权限" width="640px">
    <el-tree
      ref="permissionTreeRef"
      :data="permissionData"
      :props="treeProps"
      node-key="permissionCode"
      show-checkbox
      default-expand-all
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
    <template #footer>
      <el-button @click="permissionDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitPermissions">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="mcpPolicyDialogVisible"
    :title="`角色 MCP 开放能力授权 · ${mcpPolicyEditingRole?.roleName || ''}`"
    width="680px"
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

      <el-form-item label="可用能力分组">
        <el-checkbox-group v-model="mcpPolicyForm.capabilityGroups" class="mcp-group-grid">
          <el-checkbox
            v-for="group in externalCapabilityGroups"
            :key="group.code"
            :label="group.code"
            :value="group.code"
            border
            style="margin-bottom: 8px"
          >
            <span>{{ group.displayName }}</span>
            <el-tag v-if="group.writeGroup" size="small" type="danger" style="margin-left: 6px">写（全局关闭）</el-tag>
          </el-checkbox>
        </el-checkbox-group>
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
</style>
