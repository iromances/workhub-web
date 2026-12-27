<script setup lang="ts">
import { computed, ref } from 'vue'
import type { PatrolLevel } from '@/types/patrol-assessment'
import { severityTone } from '@/views/intake/patrolDashboard'
import { POLICY_GRADE_RULES, POLICY_SEVERITIES } from './patrolConfig'
import { findProductionRules, productionExclusions, productionLevels, productionNotes, PRODUCTION_EDITION } from './productionSeverity'

const open = ref(false)
const section = ref<PatrolLevel | '' | 'risk'>('')
const keyword = ref('')
const rules = computed(() => section.value === 'risk' ? [] : findProductionRules(section.value, keyword.value))

function show() {
  keyword.value = ''
  section.value = ''
  open.value = true
}
</script>

<template>
  <el-button @click="show">分级标准</el-button>
  <el-dialog
    v-model="open" :title="'生产巡检分级标准 · ' + PRODUCTION_EDITION"
    width="min(820px, 96vw)" top="5vh" align-center append-to-body destroy-on-close
  >
    <div class="guide">
      <p class="intro">多条命中取最高级，证据不足先核实。此标准供生产复核，试算和历史判级以服务端实际记录为准。</p>
      <el-radio-group v-model="section" class="tabs" aria-label="查看分级规则">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button v-for="level in POLICY_SEVERITIES" :key="level" :value="level">
          {{ level }} {{ productionLevels[level].label }}
        </el-radio-button>
        <el-radio-button value="risk">非任务风险</el-radio-button>
      </el-radio-group>
      <template v-if="section !== 'risk'">
        <el-input v-model="keyword" clearable aria-label="搜索分级规则" placeholder="搜规则编号或关键词，如 P0-04、代偿、宕机">
          <template #suffix><span aria-live="polite">{{ rules.length }} 条</span></template>
        </el-input>
        <p v-if="section" class="summary">{{ productionLevels[section].summary }}</p>
        <div :key="section + keyword" class="scroll" role="region" aria-label="判定条件与证据" tabindex="0">
          <div v-for="rule in rules" :key="rule.id" class="item">
            <el-tag :type="severityTone(rule.id.slice(0, 2))" effect="plain">{{ rule.id }}</el-tag>
            <div>
              <strong>{{ rule.title }}</strong>
              <p>{{ rule.basis }}</p>
              <p v-if="productionNotes[rule.id]" class="note">{{ productionNotes[rule.id] }}</p>
              <p v-if="productionExclusions[rule.id]" class="note">{{ productionExclusions[rule.id] }}</p>
            </div>
          </div>
          <el-empty v-if="!rules.length" description="当前范围没有匹配规则" :image-size="58">
            <el-button @click="show">查看全部规则</el-button>
          </el-empty>
        </div>
      </template>
      <template v-else>
        <p class="summary">仅限尚未发生故障且没有命中明确条款的非任务风险。所有 XXL-JOB 均不增加时间门槛。</p>
        <div class="scroll" role="region" aria-label="非任务风险规则" tabindex="0">
          <p>可等待时间 = 距失效时间 − 处置、验证和安全缓冲耗时。无法预测失效时间时看未来 30 天的概率，低概率须有已验证的保护，缺少数据先核实。</p>
          <div v-for="level in POLICY_SEVERITIES" :key="level" class="item">
            <el-tag :type="severityTone(level)" effect="plain">{{ level }}</el-tag>
            <div>
              <strong>能预测失效时间</strong>
              <p v-for="line in POLICY_GRADE_RULES[level].time" :key="line">{{ line }}</p>
              <strong>无法预测失效时间</strong>
              <p v-for="line in POLICY_GRADE_RULES[level].likelihood" :key="line">{{ line }}</p>
            </div>
          </div>
        </div>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.guide { display: flex; flex-direction: column; gap: 12px; max-height: 73vh; line-height: 1.6; color: var(--el-text-color-regular); }
.guide p { margin: 0; }
.intro { font-size: 13px; }
.tabs { row-gap: 6px; }
.summary { background: var(--el-fill-color-light); color: var(--el-text-color-primary); padding: 8px 12px; border-radius: 6px; }
.scroll { overflow-y: auto; overscroll-behavior: contain; padding-right: 8px; }
.item { display: grid; grid-template-columns: 66px 1fr; gap: 12px; padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter); }
.item strong { color: var(--el-text-color-primary); }
.item p { margin-top: 3px; }
.item .note { font-size: 13px; padding-left: 8px; border-left: 2px solid var(--el-border-color); }
.item p + strong { display: block; margin-top: 8px; }
@media (max-width: 600px) {
  .guide { max-height: 76vh; gap: 8px; }
  .tabs :deep(.el-radio-button__inner) { padding: 8px; font-size: 12px; }
  .item { gap: 6px; }
}
</style>
