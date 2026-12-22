<script setup lang="ts">
import { computed } from 'vue'
import { FACTS, NATURES, splitEvidence } from './patrolAssessment'
import type { RiskDraft } from './patrolRisk'

const model = defineModel<RiskDraft>({ required: true })
const levels = { CATASTROPHIC: '灾难性', SEVERE: '严重', MODERATE: '中等', MINOR: '轻微' }
const probability = { EXTREME: '极高', HIGH: '高', MEDIUM: '中', LOW: '低' }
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
    <template v-if="model.nature === 'NORMAL'">
      <el-form-item label="观察开始"><el-date-picker v-model="model.from" type="datetime" :value-format="format" /></el-form-item>
      <el-form-item label="观察结束"><el-date-picker v-model="model.to" type="datetime" :value-format="format" /></el-form-item>
      <el-form-item label="核实结论" class="wide">
        <el-checkbox v-model="model.noLoss">无实际损失</el-checkbox>
        <el-checkbox v-model="model.noFailurePath">无明确失效路径</el-checkbox>
      </el-form-item>
      <el-form-item label="正常依据" class="wide"><el-input v-model="model.reason" type="textarea" maxlength="500" /></el-form-item>
    </template>
    <template v-else-if="model.nature !== 'IMPROVEMENT'">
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
.hint { color: var(--el-text-color-secondary); font-size: 12px; margin-left: 8px; }
@media (max-width: 740px) { .risk-form, .fact { grid-template-columns: 1fr; } }
</style>
