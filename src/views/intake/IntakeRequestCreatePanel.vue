<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Delete, Paperclip } from '@element-plus/icons-vue'
import { ElButton, ElMessage } from 'element-plus'
import { createIntakeRequest, fetchIntakeRequestOwnerOptions } from '@/api/intake-request'
import { fetchProjectGroups } from '@/api/project'
import { businessLineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type { IntakeRequestDetail, IntakeUserRef } from '@/types/intake-request'
import type { ProjectGroup } from '@/types/work-item'
import {
  INTAKE_REQUEST_LIMITS,
  INTAKE_REQUEST_TYPE_OPTIONS,
  createIntakeRequestFormValues,
  formatIntakeRequestFileSize,
  intakeRequestExpectedDateLabel,
  intakeRequestFileIdentity,
  intakeRequestSummaryLabel,
  isOperationsIntakeRequest,
  mergeIntakeRequestFiles,
  normalizeIntakeRequestForm,
  validateIntakeRequestForm,
} from './intakeRequestForm'

/** 录入弹窗「新建需求单」页签：结构化需求单，提交后走立项审批，通过后自动进入需求清单。提交按钮在弹窗页脚，经 submit() 调用。 */
const props = defineProps<{
  /** 弹窗整体锁定（例如另一页签正在收录）时禁用表单。 */
  disabled?: boolean
}>()
const emit = defineEmits<{
  /** 提交成功：页面负责关闭弹窗并刷新列表。提示与跳转在这里做。 */
  (event: 'created', detail: IntakeRequestDetail): void
}>()

const MY_REQUESTS_PATH = '/demands/my-requests'

const router = useRouter()
const authStore = useAuthStore()
const form = reactive(createIntakeRequestFormValues())
const files = ref<File[]>([])
const owners = ref<IntakeUserRef[]>([])
const businessLines = ref<ProjectGroup[]>([])
const optionsLoading = ref(false)
const optionsError = ref('')
const submitting = ref(false)
// 提交途中组件被卸载（切走页面）时，不再提示和通知页面。
let alive = true

const operations = computed(() => isOperationsIntakeRequest(form.requirementType))
const summaryLabel = computed(() => intakeRequestSummaryLabel(form.requirementType))
const expectedDateLabel = computed(() => intakeRequestExpectedDateLabel(form.requirementType))
const canViewMyRequests = computed(() => authStore.hasPermission('intake:request:view'))
const locked = computed(() => props.disabled === true || submitting.value)
const businessLineOptions = computed(() => {
  // 多个项目组可能挂在同一条业务线下，按编码去重。
  const byCode = new Map<string, ProjectGroup>()
  for (const line of businessLines.value) {
    if (line.enabled !== false && line.businessLineCode && !byCode.has(line.businessLineCode)) {
      byCode.set(line.businessLineCode, line)
    }
  }
  return Array.from(byCode.values())
})

function formatOwnerOption(user: IntakeUserRef) {
  return user.displayName && user.displayName !== user.userName ? `${user.displayName}（${user.userName}）` : user.userName
}

function resolveErrorMessage(error: unknown, fallback: string) {
  const failure = error as { response?: { data?: { message?: string } }; message?: string }
  return failure?.response?.data?.message || failure?.message || fallback
}

/** 开发负责人、质量负责人的候选与业务线一起加载；加载失败只提示，不影响已填的内容。 */
async function loadOptions() {
  optionsLoading.value = true
  optionsError.value = ''
  const [ownerResult, lineResult] = await Promise.allSettled([fetchIntakeRequestOwnerOptions(), fetchProjectGroups()])
  if (!alive) return
  optionsLoading.value = false
  const errors: string[] = []
  if (ownerResult.status === 'fulfilled') {
    owners.value = ownerResult.value
  } else {
    owners.value = []
    errors.push(resolveErrorMessage(ownerResult.reason, '加载负责人候选项失败'))
    console.error(ownerResult.reason)
  }
  if (lineResult.status === 'fulfilled') {
    businessLines.value = lineResult.value
  } else {
    businessLines.value = []
    errors.push(resolveErrorMessage(lineResult.reason, '加载业务线失败'))
    console.error(lineResult.reason)
  }
  optionsError.value = errors.join('；')
}

function addFiles(incoming: File[]) {
  if (locked.value || !incoming.length) return
  const result = mergeIntakeRequestFiles(files.value, incoming)
  files.value = result.files
  if (result.error) {
    ElMessage.warning(result.error)
  }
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
  const key = intakeRequestFileIdentity(file)
  files.value = files.value.filter(item => intakeRequestFileIdentity(item) !== key)
}

function notifyCreated(detail: IntakeRequestDetail) {
  const message = ElMessage({
    type: 'success',
    // 带跳转按钮，给够点击的时间；不点也会自动消失。
    duration: canViewMyRequests.value ? 10000 : 5000,
    showClose: true,
    message: h('span', { class: 'intake-request-created' }, [
      h('span', null, `需求单 ${detail.requestNo} 已提交，审批通过后自动进入需求清单`),
      canViewMyRequests.value
        ? h(ElButton, {
          link: true,
          type: 'primary',
          class: 'intake-request-created__link',
          onClick: () => {
            message.close()
            void router.push(MY_REQUESTS_PATH)
          },
        }, () => '去我的需求单')
        : null,
    ]),
  })
  return message
}

/** 前端先校验必填、长度与附件，再提交；后端的拒绝原因（例如该类型没有配置审批流程）原样提示，弹窗不关。 */
async function submit() {
  if (submitting.value || props.disabled) return
  const validationMessage = validateIntakeRequestForm(form, files.value)
  if (validationMessage) {
    ElMessage.warning(validationMessage)
    return
  }
  submitting.value = true
  try {
    const detail = await createIntakeRequest(normalizeIntakeRequestForm(form), files.value)
    if (!alive) return
    notifyCreated(detail)
    emit('created', detail)
  } catch (error) {
    if (alive) ElMessage.error(resolveErrorMessage(error, '提交需求单失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

onMounted(loadOptions)
onBeforeUnmount(() => {
  alive = false
})
defineExpose({ submit, submitting })
</script>

<template>
  <el-form
    class="intake-request-create"
    label-position="top"
    :disabled="locked"
    v-loading="optionsLoading"
    @submit.prevent="submit"
  >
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
            <el-option
              v-for="line in businessLineOptions"
              :key="line.businessLineCode"
              :label="businessLineLabel(line.businessLineCode, line.businessLineName)"
              :value="line.businessLineCode"
            />
          </el-select>
        </el-form-item>
      </el-col>
      <el-col :xs="24" :md="12">
        <el-form-item label="开发负责人" required>
          <el-select v-model="form.devOwnerUserName" aria-label="开发负责人" filterable placeholder="请选择开发负责人" style="width: 100%">
            <el-option v-for="owner in owners" :key="owner.userName" :label="formatOwnerOption(owner)" :value="owner.userName" />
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
            <el-option v-for="owner in owners" :key="owner.userName" :label="formatOwnerOption(owner)" :value="owner.userName" />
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
        :rows="8"
        :maxlength="INTAKE_REQUEST_LIMITS.summaryLength"
        show-word-limit
        :placeholder="operations ? '说明要提取的数据或要做的运维操作' : '说明需求的背景、目标与范围'"
      />
    </el-form-item>
    <el-form-item label="备注">
      <el-input v-model="form.remark" type="textarea" :rows="3" :maxlength="INTAKE_REQUEST_LIMITS.remarkLength" show-word-limit placeholder="可选" />
    </el-form-item>
    <el-form-item label="附件">
      <div class="attachment-field">
        <label class="attachment-dropzone" :class="{ 'attachment-dropzone--locked': locked }" @dragover.prevent @drop.prevent="handleDroppedFiles">
          <input
            class="attachment-input"
            type="file"
            multiple
            :disabled="locked"
            aria-label="选择附件"
            @change="handleFileChange"
          >
          <el-icon class="attachment-icon"><Paperclip /></el-icon>
          <span class="attachment-title">点击选择或拖入附件</span>
          <span class="attachment-desc">可选；最多 {{ INTAKE_REQUEST_LIMITS.fileCount }} 个，单个不超过 20 MB，合计不超过 50 MB</span>
        </label>
        <ul v-if="files.length" class="attachment-list" aria-label="已选附件">
          <li v-for="file in files" :key="intakeRequestFileIdentity(file)" class="attachment-item">
            <span class="attachment-name" :title="file.name">{{ file.name }}</span>
            <span class="attachment-size">{{ formatIntakeRequestFileSize(file.size) }}</span>
            <el-button link :icon="Delete" :disabled="locked" :aria-label="`移除 ${file.name}`" @click="removeFile(file)" />
          </li>
        </ul>
      </div>
    </el-form-item>
    <el-alert v-if="optionsError" type="warning" :title="optionsError" :closable="false" show-icon />
  </el-form>
</template>

<style scoped>
.intake-request-create { max-width: 1080px; }
.attachment-field { display: grid; gap: 8px; width: 100%; min-width: 0; }
.attachment-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  width: 100%;
  min-height: 112px;
  padding: 16px;
  border: 1px dashed var(--el-border-color-darker);
  border-radius: 10px;
  background: var(--el-fill-color-extra-light);
  color: var(--el-text-color-primary);
  text-align: center;
  cursor: pointer;
}
.attachment-dropzone--locked { cursor: not-allowed; opacity: 0.6; }
.attachment-dropzone:focus-within { border-color: var(--el-color-primary); }
.attachment-input {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
.attachment-icon { font-size: 20px; color: var(--el-text-color-secondary); }
.attachment-title { font-size: 14px; font-weight: 600; }
.attachment-desc { font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.6; }
.attachment-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.attachment-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-size: 13px;
}
.attachment-item .el-button { margin: 0; }
.attachment-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.attachment-size { color: var(--el-text-color-secondary); font-size: 12px; }
</style>
