<script setup lang="ts">
/**
 * 通报策略（REQ-8537152e）：按业务线（或全部业务线）、环境（或全部环境）、级别配置通报渠道、响应与解决时限、P0 超时提醒间隔。
 * 「运维」下的独立菜单（AgentNotifyPolicyView）；读接口另接受菜单的权限码，增改删仍用系统预警的权限码。
 * 首报去重、时限判定与升级都在后端：同一级别下，具体业务线、具体环境的策略优先，没有的退到全部业务线的。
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
import PatrolPreviewDialog from './PatrolPreviewDialog.vue'
import ProductionSeverityGuide from './ProductionSeverityGuide.vue'
import PolicySeverityHint from './PolicySeverityHint.vue'
import { TARGETS } from './patrolAssessment'
import { severityTone } from '@/views/intake/patrolDashboard'
import {
  ALL_BUSINESS_LINES,
  NOTIFY_CHANNELS,
  POLICY_SEVERITIES,
  businessLineChoices,
  businessLineFormChoices,
  businessLineLabel,
  channelLabels,
  emptyPolicyForm,
  environmentAfterLineChange,
  environmentChoices as environmentChoiceList,
  environmentLabel,
  failureMessage,
  minutesText,
  nextPolicySeverity,
  scopeEnvironments,
  DEFAULT_OVERDUE_REMINDER_MINUTES,
  patrolReminderText,
  policyPayload,
  validatePolicyForm,
} from './patrolConfig'

const auth = useAuthStore()
const preview = ref(false)
const canPreview = computed(() => auth.hasAnyPermission(['demand:ticket:view', 'ops:system-alert:view', 'ops:system-alert:manage', 'agent:signal-incident:view']))
const canCreate = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))
const canUpdate = computed(() => auth.hasAnyPermission(['ops:system-alert:update', 'ops:system-alert:manage']))
const canDelete = computed(() => auth.hasAnyPermission(['ops:system-alert:delete', 'ops:system-alert:manage']))

const MINUTE_LIMIT = 44640

const loading = ref(false)
const submitting = ref(false)
const rows = ref<NotifyPolicy[]>([])
const filterLine = ref('')
const options = ref<PatrolConfigOptions>({ businessLines: [], users: [], defaultSuppressHours: 24 })
const dialogVisible = ref(false)
const severityDropdownOpen = ref(false)
const editingId = ref<number | null>(null)
const form = ref<NotifyPolicyPayload>(emptyPolicyForm())

/** 筛选：全部业务线（只看对全部业务线生效的记录）、启用的业务线，加上表里已配置但后来停用的业务线。 */
const lineChoices = computed(() => businessLineChoices(options.value.businessLines, rows.value))

const editingRow = computed(() => rows.value.find(item => item.id === editingId.value))

/** 表单的业务线下拉：全部业务线、启用的业务线；编辑时这条记录原来所在的、后来停用的业务线也在。 */
const formLineChoices = computed(() => businessLineFormChoices(options.value.businessLines, editingRow.value))

const forAllLines = computed(() => form.value.businessLineCode === ALL_BUSINESS_LINES)

/** 环境下拉：全部环境 + 这个范围能选的环境（全部业务线是各业务线支持环境的并集）；这条记录原来的环境始终可选。 */
const environmentChoices = computed(() => environmentChoiceList(
  scopeEnvironments(options.value.businessLines, form.value.businessLineCode, editingRow.value),
  form.value.environmentCode,
))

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
    rows.value = await fetchNotifyPolicies(filterLine.value || undefined)
  } catch (err) {
    ElMessage.error(failureMessage(err, '加载通报策略失败'))
  } finally {
    loading.value = false
  }
}

/** 切换业务线或环境：原环境不在新业务线支持范围内时退回「全部环境」；新增时级别带出这个范围还没配的那个，编辑时不动选定的级别。 */
function onLineChange() {
  form.value.environmentCode = environmentAfterLineChange(
    options.value.businessLines, form.value.businessLineCode, form.value.environmentCode, editingRow.value)
  if (editingId.value == null) {
    form.value.severity = nextPolicySeverity(rows.value, form.value.businessLineCode, form.value.environmentCode)
  }
}

function openCreate() {
  editingId.value = null
  const line = filterLine.value || options.value.businessLines[0]?.code || ''
  const draft = emptyPolicyForm(line)
  draft.severity = nextPolicySeverity(rows.value, line, draft.environmentCode)
  form.value = draft
  dialogVisible.value = true
}

/** 编辑时各项都能改；业务线、环境、级别是唯一键，改成与另一条策略都相同会被后端拒绝。 */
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
    targetType: row.targetType || null,
    progressMinutes: row.progressMinutes ?? null,
    overdueReminderMinutes: row.overdueReminderMinutes ?? null,
    calendarVersion: row.calendarVersion || null,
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
  const payload = policyPayload(form.value)
  submitting.value = true
  try {
    if (editingId.value == null) {
      await createNotifyPolicy(payload)
      ElMessage.success('已新增通报策略')
    } else {
      await updateNotifyPolicy(editingId.value, payload)
      ElMessage.success('已保存')
    }
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error(failureMessage(err, '保存失败'))
  } finally {
    submitting.value = false
  }
}

async function remove(row: NotifyPolicy) {
  try {
    await ElMessageBox.confirm(
      `确定删除 ${lineText(row.businessLineCode, row.businessLineName)} 在「${environmentLabel(row.environmentCode)}」${row.severity} 的通报策略吗？删除后会按剩余策略和默认规则重新匹配。`,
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
    ElMessage.error(failureMessage(err, '删除失败'))
  }
}

onMounted(async () => {
  await loadOptions()
  await load()
})
</script>

<template>
  <div class="policy-panel">
    <el-form inline class="filter-form" @submit.prevent="load">
      <el-form-item label="业务线">
        <el-select v-model="filterLine" placeholder="不限业务线" clearable filterable class="line-select" @change="load">
          <el-option v-for="line in lineChoices" :key="line.value" :label="line.label" :value="line.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="load">查询</el-button>
        <ProductionSeverityGuide :editable="canUpdate" />
        <el-button v-if="canPreview" @click="preview = true">分级试算</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增通报策略</el-button>
      </el-form-item>
    </el-form>

    <PatrolPreviewDialog v-model="preview" :lines="options.businessLines" :line="filterLine" />
    <div class="notification-rule">
      巡检首次确认 P0 或升至 P0 时立即通知。若同一问题持续超时，从上次通知起按配置间隔提醒。站内信和企微遵循同一规则。
    </div>
    <el-table v-loading="loading" :data="rows" row-key="id">
      <el-table-column label="业务线" min-width="188" show-overflow-tooltip>
        <template #default="{ row }">{{ lineText(row.businessLineCode, row.businessLineName) }}</template>
      </el-table-column>
      <el-table-column label="环境" width="88">
        <template #default="{ row }">{{ environmentLabel(row.environmentCode) }}</template>
      </el-table-column>
      <el-table-column label="级别" width="70">
        <template #default="{ row }">
          <PolicySeverityHint :severity="row.severity" :environment="row.environmentCode">
            <el-tag :type="severityTone(row.severity)" size="small" effect="dark" tabindex="0" class="grade-tag">{{ row.severity }}</el-tag>
          </PolicySeverityHint>
        </template>
      </el-table-column>
      <el-table-column label="巡检通知" min-width="155">
        <template #default="{ row }">
          <span v-if="row.severity === 'P0'">{{ channelLabels(row.channels) }}</span>
          <span v-else class="silent">仅记录</span>
        </template>
      </el-table-column>
      <el-table-column label="超时提醒间隔" width="122">
        <template #default="{ row }">{{ patrolReminderText(row) }}</template>
      </el-table-column>
      <el-table-column label="进展周期" width="96">
        <template #default="{ row }">{{ row.progressMinutes ? minutesText(row.progressMinutes) : '按默认值' }}</template>
      </el-table-column>
      <el-table-column label="响应时限" width="96">
        <template #default="{ row }">{{ minutesText(row.respondMinutes) }}</template>
      </el-table-column>
      <el-table-column label="解决时限" width="96">
        <template #default="{ row }">{{ minutesText(row.resolveMinutes) }}</template>
      </el-table-column>
      <el-table-column label="目标与日历" width="146">
        <template #default="{ row }">
          {{ TARGETS[row.targetType] || '原解决时限' }} · v{{ row.policyVersion || 1 }}
          <div class="field-note">{{ row.calendarVersion || '日历未指定' }}</div>
        </template>
      </el-table-column>
      <el-table-column v-if="canUpdate || canDelete" label="操作" width="110" fixed="right">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" size="small" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId == null ? '新增通报策略' : '编辑通报策略'" width="min(600px, 96vw)" top="5vh" destroy-on-close>
      <el-form :model="form" label-width="112px">
        <el-form-item label="业务线">
          <el-select v-model="form.businessLineCode" filterable placeholder="请选择业务线" @change="onLineChange">
            <el-option
              v-for="line in formLineChoices"
              :key="line.code"
              :label="businessLineLabel(line.code, line.name)"
              :value="line.code"
            />
          </el-select>
          <span v-if="forAllLines" class="field-hint">对所有业务线生效，可以再限定一个环境；某条业务线自己配了这个级别的策略就用它的</span>
        </el-form-item>
        <el-form-item label="环境">
          <el-select v-model="form.environmentCode" :empty-values="[null, undefined]" @change="onLineChange">
            <el-option v-for="item in environmentChoices" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="级别">
          <PolicySeverityHint :severity="form.severity" :environment="form.environmentCode" :disabled="severityDropdownOpen">
            <div class="grade-field" tabindex="0" aria-label="查看已选级别的判定标准">
              <el-select v-model="form.severity" placeholder="请选择级别" @visible-change="severityDropdownOpen = $event">
                <el-option v-for="severity in POLICY_SEVERITIES" :key="severity" :label="severity" :value="severity">
                  <PolicySeverityHint :severity="severity" :environment="form.environmentCode">
                    <span class="grade-option">{{ severity }}</span>
                  </PolicySeverityHint>
                </el-option>
              </el-select>
            </div>
          </PolicySeverityHint>
        </el-form-item>
        <el-form-item label="目标类型">
          <el-select v-model="form.targetType" clearable placeholder="未指定时沿用原解决时限">
            <el-option v-for="(name, key) in TARGETS" :key="key" :label="name" :value="key" />
          </el-select>
        </el-form-item>
        <el-form-item label="工作日历">
          <el-select v-model="form.calendarVersion" clearable placeholder="未确认时工作日目标只作提醒">
            <el-option value="CN-2026" label="中国工作日历（CN-2026）" />
          </el-select>
        </el-form-item>
        <el-form-item label="进展周期">
          <el-input-number v-model="form.progressMinutes" :min="1" :max="1440" :precision="0" controls-position="right" />
          <span class="field-hint">分钟，用于跟进处置进度</span>
        </el-form-item>
        <el-form-item v-if="form.severity === 'P0'" label="超时提醒间隔">
          <el-input-number
            v-model="form.overdueReminderMinutes" :min="1" :max="1440" :precision="0"
            :placeholder="`默认 ${DEFAULT_OVERDUE_REMINDER_MINUTES}`" controls-position="right"
          />
          <span class="field-hint">分钟，留空默认 {{ DEFAULT_OVERDUE_REMINDER_MINUTES }} 分钟</span>
        </el-form-item>
        <el-form-item label="通报渠道">
          <el-checkbox-group v-model="form.channels">
            <el-checkbox v-for="channel in NOTIFY_CHANNELS" :key="channel.code" :value="channel.code">{{ channel.label }}</el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item v-if="form.severity !== 'P0'" label="巡检通知">
          <span class="silent">仅记录，不发送站内信或企微。渠道设置仍供普通工单使用。</span>
        </el-form-item>
        <el-form-item label="响应时限">
          <el-input-number v-model="form.respondMinutes" :min="1" :max="MINUTE_LIMIT" :step="5" controls-position="right" />
          <span class="field-hint">分钟，留空不追加策略时限</span>
        </el-form-item>
        <el-form-item label="目标时限">
          <el-input-number v-model="form.resolveMinutes" :min="1" :max="MINUTE_LIMIT" :step="15" controls-position="right" />
          <span class="field-hint">分钟，留空不追加策略时限</span>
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
.filter-form { margin-bottom: 0; }
.line-select { width: 260px; }
.notification-rule { color: var(--el-text-color-regular); font-size: 13px; line-height: 1.6; }
.silent { color: var(--el-text-color-secondary); font-size: 13px; }
.grade-tag { cursor: help; }
.grade-tag:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.grade-field { width: 100%; }
.grade-option { display: block; }
.field-hint { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
