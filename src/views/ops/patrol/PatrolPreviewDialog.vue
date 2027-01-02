<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { previewPatrolAssessment } from '@/api/patrol'
import { businessLineLabel } from '@/constants/businessLine'
import type { PatrolPreview } from '@/types/patrol-assessment'
import type { TicketDashboardOptions } from '@/types/patrol'
import PatrolDecisionSummary from './PatrolDecisionSummary.vue'
import PatrolRiskForm from './PatrolRiskForm.vue'
import { errorMessage, isoTime } from './patrolAssessment'
import { riskDraft, riskPayload } from './patrolRisk'

const props = defineProps<{ lines: TicketDashboardOptions['businessLines']; line?: string; env?: string; incidentId?: number }>()
const show = defineModel<boolean>({ required: true })
const line = ref('')
const env = ref('')
const detected = ref('')
const draft = ref(riskDraft())
const replay = ref(false)
const runId = ref('')
const findingKey = ref('')
const verified = ref(true)
const result = ref<PatrolPreview>()
const loading = ref(false)
const error = ref('')
const environments = computed(() => props.lines.find(item => item.code === line.value)?.environments || [])
let revision = 0
watch(show, visible => {
  revision++
  if (!visible) return
  line.value = props.lines.find(item => item.code === props.line)?.code || ''
  env.value = props.env || ''
  draft.value = riskDraft(undefined, props.incidentId ? ['incident-' + props.incidentId] : [])
  replay.value = false
  verified.value = true
  detected.value = runId.value = findingKey.value = error.value = ''
  result.value = undefined
  loading.value = false
})
watch([line, env, draft, detected, replay, runId, findingKey, verified], () => {
  revision++
  result.value = undefined
  loading.value = false
  error.value = ''
}, { deep: true })
async function preview() {
  const id = ++revision
  error.value = ''
  loading.value = true
  result.value = undefined
  try {
    if (replay.value && (!runId.value.trim() || !findingKey.value.trim())) throw new Error('请填写轮次及发现编号')
    if (!replay.value && !props.incidentId && (!line.value || !env.value)) throw new Error('请选择具体业务线和环境')
    const scope = props.incidentId ? { incidentId: props.incidentId } : { businessLineCode: line.value, environmentCode: env.value }
    const body = replay.value ? { runId: runId.value.trim(), findingKey: findingKey.value.trim() }
      : { ...scope, risk: riskPayload(draft.value), verificationStatus: verified.value ? 'VERIFIED' : 'UNVERIFIED',
          ...(detected.value && !props.incidentId ? { detectedAt: isoTime(detected.value) } : {}) }
    const value = await previewPatrolAssessment(body)
    if (id === revision) result.value = value
  } catch (err) {
    if (id === revision) error.value = errorMessage(err, '试算失败')
  } finally {
    if (id === revision) loading.value = false
  }
}
</script>

<template>
  <el-dialog v-model="show" title="分级与通报试算" width="min(800px, 96vw)" append-to-body destroy-on-close>
    <p>试算使用通报策略中最新保存的分级标准。回放只计算结果，历史级别和通知不变。</p>
    <el-form label-width="108px" @submit.prevent="preview">
      <el-form-item v-if="!incidentId" label="试算来源">
        <el-radio-group v-model="replay">
          <el-radio-button :value="false">输入事实</el-radio-button>
          <el-radio-button :value="true">回放正式报告</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <template v-if="replay">
        <el-form-item label="报告轮次"><el-input v-model="runId" placeholder="有权查看的巡检轮次 ID" /></el-form-item>
        <el-form-item label="发现编号"><el-input v-model="findingKey" placeholder="报告中的 finding key" /></el-form-item>
      </template>
      <template v-else>
        <el-form-item v-if="incidentId" label="来源">信号事件 #{{ incidentId }}</el-form-item>
        <template v-else>
          <el-form-item label="业务线">
            <el-select v-model="line" filterable placeholder="请选择具体业务线" @change="env = ''">
              <el-option v-for="l in lines" :key="l.code" :label="businessLineLabel(l.code, l.name)" :value="l.code" />
            </el-select>
          </el-form-item>
          <el-form-item label="环境">
            <el-select v-model="env" placeholder="请选择环境">
              <el-option v-for="code in environments" :key="code" :value="code" />
            </el-select>
          </el-form-item>
          <el-form-item label="首次发现">
            <el-date-picker v-model="detected" type="datetime" value-format="YYYY-MM-DDTHH:mm:ssZ" placeholder="默认为评估时刻" />
          </el-form-item>
        </template>
        <el-form-item label="核实状态"><el-checkbox v-model="verified">模拟已核实的事实</el-checkbox></el-form-item>
        <PatrolRiskForm v-model="draft" :evaluated-version="result?.grade.ruleVersion" />
      </template>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <PatrolDecisionSummary v-if="result" v-bind="result" trial />
    <template #footer>
      <div class="preview-footer">
        <span>只读试算，使用已保存的策略。不会建单或发送通知。</span>
        <el-button @click="show = false">关闭</el-button>
        <el-button type="primary" :loading="loading" @click="preview">开始试算</el-button>
      </div>
    </template>
  </el-dialog>
</template>
<style scoped>
.preview-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.preview-footer span { font-size: 13px; text-align: left; color: var(--el-text-color-secondary); margin-right: auto; }
</style>
