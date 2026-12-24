<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { decideIntakeRequest } from '@/api/intake-request'
import { businessLineLabel } from '@/constants/businessLine'
import type { IntakeRequestDetail } from '@/types/intake-request'
import {
  formatRequestTime,
  buildIntakeRequestDecisionRequest,
  intakeRequestCurrentApproverText,
  intakeRequestDecisionSuccessText,
  intakeRequestErrorText,
  intakeRequestPersonText,
  intakeRequestStatusMeta,
  validateIntakeRequestDecision,
  type IntakeRequestDecisionDraft,
} from './intakeRequests'

/**
 * 审批需求单（REQ-d4ba7da5）：同意，或驳回并填写意见。从「待我审批」的行、详情的动作栏都能打开。
 * 后端的拒绝原因（例如「该节点已由张三处理」）原样提示，弹窗不关，改完可以再提交。
 */
const props = defineProps<{
  modelValue: boolean
  detail: IntakeRequestDetail | null
  /** 从列表的「同意」「驳回」进来时预先选好；没传时不预选，让人自己选。 */
  initialAction?: 'APPROVE' | 'REJECT' | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  /** 审批成功，带着接口返回的最新详情。 */
  updated: [detail: IntakeRequestDetail]
}>()

const submitting = ref(false)
const draft = ref<IntakeRequestDecisionDraft>({ action: null, opinion: '' })

const title = computed(() => (props.detail ? `审批需求单 ${props.detail.requestNo}` : '审批需求单'))
const statusMeta = computed(() => intakeRequestStatusMeta(props.detail?.status))
/** 现在轮到谁：审批中才有，和详情里是同一句话。 */
const currentText = computed(() => intakeRequestCurrentApproverText(props.detail))
const isReject = computed(() => draft.value.action === 'REJECT')
const submitLabel = computed(() => {
  if (draft.value.action === 'REJECT') return '确认驳回'
  return draft.value.action === 'APPROVE' ? '确认同意' : '提交'
})

// 每次打开都按入口重置结论，意见不带上一次填的
watch(
  () => [props.modelValue, props.detail?.id, props.detail?.roundCount, props.detail?.currentNodeSeq, props.initialAction] as const,
  ([open]) => {
    if (!open) return
    draft.value = { action: props.initialAction || null, opinion: '' }
  },
  { immediate: true },
)

async function submit() {
  const detail = props.detail
  if (!detail || submitting.value) return
  const action = draft.value.action
  const error = validateIntakeRequestDecision(draft.value)
  if (!action || error) {
    ElMessage.warning(error || '请选择同意或驳回')
    return
  }
  submitting.value = true
  try {
    const updated = await decideIntakeRequest(detail.id, buildIntakeRequestDecisionRequest({ action, opinion: draft.value.opinion }))
    if (!updated) {
      ElMessage.error('审批没有完成，请刷新后重试')
      return
    }
    ElMessage.success(intakeRequestDecisionSuccessText(action))
    emit('updated', updated)
    emit('update:modelValue', false)
  } catch (err) {
    ElMessage.error(intakeRequestErrorText(err, '审批没有完成，请稍后重试'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    width="620px"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="detail" class="decision-body">
      <!-- 需求单概要：从列表直接进来时不用先开详情也能看清在审什么 -->
      <div class="request-brief">
        <div class="brief-head">
          <el-tag :type="statusMeta.tagType" size="small" effect="plain">{{ statusMeta.label }}</el-tag>
          <span>{{ detail.requirementType }}</span>
          <span>{{ businessLineLabel(detail.businessLineCode, detail.businessLineName) }}</span>
          <span>第 {{ detail.roundCount }} 轮</span>
        </div>
        <div class="brief-title">{{ detail.title }}</div>
        <div class="brief-meta">
          <span>提出人：{{ intakeRequestPersonText(detail.applicantName, detail.applicantUserName) }}</span>
          <span>提交时间：{{ formatRequestTime(detail.submittedAt) }}</span>
        </div>
        <p class="brief-summary">{{ detail.summary }}</p>
      </div>

      <el-alert v-if="currentText" type="info" :closable="false" show-icon :title="currentText" class="decision-alert" />

      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item label="审批结论" required>
          <el-radio-group v-model="draft.action">
            <el-radio value="APPROVE">同意</el-radio>
            <el-radio value="REJECT">驳回</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item :label="isReject ? '驳回意见' : '审批意见'" :required="isReject">
          <el-input
            v-model="draft.opinion"
            type="textarea"
            :rows="4"
            maxlength="1000"
            show-word-limit
            :placeholder="isReject ? '请说明驳回的原因，以及需要补充或修改的内容' : '可选：补充说明'"
          />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button :type="isReject ? 'danger' : 'primary'" :loading="submitting" :disabled="!detail" @click="submit">
        {{ submitLabel }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.decision-body { display: grid; gap: 14px; }
.request-brief { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; background: #f8fafc; }
.brief-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12px; color: #64748b; }
.brief-title { margin-top: 6px; font-size: 15px; font-weight: 600; color: #0f172a; }
.brief-meta { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 4px; font-size: 12px; color: #64748b; }
.brief-summary {
  margin: 8px 0 0; padding: 8px 10px; max-height: 180px; overflow: auto;
  white-space: pre-wrap; word-break: break-word; font-size: 13px; line-height: 1.55; color: #1e293b;
  background: #fff; border-radius: 6px;
}
.decision-alert { margin: 0; }
</style>
