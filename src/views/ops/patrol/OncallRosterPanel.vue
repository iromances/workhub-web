<script setup lang="ts">
/**
 * 值班与责任表（REQ-8537152e）：每条业务线（或全部业务线）可按环境（或全部环境）配置主值班、备值班、开发负责人、业务负责人。
 * v1.4 起是「Agent团队」下的独立菜单（AgentOncallView）；读接口另接受菜单的权限码，增改删仍用系统预警的权限码。
 * 通报时的路由、超时后的升级都在后端：业务线自己配了某个角色就用它的，没配的退到全部业务线的。
 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createOncallRoster,
  deleteOncallRoster,
  fetchOncallRoster,
  fetchPatrolConfigOptions,
  updateOncallRoster,
} from '@/api/patrol'
import { useAuthStore } from '@/stores/auth'
import type { OncallRosterEntry, OncallRosterPayload, PatrolConfigOptions } from '@/types/patrol'
import {
  ALL_BUSINESS_LINES,
  ALL_BUSINESS_LINES_LABEL,
  ALL_ENVIRONMENTS,
  ONCALL_ROLES,
  businessLineChoices,
  businessLineLabel,
  emptyRosterForm,
  environmentChoices as environmentChoiceList,
  environmentLabel,
  roleDescription,
  validateRosterForm,
} from './patrolConfig'

const auth = useAuthStore()
const canCreate = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))
const canUpdate = computed(() => auth.hasAnyPermission(['ops:system-alert:update', 'ops:system-alert:manage']))
const canDelete = computed(() => auth.hasAnyPermission(['ops:system-alert:delete', 'ops:system-alert:manage']))

const loading = ref(false)
const submitting = ref(false)
const rows = ref<OncallRosterEntry[]>([])
const filterLine = ref('')
const options = ref<PatrolConfigOptions>({ businessLines: [], users: [], defaultSuppressHours: 24 })
const dialogVisible = ref(false)
const editingId = ref<number | null>(null)
const form = ref<OncallRosterPayload>(emptyRosterForm())

/** 筛选：全部业务线（只看对全部业务线生效的记录）、启用的业务线，加上表里已配置但后来停用的业务线。 */
const lineChoices = computed(() => businessLineChoices(options.value.businessLines, rows.value))

/** 新增时的业务线下拉：第一项是全部业务线，其后是启用的业务线。 */
const formLineChoices = computed(() => [{ code: ALL_BUSINESS_LINES, name: ALL_BUSINESS_LINES_LABEL }, ...options.value.businessLines])

const selectedLine = computed(() => options.value.businessLines.find(line => line.code === form.value.businessLineCode))
const forAllLines = computed(() => form.value.businessLineCode === ALL_BUSINESS_LINES)

/** 环境下拉：全部环境 + 该业务线支持的环境；已保存的旧值不在支持范围内时也要能显示。选了全部业务线时只有全部环境。 */
const environmentChoices = computed(() => environmentChoiceList(selectedLine.value?.environments, form.value.environmentCode))

const userChoices = computed(() => options.value.users.map(user => ({
  value: user.userName,
  label: user.displayName && user.displayName !== user.userName ? `${user.displayName}（${user.userName}）` : user.userName,
})))

function userText(row: OncallRosterEntry): string {
  return row.displayName && row.displayName !== row.userName ? `${row.displayName}（${row.userName}）` : row.userName
}

function lineText(code: string, name: string): string {
  return businessLineLabel(code, name)
}

async function loadOptions() {
  try {
    options.value = await fetchPatrolConfigOptions()
  } catch { /* 下拉加载失败不阻塞列表 */ }
}

async function load() {
  loading.value = true
  try {
    rows.value = await fetchOncallRoster(filterLine.value || undefined)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载值班与责任表失败')
  } finally {
    loading.value = false
  }
}

/** 切换业务线：原环境不在新业务线支持范围内时退回「全部环境」。 */
function onLineChange() {
  if (form.value.environmentCode !== ALL_ENVIRONMENTS
    && !selectedLine.value?.environments.includes(form.value.environmentCode)) {
    form.value.environmentCode = ALL_ENVIRONMENTS
  }
}

function openCreate() {
  editingId.value = null
  form.value = emptyRosterForm(filterLine.value || options.value.businessLines[0]?.code || '')
  dialogVisible.value = true
}

/** 业务线、环境、角色、用户是唯一键，编辑只能改是否启用与备注。 */
function openEdit(row: OncallRosterEntry) {
  editingId.value = row.id
  form.value = {
    businessLineCode: row.businessLineCode,
    environmentCode: row.environmentCode,
    role: row.role,
    userName: row.userName,
    enabled: row.enabled,
    remark: row.remark || '',
  }
  dialogVisible.value = true
}

async function submit() {
  const error = validateRosterForm(form.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    if (editingId.value == null) {
      await createOncallRoster(form.value)
      ElMessage.success('已新增值班人')
    } else {
      await updateOncallRoster(editingId.value, { enabled: form.value.enabled, remark: form.value.remark.trim() })
      ElMessage.success('已保存')
    }
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '保存失败')
  } finally {
    submitting.value = false
  }
}

async function toggleEnabled(row: OncallRosterEntry) {
  try {
    await updateOncallRoster(row.id, { enabled: !row.enabled, remark: row.remark || '' })
    await load()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败')
  }
}

async function remove(row: OncallRosterEntry) {
  try {
    await ElMessageBox.confirm(
      `确定删除 ${lineText(row.businessLineCode, row.businessLineName)} 在「${environmentLabel(row.environmentCode)}」的${row.roleLabel} ${userText(row)} 吗？`,
      '删除值班人',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteOncallRoster(row.id)
    ElMessage.success('已删除')
    await load()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '删除失败')
  }
}

onMounted(async () => {
  await loadOptions()
  await load()
})
</script>

<template>
  <div class="roster-panel">
    <p class="panel-desc">
      数字员工巡检发现 P0、P1 问题时，第一时间通报给该业务线在该环境下的主值班；工单响应超时后升级给备值班与业务负责人。
      没有配置具体环境的，按「全部环境」处理；主值班都没配置时，通报给业务线全体成员。
      业务线选「全部业务线」的记录对所有业务线生效：某个角色这条业务线自己配了就用它的，没配的用全部业务线的。
    </p>

    <el-form inline class="filter-form" @submit.prevent="load">
      <el-form-item label="业务线">
        <el-select v-model="filterLine" placeholder="不限业务线" clearable filterable class="line-select" @change="load">
          <el-option v-for="line in lineChoices" :key="line.value" :label="line.label" :value="line.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增值班人</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="rows" row-key="id">
      <el-table-column label="业务线" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">{{ lineText(row.businessLineCode, row.businessLineName) }}</template>
      </el-table-column>
      <el-table-column label="环境" width="120">
        <template #default="{ row }">{{ environmentLabel(row.environmentCode) }}</template>
      </el-table-column>
      <el-table-column label="角色" width="130">
        <template #default="{ row }">{{ row.roleLabel }}</template>
      </el-table-column>
      <el-table-column label="人员" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ userText(row) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" min-width="180" show-overflow-tooltip />
      <el-table-column v-if="canUpdate || canDelete" label="操作" width="150" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" size="small" @click="toggleEnabled(row)">{{ row.enabled ? '停用' : '启用' }}</el-button>
          <el-button v-if="canUpdate" link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId == null ? '新增值班人' : '编辑值班人'" width="560px" destroy-on-close>
      <el-form ref="formRef" :model="form" label-width="90px">
        <el-form-item label="业务线">
          <el-select v-model="form.businessLineCode" :disabled="editingId != null" filterable placeholder="请选择业务线" @change="onLineChange">
            <el-option
              v-for="line in (editingId == null ? formLineChoices : [{ code: form.businessLineCode, name: rows.find(item => item.id === editingId)?.businessLineName || form.businessLineCode }])"
              :key="line.code"
              :label="businessLineLabel(line.code, line.name)"
              :value="line.code"
            />
          </el-select>
          <span v-if="forAllLines" class="field-hint">对所有业务线生效；某条业务线自己配了这个角色就用它的</span>
        </el-form-item>
        <el-form-item label="环境">
          <el-select v-model="form.environmentCode" :empty-values="[null, undefined]" :disabled="editingId != null">
            <el-option v-for="item in environmentChoices" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="角色">
          <el-select v-model="form.role" :disabled="editingId != null" placeholder="请选择角色">
            <el-option v-for="role in ONCALL_ROLES" :key="role.code" :label="role.label" :value="role.code">
              <span>{{ role.label }}</span>
              <span class="option-hint">{{ role.description }}</span>
            </el-option>
          </el-select>
        </el-form-item>
        <el-form-item label="人员">
          <el-select v-model="form.userName" :disabled="editingId != null" filterable placeholder="请选择平台用户">
            <el-option v-for="user in userChoices" :key="user.value" :label="user.label" :value="user.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="是否启用">
          <el-switch v-model="form.enabled" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" maxlength="255" placeholder="如：夜间值班、休假到某日" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.roster-panel { display: flex; flex-direction: column; gap: 12px; }
.panel-desc { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
.filter-form { margin-bottom: 0; }
.line-select { width: 260px; }
.option-hint { float: right; color: var(--el-text-color-secondary); font-size: 12px; }
.field-hint { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
