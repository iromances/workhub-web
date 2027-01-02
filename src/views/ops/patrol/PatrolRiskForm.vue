<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import { CHANCE_LABELS as probability, IMPACT_LABELS as levels, claimableRules } from './productionSeverity'
import { FACTS, NATURES, splitEvidence } from './patrolAssessment'
import type { RiskDraft } from './patrolRisk'

const props = defineProps<{ evaluatedVersion?: string }>()
const model = defineModel<RiskDraft>({ required: true })
const standards = usePatrolStandardStore()
onMounted(() => { void standards.load(true) })
// 其他人可能在表单打开期间保存新标准。刷新可选条款，保留原引用的版本和证据。
watch(() => props.evaluatedVersion, version => {
  if (version && version !== 'V' + standards.current?.revision) void standards.load(true)
})
const rules = computed(() => standards.current ? claimableRules(standards.current) : [])
const byId = computed(() => new Map(rules.value.map(rule => [rule.id, rule])))
const stale = computed(() => model.value.ruleEvidence.length > 0
  && standards.current && standards.current.revision !== model.value.standardRevision)

function addRule() {
  if (!standards.current || stale.value) return
  model.value.standardRevision = standards.current.revision
  model.value.ruleEvidence.push({ ruleId: '', evidenceKey: '', reason: '' })
}
const protection = { NONE: '无保护', PENDING: '尚未验证', VERIFIED: '已验证', FAILED: '已失效' }
const durations = { actionMinutes: '处置', validationMinutes: '验证', bufferMinutes: '安全余量' }
const refs = computed(() => splitEvidence(model.value.evidence))
const format = 'YYYY-MM-DDTHH:mm:ssZ'
</script>

<template>
  <div class="risk-form">
    <el-form-item label="性质" class="wide">
      <el-radio-group v-model="model.nature">
        <el-radio-button v-for="(text, key) in NATURES" :key="key" :value="key">{{ text }}</el-radio-button>
        <el-radio-button value="NORMAL">正常观察</el-radio-button>
      </el-radio-group>
    </el-form-item>
    <el-form-item label="证据编号" class="wide">
      <el-input v-model="model.evidence" placeholder="同一发现的证据键，多个用逗号分隔" />
    </el-form-item>
    <el-form-item v-if="model.nature !== 'NORMAL' && (standards.current?.content.automatic || model.ruleEvidence.length || standards.failed)"
      label="具体条款" class="wide">
      <div v-if="standards.failed" class="notice">
        无法读取当前标准，暂不能添加条款。<el-button link type="primary" @click="standards.load(true)">重试</el-button>
      </div>
      <div v-if="stale" class="notice" role="alert">
        原引用为 V{{ model.standardRevision }}，当前标准已更新至 V{{ standards.current?.revision }}。请移除旧引用并重新核实。
        <el-button link type="primary" @click="model.ruleEvidence = []">移除旧引用</el-button>
      </div>
      <div v-for="(row, i) in model.ruleEvidence" :key="i" class="claim">
        <div class="fact">
          <el-select v-model="row.ruleId" filterable :disabled="!!stale || standards.loading || standards.failed"
            placeholder="按编号或条件选择" aria-label="分级条款">
            <el-option v-for="rule in rules" :key="rule.id" :value="rule.id" :label="rule.id + ' ' + rule.title"
              :disabled="model.ruleEvidence.some(other => other !== row && other.ruleId === rule.id)" />
          </el-select>
          <el-select v-model="row.evidenceKey" placeholder="本项证据" aria-label="条款证据" :disabled="!!stale">
            <el-option v-for="ref in refs" :key="ref" :value="ref" />
          </el-select>
          <el-button link @click="model.ruleEvidence.splice(i, 1)">移除</el-button>
        </div>
        <div v-if="!stale && byId.has(row.ruleId)" class="conditions">
          <div>{{ byId.get(row.ruleId)?.basis }}</div>
          <div v-if="byId.get(row.ruleId)?.note">{{ byId.get(row.ruleId)?.note }}</div>
          <div v-if="byId.get(row.ruleId)?.exclusion">排除情形　{{ byId.get(row.ruleId)?.exclusion }}</div>
        </div>
        <el-input v-model="row.reason" type="textarea" :rows="2" maxlength="500" :disabled="!!stale" aria-label="条款核实说明"
          placeholder="说明已核实的事实，并核对排除情形" />
      </div>
      <el-button v-if="standards.current?.content.automatic" link type="primary" :disabled="!!stale || standards.loading || model.ruleEvidence.length >= 20"
        @click="addRule">添加条款 · V{{ standards.current.revision }}</el-button>
      <span v-if="!model.ruleEvidence.length && !standards.failed" class="hint">只列出可直接引用的条款。其余请填写下方事实，由系统判级。</span>
    </el-form-item>
    <template v-if="model.nature === 'NORMAL'">
      <el-form-item label="观察开始"><el-date-picker v-model="model.from" type="datetime" :value-format="format" /></el-form-item>
      <el-form-item label="观察结束"><el-date-picker v-model="model.to" type="datetime" :value-format="format" /></el-form-item>
      <el-form-item label="核实结论" class="wide">
        <el-checkbox v-model="model.noLoss">无实际损失</el-checkbox>
        <el-checkbox v-model="model.noFailurePath">无明确失效路径</el-checkbox>
      </el-form-item>
      <el-form-item label="正常依据" class="wide"><el-input v-model="model.reason" type="textarea" maxlength="500" /></el-form-item>
    </template>
    <template v-else-if="model.nature !== 'IMPROVEMENT' && !model.ruleEvidence.length">
      <el-form-item label="实际影响">
        <el-select v-model="model.actualImpact" clearable placeholder="尚未确定">
          <el-option v-for="(text, key) in levels" :key="key" :value="key" :label="text" />
        </el-select>
      </el-form-item>
      <el-form-item label="潜在后果">
        <el-select v-model="model.potentialImpact" clearable placeholder="尚未确定">
          <el-option v-for="(text, key) in levels" :key="key" :value="key" :label="text" />
        </el-select>
      </el-form-item>
      <el-form-item label="30 天概率">
        <el-select v-model="model.likelihood30d" clearable placeholder="未知">
          <el-option v-for="(text, key) in probability" :key="key" :value="key" :label="text" />
        </el-select>
      </el-form-item>
      <el-form-item label="当前保护">
        <el-select v-model="model.protection" clearable placeholder="未知">
          <el-option v-for="(text, key) in protection" :key="key" :value="key" :label="text" />
        </el-select>
      </el-form-item>
      <el-form-item label="首次影响"><el-date-picker v-model="model.firstImpactAt" type="datetime" :value-format="format" placeholder="如有实际影响" /></el-form-item>
      <el-form-item label="证据有效至"><el-date-picker v-model="model.validUntil" type="datetime" :value-format="format" placeholder="容量预测必填" /></el-form-item>
      <el-form-item label="失效预测" class="wide">
        <el-radio-group v-model="model.prediction">
          <el-radio-button value="">暂无</el-radio-button>
          <el-radio-button value="TIME">预计失效时间</el-radio-button>
          <el-radio-button value="CAPACITY">容量采样</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item v-if="model.prediction === 'TIME'" label="失效时间" class="wide">
        <el-date-picker v-model="model.failureAt" type="datetime" :value-format="format" />
      </el-form-item>
      <template v-if="model.prediction === 'CAPACITY'">
        <el-form-item label="剩余量"><el-input-number v-model="model.remaining" :min="0" :controls="false" /></el-form-item>
        <el-form-item label="窗口净增长"><el-input-number v-model="model.netGrowth" :controls="false" /></el-form-item>
        <el-form-item label="统一单位"><el-input v-model="model.unit" maxlength="16" placeholder="例如 GB" /></el-form-item>
        <el-form-item label="窗口秒数"><el-input-number v-model="model.windowSeconds" :min="1" :precision="0" :controls="false" /></el-form-item>
        <el-form-item label="采样时间" class="wide"><el-date-picker v-model="model.sampledAt" type="datetime" :value-format="format" /></el-form-item>
      </template>
      <template v-if="model.prediction && (model.prediction === 'TIME' || (model.netGrowth ?? 0) > 0)">
        <el-form-item v-for="(text, key) in durations" :key="key" :label="text + '分钟'">
          <el-input-number v-model="model[key]" :min="0" :max="525600" :precision="0" controls-position="right" />
        </el-form-item>
      </template>
      <el-form-item label="迫近证据">
        <el-select v-model="model.imminentEvidenceKey" clearable placeholder="须有第二份证据">
          <el-option v-for="key in refs" :key="key" :value="key" />
        </el-select>
      </el-form-item>
    </template>
    <template v-if="model.nature !== 'NORMAL' && (model.nature !== 'IMPROVEMENT' || model.ruleEvidence.length)">
      <el-form-item label="强制事实" class="wide">
        <div v-for="(fact, i) in model.forcedFacts" :key="i" class="fact">
          <el-select v-model="fact.code" placeholder="事实类型">
            <el-option v-for="(text, key) in FACTS" :key="key" :value="key" :label="text" />
          </el-select>
          <el-select v-model="fact.evidenceKey" placeholder="对应证据">
            <el-option v-for="key in refs" :key="key" :value="key" />
          </el-select>
          <el-button link @click="model.forcedFacts.splice(i, 1)">移除</el-button>
        </div>
        <el-button link type="primary" @click="model.forcedFacts.push({ code: '', evidenceKey: '' })">添加已回查事实</el-button>
        <span class="hint">提交时须由值班负责人核实</span>
      </el-form-item>
    </template>
  </div>
</template>

<style scoped>
.risk-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 16px; }
.wide { grid-column: 1 / -1; }
.risk-form :deep(.el-input-number), .risk-form :deep(.el-date-editor) { width: 100%; }
.fact { width: 100%; display: grid; grid-template-columns: 1.6fr 1fr auto; gap: 8px; margin-bottom: 8px; }
.claim { width: 100%; margin-bottom: 8px; }
.conditions, .notice { width: 100%; font-size: 13px; line-height: 1.6; margin-bottom: 8px; overflow-wrap: anywhere; }
.conditions { max-height: 140px; overflow-y: auto; background: var(--el-fill-color-light); padding: 8px 12px; box-sizing: border-box; }
.notice { color: var(--el-color-warning-dark-2); }
.hint { color: var(--el-text-color-secondary); font-size: 12px; margin-left: 8px; }
@media (max-width: 740px) { .risk-form, .fact { grid-template-columns: 1fr; } }
</style>
