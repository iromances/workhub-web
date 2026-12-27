<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Lock } from '@element-plus/icons-vue'

import {
  createSystemPermission,
  deleteSystemPermission,
  fetchPermissionMatrix,
  fetchSystemPermissions,
  grantRolePermission,
  updateSystemPermission,
  updateSystemPermissionSortOrders,
  updateSystemPermissionStatus,
  updateSystemRolePermissions,
} from '@/api/system'
import { useAuthStore } from '@/stores/auth'
import type { PermissionMatrix, PermissionMatrixRole, SysPermission, SysPermissionSaveRequest } from '@/types/system'
import {
  bulkTargetCodes,
  copyTargetCodes,
  descendantsOf,
  diffCodes,
  eligibleParents,
  enabledTreeCodes,
  filterRows,
  flattenPermissionTree,
  isProtectedNode,
  mergeReplacedCodes,
  previewToggle,
  swapSortOrders,
  validatePermissionForm,
  type PermissionForm,
} from './permissionManagement'

const route = useRoute()
const authStore = useAuthStore()

const canAssign = computed(() => authStore.hasAnyPermission(['system:role:assign-permission', 'system:role:manage']))
const canManage = computed(() => authStore.hasPermission('system:permission:manage'))
const activeTab = ref<'matrix' | 'catalog'>('matrix')

// ---------- 菜单权限矩阵 ----------

const matrix = ref<PermissionMatrix | null>(null)
const matrixLoading = ref(false)
const includeDisabled = ref(false)
const roleFilter = ref<number[]>([])
const keyword = ref('')
const highlightRoleId = ref<number | null>(null)
/** 正在写入的角色列：请求返回前整列禁用，避免同一角色的两次提交互相覆盖 */
const savingRoles = reactive(new Set<number>())

const allRoles = computed(() => matrix.value?.roles ?? [])
const roles = computed(() => allRoles.value.filter((role) => !roleFilter.value.length || roleFilter.value.includes(role.id)))
const rows = computed(() => filterRows(flattenPermissionTree(matrix.value?.permissions ?? []), keyword.value))
const descendants = computed(() => descendantsOf(matrix.value?.permissions ?? []))
const grantsByRole = computed(() => {
  const result = new Map<number, Set<string>>()
  for (const role of allRoles.value) {
    const codes = matrix.value?.grants[String(role.id)]
    result.set(role.id, new Set(Array.isArray(codes) ? codes : []))
  }
  return result
})

async function loadMatrix() {
  matrixLoading.value = true
  try {
    const data = await fetchPermissionMatrix({ includeDisabled: includeDisabled.value })
    matrix.value = {
      permissions: Array.isArray(data?.permissions) ? data.permissions : [],
      roles: Array.isArray(data?.roles) ? data.roles : [],
      grants: data?.grants && typeof data.grants === 'object' ? data.grants : {},
    }
    locateRole()
  } catch (error) {
    ElMessage.error(apiMessage(error, '加载权限矩阵失败'))
  } finally {
    matrixLoading.value = false
  }
}

/** 从角色页带 ?role=<id> 进入：该角色的列在筛选后可见并高亮；角色可能已停用，带上停用项重新加载。 */
function locateRole() {
  const query = route.query.role
  const id = Number(query)
  const wanted = query && Number.isInteger(id) && id > 0 ? id : null
  highlightRoleId.value = wanted
  if (wanted === null) {
    return
  }
  roleFilter.value = []
  const present = allRoles.value.some((role) => role.id === wanted)
  if (!present && !includeDisabled.value) {
    includeDisabled.value = true
    void loadMatrix()
    return
  }
  void scrollRoleIntoView(wanted)
}

async function scrollRoleIntoView(id: number) {
  await nextTick()
  document
    .querySelector(`.permission-matrix th[data-role-id="${id}"]`)
    ?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
}

watch(() => route.query.role, locateRole)

function roleLabel(role: PermissionMatrixRole) {
  return `${role.roleName} (${role.roleCode})`
}

function setGrants(roleId: number, codes: string[]) {
  if (matrix.value) {
    matrix.value.grants[String(roleId)] = [...codes]
  }
}

function roleGrants(roleId: number): string[] {
  return matrix.value?.grants[String(roleId)] ?? []
}

/** 单元格三态：已授权；自身未授权但下级有授权时显示半选。 */
function cellState(role: PermissionMatrixRole, node: SysPermission): 'checked' | 'mixed' | 'none' {
  const granted = grantsByRole.value.get(role.id)
  if (!granted?.size) {
    return 'none'
  }
  if (granted.has(node.permissionCode)) {
    return 'checked'
  }
  return (descendants.value.get(node.permissionCode) ?? []).some((code) => granted.has(code)) ? 'mixed' : 'none'
}

function cellDisabled(role: PermissionMatrixRole, node: SysPermission) {
  return role.locked || !canAssign.value || !node.enabled || savingRoles.has(role.id)
}

function cellTitle(role: PermissionMatrixRole, node: SysPermission) {
  if (role.locked) {
    return '超级管理员固定拥有全部权限，不能修改'
  }
  if (!node.enabled) {
    return '该权限点已停用'
  }
  return canAssign.value ? '点击切换授权，立即生效' : '当前账号只能查看'
}

async function toggleCell(role: PermissionMatrixRole, node: SysPermission, event: Event) {
  const input = event.target as HTMLInputElement
  const granted = input.checked
  if (cellDisabled(role, node)) {
    // 同一角色的请求返回前整列禁用；渲染之前落下的点击把显示状态拨回去
    input.checked = cellState(role, node) === 'checked'
    return
  }
  const before = roleGrants(role.id)
  const optimistic = previewToggle(matrix.value?.permissions ?? [], before, node.permissionCode, granted)
  setGrants(role.id, optimistic)
  savingRoles.add(role.id)
  try {
    const saved = await grantRolePermission(role.id, node.permissionCode, granted)
    setGrants(role.id, Array.isArray(saved) ? saved : optimistic)
  } catch (error) {
    setGrants(role.id, before)
    ElMessage.error(apiMessage(error, '保存授权失败'))
  } finally {
    savingRoles.delete(role.id)
  }
}

type BulkAction = 'all' | 'view' | 'clear' | 'copy'

async function runBulk(role: PermissionMatrixRole, action: BulkAction) {
  if (!canAssign.value || role.locked || savingRoles.has(role.id)) {
    return
  }
  const tree = matrix.value?.permissions ?? []
  const enabled = enabledTreeCodes(tree)
  if (action === 'copy') {
    copyTarget.value = role
    copySourceId.value = undefined
    copyVisible.value = true
    return
  }
  let target: string[]
  let detail: string
  if (action === 'all') {
    target = bulkTargetCodes(tree, 'all')
    detail = `勾选全部 ${target.length} 个权限点`
  } else if (action === 'view') {
    target = bulkTargetCodes(tree, 'view')
    detail = `只保留 ${target.length} 个目录与菜单，取消全部按钮`
  } else {
    target = []
    const removed = roleGrants(role.id).filter((code) => enabled.includes(code)).length
    detail = `移除当前的 ${removed} 项授权`
  }
  try {
    await ElMessageBox.confirm(
      `将为角色「${role.roleName}」${detail}，其他角色不受影响。`,
      '批量授权',
      { type: 'warning', confirmButtonText: '确认执行', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  await replaceRole(role, target)
}

/** 全量替换由服务端只替换启用权限点上的授权；树外与停用的编码沿用原值。 */
async function replaceRole(role: PermissionMatrixRole, target: string[]) {
  const previous = roleGrants(role.id)
  savingRoles.add(role.id)
  try {
    const saved = await updateSystemRolePermissions(role.id, target)
    setGrants(role.id, mergeReplacedCodes(previous, enabledTreeCodes(matrix.value?.permissions ?? []), Array.isArray(saved) ? saved : target))
  } catch (error) {
    ElMessage.error(apiMessage(error, '批量授权失败'))
  } finally {
    savingRoles.delete(role.id)
  }
}

const copyVisible = ref(false)
const copyTarget = ref<PermissionMatrixRole | null>(null)
const copySourceId = ref<number>()
const copySources = computed(() => allRoles.value.filter((role) => role.id !== copyTarget.value?.id))
const copyDiff = computed(() => {
  const source = copySources.value.find((role) => role.id === copySourceId.value)
  if (!copyTarget.value || !source) {
    return null
  }
  const tree = matrix.value?.permissions ?? []
  return diffCodes(
    copyTargetCodes(tree, roleGrants(copyTarget.value.id)),
    copyTargetCodes(tree, roleGrants(source.id)),
  )
})

async function confirmCopy() {
  if (!copyTarget.value || copyDiff.value === null || savingRoles.has(copyTarget.value.id)) {
    return
  }
  copyVisible.value = false
  await replaceRole(copyTarget.value, copyTargetCodes(matrix.value?.permissions ?? [], roleGrants(copySourceId.value ?? -1)))
}

// ---------- 菜单与按钮 ----------

const catalog = ref<SysPermission[]>([])
const catalogLoading = ref(false)
const catalogIncludeDisabled = ref(false)
const statusSaving = reactive(new Set<string>())
const formVisible = ref(false)
const formSaving = ref(false)
const editing = ref<SysPermission | null>(null)
const form = reactive<PermissionForm>({
  permissionType: 'MENU',
  permissionCode: '',
  permissionName: '',
  parentCode: '',
  routePath: '',
  visible: true,
  sortOrder: undefined,
  remark: '',
})
const parentOptions = computed(() =>
  eligibleParents(catalog.value, form.permissionType, editing.value?.permissionCode ?? ''),
)
const formTitle = computed(() => {
  const typeLabel = { DIR: '目录', MENU: '菜单', BUTTON: '按钮' }[form.permissionType] ?? '权限点'
  return `${editing.value ? '编辑' : '新增'}${typeLabel}`
})

async function loadCatalog() {
  catalogLoading.value = true
  try {
    const data = await fetchSystemPermissions({ includeDisabled: catalogIncludeDisabled.value })
    catalog.value = Array.isArray(data) ? data : []
  } catch (error) {
    ElMessage.error(apiMessage(error, '加载菜单与按钮失败'))
  } finally {
    catalogLoading.value = false
  }
}

/** 菜单的名称、层级、排序变化会改变当前账号的侧边栏，写完后一并刷新。 */
async function afterCatalogChange() {
  await Promise.all([loadCatalog(), authStore.loadProfile().catch(() => undefined)])
}

function resetForm(type: string, parent?: SysPermission) {
  form.permissionType = type
  form.permissionCode = ''
  form.permissionName = ''
  form.parentCode = parent?.permissionCode ?? ''
  form.routePath = ''
  form.visible = true
  form.sortOrder = undefined
  form.remark = ''
}

function openCreate(type: string, parent?: SysPermission) {
  editing.value = null
  resetForm(type, parent)
  formVisible.value = true
}

// 新增时切换类型会改变可选的上级
watch(
  () => form.permissionType,
  () => {
    if (!editing.value) {
      form.parentCode = ''
    }
  },
)

function openEdit(row: SysPermission) {
  editing.value = row
  form.permissionType = row.permissionType
  form.permissionCode = row.permissionCode
  form.permissionName = row.permissionName
  form.parentCode = row.parentCode ?? ''
  form.routePath = row.routePath ?? ''
  form.visible = row.visible !== false
  form.sortOrder = row.sortOrder
  form.remark = row.remark ?? ''
  formVisible.value = true
}

async function submitForm() {
  const isMenu = form.permissionType === 'MENU'
  const error = validatePermissionForm(catalog.value, form, Boolean(editing.value))
  if (error) {
    ElMessage.warning(error)
    return
  }
  const request: SysPermissionSaveRequest = {
    permissionCode: editing.value ? undefined : form.permissionCode.trim(),
    permissionName: form.permissionName.trim(),
    permissionType: form.permissionType,
    parentCode: form.parentCode.trim() || undefined,
    routePath: isMenu ? form.routePath.trim() : undefined,
    visible: isMenu ? form.visible : undefined,
    sortOrder: form.sortOrder,
    remark: form.remark.trim() || undefined,
  }
  formSaving.value = true
  try {
    if (editing.value) {
      await updateSystemPermission(editing.value.permissionCode, request)
      ElMessage.success('权限点已更新')
    } else {
      await createSystemPermission(request)
      ElMessage.success('权限点已创建，已自动授予超级管理员')
    }
    formVisible.value = false
    await afterCatalogChange()
  } catch (error) {
    ElMessage.error(apiMessage(error, '保存权限点失败'))
  } finally {
    formSaving.value = false
  }
}

async function toggleStatus(row: SysPermission) {
  statusSaving.add(row.permissionCode)
  try {
    await updateSystemPermissionStatus(row.permissionCode, !row.enabled)
    ElMessage.success(row.enabled ? '权限点已停用' : '权限点已启用')
    await afterCatalogChange()
  } catch (error) {
    ElMessage.error(apiMessage(error, '更新状态失败'))
  } finally {
    statusSaving.delete(row.permissionCode)
  }
}

async function move(row: SysPermission, direction: -1 | 1) {
  const orders = swapSortOrders(catalog.value, row.permissionCode, direction)
  if (!orders) {
    return
  }
  try {
    await updateSystemPermissionSortOrders(orders)
    await afterCatalogChange()
  } catch (error) {
    ElMessage.error(apiMessage(error, '调整排序失败'))
  }
}

async function remove(row: SysPermission) {
  try {
    await ElMessageBox.confirm(`确认删除「${row.permissionName}」（${row.permissionCode}）？`, '删除权限点', { type: 'warning', cancelButtonText: '取消' })
  } catch {
    return
  }
  try {
    await deleteSystemPermission(row.permissionCode)
    ElMessage.success('权限点已删除')
    await afterCatalogChange()
  } catch (error) {
    ElMessage.error(apiMessage(error, '删除失败'))
  }
}

function typeLabel(type: string) {
  return { DIR: '目录', MENU: '菜单', BUTTON: '按钮' }[type] ?? type
}

function typeTag(type: string) {
  return (type === 'MENU' ? 'success' : type === 'BUTTON' ? 'primary' : 'warning') as 'success' | 'primary' | 'warning'
}

function apiMessage(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message
  return typeof message === 'string' && message ? message : fallback
}

// 第一次切到「菜单与按钮」时再加载目录；之后由查询和每次写入后的重载维护
watch(
  activeTab,
  (value) => {
    if (value === 'catalog' && !catalog.value.length) {
      void loadCatalog()
    }
  },
  { immediate: true },
)

onMounted(() => {
  void loadMatrix()
})
</script>

<template>
  <div class="page-card permission-page">
    <div class="page-toolbar">
      <h2 class="page-title">权限管理</h2>
      <p class="page-subtitle">
        行是目录、菜单、按钮，列是角色。勾选立即生效并写入「权限审计」：勾选按钮会补上它的菜单和目录，取消目录或菜单会一并取消其下全部权限。
      </p>
    </div>

    <el-tabs v-model="activeTab">
      <el-tab-pane label="菜单权限" name="matrix">
        <el-form inline class="filter-form" @submit.prevent="loadMatrix">
          <el-form-item label="角色">
            <el-select
              v-model="roleFilter"
              multiple
              collapse-tags
              collapse-tags-tooltip
              clearable
              filterable
              placeholder="全部角色"
              style="width: 280px"
            >
              <el-option v-for="role in allRoles" :key="role.id" :label="roleLabel(role)" :value="role.id" />
            </el-select>
          </el-form-item>
          <el-form-item label="权限点">
            <el-input v-model="keyword" clearable placeholder="名称 / 编码" style="width: 200px" />
          </el-form-item>
          <el-form-item label="显示停用项">
            <el-switch v-model="includeDisabled" @change="loadMatrix" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="loadMatrix">查询</el-button>
          </el-form-item>
        </el-form>

        <el-alert
          v-if="!canAssign"
          type="info"
          show-icon
          :closable="false"
          style="margin-bottom: 12px"
          title="当前账号只能查看权限矩阵，不能修改授权。"
        />

        <div v-loading="matrixLoading" class="matrix-scroll">
          <el-empty v-if="!matrixLoading && !roles.length" description="没有可显示的角色" />
          <table v-else class="permission-matrix">
            <thead>
              <tr>
                <th class="matrix-name-cell">权限点</th>
                <th
                  v-for="role in roles"
                  :key="role.id"
                  :data-role-id="role.id"
                  :class="{
                    'is-highlighted': role.id === highlightRoleId,
                    'is-saving': savingRoles.has(role.id),
                    'is-disabled-role': !role.enabled,
                  }"
                >
                  <div class="role-head">
                    <div class="role-name" :title="roleLabel(role)">
                      <el-icon v-if="role.locked" class="role-lock" title="超级管理员固定拥有全部权限，不能修改"><Lock /></el-icon>
                      {{ role.roleName }}
                    </div>
                    <div class="role-meta">
                      <span>{{ role.userCount }} 个账号</span>
                      <el-tag v-if="role.locked" size="small" type="warning" effect="plain">固定全部</el-tag>
                      <el-tag v-else-if="!role.enabled" size="small" type="info" effect="plain">已停用</el-tag>
                    </div>
                    <el-dropdown
                      v-if="canAssign && !role.locked"
                      trigger="click"
                      @command="(command: string) => runBulk(role, command as BulkAction)"
                    >
                      <el-button link type="primary" size="small" :disabled="savingRoles.has(role.id)">批量</el-button>
                      <template #dropdown>
                        <el-dropdown-menu>
                          <el-dropdown-item command="all">全选</el-dropdown-item>
                          <el-dropdown-item command="view">仅查看权限</el-dropdown-item>
                          <el-dropdown-item command="copy">从其他角色复制</el-dropdown-item>
                          <el-dropdown-item command="clear" divided>清空</el-dropdown-item>
                        </el-dropdown-menu>
                      </template>
                    </el-dropdown>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.node.permissionCode" :class="{ 'is-disabled-row': !row.node.enabled }">
                <td class="matrix-name-cell" :style="{ paddingLeft: `${14 + row.depth * 20}px` }">
                  <span class="perm-name">{{ row.node.permissionName }}</span>
                  <el-tag size="small" effect="plain" :type="typeTag(row.node.permissionType)">
                    {{ typeLabel(row.node.permissionType) }}
                  </el-tag>
                  <el-tag v-if="row.node.permissionType === 'MENU' && row.node.visible === false" size="small" type="info" effect="plain">
                    不进侧边栏
                  </el-tag>
                  <el-tag v-if="!row.node.enabled" size="small" type="danger" effect="plain">停用</el-tag>
                  <span class="perm-code">{{ row.node.permissionCode }}</span>
                </td>
                <td
                  v-for="role in roles"
                  :key="role.id"
                  :class="{ 'is-highlighted': role.id === highlightRoleId, 'is-saving': savingRoles.has(role.id) }"
                >
                  <input
                    class="cell-check"
                    type="checkbox"
                    :checked="cellState(role, row.node) === 'checked'"
                    :indeterminate="cellState(role, row.node) === 'mixed'"
                    :disabled="cellDisabled(role, row.node)"
                    :aria-label="`${role.roleName} ${row.node.permissionName}`"
                    :title="cellTitle(role, row.node)"
                    @change="toggleCell(role, row.node, $event)"
                  >
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </el-tab-pane>

      <el-tab-pane v-if="canManage" label="菜单与按钮" name="catalog">
        <el-form inline class="filter-form" @submit.prevent="loadCatalog">
          <el-form-item label="显示停用项">
            <el-switch v-model="catalogIncludeDisabled" @change="loadCatalog" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="openCreate('DIR')">新增目录</el-button>
            <el-button type="primary" @click="openCreate('MENU')">新增菜单</el-button>
            <el-button type="primary" @click="openCreate('BUTTON')">新增按钮</el-button>
            <el-button type="primary" @click="loadCatalog">查询</el-button>
          </el-form-item>
        </el-form>

        <el-alert
          type="info"
          show-icon
          :closable="false"
          style="margin-bottom: 12px"
          title="内置项由迁移脚本写入，不能删除、不能改编码。「权限管理」「角色管理」及其上级不能停用或删除；有下级或仍有角色授权的权限点要先清理才能删除。停用目录或菜单等于停用它的全部下级。"
        />

        <el-table
          v-loading="catalogLoading"
          :data="catalog"
          row-key="permissionCode"
          default-expand-all
          :tree-props="{ children: 'children' }"
        >
          <el-table-column label="名称" min-width="300">
            <template #default="{ row }">
              <span class="perm-name">{{ row.permissionName }}</span>
              <el-tag size="small" effect="plain" :type="typeTag(row.permissionType)">
                {{ typeLabel(row.permissionType) }}
              </el-tag>
              <el-tag v-if="row.permissionType === 'MENU' && row.visible === false" size="small" type="info" effect="plain">
                不进侧边栏
              </el-tag>
              <el-tag v-if="!row.builtIn" size="small" type="warning" effect="plain">自定义</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="编码" min-width="230">
            <template #default="{ row }">
              <code class="perm-code">{{ row.permissionCode }}</code>
            </template>
          </el-table-column>
          <el-table-column label="路由" min-width="180">
            <template #default="{ row }">
              <span>{{ row.routePath || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="排序" width="80" prop="sortOrder" />
          <el-table-column label="启用" width="90">
            <template #default="{ row }">
              <el-switch
                :model-value="row.enabled"
                :disabled="isProtectedNode(catalog, row.permissionCode)"
                :loading="statusSaving.has(row.permissionCode)"
                @change="toggleStatus(row)"
              />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="330" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
              <template v-if="row.permissionType === 'DIR'">
                <el-button link type="primary" @click="openCreate('DIR', row)">新增目录</el-button>
                <el-button link type="primary" @click="openCreate('MENU', row)">新增菜单</el-button>
              </template>
              <el-button v-if="row.permissionType === 'MENU'" link type="primary" @click="openCreate('BUTTON', row)">
                新增按钮
              </el-button>
              <el-button link :disabled="!swapSortOrders(catalog, row.permissionCode, -1)" @click="move(row, -1)">上移</el-button>
              <el-button link :disabled="!swapSortOrders(catalog, row.permissionCode, 1)" @click="move(row, 1)">下移</el-button>
              <el-button v-if="!row.builtIn" link type="danger" @click="remove(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="formVisible" :title="formTitle" width="560px">
      <el-form label-position="top" @submit.prevent="submitForm">
        <el-form-item label="类型">
          <el-radio-group v-model="form.permissionType" :disabled="Boolean(editing)">
            <el-radio-button value="DIR">目录</el-radio-button>
            <el-radio-button value="MENU">菜单</el-radio-button>
            <el-radio-button value="BUTTON">按钮</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="编码" required>
          <el-input
            v-model="form.permissionCode"
            :disabled="Boolean(editing)"
            maxlength="128"
            placeholder="创建后不能修改，如 report:daily:view"
          />
        </el-form-item>
        <el-form-item label="名称" required>
          <el-input v-model="form.permissionName" maxlength="128" />
        </el-form-item>
        <el-form-item :label="form.permissionType === 'BUTTON' ? '所属菜单' : '上级目录'" :required="form.permissionType === 'BUTTON'">
          <el-tree-select
            v-model="form.parentCode"
            :data="parentOptions"
            :props="{ label: 'permissionName', value: 'permissionCode', children: 'children', disabled: 'ineligible' }"
            check-strictly
            clearable
            filterable
            default-expand-all
            :render-after-expand="false"
            :placeholder="form.permissionType === 'BUTTON' ? '选择按钮所属的菜单' : '不选则为顶层'"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item v-if="form.permissionType === 'MENU'" label="路由" required>
          <el-input v-model="form.routePath" maxlength="255" placeholder="以 / 开头，如 /reports/daily" />
        </el-form-item>
        <el-form-item v-if="form.permissionType === 'MENU'" label="进侧边栏">
          <el-switch v-model="form.visible" />
          <span class="form-hint">关闭后可以按路由访问，但不出现在侧边栏</span>
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sortOrder" :min="0" :max="9999" controls-position="right" />
          <span class="form-hint">同级内数值小的靠前；不填排在同级最后</span>
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" maxlength="255" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">取消</el-button>
        <el-button type="primary" :loading="formSaving" @click="submitForm">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="copyVisible" :title="`从其他角色复制到「${copyTarget?.roleName ?? ''}」`" width="480px">
      <el-form label-position="top">
        <el-form-item label="来源角色" required>
          <el-select v-model="copySourceId" filterable placeholder="选择要复制的角色" style="width: 100%">
            <el-option v-for="role in copySources" :key="role.id" :label="roleLabel(role)" :value="role.id" />
          </el-select>
        </el-form-item>
      </el-form>
      <p v-if="copyDiff" class="copy-diff">
        复制后新增 {{ copyDiff.added.length }} 项、移除 {{ copyDiff.removed.length }} 项；树外的历史授权保持不变。
      </p>
      <p v-else class="copy-diff">只复制当前启用的目录、菜单和按钮上的授权，源角色里其他编码不带过来。</p>
      <template #footer>
        <el-button @click="copyVisible = false">取消</el-button>
        <el-button type="primary" :disabled="copyDiff === null" :loading="Boolean(copyTarget && savingRoles.has(copyTarget.id))" @click="confirmCopy">
          确认复制
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.permission-page {
  padding: 24px;
}

.filter-form {
  margin-top: 16px;
}

.matrix-scroll {
  min-height: 240px;
  max-height: calc(100vh - 370px);
  overflow: auto;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}

.permission-matrix {
  width: max-content;
  min-width: 100%;
  border-spacing: 0;
  font-size: 13px;
}

.permission-matrix th,
.permission-matrix td {
  padding: 8px 10px;
  border-bottom: 1px solid #f1f5f9;
  text-align: center;
  vertical-align: middle;
  white-space: nowrap;
}

.permission-matrix tbody tr:last-child td {
  border-bottom: none;
}

.permission-matrix thead th {
  position: sticky;
  top: 0;
  z-index: 2;
  min-width: 108px;
  border-bottom: 1px solid #e2e8f0;
  background: #f8fafc;
}

/* 名称列固定在左侧，横向滚动时可见 */
.permission-matrix .matrix-name-cell {
  position: sticky;
  left: 0;
  z-index: 1;
  min-width: 340px;
  background: #fff;
  text-align: left;
}

.permission-matrix thead .matrix-name-cell {
  z-index: 3;
  background: #f8fafc;
}

.permission-matrix tbody tr:hover td {
  background: #f1f5f9;
}

.permission-matrix tbody tr.is-disabled-row .matrix-name-cell {
  color: #94a3b8;
}

.permission-matrix th.is-highlighted,
.permission-matrix td.is-highlighted,
.permission-matrix tbody tr:hover td.is-highlighted {
  background: #ecfdf5;
}

.permission-matrix th.is-highlighted {
  box-shadow: inset 0 -2px 0 #10b981;
}

.permission-matrix td.is-saving {
  opacity: 0.55;
}

.role-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.role-name {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 150px;
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
}

.role-lock {
  color: var(--el-color-warning);
}

.role-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 400;
}

.cell-check {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--el-color-primary);
  cursor: pointer;
  vertical-align: middle;
}

.cell-check:disabled {
  cursor: not-allowed;
}

.perm-name {
  margin-right: 6px;
  color: #1e293b;
}

.perm-code {
  margin-left: 6px;
  color: #94a3b8;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.form-hint {
  margin-left: 10px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.copy-diff {
  margin: 0;
  color: #475569;
  font-size: 13px;
  line-height: 1.6;
}
</style>
