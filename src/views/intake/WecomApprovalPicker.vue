<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { previewWecomApproval, searchWecomApprovals, syncWecomApprovals } from '@/api/intake'
import type { WecomApprovalPreview, WecomApprovalSummary, WecomTemplateType } from '@/types/wecom-approval'
import {
  approvalAttachmentRows, approvalBlockReason, defaultDates, resolveWecomChoiceOwner, useWecomApprovals,
  type ApprovalChoice, type CollectionFilter,
} from './wecomApproval'

interface Option { value: string; label: string }
const props = defineProps<{
  disabled: boolean
  /** 只读：没有需求录入权限的人只能看自己是审批人的单，不能勾选收录、同步，也不能切换审批人。 */
  readonly?: boolean
  owners: Option[]
  groups: Option[]
  defaultOwner: string
  defaultGroup: string
}>()
const emit = defineEmits<{
  /** 预览区换了一张单（或被清空）时通知页面：页面据此按表单建议调整「默认研发负责人」。 */
  (event: 'previewed', preview: WecomApprovalPreview | null): void
}>()
const filter = ref<CollectionFilter>('pending')
const filters = [
  { label: '未收录', value: 'pending' },
  { label: '已收录', value: 'collected' },
  { label: '全部', value: 'all' },
]
const templateType = ref<WecomTemplateType | ''>('')
const approvalCode = ref('')
const dates = ref<Date[] | null>(null)
const {
  items, preview, nextCursor, listLoading, pendingCode, listError, previewError,
  approver, approvers, me, approverHint, restricted, syncState, syncing, syncError,
  reset, search, searchByApprover, syncNow, loadPage, select, choices, toggle, collect, progress,
} = useWecomApprovals({ search: searchWecomApprovals, preview: previewWecomApproval, sync: syncWecomApprovals })
const previewBlock = computed(() => approvalBlockReason(preview.value))
const previewAttachments = computed(() => approvalAttachmentRows(preview.value))
const selected = computed(() => Array.from(choices.values()))
const count = computed(() => selected.value.length)
// 只读模式既看页面的权限（打开就是只读），也看后端返回的 restricted（旧后端不返回时只看权限）。
const readonlyMode = computed(() => props.readonly === true || restricted.value)
const individual = computed(() => count.value > 1 || selected.value.some(row => row.projectGroup || row.developmentOwnerUserName))
const blocked = computed(() => !count.value || listLoading.value || !!pendingCode.value ||
  selected.value.some(row => row.loading || !row.detail))
const groupHint = computed(() => props.groups.find(it => it.value === props.defaultGroup)?.label)
const selectedCode = computed(() => pendingCode.value || preview.value?.summary.approvalCode)
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
})
// 后端没返回同步状态（旧版本）时不显示审批人筛选和同步入口；只读模式下审批人下拉始终显示并锁定为「我」。
const supportsSync = computed(() => syncState.value !== null)
const approverOptions = computed(() => readonlyMode.value
  ? [me.value ? { value: '@me', label: `我（${me.value.name}）` } : { value: '@me', label: '我' }]
  : [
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

watch(preview, value => emit('previewed', value))

/** 这一行收录时实际会用的研发负责人：单独指定的 > 这张单预览的建议 > 表单默认值；用作逐单下拉的占位。 */
function choiceOwnerLabel(row: ApprovalChoice) {
  const userName = resolveWecomChoiceOwner(row, props.defaultOwner)
  return props.owners.find(item => item.value === userName)?.label ?? userName
}

function changeApprover(value: string) {
  if (props.disabled || readonlyMode.value) return
  void searchByApprover(value)
}

async function sync() {
  if (props.disabled || readonlyMode.value) return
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

/** 按编号直接预览：实时读企微原单，不受列表筛选和同步进度影响（REQ-84c3c058）。 */
function lookup() {
  if (props.disabled) return
  const code = approvalCode.value.trim()
  if (!code) return
  void select(code)
}

function refresh() {
  if (props.disabled) return
  void search(templateType.value, dates.value, filter.value)
}

function pick(approvalCode: string, reload = false) {
  if (props.disabled) return
  void select(approvalCode.trim(), reload)
}

function check(row: WecomApprovalSummary) {
  if (props.disabled || readonlyMode.value) return
  void toggle(row)
}

onMounted(() => {
  // 申请时间默认近 7 天，把具体日期填进组件，显示与查询一致（REQ-84c3c058）。
  dates.value = defaultDates()
  refresh()
})
onBeforeUnmount(reset)
defineExpose({ blocked, count, individual, progress, collect })
</script>

<template>
  <section class="approval-picker" aria-label="企微审批单">
    <div class="filters">
      <div class="field status">
        <span class="field-label">收录状态</span>
        <el-select v-model="filter" aria-label="收录状态" :disabled="disabled" @change="refresh">
          <el-option v-for="opt in filters" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </div>
      <div class="field template">
        <span class="field-label">审批模板</span>
        <el-select v-model="templateType" aria-label="审批模板" placeholder="全部模板" :disabled="disabled" @change="refresh">
          <el-option label="全部模板" value="" />
          <el-option label="研发需求" value="DEVELOPMENT" />
          <el-option label="数据提取 / 运维" value="OPERATIONS" />
        </el-select>
      </div>
      <div class="field code">
        <span class="field-label">审批编号</span>
        <el-input
          v-model="approvalCode"
          aria-label="审批编号"
          placeholder="编号直接预览"
          clearable
          maxlength="64"
          :disabled="disabled"
          @keyup.enter="lookup"
        >
          <template #append>
            <el-button :disabled="disabled" @click="lookup">查询</el-button>
          </template>
        </el-input>
      </div>
      <div class="field dates">
        <span class="field-label">申请时间</span>
        <el-date-picker
          v-model="dates"
          type="daterange"
          start-placeholder="不限时间"
          end-placeholder="不限时间"
          range-separator="至"
          :disabled="disabled"
          :disabled-date="(date: Date) => date.getTime() > Date.now()"
          @change="refresh"
        />
      </div>
      <div v-if="supportsSync || readonlyMode" class="field approver">
        <span class="field-label">审批人</span>
        <el-select
          v-model="approver"
          aria-label="审批人"
          :placeholder="readonlyMode ? '我' : '全部审批人'"
          :disabled="disabled || readonlyMode"
          @change="changeApprover"
        >
          <el-option v-for="opt in approverOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </div>
      <div class="actions">
        <span v-if="supportsSync" class="metadata sync-state" :title="syncState?.lastMessage || ''">{{ syncText }}</span>
        <div class="sync">
          <el-button :icon="Refresh" :loading="listLoading" :disabled="disabled" @click="refresh">刷新</el-button>
          <el-button v-if="supportsSync && !readonlyMode" type="primary" plain :loading="syncing" :disabled="disabled" @click="sync">立即同步</el-button>
        </div>
      </div>
    </div>

    <el-alert
      v-if="approverHint"
      :type="readonlyMode && me === null ? 'warning' : 'info'"
      :title="approverHint"
      :closable="false"
      show-icon
    />
    <el-alert v-if="syncError" type="warning" :title="syncError" :closable="false" show-icon />
    <el-alert v-if="listError" type="warning" :title="listError" :closable="false" show-icon />
    <div class="workspace">
      <div class="results" :aria-busy="listLoading" aria-label="可见审批单">
        <div v-for="item in items" :key="item.approvalCode" class="result-item"
             :class="{ checked: choices.has(item.approvalCode), active: selectedCode === item.approvalCode, 'result-item--readonly': readonlyMode }">
          <el-checkbox
            v-if="!readonlyMode"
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
        <p v-if="!items.length && !listLoading && !nextCursor && !listError && !(readonlyMode && me === null)" class="hint">暂无审批单</p>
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
              <el-button v-if="!previewBlock && !readonlyMode" plain size="small" type="primary" :disabled="disabled"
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
            <dt>附件（{{ previewAttachments.length }}）</dt>
            <dd v-if="previewAttachments.length">
              <div v-for="(file, index) in previewAttachments" :key="index">
                {{ file.fileName }}
                <div v-if="file.note" class="attachment-notice">{{ file.note }}</div>
              </div>
            </dd>
            <dd v-else>无</dd>
          </dl>
        </template>
      </div>
    </div>
    <div v-if="count" class="chosen" aria-label="已选审批单">
      <div class="chosen-heading">
        <el-button link type="primary" :disabled="disabled" @click="choices.clear()">清空选择</el-button>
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
                         :placeholder="choiceOwnerLabel(row) ? '默认 · ' + choiceOwnerLabel(row) : '选择研发负责人'">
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
.approval-picker { display: flex; flex-direction: column; flex: 1 0 auto; gap: 12px; margin-bottom: 16px; }
.filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 12px; }
.field { display: grid; flex: 0 0 auto; gap: 6px; min-width: 0; }
.field-label { color: var(--el-text-color-regular); font-size: 13px; line-height: 18px; white-space: nowrap; }
.field.status { width: 120px; }
.field.template, .field.approver { width: 150px; }
.field.code { width: 230px; }
.field.dates { width: 260px; }
.field :deep(.el-select), .field :deep(.el-date-editor) { width: 100%; min-width: 0; box-sizing: border-box; }
.actions { display: grid; flex: 0 1 auto; justify-items: end; gap: 6px; max-width: 320px; margin-left: auto; min-width: 0; }
.sync { display: flex; gap: 8px; }
.sync .el-button { margin: 0; }
.sync-state { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.chosen { padding: 6px 12px; border-radius: 6px; background: var(--el-fill-color-light); }
.chosen-heading { display: flex; justify-content: flex-end; }
.chosen-list { max-height: 154px; overflow: auto; }
.chosen-item { padding: 5px 0; }
.chosen-item + .chosen-item { border-top: 1px solid var(--el-border-color-lighter); }
.chosen-row { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; font-size: 13px; }
.chosen-row.individual { grid-template-columns: 120px repeat(2, minmax(0, 1fr)) auto; }
.chosen-row .el-button { margin: 0; }
.choice-error { margin-top: 5px; color: var(--el-color-danger); overflow-wrap: anywhere; }
.heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.workspace {
  display: grid;
  flex: 1;
  grid-template-columns: minmax(278px, 36%) minmax(0, 1fr);
  min-height: clamp(190px, 30vh, 325px);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}
.results, .preview { box-sizing: border-box; overflow: auto; overflow-wrap: anywhere; }
.results { background: var(--el-fill-color-lighter); border-right: 1px solid var(--el-border-color); }
.result-item { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; border-bottom: 1px solid var(--el-border-color-lighter); }
.result-item .el-checkbox { margin: 0; padding-left: 12px; }
.result-item--readonly .approval-row { padding-left: 12px; }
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
.attachment-notice { color: var(--el-text-color-regular); font-size: 12px; margin-bottom: 4px; }
@media (min-width: 950px) and (max-height: 780px) {
  .approval-picker { gap: 8px; margin-bottom: 10px; }
  .workspace { min-height: 165px; }
}
@media (max-width: 600px) {
  .chosen-row.individual { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .chosen-row.individual .el-button:last-child { grid-area: 1 / 2; justify-self: end; }
  .workspace { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); min-height: 380px; }
  .results { max-height: 140px; border-right: none; border-bottom: 1px solid var(--el-border-color); }
}
</style>
