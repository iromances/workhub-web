<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Delete, Paperclip } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { fetchIntakeRequestOwnerOptions, resubmitIntakeRequest } from '@/api/intake-request'
import { fetchProjectGroups } from '@/api/project'
import type { IntakeAttachment, ProjectGroup } from '@/types/work-item'
import type { IntakeRequestDetail, IntakeRequestFormValues, IntakeUserRef } from '@/types/intake-request'
import {
  INTAKE_REQUEST_LIMITS,
  INTAKE_REQUEST_TYPE_OPTIONS,
  createIntakeRequestFormValues,
  formatIntakeRequestFileSize,
  intakeRequestExpectedDateLabel,
  intakeRequestFileIdentity,
  intakeRequestSummaryLabel,
  isOperationsIntakeRequest,
  normalizeIntakeRequestForm,
  validateIntakeRequestForm,
} from './intakeRequestForm'
import {
  formatRequestTime,
  intakeRequestBusinessLineOptions,
  intakeRequestErrorText,
  intakeRequestFormFromDetail,
  intakeRequestOwnerOptions,
  mergeIntakeRequestResubmitFiles,
} from './intakeRequests'

/**
 * 修改并重新提交（REQ-d4ba7da5）：已驳回、已撤回的需求单改完再提，进入新一轮审批。
 * 表单字段与「新建需求单」相同，初值取自详情；已有的附件默认全部保留，可以取消，也可以再选新的。
 * 后端的拒绝原因原样提示，弹窗不关。
 */
const props = defineProps<{
  modelValue: boolean
  detail: IntakeRequestDetail | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  /** 重新提交成功，带着接口返回的最新详情。 */
  updated: [detail: IntakeRequestDetail]
  /** 要看某个已有附件：下载沿用详情弹窗里的同一个函数。 */
  download: [attachment: IntakeAttachment]
}>()

const form = ref<IntakeRequestFormValues>(createIntakeRequestFormValues())
/** 要保留的旧附件 id；打开时默认全选，没勾的提交后由后端删除。 */
const keptIds = ref<number[]>([])
const files = ref<File[]>([])
const owners = ref<IntakeUserRef[]>([])
const businessLines = ref<ProjectGroup[]>([])
const optionsLoading = ref(false)
const optionsError = ref('')
const submitting = ref(false)

const title = computed(() => (props.detail ? `修改并重新提交 · ${props.detail.requestNo}` : '修改并重新提交'))
const operations = computed(() => isOperationsIntakeRequest(form.value.requirementType))
const summaryLabel = computed(() => intakeRequestSummaryLabel(form.value.requirementType))
const expectedDateLabel = computed(() => intakeRequestExpectedDateLabel(form.value.requirementType))
const locked = computed(() => submitting.value)
const attachments = computed(() => props.detail?.attachments || [])
/** 数量上限按「保留的旧附件 + 新选的」合计。 */
const totalCount = computed(() => keptIds.value.length + files.value.length)
const overCount = computed(() => totalCount.value > INTAKE_REQUEST_LIMITS.fileCount)

// 这张单上已有、但不在候选里的值标「当前值」：候选没加载到或账号、业务线后来被停用时，原来的值仍能显示出来
const devOwnerOptions = computed(() => intakeRequestOwnerOptions(owners.value, props.detail
  ? [{ userName: props.detail.devOwnerUserName, displayName: props.detail.devOwnerName || '' }]
  : []))
const qualityOwnerOptions = computed(() => intakeRequestOwnerOptions(owners.value, props.detail?.qualityOwnerUserName
  ? [{ userName: props.detail.qualityOwnerUserName, displayName: props.detail.qualityOwnerName || '' }]
  : []))
const businessLineOptions = computed(() => intakeRequestBusinessLineOptions(
  businessLines.value,
  props.detail?.businessLineCode,
  props.detail?.businessLineName,
))

// 每次打开都从详情重新取值，不带上一次填到一半的内容
watch(
  () => [props.modelValue, props.detail?.id, props.detail?.roundCount] as const,
  ([open]) => {
    if (!open || !props.detail) return
    form.value = intakeRequestFormFromDetail(props.detail)
    keptIds.value = props.detail.attachments.map(item => item.id)
    files.value = []
    void loadOptions()
  },
  { immediate: true },
)

/** 负责人候选与业务线一起加载；加载失败只在这一块里提示，已有的值仍可提交，由后端判断能不能用。 */
async function loadOptions() {
  optionsLoading.value = true
  optionsError.value = ''
  const [ownerResult, lineResult] = await Promise.allSettled([fetchIntakeRequestOwnerOptions(), fetchProjectGroups()])
  optionsLoading.value = false
  const errors: string[] = []
  if (ownerResult.status === 'fulfilled') {
    owners.value = ownerResult.value
  } else {
    owners.value = []
    errors.push(intakeRequestErrorText(ownerResult.reason, '负责人候选加载失败'))
    console.error(ownerResult.reason)
  }
  if (lineResult.status === 'fulfilled') {
    businessLines.value = lineResult.value
  } else {
    businessLines.value = []
    errors.push(intakeRequestErrorText(lineResult.reason, '业务线加载失败'))
    console.error(lineResult.reason)
  }
  optionsError.value = errors.join('；')
}

function addFiles(incoming: File[]) {
  if (locked.value || !incoming.length) return
  const result = mergeIntakeRequestResubmitFiles(files.value, incoming, keptIds.value.length)
  if (result.error) {
    ElMessage.warning(result.error)
    return
  }
  files.value = result.files
}

function handleFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  addFiles(Array.from(target.files ?? []))
  target.value = ''
}

function handleDroppedFiles(event: DragEvent) {
  addFiles(Array.from(event.dataTransfer?.files ?? []))
}

function removeFile(file: File) {
  if (locked.value) return
  files.value = files.value.filter(item => item !== file)
}

function toggleKept(id: number, kept: string | number | boolean) {
  if (locked.value) return
  keptIds.value = kept ? [...keptIds.value, id] : keptIds.value.filter(item => item !== id)
}

async function submit() {
  const detail = props.detail
  if (!detail || submitting.value) return
  // 取消勾选旧附件后又能再选新的，所以提交前再按合计数量核一次
  const validationMessage = validateIntakeRequestForm(form.value, files.value) || (overCount.value ? '附件最多 6 个' : '')
  if (validationMessage) {
    ElMessage.warning(validationMessage)
    return
  }
  submitting.value = true
  try {
    const updated = await resubmitIntakeRequest(detail.id, normalizeIntakeRequestForm(form.value), files.value, [...keptIds.value])
    if (!updated) {
      ElMessage.error('重新提交没有完成，请刷新后重试')
      return
    }
    ElMessage.success(`已重新提交「${updated.requestNo}」，进入第 ${updated.roundCount} 轮审批`)
    emit('updated', updated)
    emit('update:modelValue', false)
  } catch (err) {
    ElMessage.error(intakeRequestErrorText(err, '重新提交没有完成，请稍后重试'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    width="960px"
    destroy-on-close
    :close-on-click-modal="false"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-alert
      type="info"
      :closable="false"
      show-icon
      class="resubmit-tip"
      title="提交后进入新一轮审批；之前各轮的审批记录保留在详情里。"
    />
    <el-form v-loading="optionsLoading" label-position="top" :disabled="locked" @submit.prevent="submit">
      <el-row :gutter="16">
        <el-col :xs="24" :md="12">
          <el-form-item label="需求类型" required>
            <el-select v-model="form.requirementType" aria-label="需求类型" style="width: 100%">
              <el-option v-for="option in INTAKE_REQUEST_TYPE_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="需求名称" required>
            <el-input
              v-model="form.title"
              :maxlength="INTAKE_REQUEST_LIMITS.titleLength"
              placeholder="一句话说明这份需求"
              show-word-limit
            />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="业务归属子公司" required>
            <el-input v-model="form.subsidiary" :maxlength="INTAKE_REQUEST_LIMITS.subsidiaryLength" placeholder="需求归属的子公司" />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="业务线" required>
            <el-select v-model="form.businessLineCode" aria-label="业务线" filterable placeholder="请选择业务线" style="width: 100%">
              <el-option v-for="option in businessLineOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="开发负责人" required>
            <el-select v-model="form.devOwnerUserName" aria-label="开发负责人" filterable placeholder="请选择开发负责人" style="width: 100%">
              <el-option v-for="option in devOwnerOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="质量负责人">
            <el-select
              v-model="form.qualityOwnerUserName"
              aria-label="质量负责人"
              filterable
              clearable
              placeholder="可选，审批通过后作为需求的测试负责人"
              style="width: 100%"
            >
              <el-option v-for="option in qualityOwnerOptions" :key="option.value" :label="option.label" :value="option.value" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item :label="expectedDateLabel">
            <el-date-picker
              v-model="form.expectedDate"
              type="date"
              value-format="YYYY-MM-DD"
              :placeholder="`可选，${expectedDateLabel}`"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :xs="24" :md="12">
          <el-form-item label="预估工时">
            <el-input v-model="form.estimatedEffort" :maxlength="INTAKE_REQUEST_LIMITS.estimatedEffortLength" placeholder="如 3 人天" />
          </el-form-item>
        </el-col>
        <el-col v-if="operations" :xs="24" :md="12">
          <el-form-item label="是否属 ETC 业务">
            <el-select v-model="form.etcBusiness" aria-label="是否属 ETC 业务" clearable placeholder="可选" style="width: 100%">
              <el-option label="是" :value="true" />
              <el-option label="否" :value="false" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item :label="summaryLabel" required>
        <el-input
          v-model="form.summary"
          type="textarea"
          :rows="6"
          :maxlength="INTAKE_REQUEST_LIMITS.summaryLength"
          show-word-limit
          :placeholder="operations ? '说明要提取的数据或要做的运维操作' : '说明需求的背景、目标与范围'"
        />
      </el-form-item>
      <el-form-item label="备注">
        <el-input
          v-model="form.remark"
          type="textarea"
          :rows="3"
          :maxlength="INTAKE_REQUEST_LIMITS.remarkLength"
          show-word-limit
          placeholder="可选"
        />
      </el-form-item>

      <el-form-item label="已有附件">
        <div class="attachment-field">
          <span class="attachment-hint">勾选的要保留，没勾的重新提交后删除。</span>
          <ul v-if="attachments.length" class="attachment-list" aria-label="已有附件">
            <li v-for="item in attachments" :key="item.id" class="attachment-item">
              <el-checkbox
                :model-value="keptIds.includes(item.id)"
                :disabled="locked"
                :aria-label="`保留 ${item.fileName}`"
                @update:model-value="toggleKept(item.id, $event)"
              >
                <span class="attachment-name" :title="item.fileName">{{ item.fileName }}</span>
              </el-checkbox>
              <span class="attachment-date">{{ formatRequestTime(item.createdAt) }}</span>
              <el-button link type="primary" size="small" :disabled="locked" @click="emit('download', item)">下载</el-button>
            </li>
          </ul>
          <span v-else class="attachment-hint">这张需求单没有附件。</span>
        </div>
      </el-form-item>

      <el-form-item label="新附件">
        <div class="attachment-field">
          <label class="attachment-dropzone" :class="{ 'attachment-dropzone--locked': locked }" @dragover.prevent @drop.prevent="handleDroppedFiles">
            <input
              class="attachment-input"
              type="file"
              multiple
              :disabled="locked"
              aria-label="选择新附件"
              @change="handleFileChange"
            >
            <el-icon class="attachment-icon"><Paperclip /></el-icon>
            <span class="attachment-title">点击选择或拖入新附件</span>
            <span class="attachment-desc">
              保留的旧附件与新附件合计最多 {{ INTAKE_REQUEST_LIMITS.fileCount }} 个，新附件单个不超过 20 MB、合计不超过 50 MB
            </span>
          </label>
          <ul v-if="files.length" class="attachment-list" aria-label="新选附件">
            <li v-for="file in files" :key="intakeRequestFileIdentity(file)" class="attachment-item">
              <span class="attachment-name" :title="file.name">{{ file.name }}</span>
              <span class="attachment-date">{{ formatIntakeRequestFileSize(file.size) }}</span>
              <el-button link :icon="Delete" :disabled="locked" :aria-label="`移除 ${file.name}`" @click="removeFile(file)" />
            </li>
          </ul>
          <span class="attachment-hint" :class="{ 'is-over': overCount }">已选 {{ totalCount }} / {{ INTAKE_REQUEST_LIMITS.fileCount }} 个</span>
        </div>
      </el-form-item>

      <el-alert v-if="optionsError" type="warning" :title="optionsError" :closable="false" show-icon />
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" :loading="submitting" :disabled="!detail" @click="submit">重新提交</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.resubmit-tip { margin-bottom: 14px; }
.attachment-field { display: grid; gap: 8px; width: 100%; min-width: 0; }
.attachment-hint { font-size: 12px; color: #64748b; line-height: 1.6; }
.attachment-hint.is-over { color: #b45309; }
.attachment-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  width: 100%;
  min-height: 96px;
  padding: 14px;
  border: 1px dashed #cbd5e1;
  border-radius: 10px;
  background: #f8fafc;
  color: #0f172a;
  text-align: center;
  cursor: pointer;
}
.attachment-dropzone--locked { cursor: not-allowed; opacity: 0.6; }
.attachment-dropzone:focus-within { border-color: #0f766e; }
.attachment-input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
.attachment-icon { font-size: 20px; color: #64748b; }
.attachment-title { font-size: 14px; font-weight: 600; }
.attachment-desc { font-size: 12px; color: #64748b; line-height: 1.6; }
.attachment-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.attachment-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 2px 8px;
  border-radius: 6px;
  background: #f1f5f9;
  font-size: 13px;
}
.attachment-item .el-button { margin: 0; }
.attachment-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-date { color: #64748b; font-size: 12px; }
</style>
