<script setup lang="ts">
/**
 * 应检清单（REQ-8537152e）：每条业务线（或全部业务线）在每个环境（或全部环境）下必须检查的项目。巡检任务创建时做成快照附给巡检员工，
 * 报告提交后平台按快照逐项对照，没提到或结论未验证的记为缺项；从已结案工单回流的提议默认停用，在这里确认启用后才计入。
 * 信号事件页下的一块；校验在后端，这里只做表单与列表。业务线自己配过清单就只用它那一份，没配过用全部业务线那一份。
 */
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { confirmPatrolCheck, createPatrolCheck, deletePatrolCheck, fetchPatrolChecks, updatePatrolCheck } from '@/api/signal'
import { useAuthStore } from '@/stores/auth'
import type { PatrolCheckPayload, PatrolRequiredCheck } from '@/types/signal'
import { formatUtc } from './signalConfig'
import {
  ALL_BUSINESS_LINES,
  businessLineFormChoices,
  businessLineLabel,
  environmentAfterLineChange,
  environmentChoices as environmentChoiceList,
  environmentLabel,
  failureMessage,
  scopeEnvironments,
} from './patrolConfig'
import { SEVERITIES, checkSourceText, checkStateText, checkToForm, emptyCheckForm, isPendingProposal, validateCheckForm } from './patrolCheck'

const props = defineProps<{ lines: { code: string; name: string; environments: string[] }[] }>()

const auth = useAuthStore()
const canCreate = computed(() => auth.hasAnyPermission(['ops:system-alert:create', 'ops:system-alert:manage']))
const canUpdate = computed(() => auth.hasAnyPermission(['ops:system-alert:update', 'ops:system-alert:manage']))
const canDelete = computed(() => auth.hasAnyPermission(['ops:system-alert:delete', 'ops:system-alert:manage']))

const loading = ref(false)
const submitting = ref(false)
/** 清单不大，全量取回后在本页筛选。 */
const rows = ref<PatrolRequiredCheck[]>([])
const query = ref({ businessLineCode: '', environmentCode: '', pendingOnly: false })
const dialogVisible = ref(false)
const editingId = ref<number | null>(null)
const form = ref<PatrolCheckPayload>(emptyCheckForm())

const visible = computed(() => rows.value.filter(row =>
  (!query.value.businessLineCode || row.businessLineCode === query.value.businessLineCode)
  && (!query.value.environmentCode || row.environmentCode === query.value.environmentCode)
  && (!query.value.pendingOnly || isPendingProposal(row))))
const pendingCount = computed(() => rows.value.filter(isPendingProposal).length)
/** 筛选的环境下拉：这个范围能选的环境（全部业务线是各业务线支持环境的并集）。 */
const queryEnvironments = computed(() => scopeEnvironments(props.lines, query.value.businessLineCode))
const editingRow = computed(() => rows.value.find(item => item.id === editingId.value))
const forAllLines = computed(() => form.value.businessLineCode === ALL_BUSINESS_LINES)

/** 业务线下拉：全部业务线、启用的业务线；编辑时这条记录原来所在的、后来停用的业务线也在。 */
const scopeLines = computed(() => businessLineFormChoices(props.lines, editingRow.value))

/** 环境下拉：全部环境 + 这个范围能选的环境；这条记录原来的环境始终可选。 */
const formEnvironmentChoices = computed(() => environmentChoiceList(
  scopeEnvironments(props.lines, form.value.businessLineCode, editingRow.value),
  form.value.environmentCode,
))

/** 切换业务线：原环境不在新业务线支持范围内时退回「全部环境」。 */
function onLineChange() {
  form.value.environmentCode = environmentAfterLineChange(props.lines, form.value.businessLineCode, form.value.environmentCode, editingRow.value)
}

function lineText(code: string): string {
  return businessLineLabel(code, props.lines.find(item => item.code === code)?.name)
}

function severityTone(severity: string): 'danger' | 'warning' | 'info' {
  return severity === 'P0' ? 'danger' : severity === 'P1' ? 'warning' : 'info'
}

function stateTone(row: PatrolRequiredCheck): 'success' | 'warning' | 'info' {
  if (isPendingProposal(row)) return 'warning'
  return row.enabled ? 'success' : 'info'
}

async function load() {
  loading.value = true
  try {
    rows.value = await fetchPatrolChecks({})
  } catch (err) {
    ElMessage.error(failureMessage(err, '加载应检清单失败'))
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingId.value = null
  form.value = emptyCheckForm(query.value.businessLineCode, query.value.businessLineCode ? query.value.environmentCode : '')
  dialogVisible.value = true
}

function openEdit(row: PatrolRequiredCheck) {
  editingId.value = row.id
  form.value = checkToForm(row)
  dialogVisible.value = true
}

async function submit() {
  const error = validateCheckForm(form.value, { lines: props.lines, checks: rows.value, editingId: editingId.value })
  if (error) {
    ElMessage.warning(error)
    return
  }
  const source = form.value
  const payload: PatrolCheckPayload = {
    ...source,
    checkCode: source.checkCode.trim().toUpperCase(),
    category: source.category.trim(),
    title: source.title.trim(),
    evidenceRequirement: source.evidenceRequirement.trim(),
    remark: source.remark.trim(),
  }
  submitting.value = true
  try {
    if (editingId.value == null) {
      await createPatrolCheck(payload)
    } else {
      await updatePatrolCheck(editingId.value, payload)
    }
    ElMessage.success('已保存，下一次创建巡检任务时生效')
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error(failureMessage(err, '保存失败'))
  } finally {
    submitting.value = false
  }
}

async function confirmRow(row: PatrolRequiredCheck) {
  try {
    await ElMessageBox.confirm(
      `启用「${row.checkCode} ${row.title}」吗？之后的巡检任务会把它计入应检清单，报告没提到或未验证的记为缺项。可以先编辑检查内容与参数再启用。`,
      '确认回流的提议', { type: 'info', confirmButtonText: '启用', cancelButtonText: '取消' })
  } catch {
    return
  }
  try {
    await confirmPatrolCheck(row.id)
    ElMessage.success('已启用')
    await load()
  } catch (err) {
    ElMessage.error(failureMessage(err, '启用失败'))
  }
}

async function removeRow(row: PatrolRequiredCheck) {
  try {
    await ElMessageBox.confirm(`确定删除「${row.checkCode} ${row.title}」吗？之后新建的巡检任务不再带这一项，已有任务的缺项记录不变。`,
      '删除检查项', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch {
    return
  }
  try {
    await deletePatrolCheck(row.id)
    ElMessage.success('已删除')
    await load()
  } catch (err) {
    ElMessage.error(failureMessage(err, '删除失败'))
  }
}

onMounted(load)
</script>

<template>
  <div class="checklist-panel">
    <p class="panel-desc">
      应检清单是每条业务线在每个环境下必须检查的项目：巡检任务创建时做成快照附给巡检员工，报告提交后平台逐项对照，没提到或结论未验证的记为缺项，
      缺项与超时由巡检负责人在对账里看到。从已结案工单回流的提议默认停用，确认启用后才计入。
      业务线选「全部业务线」的清单对所有业务线生效；某条业务线自己配过清单（这个环境，或它的全部环境）就只用它那一份，不再叠加全部业务线的。
    </p>

    <el-form inline class="filter-form" @submit.prevent>
      <el-form-item label="业务线">
        <el-select v-model="query.businessLineCode" placeholder="不限业务线" clearable filterable class="line-select" @change="query.environmentCode = ''">
          <el-option v-for="line in scopeLines" :key="line.code" :label="businessLineLabel(line.code, line.name)" :value="line.code" />
        </el-select>
      </el-form-item>
      <el-form-item label="环境">
        <el-select v-model="query.environmentCode" placeholder="全部" clearable class="small-select">
          <el-option v-for="env in queryEnvironments" :key="env" :label="env" :value="env" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="query.pendingOnly">只看待确认的提议</el-checkbox>
        <span v-if="pendingCount > 0" class="field-hint">{{ pendingCount }} 条</span>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
        <el-button v-if="canCreate" type="primary" @click="openCreate">新增检查项</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="visible" row-key="id">
      <el-table-column label="业务线 / 环境" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ lineText(row.businessLineCode) }} / {{ environmentLabel(row.environmentCode) }}</template>
      </el-table-column>
      <el-table-column label="编号" min-width="170" show-overflow-tooltip>
        <template #default="{ row }"><span class="mono">{{ row.checkCode }}</span></template>
      </el-table-column>
      <el-table-column label="类别" width="120" show-overflow-tooltip>
        <template #default="{ row }">{{ row.category }}</template>
      </el-table-column>
      <el-table-column label="检查内容" min-width="260">
        <template #default="{ row }">
          <div>{{ row.title }}</div>
          <div v-if="row.paramsJson || row.evidenceRequirement" class="incident-sub">
            <span v-if="row.paramsJson">参数：<span class="mono">{{ row.paramsJson }}</span>；</span>
            <span v-if="row.evidenceRequirement">证据：{{ row.evidenceRequirement }}</span>
          </div>
          <div v-if="row.remark" class="incident-sub">备注：{{ row.remark }}</div>
        </template>
      </el-table-column>
      <el-table-column label="默认级别" width="90">
        <template #default="{ row }"><el-tag :type="severityTone(row.defaultSeverity)" size="small">{{ row.defaultSeverity }}</el-tag></template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }"><el-tag :type="stateTone(row)" size="small">{{ checkStateText(row) }}</el-tag></template>
      </el-table-column>
      <el-table-column label="来源" min-width="200" show-overflow-tooltip>
        <template #default="{ row }">{{ checkSourceText(row) }}</template>
      </el-table-column>
      <el-table-column label="排序" width="70">
        <template #default="{ row }">{{ row.sortOrder }}</template>
      </el-table-column>
      <el-table-column label="更新" width="165">
        <template #default="{ row }">
          {{ formatUtc(row.updatedAt) }}
          <div class="incident-sub">{{ row.updatedBy || '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column v-if="canUpdate || canDelete" label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <el-button v-if="isPendingProposal(row) && canUpdate" link type="primary" @click="confirmRow(row)">确认启用</el-button>
          <el-button v-if="canUpdate" link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" @click="removeRow(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog v-model="dialogVisible" :title="editingId == null ? '新增检查项' : '编辑检查项'" width="680px" destroy-on-close>
      <el-form :model="form" label-width="110px">
        <el-form-item label="业务线" required>
          <el-select v-model="form.businessLineCode" filterable placeholder="请选择业务线" class="grow" @change="onLineChange">
            <el-option v-for="line in scopeLines" :key="line.code" :label="businessLineLabel(line.code, line.name)" :value="line.code" />
          </el-select>
          <span v-if="forAllLines" class="field-hint">对所有业务线生效，可以再限定一个环境；某条业务线自己配过清单就只用它那一份</span>
        </el-form-item>
        <el-form-item label="环境" required>
          <el-select v-model="form.environmentCode" :empty-values="[null, undefined]" placeholder="请选择环境" class="grow">
            <el-option v-for="item in formEnvironmentChoices" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="编号" required>
          <el-input v-model="form.checkCode" maxlength="64" placeholder="大写字母、数字或下划线，如 XXL_JOB_FAILED" class="mono grow" />
          <span class="field-hint">巡检员工在报告的 checks 里用它作 key，平台据此核对</span>
        </el-form-item>
        <el-form-item label="类别" required>
          <el-input v-model="form.category" maxlength="64" placeholder="如 XXLJOB、LOG、MONITOR" class="grow" />
        </el-form-item>
        <el-form-item label="检查内容" required>
          <el-input v-model="form.title" type="textarea" :rows="2" maxlength="200" show-word-limit placeholder="要查什么、怎样算正常" />
        </el-form-item>
        <el-form-item label="参数">
          <el-input v-model="form.params" class="mono grow" maxlength="1000" placeholder='留空表示没有；JSON 对象，如 {"window":"1h"}' />
        </el-form-item>
        <el-form-item label="证据要求">
          <el-input v-model="form.evidenceRequirement" maxlength="500" placeholder="报告里要附什么证据，如截图执行器日志" class="grow" />
        </el-form-item>
        <el-form-item label="默认级别">
          <el-radio-group v-model="form.defaultSeverity">
            <el-radio v-for="item in SEVERITIES" :key="item" :value="item">{{ item }}</el-radio>
          </el-radio-group>
          <span class="field-hint">这一项查出问题时默认按它定级</span>
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="form.enabled" />
          <span class="field-hint">停用后，新建的巡检任务不再带这一项</span>
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="form.sortOrder" :min="0" :max="9999" controls-position="right" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="form.remark" maxlength="500" class="grow" />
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
.checklist-panel { display: flex; flex-direction: column; gap: 12px; }
.panel-desc { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
.filter-form { margin-bottom: 0; }
.line-select { width: 240px; }
.small-select { width: 120px; }
.grow { width: 100%; }
.incident-sub { color: var(--el-text-color-secondary); font-size: 12px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.field-hint { margin-left: 10px; color: var(--el-text-color-secondary); font-size: 12px; }
</style>
