<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { previewWecomApproval, searchWecomApprovals, syncWecomApprovals } from '@/api/intake'
import type { WecomApprovalSummary, WecomTemplateType } from '@/types/wecom-approval'
import { approvalBlockReason, useWecomApprovals, type CollectionFilter } from './wecomApproval'

interface Option { value: string; label: string }
const props = defineProps<{
  disabled: boolean
  owners: Option[]
  groups: Option[]
  defaultOwner: string
  defaultGroup: string
}>()
const filter = ref<CollectionFilter>('pending')
const filters = [
  { label: '未收录', value: 'pending' },
  { label: '已收录', value: 'collected' },
  { label: '全部', value: 'all' },
]
const templateType = ref<WecomTemplateType | ''>('')
const dates = ref<Date[] | null>(null)
const code = ref('')
const {
  items, preview, nextCursor, listLoading, pendingCode, listError, previewError,
  approver, approvers, me, approverHint, syncState, syncing, syncError,
  reset, clearPreview, search, searchByApprover, syncNow, loadPage, select, choices, toggle, collect, progress,
} = useWecomApprovals({ search: searchWecomApprovals, preview: previewWecomApproval, sync: syncWecomApprovals })
const previewBlock = computed(() => approvalBlockReason(preview.value))
const selected = computed(() => Array.from(choices.values()))
const count = computed(() => selected.value.length)
const individual = computed(() => count.value > 1 || selected.value.some(row => row.projectGroup || row.developmentOwnerUserName))
const blocked = computed(() => !count.value || listLoading.value || !!pendingCode.value ||
  selected.value.some(row => row.loading || !row.detail))
const ownerHint = computed(() => props.owners.find(it => it.value === props.defaultOwner)?.label)
const groupHint = computed(() => props.groups.find(it => it.value === props.defaultGroup)?.label)
const selectedCode = computed(() => pendingCode.value || preview.value?.summary.approvalCode)
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})
// 后端没返回同步状态（旧版本）时不显示审批人筛选和同步入口。
const supportsSync = computed(() => syncState.value !== null)
const approverOptions = computed(() => [
  ...(me.value ? [{ value: '@me', label: `我（${me.value.name}）` }] : []),
  { value: '', label: '全部' },
  ...approvers.value.filter(item => item.userid !== me.value?.userid).map(item => ({ value: item.userid, label: item.name })),
])
const syncText = computed(() => {
  const state = syncState.value
  if (!state) return ''
  if (state.running) return '同步中…'
  if (!state.lastFinishedAt) return state.historyComplete ? '尚未同步' : '历史单据同步中…'
  let text = `最近同步 ${timeFormat.format(state.lastFinishedAt * 1000)}`
  if (!state.historyComplete && state.historyCoveredUntil) {
    text += `，历史单据同步中（已回溯至 ${dateFormat.format(state.historyCoveredUntil * 1000)}）`
  }
  return text
})
const emptyHint = computed(() => {
  const state = syncState.value
  if (approver.value === '@me' && state?.lastFinishedAt) return '这段时间没有轮到我审批的单据，可切换审批人或调整时间范围'
  return '当前条件下暂无审批单，可调整筛选、立即同步或按编号查找'
})

function changeApprover(value: string) {
  if (props.disabled) return
  void searchByApprover(value)
}

async function sync() {
  if (props.disabled) return
  const result = await syncNow()
  if (!result) return
  if (result.skipped) {
    // 「刚刚同步过」是正常情况，用普通提示；「正在同步中」才值得提醒。
    if (result.message.includes('进行中')) ElMessage.warning(result.message)
    else ElMessage.info(result.message)
    return
  }
  const text = `同步完成：新增 ${result.created} 张，更新 ${result.updated} 张` + (result.failed ? `，${result.failed} 张读取失败` : '')
  if (result.failed) ElMessage.warning(text)
  else ElMessage.success(text)
}

function statusName(status: number) {
  if (status === 1) return '审批中'
  if (status === 2) return '已通过'
  return '不可收录'
}

function refresh() {
  if (props.disabled) return
  code.value = ''
  void search(templateType.value, dates.value, filter.value)
}

function pick(approvalCode: string, reload = false) {
  if (props.disabled) return
  code.value = approvalCode.trim()
  void select(code.value, reload)
}

function check(row: WecomApprovalSummary) {
  if (props.disabled) return
  if (!choices.has(row.approvalCode)) code.value = row.approvalCode
  void toggle(row)
}

onMounted(refresh)
onBeforeUnmount(reset)
defineExpose({ blocked, count, individual, progress, collect })
</script>

<template>
  <section class="approval-picker" aria-label="企微审批单">
    <div class="heading collection-filter">
      <el-radio-group v-model="filter" aria-label="收录状态" :disabled="disabled" @change="refresh">
        <el-radio-button v-for="opt in filters" :key="opt.value" :value="opt.value">{{ opt.label }}</el-radio-button>
      </el-radio-group>
      <span v-if="count" class="chosen-count">
        已选 {{ count }} 张
        <el-button link type="primary" :disabled="disabled" @click="choices.clear()">清空选择</el-button>
      </span>
      <span v-else class="metadata">{{ filter === 'collected' ? '已收录的审批单仅供查看' : '勾选可收录，点击单据可查看详情' }}</span>
    </div>
    <div class="toolbar">
      <el-select v-model="templateType" aria-label="审批模板" placeholder="全部模板" :disabled="disabled" @change="refresh">
        <el-option label="全部模板" value="" />
        <el-option label="研发需求" value="DEVELOPMENT" />
        <el-option label="数据提取 / 运维" value="OPERATIONS" />
      </el-select>
      <el-date-picker
        v-model="dates"
        type="daterange"
        start-placeholder="近 7 天"
        end-placeholder="今天"
        range-separator="至"
        :disabled="disabled"
        :disabled-date="(date: Date) => date.getTime() > Date.now()"
        @change="refresh"
      />
      <el-button :icon="Refresh" :loading="listLoading" :disabled="disabled" @click="refresh">刷新</el-button>
      <div class="lookup">
        <el-input
          v-model="code"
          aria-label="审批编号"
          placeholder="输入完整审批编号"
          clearable
          :disabled="disabled"
          @input="clearPreview"
          @keydown.enter.stop.prevent="pick(code)"
        />
        <el-button type="primary" plain :disabled="disabled || !code.trim()" @click="pick(code)">按编号预览</el-button>
      </div>
      <template v-if="supportsSync">
        <el-select v-model="approver" aria-label="审批人" placeholder="全部审批人" :disabled="disabled" @change="changeApprover">
          <el-option v-for="opt in approverOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <div class="sync">
          <el-button type="primary" plain :loading="syncing" :disabled="disabled" @click="sync">立即同步</el-button>
          <span class="metadata sync-state" :title="syncState?.lastMessage || ''">{{ syncText }}</span>
        </div>
      </template>
    </div>

    <el-alert v-if="approverHint" type="info" :title="approverHint" :closable="false" show-icon />
    <el-alert v-if="syncError" type="warning" :title="syncError" :closable="false" show-icon />
    <el-alert v-if="listError" type="warning" :title="listError" :closable="false" show-icon />
    <div class="workspace">
      <div class="results" :aria-busy="listLoading" aria-label="可见审批单">
        <div v-for="item in items" :key="item.approvalCode" class="result-item"
             :class="{ checked: choices.has(item.approvalCode), active: selectedCode === item.approvalCode }">
          <el-checkbox
            :model-value="choices.has(item.approvalCode)"
            :aria-label="`选择审批单 ${item.approvalCode}`"
            :disabled="disabled || item.alreadyImported || ![1, 2].includes(item.status)"
            @change="check(item)"
          />
          <button type="button" class="approval-row" :disabled="disabled"
                  :aria-pressed="selectedCode === item.approvalCode" @click="pick(item.approvalCode)">
            <span class="heading">
              <strong>{{ item.templateName }}</strong>
              <el-tag size="small" :type="item.alreadyImported ? 'info' : item.status === 2 ? 'success' : 'warning'">
                {{ item.alreadyImported ? '已收录' : statusName(item.status) }}
              </el-tag>
            </span>
            <span>{{ item.approvalCode }}</span>
            <span class="metadata">{{ item.applicant || '提出人待核实' }} · {{ dateFormat.format(item.applyTime * 1000) }}</span>
          </button>
        </div>
        <p v-if="!items.length && !listLoading && !nextCursor" class="hint">
          {{ listError ? '可重试或切换到手工录入' : emptyHint }}
        </p>
        <p v-if="listLoading" class="hint" role="status">正在获取审批单…</p>
        <el-button v-else-if="nextCursor" class="more" link type="primary" :disabled="disabled" @click="loadPage">
          加载更多
        </el-button>
      </div>
      <div :key="selectedCode || 'empty'" class="preview" aria-live="polite">
        <p v-if="pendingCode" class="hint">正在读取 {{ pendingCode }}…</p>
        <el-alert v-else-if="previewError" type="error" :title="previewError" :closable="false" show-icon />
        <template v-else-if="preview">
          <div class="heading">
            <strong>{{ preview.summary.templateName }} · {{ statusName(preview.summary.status) }}</strong>
            <div>
              <el-button link type="primary" :disabled="disabled" @click="pick(preview.summary.approvalCode, true)">重新预览</el-button>
              <el-button v-if="!previewBlock" plain size="small" type="primary" :disabled="disabled"
                         @click="check(preview.summary)">
                {{ choices.has(preview.summary.approvalCode) ? '取消勾选' : '勾选此单' }}
              </el-button>
            </div>
          </div>
          <div>{{ preview.summary.approvalCode }}</div>
          <div class="metadata">
            {{ preview.summary.applicant || '提出人待核实' }} · {{ preview.department || '部门待核实' }} ·
            {{ dateFormat.format(preview.summary.applyTime * 1000) }}
          </div>
          <el-alert v-if="previewBlock" type="warning" :title="previewBlock" :closable="false" show-icon />
          <dl>
            <template v-for="(field, index) in preview.fields" :key="index">
              <dt>{{ field.label }}</dt>
              <dd>{{ field.value || '—' }}</dd>
            </template>
            <template v-if="preview.opinions.length">
              <dt>审批意见</dt>
              <dd>{{ preview.opinions.join('\n') }}</dd>
            </template>
            <template v-if="preview.comments.length">
              <dt>流程备注</dt>
              <dd>{{ preview.comments.join('\n') }}</dd>
            </template>
            <dt>附件（{{ preview.attachments.length }}）</dt>
            <dd>{{ preview.attachments.join('\n') || '无' }}</dd>
          </dl>
        </template>
        <p v-else class="hint">选择一张审批单，核对正文和附件后收录</p>
      </div>
    </div>
    <div v-if="count" class="chosen" aria-label="已选审批单">
      <div v-if="individual" class="assignment-heading">
        <strong>逐单指定</strong>
        <span>留空沿用下方默认值，也可逐单填齐</span>
      </div>
      <div class="chosen-list">
        <div v-for="row in selected" :key="row.summary.approvalCode" class="chosen-item">
          <div class="chosen-row" :class="{ individual }">
            <el-button link type="primary" :disabled="disabled || row.loading" @click="pick(row.summary.approvalCode)">
              {{ row.summary.approvalCode }}
            </el-button>
            <template v-if="individual">
              <el-select v-model="row.developmentOwnerUserName" filterable clearable size="small"
                         :aria-label="`${row.summary.approvalCode} 研发负责人`" :disabled="disabled"
                         :placeholder="ownerHint ? '默认 · ' + ownerHint : '选择研发负责人'">
                <el-option v-for="item in owners" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
              <el-select v-model="row.projectGroup" filterable clearable size="small"
                         :aria-label="`${row.summary.approvalCode} 业务线`" :disabled="disabled"
                         :placeholder="groupHint ? '默认 · ' + groupHint : '选择业务线'">
                <el-option v-for="item in groups" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </template>
            <span v-else>{{ row.summary.templateName }}</span>
            <el-button link :aria-label="`移除 ${row.summary.approvalCode}`" :disabled="disabled" @click="check(row.summary)">移除</el-button>
          </div>
          <span v-if="row.loading" class="metadata">核对中…</span>
          <div v-else-if="row.error" class="choice-error" role="alert">
            <span>{{ row.error }}</span>
            <el-button link type="primary" :disabled="disabled" @click="pick(row.summary.approvalCode, true)">重新核对</el-button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.approval-picker { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-bottom: 16px; }
.collection-filter, .assignment-heading { flex-wrap: wrap; }
.chosen-count, .assignment-heading, .choice-error { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.chosen-count { color: var(--el-color-primary); font-weight: 500; }
.chosen { padding: 6px 12px; border-radius: 6px; background: var(--el-fill-color-light); }
.chosen-list { max-height: 154px; overflow: auto; }
.assignment-heading { padding: 4px 0 6px; color: var(--el-text-color-regular); }
.assignment-heading span { color: var(--el-text-color-secondary); font-size: 12px; }
.chosen-item { padding: 5px 0; }
.chosen-item + .chosen-item { border-top: 1px solid var(--el-border-color-lighter); }
.chosen-row { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; font-size: 13px; }
.chosen-row.individual { grid-template-columns: 120px repeat(2, minmax(0, 1fr)) auto; }
.chosen-row .el-button { margin: 0; }
.choice-error { margin-top: 5px; color: var(--el-color-danger); overflow-wrap: anywhere; }
.toolbar { display: grid; grid-template-columns: 142px minmax(220px, 1fr) auto 1.3fr; gap: 8px; }
.toolbar :deep(.el-date-editor) { width: 100%; min-width: 0; box-sizing: border-box; }
.sync { display: flex; align-items: center; gap: 10px; min-width: 0; }
.sync-state { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lookup, .heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.workspace {
  display: grid;
  grid-template-columns: minmax(278px, 36%) minmax(0, 1fr);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}
.results, .preview { height: clamp(190px, 30vh, 325px); box-sizing: border-box; overflow: auto; overflow-wrap: anywhere; }
.results { background: var(--el-fill-color-lighter); border-right: 1px solid var(--el-border-color); }
.result-item { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; border-bottom: 1px solid var(--el-border-color-lighter); }
.result-item .el-checkbox { margin: 0; padding-left: 12px; }
.result-item:hover, .result-item.checked, .result-item.active { background: var(--el-color-primary-light-9); }
.result-item.active { box-shadow: inset 3px 0 var(--el-color-primary); }
.approval-row {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 10px;
  border: none;
  color: inherit;
  background: transparent;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.approval-row:disabled { cursor: wait; }
.more { width: 100%; padding: 12px; }
.metadata { color: var(--el-text-color-secondary); font-size: 12px; }
.hint { color: var(--el-text-color-secondary); text-align: center; padding: 20px; line-height: 1.7; }
.preview { padding: 12px 16px; line-height: 1.7; }
.preview dl { display: grid; grid-template-columns: minmax(86px, 26%) 1fr; gap: 10px; padding-top: 12px; border-top: 1px solid var(--el-border-color-lighter); }
.preview dt { color: var(--el-text-color-secondary); }
.preview dd { min-width: 0; margin: 0; white-space: pre-wrap; }
@media (min-width: 950px) and (max-height: 780px) {
  .approval-picker { gap: 8px; margin-bottom: 10px; }
  .results, .preview { height: clamp(165px, 25vh, 195px); }
}
@media (max-width: 820px) {
  .toolbar { grid-template-columns: minmax(0, 1fr) auto; }
  .toolbar :deep(.el-date-editor), .lookup { grid-column: 1 / -1; }
  .toolbar > .el-button { grid-column: 2; grid-row: 1; }
}
@media (max-width: 600px) {
  .chosen-row.individual { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .chosen-row.individual .el-button:last-child { grid-area: 1 / 2; justify-self: end; }
  .workspace { grid-template-columns: minmax(0, 1fr); }
  .results { height: 140px; border-right: none; border-bottom: 1px solid var(--el-border-color); }
}
</style>
