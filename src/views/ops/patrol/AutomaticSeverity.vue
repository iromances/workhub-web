<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PatrolSeverityStandard } from '@/types/patrol'
import { FACTS } from './patrolAssessment'
import { automaticChoices, CHANCE_LABELS, disabledTargets, IMPACT_LABELS } from './productionSeverity'
import SeverityTarget from './SeverityTarget.vue'

// 只编辑上级传入的草稿。查阅时不渲染任何可写控件。
const props = defineProps<{ standard: PatrolSeverityStandard; editable?: boolean }>()
const tab = ref<'facts' | 'time' | 'chance'>('facts')
const auto = computed(() => props.standard.content.automatic!)
const choices = computed(() => automaticChoices(props.standard))
const inactive = computed(() => disabledTargets(props.standard))
const timeLabels = computed(() => ({
  due: '已到最晚启动时间', soon: '剩余 1 秒至 ' + auto.value.windowMinutes + ' 分钟', later: '超过 ' + auto.value.windowMinutes + ' 分钟',
}))
</script>

<template>
  <section class="automatic">
    <el-radio-group v-model="tab" size="small" aria-label="自动判级条件">
      <el-radio-button value="facts">已核实事实</el-radio-button>
      <el-radio-button value="time">可预测失效时间</el-radio-button>
      <el-radio-button value="chance">30 天概率</el-radio-button>
    </el-radio-group>
    <p v-if="inactive.length" role="status" class="warn">{{ inactive.join('、') }} 已停用，对应条件将转为待核实。</p>
    <template v-if="tab === 'facts'">
      <p>优先核对具体条款和排除情形。没有引用具体条款时，按已核实的实际影响判级。</p>
      <div class="table-scroll">
        <table aria-label="实际影响等级">
          <thead><tr><th v-for="(label, key) in IMPACT_LABELS" :key="key">{{ label }}</th><th>纯改进</th></tr></thead>
          <tbody><tr>
            <td v-for="(label, key) in IMPACT_LABELS" :key="key">
              <SeverityTarget v-model="auto.impacts[key].actual" :label="label + '实际影响'" :choices="choices" :editable="editable" />
            </td>
            <td><SeverityTarget v-model="auto.improvement" label="纯改进" :choices="choices" :editable="editable" /></td>
          </tr></tbody>
        </table>
      </div>
      <h4>强制事实</h4>
      <p>须由平台或值班负责人核实证据。多项命中时取最高级别。</p>
      <div class="fact-list">
        <div v-for="(label, key) in FACTS" :key="key" class="fact">
          <span>{{ label }}</span>
          <SeverityTarget v-model="auto.facts[key]" :label="label" :choices="choices" :editable="editable" />
        </div>
      </div>
    </template>
    <template v-else-if="tab === 'time'">
      <div class="window">
        <strong>判级时间窗口</strong>
        <el-input-number v-if="editable" v-model="auto.windowMinutes" :min="1" :max="525600" controls-position="right" aria-label="判级时间窗口" />
        <b v-else>{{ auto.windowMinutes }}</b> 分钟
      </div>
      <p>距失效的时间扣除处置、验证和安全余量后，得到可等待时间。此窗口只用于判级。</p>
      <div class="table-scroll">
        <table aria-label="可等待时间判级">
          <thead><tr><th>潜在影响</th><th v-for="(label, col) in timeLabels" :key="col">{{ label }}</th></tr></thead>
          <tbody><tr v-for="(impact, key) in IMPACT_LABELS" :key="key">
            <th scope="row">{{ impact }}</th>
            <td v-for="(label, col) in timeLabels" :key="col">
              <SeverityTarget v-model="auto.impacts[key][col]" :label="impact + '，' + label" :choices="choices" :editable="editable" />
            </td>
          </tr></tbody>
        </table>
      </div>
    </template>
    <template v-else>
      <p>无法预测失效时间时，按未来 30 天的发生概率判级。低概率须有已验证的保护措施。</p>
      <div class="table-scroll">
        <table aria-label="概率与潜在影响判级">
          <thead><tr><th>潜在影响</th><th v-for="(label, chance) in CHANCE_LABELS" :key="chance">{{ label }}</th></tr></thead>
          <tbody><tr v-for="(impact, key) in IMPACT_LABELS" :key="key">
            <th scope="row">{{ impact }}</th>
            <td v-for="(label, chance) in CHANCE_LABELS" :key="chance">
              <SeverityTarget v-model="auto.impacts[key].likelihood[chance]" :label="impact + '，' + label + '概率'" :choices="choices" :editable="editable" />
            </td>
          </tr></tbody>
        </table>
      </div>
      <div class="fact imminent">
        <span>灾难性影响、极高概率且有独立迫近证据</span>
        <SeverityTarget v-model="auto.imminent" label="有独立迫近证据" :choices="choices" :editable="editable" />
      </div>
    </template>
    <template v-if="tab !== 'facts'">
      <el-form-item v-if="editable" label="非任务风险说明" required>
        <el-input v-model="standard.content.riskGuidance" type="textarea" :rows="2" :maxlength="1000" />
      </el-form-item>
      <p v-else class="detail">{{ standard.content.riskGuidance }}</p>
    </template>
  </section>
</template>

<style scoped>
.automatic { font-size: 13px; line-height: 1.6; color: var(--el-text-color-regular); }
.automatic p { margin: 9px 0; }
.automatic .warn { color: var(--el-color-warning-dark-2); }
.automatic h4 { margin: 14px 0 4px; font-size: 14px; color: var(--el-text-color-primary); }
.table-scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; text-align: center; }
th, td { padding: 7px 9px; border-bottom: 1px solid var(--el-border-color-lighter); }
th { background: var(--el-fill-color-light); font-weight: 500; white-space: nowrap; }
.fact-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 28px; }
.fact { display: grid; grid-template-columns: minmax(0, 1fr) 132px; align-items: center; gap: 6px; padding: 7px 0; border-bottom: 1px solid var(--el-border-color-lighter); }
.fact :deep(.el-tag) { justify-self: center; }
.imminent, .window { margin-top: 10px; }
.window { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.automatic .detail { color: var(--el-text-color-secondary); }
.automatic :deep(.el-form-item) { margin-top: 12px; }
@media (max-width: 700px) { .fact-list { grid-template-columns: 1fr; } }
</style>
