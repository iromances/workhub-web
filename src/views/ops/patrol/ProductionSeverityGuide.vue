<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import type { PatrolSeverityStandard, SeverityRule } from '@/types/patrol'
import type { PatrolLevel } from '@/types/patrol-assessment'
import { usePatrolStandardStore } from '@/stores/patrolStandard'
import { severityTone } from '@/views/intake/patrolDashboard'
import { automaticState, findProductionRules, referenceText } from './productionSeverity'
import AutomaticSeverity from './AutomaticSeverity.vue'
import ProductionSeverityEditor from './ProductionSeverityEditor.vue'

const props = defineProps<{ editable?: boolean }>()
const standards = usePatrolStandardStore()
const open = ref(false)
const section = ref<PatrolLevel | '' | 'risk'>('')
const keyword = ref('')
const editor = ref<InstanceType<typeof ProductionSeverityEditor>>()
const editing = shallowRef<{ base: PatrolSeverityStandard; section: typeof section.value; ruleId?: string }>()
const standard = computed(() => standards.current)
const describe = computed(() => referenceText(standard.value))
const level = computed(() => standard.value?.content.levels.find(item => item.code === section.value))
const rules = computed(() => !standard.value || section.value === 'risk' ? [] : findProductionRules(standard.value, section.value, keyword.value))
const title = computed(() => {
  if (editing.value) return '编辑分级标准 · V' + editing.value.base.revision
  return '生产巡检分级标准' + (standard.value ? ' · V' + standard.value.revision : '')
})

function show() {
  keyword.value = ''
  section.value = ''
  open.value = true
  void standards.load(true)
}

function edit(rule?: SeverityRule) {
  if (!props.editable || !standard.value || standards.loading) return
  const target = rule ? rule.id.slice(0, 2) as PatrolLevel : section.value
  editing.value = { base: standard.value, section: target, ruleId: rule?.id }
}

function leaveEditor(reload = false) {
  editing.value = undefined
  if (reload) void standards.load(true)
}

async function beforeClose(done: () => void) {
  if (editor.value && !await editor.value.canLeave()) return
  leaveEditor()
  done()
}
</script>

<template>
  <el-button @click="show">分级标准</el-button>
  <el-dialog
    v-model="open" :title="title" width="min(880px, 96vw)" align-center append-to-body
    destroy-on-close :before-close="beforeClose"
  >
    <ProductionSeverityEditor
      v-if="editing && editable" ref="editor" :standard="editing.base" :section="editing.section" :rule-id="editing.ruleId"
      @cancel="leaveEditor()" @saved="leaveEditor()" @reload="leaveEditor(true)"
    />
    <div v-else-if="standards.loading" class="state" role="status">正在读取分级标准…</div>
    <div v-else-if="!standard" class="state" role="alert">
      暂时无法读取分级标准
      <el-button @click="standards.load(true)">重试</el-button>
    </div>
    <div v-else class="guide">
      <div class="mode">
        <el-tag :type="standard.mode === 'LIVE' && standard.content.automatic ? 'success' : 'info'" effect="plain">
          {{ automaticState(standard) }}
        </el-tag>
        <span v-if="standard.content.automatic">试算和下一次自动判级使用本版，历史记录保留原判级依据。</span>
      </div>
      <div class="intro">
        <p>{{ describe(standard.content.guidance) }}</p>
        <el-button v-if="editable" type="primary" @click="edit()">编辑标准</el-button>
      </div>
      <el-radio-group v-model="section" class="tabs" aria-label="查看分级规则">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button v-for="item in standard.content.levels" :key="item.code" :value="item.code">
          {{ item.code }} {{ item.label }}
        </el-radio-button>
        <el-radio-button value="risk">{{ standard.content.automatic ? '自动判级' : '非任务风险' }}</el-radio-button>
      </el-radio-group>
      <template v-if="section !== 'risk'">
        <el-input v-model="keyword" clearable aria-label="搜索分级规则" placeholder="搜规则编号或关键词，如 P0-04、代偿、宕机">
          <template #suffix><span aria-live="polite">{{ rules.length }} 条</span></template>
        </el-input>
        <p v-if="level" class="summary">{{ describe(level.summary) }}</p>
        <div :key="section + keyword" class="scroll" role="region" aria-label="判定条件与证据" tabindex="0">
          <div v-for="rule in rules" :key="rule.id" class="item">
            <el-tag :type="severityTone(rule.id.slice(0, 2))" effect="plain">{{ rule.id }}</el-tag>
            <div>
              <div class="heading">
                <strong>{{ describe(rule.title) }}</strong>
                <el-button v-if="editable" type="primary" link :aria-label="'编辑 ' + rule.id" @click="edit(rule)">编辑</el-button>
              </div>
              <p v-if="standard.content.automatic?.computedOnly.includes(rule.id)" class="note">仅由结构化事实判定，详见「自动判级」</p>
              <p>{{ describe(rule.basis) }}</p>
              <p v-if="rule.note" class="note">{{ describe(rule.note) }}</p>
              <p v-if="rule.exclusion" class="note">排除情形　{{ describe(rule.exclusion) }}</p>
            </div>
          </div>
          <el-empty v-if="!rules.length" description="当前范围没有匹配规则" :image-size="58">
            <el-button @click="keyword = ''; section = ''">查看全部规则</el-button>
          </el-empty>
        </div>
      </template>
      <div v-else-if="standard.content.automatic" class="scroll">
        <AutomaticSeverity :standard="standard" />
      </div>
      <template v-else>
        <p class="summary">{{ describe(standard.content.riskGuidance) }}</p>
        <div class="scroll" role="region" aria-label="非任务风险规则" tabindex="0">
          <div v-for="item in standard.content.levels" :key="item.code" class="item">
            <el-tag :type="severityTone(item.code)" effect="plain">{{ item.code }}</el-tag>
            <div>
              <strong>能预测失效时间</strong>
              <p>{{ describe(item.time) }}</p>
              <strong>无法预测失效时间</strong>
              <p>{{ describe(item.likelihood) }}</p>
            </div>
          </div>
        </div>
      </template>
    </div>
  </el-dialog>
</template>

<style scoped>
.guide { display: flex; flex-direction: column; gap: 12px; max-height: 73vh; overflow-y: auto; line-height: 1.6; color: var(--el-text-color-regular); overflow-wrap: anywhere; }
.mode { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.guide p { margin: 0; white-space: pre-line; }
.state { display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 160px; }
.intro, .heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.intro { font-size: 13px; max-height: 13vh; flex-shrink: 0; overflow-y: auto; }
.tabs { row-gap: 6px; }
.tabs :deep(.el-radio-button__inner) { overflow-wrap: anywhere; white-space: normal; }
.summary { background: var(--el-fill-color-light); color: var(--el-text-color-primary); padding: 8px 12px; border-radius: 6px; max-height: 16vh; flex-shrink: 0; overflow-y: auto; }
.scroll { overflow-y: auto; overscroll-behavior: contain; padding-right: 8px; min-height: 110px; }
.item { display: grid; grid-template-columns: 66px minmax(0, 1fr); gap: 12px; padding: 12px 0; border-top: 1px solid var(--el-border-color-lighter); }
.item strong { color: var(--el-text-color-primary); white-space: pre-line; }
.item p { margin-top: 3px; }
.item .note { font-size: 13px; padding-left: 8px; border-left: 2px solid var(--el-border-color); }
.item p + strong { display: block; margin-top: 8px; }
@media (max-width: 600px) {
  .guide { max-height: 76vh; gap: 8px; }
  .intro { max-height: 16vh; }
  .tabs :deep(.el-radio-button__inner) { padding: 8px; font-size: 12px; }
  .item { gap: 6px; }
}
</style>
