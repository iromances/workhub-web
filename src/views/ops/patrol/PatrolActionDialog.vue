<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { previewPatrolAssessment, submitPatrolAction } from '@/api/patrol'
import type { PatrolAction, PatrolActionResult, PatrolDetail, PatrolPreview } from '@/types/patrol-assessment'
import { ACTIONS, errorMessage } from './patrolAssessment'
import { buildCommand, CONFIRM_ACTIONS, fieldsFor, type FormValues } from './patrolCommands'
import { riskDraft, riskPayload } from './patrolRisk'
import PatrolRiskForm from './PatrolRiskForm.vue'
import PatrolDecisionSummary from './PatrolDecisionSummary.vue'

const props = defineProps<{ detail: PatrolDetail }>()
const action = defineModel<PatrolAction>()
const emit = defineEmits<{ saved: [value: PatrolActionResult]; refresh: [] }>()
const values = ref<FormValues>({})
const risk = ref(riskDraft())
const fields = computed(() => action.value ? fieldsFor(action.value, props.detail, values.value) : [])
const a = computed(() => props.detail.assessment)
const busy = ref(false)
const error = ref('')
const preview = ref<PatrolPreview>()
const stale = ref(false)
let token = ''
let lastCommand = ''
let previewId = 0
const show = computed({ get: () => !!action.value, set: value => { if (!value) action.value = undefined } })
watch(action, value => {
  error.value = ''
  preview.value = undefined
  stale.value = false
  token = lastCommand = ''
  if (!value) return
  risk.value = riskDraft(a.value.risk, a.value.evidenceRefs)
  values.value = {
    evidenceRefs: a.value.evidenceRefs.join('，'), triggerPoint: 'DIRECT',
    owner: value === 'SCHEDULE' ? a.value.owner || '' : '', permanentOwner: a.value.owner || '',
    targetType: a.value.timing.submitDueAt ? 'SUBMIT' : 'FIX',
  }
})
watch([risk, values], () => { previewId++; preview.value = undefined }, { deep: true })

async function calculate() {
  const id = ++previewId
  busy.value = true
  error.value = ''
  try {
    const source = a.value.restrictedKey
      ? { businessLineCode: values.value.businessLineCode, environmentCode: values.value.environmentCode }
      : { assessmentId: a.value.id }
    const result = await previewPatrolAssessment({ ...source, risk: riskPayload(risk.value), suggestedSeverity: a.value.suggestedSeverity || 'UNASSESSED' })
    if (previewId === id) preview.value = result
  } catch (err) {
    if (previewId === id) error.value = errorMessage(err, '试算失败')
  } finally { busy.value = false }
}

async function save() {
  const code = action.value
  if (!code || busy.value || stale.value) return
  error.value = ''
  busy.value = true
  try {
    const payload = buildCommand(code, props.detail, values.value, '', code === 'VERIFY' ? riskPayload(risk.value) : undefined)
    const serialized = JSON.stringify(payload)
    if (serialized !== lastCommand) {
      const random = crypto.getRandomValues(new Uint32Array(4))
      token = 'patrol-' + random.join('-')
      lastCommand = serialized
    }
    payload.requestId = token
    if (CONFIRM_ACTIONS.has(code)) {
      const confirmed = await ElMessageBox.confirm('将对处置 #' + a.value.id + '「' + a.value.title + '」执行“' + ACTIONS[code]
        + '”。此操作会记录在处置历史中。', '确认处置', {
        type: 'warning', confirmButtonText: ACTIONS[code], cancelButtonText: '返回检查', closeOnClickModal: false,
      }).then(() => true, () => false)
      if (!confirmed) return
    }
    const result = await submitPatrolAction(a.value.id, payload)
    ElMessage.success(ACTIONS[code] + '已完成')
    show.value = false
    emit('saved', result)
  } catch (err) {
    stale.value = (err as { response?: { status?: number } })?.response?.status === 409
    error.value = errorMessage(err, '提交失败，请检查后重试')
  } finally { busy.value = false }
}
</script>

<template>
  <el-dialog v-model="show" :title="action ? ACTIONS[action] : ''" :width="action === 'VERIFY' ? 'min(820px, 96vw)' : 'min(570px, 96vw)'"
    :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" destroy-on-close append-to-body>
    <p class="context">#{{ a.id }} · {{ a.title }} · {{ a.environmentCode || '范围待核实' }} · 版本 {{ a.version }}</p>
    <p v-if="action === 'VERIFY'" class="context">仅引用当前问题的原始证据。试算结果供核对，提交时会重新校验事实与权限。</p>
    <p v-if="action === 'FOLLOW_UP'" class="context">工单 #{{ a.ticketId }} 的原交付记录会保留。新工单沿用本轮处置及原时限。</p>
    <p v-if="action === 'RECHECK'" class="context">测试复查只验证交付，仍需在原环境通过复查和人工验收。</p>
    <p v-if="action === 'REVIEW'" class="context">历史最高为 P0 或 P1 时，验收后还需独立值班负责人确认。其他级别验收通过即结案。</p>
    <el-form label-width="122px" :disabled="busy || stale" @submit.prevent="save">
      <el-form-item v-for="field in fields" :key="field.key" :label="field.label" :required="!field.optional">
        <el-date-picker v-if="field.type === 'time'" v-model="values[field.key]" type="datetime"
          value-format="YYYY-MM-DDTHH:mm:ssZ" placeholder="请选择日期与时间" />
        <el-select v-else-if="field.type === 'select'" v-model="values[field.key]" placeholder="请选择">
          <el-option v-for="(text, key) in field.choices" :key="key" :label="text" :value="String(key)" />
        </el-select>
        <el-input v-else v-model="values[field.key]" :type="field.type" :maxlength="field.max" :placeholder="field.hint"
          :autosize="{ minRows: 2, maxRows: 6 }" />
      </el-form-item>
      <PatrolRiskForm v-if="action === 'VERIFY'" v-model="risk" :evaluated-version="preview?.grade.ruleVersion" />
    </el-form>
    <PatrolDecisionSummary v-if="preview" v-bind="preview" trial />
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <template #footer>
      <el-button :disabled="busy" @click="show = false">取消</el-button>
      <el-button v-if="stale" type="primary" @click="show = false; emit('refresh')">刷新处置</el-button>
      <template v-else>
        <el-button v-if="action === 'VERIFY'" :loading="busy" @click="calculate">先试算</el-button>
        <el-button v-if="action" type="primary" :loading="busy" @click="save">{{ ACTIONS[action] }}</el-button>
      </template>
    </template>
  </el-dialog>
</template>
<style scoped>
.context { margin: 0 0 16px; color: var(--el-text-color-regular); line-height: 1.6; overflow-wrap: anywhere; }
</style>
