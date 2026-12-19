<script setup lang="ts">
/**
 * 巡检负责人的对账（REQ-8537152e）：负责人名下每条业务线在最近一个窗口里应交、已交、缺项、失败与超时、未结束的事件与工单。
 * 平台每 30 秒算一次并落库：常规不另开轮次，负责人按自己的定时读到这些事实；轮次失败与 P0 发现即时回报，
 * 超时、缺项超过时限、事件积压每个对账窗口至多回报一次。信号事件页签下的一块，权限沿用系统预警。
 */
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchPatrolReconcile, fetchPatrolSuperiors } from '@/api/signal'
import type { LineReconcile, PatrolReconcileView, SuperiorOption } from '@/types/signal'
import { formatUtc } from './signalConfig'
import { RECONCILE_TONE_TEXT, briefReportText, briefText, reconcileSummary, reconcileTasks, reconcileTone } from './patrolCheck'

const props = defineProps<{ lines: { code: string; name: string; environments: string[] }[] }>()

/** 对账窗口（小时），与后端允许的范围一致。 */
const WINDOW_CHOICES = [{ value: 4, label: '最近 4 小时' }, { value: 12, label: '最近 12 小时' }, { value: 24, label: '最近 24 小时' },
  { value: 72, label: '最近 3 天' }, { value: 168, label: '最近 7 天' }]

const superiors = ref<SuperiorOption[]>([])
const agentId = ref('')
const hours = ref(24)
const loading = ref(false)
const view = ref<PatrolReconcileView | null>(null)

function lineText(code: string): string {
  const line = props.lines.find(item => item.code === code)
  return line && line.name !== code ? `${line.name}（${code}）` : code
}

function superiorText(item: SuperiorOption): string {
  return `${item.agentName}（${item.subordinates} 名下属${item.enabled ? '' : '，已停用'}）`
}

async function load() {
  if (!agentId.value) {
    view.value = null
    return
  }
  loading.value = true
  try {
    view.value = await fetchPatrolReconcile(agentId.value, hours.value)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载对账失败')
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  try {
    superiors.value = await fetchPatrolSuperiors()
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '加载巡检负责人失败')
    return
  }
  if (superiors.value.length > 0) {
    agentId.value = superiors.value[0].agentId
    await load()
  }
})
</script>

<template>
  <div v-loading="loading" class="reconcile-panel">
    <p class="panel-desc">
      平台持续监控各业务线的事件，把每条线应交的检查、已交的报告、缺项、失败与超时算成对账结果。巡检负责人按自己的定时读到这些事实并决定补查还是升级给人；
      轮次失败与 P0 发现即时回报给负责人，超时、缺项超过时限、事件积压每个窗口至多回报一次，在这里能看到有没有回报。
    </p>

    <el-form inline class="filter-form" @submit.prevent="load">
      <el-form-item label="巡检负责人">
        <el-select v-model="agentId" filterable placeholder="选择负责人" class="line-select" @change="load">
          <el-option v-for="item in superiors" :key="item.agentId" :label="superiorText(item)" :value="item.agentId" />
        </el-select>
      </el-form-item>
      <el-form-item label="窗口">
        <el-select v-model="hours" class="window-select" @change="load">
          <el-option v-for="item in WINDOW_CHOICES" :key="item.value" :label="item.label" :value="item.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
      </el-form-item>
    </el-form>

    <el-empty v-if="superiors.length === 0" :image-size="80"
      description="还没有巡检负责人：在数字员工的组织关系里给负责人员工配置下属后，这里才有内容" />
    <el-empty v-else-if="!loading && view && view.lines.length === 0" :image-size="80"
      description="这个负责人名下暂时没有业务线：下属没有授权范围，窗口内也没有任务" />

    <template v-if="view && view.lines.length > 0">
      <p class="muted">
        {{ view.superiorName }}名下，最近 {{ view.windowHours }} 小时：{{ formatUtc(view.since) }} 至 {{ formatUtc(view.asOf) }}。
        「定时」是下属自己的巡检定时，巡检任务包括定时、信号核实与上级派发三类。
      </p>
      <el-card v-for="line in view.lines" :key="`${line.businessLineCode}/${line.environmentCode}`" shadow="never" class="line-card">
        <template #header>
          <div class="line-head">
            <span class="line-title">{{ lineText(line.businessLineCode) }} / {{ line.environmentCode }}</span>
            <span class="muted">下属：{{ line.subordinateName }}<template v-if="line.schedule">；定时：{{ line.schedule }}</template></span>
            <el-tag :type="reconcileTone(line)" size="small" effect="light">{{ RECONCILE_TONE_TEXT[reconcileTone(line)] }}</el-tag>
          </div>
          <div class="muted">{{ reconcileSummary(line) }}</div>
        </template>

        <div v-if="line.requiredChecks.length > 0" class="checks">
          <span class="muted">应检：</span>
          <el-tag v-for="item in line.requiredChecks" :key="item.code" size="small" type="info" effect="plain" class="tag-gap">{{ item.code }}</el-tag>
        </div>
        <p v-else class="muted">这条线还没有配置应检清单：巡检任务不带应检项，也就不算缺项。可在「应检清单」里维护。</p>

        <el-table v-if="reconcileTasks(line).length > 0" :data="reconcileTasks(line)" size="small" row-key="id">
          <el-table-column label="任务号" width="165">
            <template #default="{ row }"><span class="mono">{{ row.taskNo }}</span></template>
          </el-table-column>
          <el-table-column label="情形" min-width="320" show-overflow-tooltip>
            <template #default="{ row }">{{ briefText(row) }}</template>
          </el-table-column>
          <el-table-column label="截止" width="165">
            <template #default="{ row }">{{ formatUtc(row.dueAt) }}</template>
          </el-table-column>
          <el-table-column label="回报" width="200">
            <template #default="{ row }">{{ briefReportText(row) }}</template>
          </el-table-column>
        </el-table>
        <p v-else class="muted">窗口内没有缺项、超时或失败的任务。</p>
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.reconcile-panel { display: flex; flex-direction: column; gap: 12px; min-height: 160px; }
.panel-desc { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; line-height: 1.7; }
.filter-form { margin-bottom: 0; }
.line-select { width: 280px; }
.window-select { width: 150px; }
.muted { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; margin: 0; }
.line-card :deep(.el-card__header) { padding: 10px 14px; }
.line-card :deep(.el-card__body) { padding: 10px 14px; display: flex; flex-direction: column; gap: 10px; }
.line-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.line-title { font-weight: 600; }
.checks { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 0; }
.tag-gap { margin-right: 6px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
</style>
