<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { fetchIntakeRecords } from '@/api/intake'
import { fetchTestCatalog } from '@/api/test-deployment'
import type { IntakeSummary } from '@/types/work-item'
import {
  chooseTarget, deploymentError, inheritEnvironment, selectionFor, systemChoices, targetOf, testTargetLabel,
  type ReleaseSelection, type SystemChoice,
} from './testDeploymentTarget'

const props = defineProps<{ intakeId: number; environmentCode?: string; disabled?: boolean }>()
const emit = defineEmits<{ change: [selection: ReleaseSelection] }>()
const rows = ref<SystemChoice[]>([])
const line = ref('')
const loading = ref(false)
const error = ref('')
const candidates = ref<Record<string, IntakeSummary[]>>({})
const searchVersion = new Map<string, number>()
const searching = ref<Record<string, boolean>>({})
const selection = computed(() => selectionFor(props.intakeId, rows.value))
let generation = 0

watch(selection, value => {
  if (!loading.value) emit('change', value)
})
watch(() => props.environmentCode, environment => inheritEnvironment(rows.value, environment))

async function load() {
  const version = ++generation
  loading.value = true
  error.value = ''
  candidates.value = {}
  searching.value = {}
  rows.value = []
  try {
    const catalog = await fetchTestCatalog(props.intakeId)
    if (version !== generation) return
    line.value = catalog.businessLineCode
    rows.value = systemChoices(catalog, props.environmentCode)
  } catch (e) {
    if (version === generation) error.value = deploymentError(e, '无法读取测试发布目标')
  } finally {
    if (version === generation) {
      loading.value = false
      emit('change', selection.value)
    }
  }
}

async function search(row: SystemChoice, query: string) {
  const version = generation
  const number = (searchVersion.get(row.name) || 0) + 1
  searchVersion.set(row.name, number)
  const current = () => version === generation && searchVersion.get(row.name) === number
  searching.value[row.name] = true
  try {
    const page = await fetchIntakeRecords({ requirementName: query, page: 1, pageSize: 100 })
    if (!current()) return
    const existing = (candidates.value[row.name] ?? []).filter(item => row.others.includes(item.id))
    const matches = page.items.filter(item => item.id !== props.intakeId && item.businessLineCode === line.value
      && ['开发中', '开发完成', '测试中'].includes(item.demandStatus) && !row.others.includes(item.id))
    candidates.value[row.name] = [...existing, ...matches]
  } catch (e) {
    if (current()) error.value = deploymentError(e, '读取合测需求失败')
  } finally {
    if (current()) searching.value[row.name] = false
  }
}

watch(() => props.intakeId, load, { immediate: true })
onBeforeUnmount(() => { generation++ })
</script>

<template>
  <section v-loading="loading" class="release-selection" aria-label="构建系统清单">
    <div class="selection-header">
      <strong>构建系统 <span>已选 {{ selection.count }}</span></strong>
      <span>各系统可单独选择环境、分支和 public</span>
    </div>
    <el-alert v-if="error" type="error" :closable="false">
      {{ error }} <el-button link type="primary" @click="load">重新读取</el-button>
    </el-alert>
    <p v-else-if="!loading && !rows.length" class="hint">没有匹配的系统或已授权目标，可关闭构建后提测。</p>
    <article v-for="row in rows" :key="row.name" class="choice" :class="{ selected: row.checked }">
      <div class="choice-heading">
        <el-checkbox v-model="row.checked" :disabled="!row.options.length || disabled">
          <b>{{ row.name }}</b>
        </el-checkbox>
        <span v-if="!row.options.length" class="warning">未绑定测试目标</span>
        <span v-else-if="!row.recommended" class="hint">可追加</span>
        <span v-if="targetOf(row) && targetOf(row)?.businessLineCode !== line" class="hint">跨业务线</span>
        <span v-if="row.checked" class="job">{{ targetOf(row)?.jobName }}</span>
        <el-button v-if="row.checked" text type="primary" size="small" @click="row.expanded = !row.expanded">
          {{ row.expanded ? '收起设置' : '合并、合测与 public' }}
        </el-button>
      </div>
      <template v-if="row.checked">
        <div class="fields">
          <label>
            <span>环境与目标</span>
            <el-select :model-value="row.target" :disabled="disabled" placeholder="请选择主机或命名空间"
              @change="(value: string) => chooseTarget(row, value)">
              <el-option v-for="binding in row.options" :key="binding.id" :label="testTargetLabel(binding)" :value="binding.id">
                {{ testTargetLabel(binding) }} · {{ binding.jobName }}
              </el-option>
            </el-select>
          </label>
          <label>
            <span>来源分支</span>
            <el-input v-model="row.source" :disabled="disabled" maxlength="200" placeholder="需求研发分支" />
          </label>
        </div>
        <div v-if="row.expanded" class="fields detail-fields">
          <label>
            <span>合并到已有测试分支</span>
            <el-input v-model="row.merge" :disabled="disabled" placeholder="可选，如 test/team" maxlength="200" clearable />
          </label>
          <label>
            <span>一起测试的需求</span>
            <el-select v-model="row.others" :disabled="disabled" multiple filterable remote collapse-tags collapse-tags-tooltip
              :loading="searching[row.name]" :remote-method="(value: string) => search(row, value)" :multiple-limit="19"
              placeholder="按名称搜索同业务线需求">
              <el-option v-for="item in candidates[row.name]" :key="item.id" :value="item.id"
                :label="(item.approvalCode || item.id) + ' · ' + item.requirementName" />
            </el-select>
          </label>
          <label v-for="(_, key) in row.dependencies" :key="key">
            <span>public · {{ key }}</span>
            <el-input v-model="row.dependencies[key]" :disabled="disabled" maxlength="200" placeholder="依赖分支" />
          </label>
          <p class="hint full">合测仅合入同系统的研发分支。已有目标须为非保护的 test/ 分支，留空时按下方方式构建。</p>
        </div>
        <div class="summary">
          <span v-if="row.merge.trim()">合入 {{ row.merge.trim() }}</span>
          <span v-else>{{ row.others.length ? '从 master 新建合测分支' : '直接构建来源分支' }}</span>
          <span v-if="row.others.length">另合测 {{ row.others.length }} 个需求</span>
          <span v-for="(value, key) in row.dependencies" :key="key" :title="key + ' = ' + value">
            {{ Object.keys(row.dependencies).length > 1 ? key : 'public' }} · {{ value }}
          </span>
          <span v-if="targetOf(row)?.policy?.publicGroup || Object.keys(row.dependencies).length">
            同组串行 · 间隔 {{ targetOf(row)?.policy?.cooldownSeconds ?? 10 }} 秒
          </span>
        </div>
      </template>
    </article>
    <p v-if="!loading && !disabled && selection.available && selection.error" class="warning">{{ selection.error }}</p>
  </section>
</template>

<style scoped>
.release-selection { min-height: 48px; margin: 0 0 16px; color: var(--el-text-color-primary); font-size: 13px; }
.selection-header, .choice-heading, .summary { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; }
.selection-header { justify-content: space-between; margin: 0 0 8px; }
.selection-header span, .hint, .summary, .job { font-size: 12px; color: var(--el-text-color-secondary); font-weight: 400; }
.selection-header strong span { color: var(--el-color-primary); padding-left: 5px; }
.choice { border: 1px solid var(--el-border-color-lighter); border-radius: 7px; padding: 6px 12px; margin: 6px 0; }
.choice.selected { border-color: var(--el-color-primary-light-7); padding-bottom: 12px; }
.choice-heading .el-checkbox { margin-right: 0; }
.job { margin-left: auto; overflow-wrap: anywhere; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 242px), 1fr)); gap: 8px 12px; margin-top: 6px; }
.fields label { min-width: 0; overflow-wrap: anywhere; }
.fields label > span { display: block; margin-bottom: 5px; color: var(--el-text-color-regular); }
.detail-fields { border-top: 1px dashed var(--el-border-color-lighter); margin-top: 12px; padding-top: 12px; }
.full { grid-column: 1 / -1; margin: 0; }
.summary { margin-top: 9px; line-height: 1.55; overflow-wrap: anywhere; }
.warning { color: var(--el-color-warning-dark-2); margin: 6px 0 0; font-size: 12px; }
</style>
