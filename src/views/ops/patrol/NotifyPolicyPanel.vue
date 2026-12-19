<script setup lang="ts">
/**
 * 通报策略（REQ-8537152e）：按业务线、环境、级别配置通报渠道、响应与解决时限、静默期。
 * 系统预警页的一个页签，权限沿用系统预警，不新增权限码。静默期去重、时限判定与升级都在后端。
 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createNotifyPolicy,
  deleteNotifyPolicy,
  fetchNotifyPolicies,
  fetchPatrolConfigOptions,
  updateNotifyPolicy,
} from '@/api/patrol'
import { useAuthStore } from '@/stores/auth'
import type { NotifyPolicy, NotifyPolicyPayload, PatrolConfigOptions } from '@/types/patrol'
import { severityTone } from '@/views/intake/patrolDashboard'
import {
  ALL_ENVIRONMENTS,
  NOTIFY_CHANNELS,
  POLICY_SEVERITIES,
  channelLabels,
  emptyPolicyForm,
  environmentLabel,
  minutesText,
  nextPolicySeverity,
  suppressHoursText,
  validatePolicyForm,
} from './patrolConfig'

const auth = useAuthStore()
const canCreate = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))
const canUpdate = computed(() => auth.hasAnyPermission(['ops:system-alert:update', 'ops:system-alert:manage']))
const canDelete = computed(() => auth.hasAnyPermission(['ops:system-alert:delete', 'ops:system-alert:manage']))

const MINUTE_LIMIT = 44640
const HOUR_LIMIT = 2160

const loading = ref(false)
const submitting = ref(false)
const rows = ref<NotifyPolicy[]>([])
const filterLine = ref('')
const options = ref<PatrolConfigOptions>({ businessLines: [], users: [], defaultSuppressHours: 24 })
const dialogVisible = ref(false)
const editingId = ref<number | null>(null)
const form = ref<NotifyPolicyPayload>(emptyPolicyForm())

const lineChoices = computed(() => {
  const choices = new Map<string, string>()
  for (const line of options.value.businessLines) choices.set(line.code, line.name)
  for (const row of rows.value) if (!choices.has(row.businessLineCode)) choices.set(row.businessLineCode, row.businessLineName)
  return [...choices.entries()].map(([code, name]) => ({ value: code, label: name === code ? code : `${name}（${code}）` }))
})

const selectedLine = computed(() => options.value.businessLines.find(line => line.code === form.value.businessLineCode))

const environmentChoices = computed(() => {
  const list = (selectedLine.value?.environments || []).map(code => ({ value: code, label: code }))
  if (form.value.environmentCode && !list.some(item => item.value === form.value.environmentCode)) {
    list.push({ value: form.value.environmentCode, label: `${form.value.environmentCode}（当前值）` })
  }
  return [{ value: ALL_ENVIRONMENTS, label: '全部环境' }, ...list]
})

function lineText(code: string, name: string): string {
  return name && name !== code ? `${name}（${code}）` : code
}

function suppressText(row: NotifyPolicy): string {
  return suppressHoursText(row.suppressHours, options.value.defaultSuppressHours)
}

async function loadOptions() {
  try {
    options.value = await fetchPatrolConfigOptions()
  } catch { /* 下拉加载失败不阻塞列表 */ }
}

async function load() {
  loading.value = true
  try {
    rows.value = await fetchNotifyPolicies(filterLine.value || undefined)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载通报策略失败')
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
  form.value.severity = nextPolicySeverity(rows.value, form.value.businessLineCode, form.value.environmentCode)
}

function openCreate() {
  editingId.value = null
  const line = filterLine.value || options.value.businessLines[0]?.code || ''
  const draft = emptyPolicyForm(line)
  draft.severity = nextPolicySeverity(rows.value, line, draft.environmentCode)
  form.value = draft
  dialogVisible.value = true
}

/** 业务线、环境、级别是唯一键，编辑时原样带回，只能改渠道与时限。 */
function openEdit(row: NotifyPolicy) {
  editingId.value = row.id
  form.value = {
    businessLineCode: row.businessLineCode,
    environmentCode: row.environmentCode,
    severity: row.severity,
    channels: [...row.channels],
    respondMinutes: row.respondMinutes,
    resolveMinutes: row.resolveMinutes,
    suppressHours: row.suppressHours,
  }
  dialogVisible.value = true
}

async function submit() {
  const error = validatePolicyForm(form.value, {
    businessLineCodes: options.value.businessLines.map(line => line.code),
    policies: rows.value,
    editingId: editingId.value,
  })
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    if (editingId.value == null) {
      await createNotifyPolicy(form.value)
      ElMessage.success('已新增通报策略')
    } else {
      await updateNotifyPolicy(editingId.value, form.value)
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

async function remove(row: NotifyPolicy) {
  try {
    await ElMessageBox.confirm(
      `确定删除 ${lineText(row.businessLineCode, row.businessLineName)} 在「${environmentLabel(row.environmentCode)}」${row.severity} 的通报策略吗？删除后该级别不再按策略路由，也不再计时限。`,
      '删除通报策略',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteNotifyPolicy(row.id)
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
  <div class="policy-panel">
    <p class="panel-desc">
      配置了策略的级别，巡检通报按这里定的渠道发给值班人，同一问题在静默期内不重复通报；工单按这里的时限计时，响应超时升级给备值班与业务负责人，解决超时升级给平台负责人。
      没有配置策略的级别，沿用数字员工自己的预警设置。
    </p>

    <el-form inline class="filter-form" @submit.prevent="load">
      <el-form-item label="业务线">
        <el-select v-model="filterLine" placeholder="全部业务线" clearable filterable class="line-select" @change="load">
          <el-option v-for="line in lineChoices" :key="line.value" :label="line.label" :value="line.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增通报策略</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="rows" row-key="id">
      <el-table-column label="业务线" min-width="190" show-overflow-tooltip>
        <template #default="{ row }">{{ lineText(row.businessLineCode, row.businessLineName) }}</template>
      </el-table-column>
      <el-table-column label="环境" width="110">
        <template #default="{ row }">{{ environmentLabel(row.environmentCode) }}</template>
      </el-table-column>
      <el-table-column label="级别" width="80">
        <template #default="{ row }">
          <el-tag :type="severityTone(row.severity)" size="small" effect="dark">{{ row.severity }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="通报渠道" min-width="150">
        <template #default="{ row }">{{ channelLabels(row.channels) }}</template>
      </el-table-column>
      <el-table-column label="响应时限" width="110">
        <template #default="{ row }">{{ minutesText(row.respondMinutes) }}</template>
      </el-table-column>
      <el-table-column label="解决时限" width="110">
        <template #default="{ row }">{{ minutesText(row.resolveMinutes) }}</template>
      </el-table-column>
      <el-table-column label="静默期" width="130">
        <template #default="{ row }">{{ suppressText(row) }}</template>
      </el-table-column>
      <el-table-column v-if="canUpdate || canDelete" label="操作" width="120" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId == null ? '新增通报策略' : '编辑通报策略'" width="600px" destroy-on-close>
      <el-form :model="form" label-width="100px">
        <el-form-item label="业务线">
          <el-select v-model="form.businessLineCode" :disabled="editingId != null" filterable placeholder="请选择业务线" @change="onLineChange">
            <el-option
              v-for="line in (editingId == null ? options.businessLines : [{ code: form.businessLineCode, name: rows.find(item => item.id === editingId)?.businessLineName || form.businessLineCode }])"
              :key="line.code"
              :label="lineText(line.code, line.name)"
              :value="line.code"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="环境">
          <el-select v-model="form.environmentCode" :disabled="editingId != null" @change="onLineChange">
            <el-option v-for="item in environmentChoices" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="级别">
          <el-select v-model="form.severity" :disabled="editingId != null" placeholder="请选择级别">
            <el-option v-for="severity in POLICY_SEVERITIES" :key="severity" :label="severity" :value="severity" />
          </el-select>
        </el-form-item>
        <el-form-item label="通报渠道">
          <el-checkbox-group v-model="form.channels">
            <el-checkbox v-for="channel in NOTIFY_CHANNELS" :key="channel.code" :value="channel.code">{{ channel.label }}</el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="响应时限">
          <el-input-number v-model="form.respondMinutes" :min="1" :max="MINUTE_LIMIT" :step="5" controls-position="right" />
          <span class="field-hint">分钟；留空表示不检查</span>
        </el-form-item>
        <el-form-item label="解决时限">
          <el-input-number v-model="form.resolveMinutes" :min="1" :max="MINUTE_LIMIT" :step="15" controls-position="right" />
          <span class="field-hint">分钟；留空表示不检查</span>
        </el-form-item>
        <el-form-item label="静默期">
          <el-input-number v-model="form.suppressHours" :min="1" :max="HOUR_LIMIT" :step="1" controls-position="right" />
          <span class="field-hint">小时；留空用默认 {{ options.defaultSuppressHours }} 小时</span>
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
.policy-panel { display: flex; flex-direction: column; gap: 12px; }
.panel-desc { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
.filter-form { margin-bottom: 0; }
.line-select { width: 260px; }
.field-hint { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
