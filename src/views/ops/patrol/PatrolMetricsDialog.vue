<script setup lang="ts">
import { ref, watch } from 'vue'
import { fetchPatrolMetrics } from '@/api/patrol'
import type { PatrolMetrics } from '@/types/patrol-assessment'
import { errorMessage } from './patrolAssessment'

const show = defineModel<boolean>({ required: true })
const props = defineProps<{ line?: string; env?: string }>()
const emit = defineEmits<{ receipts: [item: PatrolMetrics] }>()
const rows = ref<PatrolMetrics[]>([])
const busy = ref(false)
const error = ref('')
watch([show, () => props.line, () => props.env], async ([visible], _, cleanup) => {
  let current = true
  cleanup(() => { current = false })
  rows.value = []
  error.value = ''
  if (!visible) return
  busy.value = true
  try {
    const data = await fetchPatrolMetrics(props.line, props.env)
    if (current) rows.value = data
  } catch (err) {
    if (current) error.value = errorMessage(err, '指标加载失败')
  } finally { if (current) busy.value = false }
})
</script>

<template>
  <el-dialog v-model="show" title="巡检运行指标" width="min(1160px, 96vw)" append-to-body destroy-on-close>
    <p class="explanation">按所选业务线和环境汇总有权查看的全部处置，包含已结束记录。其他待办筛选不影响本表。</p>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    <el-table v-else v-loading="busy" :data="rows" max-height="52vh" :empty-text="busy ? '正在加载…' : '当前范围没有可见记录'">
      <el-table-column label="业务线 / 环境" min-width="160" fixed>
        <template #default="{ row }">
          <strong>{{ row.businessLineCode || '范围待核实' }} {{ row.environmentCode }}</strong>
          <div class="version">规则 {{ row.ruleVersion }}</div>
        </template>
      </el-table-column>
      <el-table-column label="在办" prop="active" width="66" align="right" />
      <el-table-column label="待核实" prop="pending" width="76" align="right" />
      <el-table-column label="首次预警均耗时" width="132" align="right">
        <template #default="{ row }">{{ row.firstAlertSeconds == null ? '—' : row.firstAlertSeconds.toFixed(1) + ' 秒' }}</template>
      </el-table-column>
      <el-table-column label="接手超时" prop="responseOverdue" width="94" align="right" />
      <el-table-column label="启动超时" prop="missedStarts" width="94" align="right" />
      <el-table-column label="未送达" width="87" align="right">
        <template #default="{ row }">
          <el-button v-if="row.undelivered && row.businessLineCode" link type="primary"
            :aria-label="`核对 ${row.businessLineCode} ${row.environmentCode} 未送达通知`"
            @click="show = false; emit('receipts', row)">{{ row.undelivered }}</el-button>
          <span v-else>{{ row.undelivered }}</span>
        </template>
      </el-table-column>
      <el-table-column label="回执未知" prop="unknownReceipts" width="94" align="right" />
      <el-table-column label="工单不符" prop="drift" width="94" align="right" />
      <el-table-column label="复查退回" prop="returned" width="94" align="right" />
      <el-table-column label="复发" prop="recurrences" width="66" align="right" />
    </el-table>
    <p class="explanation">首次预警从发现算到首次成功送达。未送达按渠道和目标计数，含回执未知。点击数字可核对该业务线和环境中有未送达通知的处置。工单不符指当前整改工单的关联或级别与处置不一致。</p>
  </el-dialog>
</template>

<style scoped>
.explanation, .version { font-size: 13px; line-height: 1.65; color: var(--el-text-color-secondary); margin: 8px 0; }
.version { margin: 0; }
</style>
