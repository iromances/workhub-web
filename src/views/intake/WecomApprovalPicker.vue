<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { previewWecomApproval, searchWecomApprovals } from '@/api/intake'
import type { WecomTemplateType } from '@/types/wecom-approval'
import { approvalBlockReason, useWecomApprovals } from './wecomApproval'

const props = defineProps<{ disabled: boolean }>()
const templateType = ref<WecomTemplateType | ''>('')
const dates = ref<Date[] | null>(null)
const code = ref('')
const {
  items, preview, nextCursor, listLoading, pendingCode, listError, previewError,
  reset, clearPreview, search, loadPage, select,
} = useWecomApprovals({ search: searchWecomApprovals, preview: previewWecomApproval })
const blocked = computed(() => approvalBlockReason(preview.value))
const selectedCode = computed(() => pendingCode.value || preview.value?.summary.approvalCode)
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
})

function statusName(status: number) {
  if (status === 1) return '审批中'
  if (status === 2) return '已通过'
  return '不可导入'
}

function refresh() {
  if (props.disabled) return
  code.value = ''
  void search(templateType.value, dates.value)
}

function pick(approvalCode: string) {
  if (props.disabled) return
  code.value = approvalCode.trim()
  void select(code.value)
}

onMounted(refresh)
onBeforeUnmount(reset)
defineExpose({ preview, blocked })
</script>

<template>
  <section class="approval-picker" aria-label="企微审批单">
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
    </div>

    <el-alert v-if="listError" type="warning" :title="listError" :closable="false" show-icon />
    <div class="workspace">
      <div class="results" :aria-busy="listLoading" aria-label="可见审批单">
        <button
          v-for="item in items"
          :key="item.approvalCode"
          type="button"
          class="approval-row"
          :disabled="disabled"
          :aria-pressed="selectedCode === item.approvalCode"
          @click="pick(item.approvalCode)"
        >
          <span class="heading">
            <strong>{{ item.templateName }}</strong>
            <el-tag size="small" :type="item.alreadyImported ? 'info' : item.status === 2 ? 'success' : 'warning'">
              {{ item.alreadyImported ? '已录入' : statusName(item.status) }}
            </el-tag>
          </span>
          <span>{{ item.approvalCode }}</span>
          <span class="metadata">{{ item.applicant || '提出人待核实' }} · {{ dateFormat.format(item.applyTime * 1000) }}</span>
        </button>
        <p v-if="!items.length && !listLoading" class="hint">
          {{ listError ? '可重试或切换到手工录入' : '当前范围暂无审批单，可更改时间或按编号查找' }}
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
            <el-button link type="primary" :disabled="disabled" @click="pick(preview.summary.approvalCode)">重新预览</el-button>
          </div>
          <div>{{ preview.summary.approvalCode }}</div>
          <div class="metadata">
            {{ preview.summary.applicant || '提出人待核实' }} · {{ preview.department || '部门待核实' }} ·
            {{ dateFormat.format(preview.summary.applyTime * 1000) }}
          </div>
          <el-alert v-if="blocked" type="warning" :title="blocked" :closable="false" show-icon />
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
        <p v-else class="hint">选择一张审批单，核对正文和附件后导入</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.approval-picker { display: grid; gap: 12px; margin-bottom: 16px; }
.toolbar { display: grid; grid-template-columns: 142px minmax(220px, 1fr) auto 1.3fr; gap: 8px; }
.toolbar :deep(.el-date-editor) { width: 100%; min-width: 0; box-sizing: border-box; }
.lookup, .heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.workspace {
  display: grid;
  grid-template-columns: minmax(254px, 34%) minmax(0, 1fr);
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
}
.results, .preview { height: clamp(210px, 34vh, 340px); box-sizing: border-box; overflow: auto; overflow-wrap: anywhere; }
.results { background: var(--el-fill-color-lighter); border-right: 1px solid var(--el-border-color); }
.approval-row {
  display: grid;
  gap: 4px;
  width: 100%;
  padding: 12px 14px;
  border: none;
  border-bottom: 1px solid var(--el-border-color-lighter);
  color: inherit;
  background: transparent;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.approval-row:hover, .approval-row[aria-pressed="true"] { background: var(--el-color-primary-light-9); }
.approval-row[aria-pressed="true"] { box-shadow: inset 3px 0 var(--el-color-primary); }
.approval-row:disabled { cursor: wait; }
.more { width: 100%; padding: 12px; }
.metadata { color: var(--el-text-color-secondary); font-size: 12px; }
.hint { color: var(--el-text-color-secondary); text-align: center; padding: 20px; line-height: 1.7; }
.preview { padding: 12px 16px; line-height: 1.7; }
.preview dl { display: grid; grid-template-columns: minmax(86px, 26%) 1fr; gap: 10px; padding-top: 12px; border-top: 1px solid var(--el-border-color-lighter); }
.preview dt { color: var(--el-text-color-secondary); }
.preview dd { min-width: 0; margin: 0; white-space: pre-wrap; }
@media (max-width: 820px) {
  .toolbar { grid-template-columns: minmax(0, 1fr) auto; }
  .toolbar :deep(.el-date-editor), .lookup { grid-column: 1 / -1; }
  .toolbar > .el-button { grid-column: 2; grid-row: 1; }
}
@media (max-width: 600px) {
  .workspace { grid-template-columns: minmax(0, 1fr); }
  .results { height: 140px; border-right: none; border-bottom: 1px solid var(--el-border-color); }
}
</style>
