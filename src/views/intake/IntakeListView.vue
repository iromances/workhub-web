<script setup lang="ts">
import { saveAttachment } from './saveAttachment'
import TestingBetaLabel from './TestingBetaLabel.vue'
import IntakeTestDeploymentPanel from './IntakeTestDeploymentPanel.vue'
import IntakeTestPanel from './IntakeTestPanel.vue'
import { requestTestWaiver } from './intakeTestGate'
import type { TestTaskReceipt } from '@/types/test-deployment'
import type { ReleaseSelection } from './testDeploymentTarget'
import IntakeReleaseSelection from './IntakeReleaseSelection.vue'
import IntakeTestTaskReceipt from './IntakeTestTaskReceipt.vue'

import { ArrowLeft, ArrowRight, CircleCheckFilled, CircleCloseFilled, Clock, Close, DocumentCopy, EditPen, Loading, Picture, Plus, Refresh, Search } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { fetchAgents } from '@/api/agent'
import {
  appendIntakeAttachments,
  advanceIntakeStage,
  rollbackIntakeStage,
  updateIntakeAiAgent,
  confirmSubmitTest,
  createIntakeTodo,
  importWecomApproval,
  deleteIntakeAttachment,
  deleteIntake,
  deleteIntakeTodo,
  downloadAttachment,
  confirmDevelopmentAnalysis,
  fetchIntakeAiDevelopment,
  fetchIntakeDetail,
  fetchIntakeRecords,
  fetchDevelopmentAnalysis,
  fetchDevelopmentAnalysisHistory,
  startDevelopmentAnalysis,
  syncDevelopmentZentao,
  fetchClarificationAnalysis,
  fetchClarificationAnalysisHistory,
  fetchSubmitTestReview,
  generateIntakeSqlDraft,
  openIntakeDevelopmentPlanFolder,
  openIntakeRequirementFolder,
  fetchDesktopCapabilities,
  pauseIntakeDemand,
  replyClarificationItem,
  replaceIntakeAttachment,
  resumeIntakeDemand,
  retryIntakeAiDevelopment,
  retryIntakeEnrichment,
  startClarificationAnalysis,
  startSubmitTestReview,
  syncIntakeTodoScreenshots,
  updateDevelopmentAnalysisDraft,
  updateIntakeApprovalCode,
  updateIntakeBusinessLine,
  updateIntakeDevelopmentBranch,
  updateIntakePriority,
  updateIntakeRequirementType,
  updateIntakeTodo,
  updateIntakeTodoStatus,
  updateIntakeZentaoLink,
} from '@/api/intake'
import { fetchProjectGroups, fetchSelectableProjectInvolvedSystems } from '@/api/project'
import { businessLineLabel } from '@/constants/businessLine'
import { fetchDeveloperOptions } from '@/api/system-config'
import { useAuthStore } from '@/stores/auth'
import { useUiStyleStore } from '@/stores/uiStyle'
import type { WecomApprovalPreview } from '@/types/wecom-approval'
import type { DevelopmentAnalysisResponse, DevelopmentWorkItemDraft, IntakeAiDevelopment, IntakeAnalysisPhase, IntakeAttachment, IntakeClarificationAnalysisResponse, IntakeClarificationItem, IntakeDetail, IntakeStageActions, IntakeSubmitTestReview, IntakeSummary, IntakeTodo, ProjectGroup, ProjectInvolvedSystem, UserOption } from '@/types/work-item'
import { analysisChoicesForStage, analysisLabel, displayTotalEffort, initialAnalysisChoices, intakeTitle } from './intakePresentation'
import { buildAcceptanceDateDisplay, buildReleaseDateDisplay, buildTestingDateDisplay } from './intakeDateColumns'
import {
  resolveDevelopmentProjectGroupCandidate,
  shouldReloadDevelopmentDraftAfterSaveError,
} from './intakeProjectGroupErrors'
import {
  STAGE_ACTION_CLOSE,
  STAGE_ACTION_COMPLETE_EVALUATION,
  STAGE_ACTION_PAUSE,
  STAGE_ACTION_RESUME,
  STAGE_ACTION_ROLLBACK,
  formatStageHandlerHint,
  isStageActionAllowed,
} from './intakeStageActions'
import {
  countActiveIntakeTodos,
  formatActiveTodoLabel,
  formatTodoTabLabel,
  hasTodoFieldChanges,
  isActiveIntakeTodoStatus,
  pickPastedTodoScreenshots,
  pickTodoScreenshotFiles,
  resolveTodoScreenshotChange,
  splitTodoScreenshots,
  validateIntakeTodoEditableForm,
  validateIntakeTodoStatusForm,
} from './intakeTodoForms'
import {
  attachmentPreviewKind,
  buildSandboxedHtmlDoc,
  buildTextPreview,
  decodeTextBlob,
  isOfficePreviewKind,
  parseCsv,
  type AttachmentPreviewKind,
} from './attachmentPreview'
import { loadOfficePreviewComponent, renderMarkdown } from './attachmentPreviewRender'

import IntakeProcessInfoDialog from './IntakeProcessInfoDialog.vue'
import IntakeRequestCreatePanel from './IntakeRequestCreatePanel.vue'
import WecomApprovalPicker from './WecomApprovalPicker.vue'
import { intakeAttachmentRows, resolveWecomDefaultOwner } from './wecomApproval'

const processInfoDialog = ref<InstanceType<typeof IntakeProcessInfoDialog> | null>(null)

async function onProcessInfoSaved(id: number) {
  await loadIntakeRecords()
  if (selectedDetail.value?.id === id) {
    try {
      await refreshSelectedDetail(id)
    } catch (error) {
      ElMessage.error('保存成功，但详情刷新失败，请重新打开详情')
      console.error(error)
    }
  }
}

const authStore = useAuthStore()
const uiStyle = useUiStyleStore()

const loading = ref(false)
const detailLoading = ref(false)
const submitting = ref(false)
const intakeRecords = ref<IntakeSummary[]>([])
const projectGroups = ref<ProjectGroup[]>([])
const developmentSystemOptions = ref<ProjectInvolvedSystem[]>([])
const developmentDeveloperOptions = ref<UserOption[]>([])
const total = ref(0)
const detailVisible = ref(false)
const detailActiveTab = ref('basic')
const createDialogVisible = ref(false)
/** 录入弹窗的页签：企微审批、新建需求单。没有录入权限的人只有企微审批。 */
type CreateSource = 'request' | 'wecom'
const createSource = ref<CreateSource>('wecom')
const requestPanel = ref<InstanceType<typeof IntakeRequestCreatePanel> | null>(null)
const wecomPicker = ref<InstanceType<typeof WecomApprovalPicker> | null>(null)
const fromRequest = computed(() => createSource.value === 'request')
const fromWecom = computed(() => createSource.value === 'wecom')
const individualWecom = computed(() => fromWecom.value && !!wecomPicker.value?.individual)
const wecomOwners = computed(() => developmentDeveloperSelectOptions()
  .map(item => ({ value: item.userName, label: formatDeveloperOption(item) })))
const wecomGroups = computed(() => projectGroups.value
  .filter(item => item.enabled !== false && item.businessLineCode)
  .map(item => ({ value: item.businessLineCode, label: formatProjectGroupOption(item) })))
const submitCreateLabel = computed(() => {
  const picker = wecomPicker.value
  return picker?.progress || (picker?.count ? `收录（${picker.count}）` : '收录')
})
const requestSubmitting = computed(() => fromRequest.value && requestPanel.value?.submitting === true)
const selectedDetail = ref<IntakeDetail | null>(null)
const materialRows = computed(() => intakeAttachmentRows(selectedDetail.value))
const attachmentUpdating = ref(false)
const deletingAttachmentId = ref<number | null>(null)
const replacingAttachmentId = ref<number | null>(null)
const enrichmentRetryingId = ref<number | null>(null)
const requirementFolderOpeningId = ref<number | null>(null)
const developmentPlanFolderOpeningId = ref<number | null>(null)
const previewVisible = ref(false)
const previewImageUrl = ref('')
const previewImageName = ref('')
const previewContentType = ref('')
// 预览切换列表：待办截图传入同一待办的全部截图，需求附件仍按单张预览
const previewItems = ref<IntakeAttachment[]>([])
const previewIndex = ref(0)
/** 正在准备预览的附件：下载和按需加载渲染库期间按钮显示加载中 */
const previewingAttachmentId = ref<number | null>(null)
// 附件预览按类型分流（REQ-ce377ad4）：图片、PDF、音视频用对象 URL；Office 传字节给按需加载的组件；
// Markdown、HTML、文本类、CSV 先解码成字符串
const previewKind = shallowRef<AttachmentPreviewKind>('')
const previewBuffer = shallowRef<ArrayBuffer | null>(null)
const previewOfficeComponent = shallowRef<Component | null>(null)
const previewText = ref('')
const previewTextTruncatedChars = ref(0)
const previewCsvRows = shallowRef<string[][]>([])
const previewCsvTruncated = ref(false)
const previewMarkdownHtml = ref('')
const previewHtmlDocument = ref('')
const stageActionVisible = ref(false)
const stageSubmitting = ref(false)
const stageActionRow = ref<IntakeSummary | null>(null)
const closeDemandVisible = ref(false)
const closeDemandSubmitting = ref(false)
const closeDemandTarget = ref<IntakeSummary | null>(null)
const pauseDemandVisible = ref(false)
const pauseDemandSubmitting = ref(false)
const pauseDemandTarget = ref<IntakeSummary | null>(null)
const zentaoSubmitting = ref(false)
const developmentBranchSubmitting = ref(false)
const businessLineDialogVisible = ref(false)
const businessLineSubmitting = ref(false)
const priorityDialogVisible = ref(false)
const prioritySubmitting = ref(false)
const priorityTarget = ref<IntakeSummary | null>(null)
const requirementTypeDialogVisible = ref(false)
const requirementTypeSubmitting = ref(false)
const approvalCodeDialogVisible = ref(false)
const approvalCodeSubmitting = ref(false)
const aiDevelopment = ref<IntakeAiDevelopment | null>(null)
const retryingAiDevelopment = ref(false)
const submitTestReview = ref<IntakeSubmitTestReview | null>(null)
const submitTestReviewStarting = ref(false)
const submitTestEnvironmentCode = ref('')
const submitTestForceConfirm = ref(false)
const submitTestReviewTimer = ref<number | null>(null)
const submitTestOwnerUserName = ref('')
const submitTestAiReviewEnabled = ref(false)
const submitTestZentaoEnabled = ref(true)
const submitTestJenkinsEnabled = ref(false)
const deploymentSelection = ref<ReleaseSelection | null>(null)
const jenkinsSwitchTouched = ref(false)
const testTaskReceipt = ref<TestTaskReceipt | null>(null)
const receiptRefresh = ref(0)
function selectTestDeployment(selection: ReleaseSelection) {
  deploymentSelection.value = selection
  if (!jenkinsSwitchTouched.value) submitTestJenkinsEnabled.value = selection.count > 0
}
const sqlDraftSubmitting = ref(false)
const todoFormVisible = ref(false)
const todoFormSubmitting = ref(false)
const todoFormMode = ref<'create' | 'edit'>('create')
const editingTodo = ref<IntakeTodo | null>(null)
const todoStatusVisible = ref(false)
const todoStatusSubmitting = ref(false)
const statusEditingTodo = ref<IntakeTodo | null>(null)
const deletingTodoId = ref<number | null>(null)
// 待办弹框里的截图：已有截图只保留 keptIds 中的，其余视为暂存移除；新选的截图保存时才上传
const todoScreenshotExisting = ref<IntakeAttachment[]>([])
const todoScreenshotKeptIds = ref<number[]>([])
const todoScreenshotFiles = ref<File[]>([])
const todoScreenshotLocalUrls = reactive(new Map<string, string>())
// 新增待办已创建但截图上传失败时记住待办 ID，重试不重复新增
const todoFormCreatedTodoId = ref<number | null>(null)
// 保存成功后置位：弹框关闭动画期间再点保存不再重复提交
const todoFormSaved = ref(false)
const developmentAnalysis = ref<DevelopmentAnalysisResponse | null>(null)
const developmentHistory = ref<DevelopmentAnalysisResponse[]>([])
const developmentRoundDialogVisible = ref(false)
const developmentRoundDialogId = ref<number | null>(null)
const developmentRoundRetrying = ref(false)
const clarificationRefreshing = ref(false)
const developmentRefreshing = ref(false)
const clarificationAnalysis = ref<IntakeClarificationAnalysisResponse | null>(null)
const clarificationHistory = ref<IntakeClarificationAnalysisResponse[]>([])
const developmentConfirmSubmitting = ref(false)
const developmentZentaoSyncing = ref(false)
const stageRollingBack = ref(false)
const manualDevelopmentDraft = computed(() => developmentAnalysis.value?.draft?.generator === 'manual')
const developmentDraftSaving = ref(false)
const clarificationAnalysisSubmitting = ref(false)
const clarificationReplySubmittingKey = ref('')

const filters = reactive({
  keyword: '',
  /** 研发负责人筛选：进页面时默认是登录人，清空后看全部（REQ-ce377ad4）。 */
  developmentOwnerUserName: authStore.userName || '',
  businessLine: '',
  requirementType: '',
  demandStatus: '',
  releasedDateRange: [] as string[] | null,
})

/** 搜索区里可选的条件字段，顺序即选择器默认切到的顺序；每个字段最多一条条件，条件之间是「并且」。 */
const searchConditionFieldOrder = ['businessLine', 'requirementType', 'demandStatus'] as const
type SearchConditionField = (typeof searchConditionFieldOrder)[number]
const searchFieldLabels: Record<SearchConditionField, string> = {
  businessLine: '业务线',
  requirementType: '需求类型',
  demandStatus: '需求状态',
}

// 搜索区：常显行放关键词、研发负责人、上线日期和按钮；点「搜索」展开条件区。
// 条件区只有一行选择器：选定取值即成为一条生效条件，以标签显示在常显行下方，选择器随即切到下一个未用字段（REQ-ce377ad4）。
const searchOpen = ref(false)
/** 选择器当前在选哪个字段；条件是否生效只看 filters 里对应字段有没有值。 */
const pickerField = ref<SearchConditionField | ''>('')
/** 按选定的先后记下生效过的字段，只决定标签的排列顺序。 */
const pickedFields = reactive<SearchConditionField[]>([])

function resetPickerField() {
  pickerField.value = searchConditionFieldOrder.find((field) => !filters[field]) || ''
}

const activeConditionTags = computed(() =>
  pickedFields
    .filter((field) => filters[field])
    .map((field) => ({
      field,
      text: `${searchFieldLabels[field]}：${conditionValueLabel(field)}`,
    })),
)

function conditionValueLabel(field: SearchConditionField) {
  const value = filters[field]
  const group = field === 'businessLine' ? projectGroups.value.find((item) => item.businessLineCode === value) : null
  return group ? businessLineLabel(group.businessLineCode, group.businessLineName) : value
}

/** 选择器里还能换成哪些字段：已生效的要先在标签上 × 掉才能重选，免得同一字段两处取值。 */
const pickerFieldOptions = computed(() => {
  const current = pickerField.value
  return searchConditionFieldOrder.filter((field) => field === current || !filters[field])
})

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) resetPickerField()
}

/** 选择器选定取值：条件立即生效并重新查询，选择器切到下一个未用字段。 */
function pickConditionValue(value: string) {
  const field = pickerField.value
  if (!field || !value) return
  filters[field] = value
  if (!pickedFields.includes(field)) pickedFields.push(field)
  resetPickerField()
  handleSearch()
}

/** 标签上的 ×：去掉这一条并立即重新查询 */
function removeSearchConditionByField(field: SearchConditionField) {
  if (!filters[field]) return
  filters[field] = ''
  const index = pickedFields.indexOf(field)
  if (index >= 0) pickedFields.splice(index, 1)
  resetPickerField()
  handleSearch()
}

/** 搜索区的「重置」只清条件区里的字段，关键词、研发负责人和上线日期不动 */
function resetSearchConditions() {
  searchConditionFieldOrder.forEach((field) => { filters[field] = '' })
  pickedFields.splice(0)
  resetPickerField()
  handleSearch()
}

const pagination = reactive({
  page: 1,
  pageSize: 10,
})

// 枢纽风格：加载失败用页内错误面板加重试（经典风格仍是消息提示）；筛选没有结果时给出清空筛选的出口
const listLoadError = ref(false)
const hasActiveFilters = computed(() =>
  Object.values(filters).some((value) => (Array.isArray(value) ? value.length > 0 : Boolean(value))),
)
const showNoResult = computed(() =>
  uiStyle.isHub && !loading.value && !listLoadError.value && total.value === 0 && hasActiveFilters.value,
)

/** 企微收录的批次归属与研发配置：研发负责人、业务线可以逐单覆盖，研发规范与数字员工整批共用。 */
const createForm = reactive({
  developmentOwnerUserName: '',
  developmentStandard: 'SDD',
  projectGroup: '',
  aiAgentId: '',
})

// 企微页签的默认研发负责人：打开弹窗时是当前登录人，用户手动改过（createOwnerEdited）之后不再被表单建议覆盖。
const createDefaultOwnerUser = ref('')
const createOwnerEdited = ref(false)
/** 当前默认值来自所选审批单表单的建议（用来决定要不要显示「已按表单预选」）。 */
const createOwnerFromSuggestion = ref(false)

// 停用的业务线不能作为批次默认值。
const createProjectGroup = computed({
  get: () => wecomGroups.value.some(item => item.value === createForm.projectGroup)
    ? createForm.projectGroup : '',
  set: (value: string) => { createForm.projectGroup = value || '' },
})

const createAgentOptions = ref<Array<{ id: string; name: string }>>([])
const aiAgentDialogVisible = ref(false)
const aiAgentDialogRow = ref<{ id: number; aiAgentId?: string | null } | null>(null)
const aiAgentFormAgentId = ref('')
const aiAgentSaving = ref(false)

const zentaoForm = reactive({
  url: '',
})

const developmentBranchForm = reactive({
  name: '',
})

const businessLineForm = reactive({
  businessLine: '',
})
const priorityForm = reactive({
  priority: '',
})
const requirementTypeForm = reactive({
  requirementType: '',
})
const approvalCodeForm = reactive({
  approvalCode: '',
})

const todoForm = reactive({
  title: '',
  content: '',
  assigneeUserName: '',
  plannedAt: '',
})

const todoStatusForm = reactive({
  status: '',
  processResult: '',
  completedAt: '',
})

const todoStatusOptions = ['待处理', '处理中', '已完成', '已取消']

const stageActionForm = reactive({
  action: '',
  plannedDueDate: '',
  plannedDevelopmentStartDate: '',
  plannedTestingStartDate: '',
  plannedReleaseDate: '',
  actualEffort: '',
  actualCompletedTime: '',
  scheduledAcceptanceDate: '',
  actualTestingEffort: '',
  actualTestingCompletedDate: '',
  acceptanceTime: '',
  occurredAt: '',
  ...initialAnalysisChoices(),
  aiDevelopmentEnabled: true,
  projectGroup: '',
})

const closeDemandForm = reactive({
  closeReason: '',
  occurredAt: '',
})

const pauseDemandForm = reactive({
  reason: '',
  pauseDate: '',
})

const priorityOptions = ['高', '中', '低']
const requirementTypeOptions = ['研发需求', '数据提取/运维']

const updateHistories = computed(() =>
  (selectedDetail.value?.histories || []).filter((item) => item.actionType === 'UPDATE'),
)

const detailStageTimeline = computed(() => buildDemandStageTimeline(selectedDetail.value, developmentAnalysis.value))

const detailTodos = computed(() => selectedDetail.value?.todos || [])

const activeDetailTodoCount = computed(() => countActiveIntakeTodos(detailTodos.value))

const todoFormTitle = computed(() => (todoFormMode.value === 'create' ? '新增需求待办' : '编辑需求待办'))

type TodoScreenshotDraftItem =
  | { key: string; name: string; url: string; attachment: IntakeAttachment; file?: undefined }
  | { key: string; name: string; url: string; attachment?: undefined; file: File }

const todoScreenshotDraft = computed<TodoScreenshotDraftItem[]>(() => {
  const kept = new Set(todoScreenshotKeptIds.value)
  const existing = todoScreenshotExisting.value
    .filter((item) => kept.has(item.id))
    .map((item) => ({ key: `saved-${item.id}`, name: item.fileName, url: todoScreenshotUrls.get(item.id) || '', attachment: item }))
  const added = todoScreenshotFiles.value.map((file) => ({
    key: `local-${fileIdentity(file)}`,
    name: file.name,
    url: todoScreenshotLocalUrls.get(fileIdentity(file)) || '',
    file,
  }))
  return [...existing, ...added]
})

// 待办截图缩略图地址：按附件 ID 缓存原图，只在「需求待办」页签激活时拉取，切换需求即释放
const todoScreenshotUrls = reactive(new Map<number, string>())
const todoScreenshotLoading = new Set<number>()
let todoScreenshotCacheVersion = 0

const isDevelopmentTaskEvaluationDialog = computed(() =>
  stageActionForm.action === 'COMPLETE_EVALUATION' && stageActionRow.value?.requirementType === '研发需求',
)
const canCreateRecord = computed(() => authStore.hasPermission('intake:record:create'))
/** 录入弹窗在提交需求单或收录企微单期间锁定：不能关闭、不能切页签。 */
const createBusy = computed(() => submitting.value || requestSubmitting.value)
/** 入口按钮：有录入权限的人新建需求，没有的人只读查看自己是审批人的企微审批单。 */
const createButtonLabel = computed(() => canCreateRecord.value ? '新建需求' : '我的企微审批')
watch([canCreateRecord, () => authStore.userName], () => {
  createDialogVisible.value = false
})
onDeactivated(() => {
  createDialogVisible.value = false
})
const canViewDetail = computed(() => authStore.hasPermission('intake:record:detail'))
const canCopyCollaboration = computed(() => authStore.hasPermission('intake:collaboration:copy'))
const canOpenZentao = computed(() => authStore.hasPermission('intake:zentao:open'))
const openFolderEnabled = ref(false)
const canOpenRequirementFolder = computed(() => openFolderEnabled.value && authStore.hasPermission('intake:requirement-folder:open'))
const canOpenDevelopmentPlanFolder = computed(() => openFolderEnabled.value && authStore.hasPermission('intake:development-plan-folder:open'))
const canDeleteRecord = computed(() => authStore.hasPermission('intake:record:delete'))
const canOperateStage = computed(() => authStore.hasPermission('intake:stage:operate'))
const canOperateAi = computed(() => authStore.hasPermission('intake:ai:operate'))
const canManageTodo = computed(() => authStore.hasPermission('intake:todo:manage'))
const canManageAttachment = computed(() => authStore.hasAnyPermission(['intake:attachment:manage', 'intake:record:update']))
const canUpdateMetadata = computed(() => authStore.hasAnyPermission(['intake:metadata:update', 'intake:record:update']))

function currentDevelopmentDemandStatus() {
  if (stageActionVisible.value && isDevelopmentTaskEvaluationDialog.value) {
    return stageActionRow.value?.demandStatus || ''
  }
  return selectedDetail.value?.demandStatus || stageActionRow.value?.demandStatus || ''
}

function developmentBusy() {
  const row = currentDevelopmentContextRow()
  const phase = row ? intakeRecords.value.find(item => item.id === row.id)?.analysisPhase || row.analysisPhase : detailPhase.value
  return Boolean(phase || developmentRoundRetrying.value || isDevelopmentAnalysisInProgress(developmentAnalysis.value))
}

function canRunDevelopmentAnalysis() {
  return canOperateAi.value && !developmentBusy() && currentDevelopmentDemandStatus() === '待评估'
}

/** 「评估完成」要看的 stageActions：行上打开的评估弹窗看列表行，详情的「研发任务」页签看详情。 */
function currentDevelopmentStageActions(): IntakeStageActions | null | undefined {
  if (stageActionVisible.value && isDevelopmentTaskEvaluationDialog.value) {
    return stageActionRow.value?.stageActions
  }
  return selectedDetail.value?.stageActions ?? stageActionRow.value?.stageActions
}

/** 评估完成：除原有的权限与阶段判断外，还要在后端给的 allowedActions 里（研发负责人或有代操作权限）；旧后端没给时照常。 */
function canConfirmDevelopmentDraft() {
  return Boolean(developmentAnalysis.value?.draft && developmentAnalysis.value.status === 'DRAFT' && canRunDevelopmentAnalysis()
    && isStageActionAllowed(currentDevelopmentStageActions(), STAGE_ACTION_COMPLETE_EVALUATION))
}

function canEditDevelopmentDraft() {
  return Boolean(
    canOperateAi.value
    && currentDevelopmentDemandStatus()
    && !developmentBusy(),
  )
}

function resolveDevelopmentProjectGroup() {
  const row = currentDevelopmentContextRow()
  const detail = currentDevelopmentContextDetail()
  return resolveDevelopmentProjectGroupCandidate({
    rowBusinessLineCode: row?.businessLineCode,
    rowBusinessLine: row?.businessLine,
    detailBusinessLineCode: detail?.structuredData?.businessLineCode,
    detailBusinessLine: detail?.structuredData?.businessLine,
  })
}

function formatProjectGroupOption(item: ProjectGroup) {
  return `${businessLineLabel(item.businessLineCode, item.businessLineName)} / ${item.gitlabGroupName || '未配置 GitLab 组'}`
}

/** 需求上的业务线：对上了编码的是「名称（编码）」，没对上编码时仍是原来那段文字。 */
function formatIntakeBusinessLine(code: string | null | undefined, name: string | null | undefined) {
  return code ? businessLineLabel(code, name) : (name || '-')
}

/** 阶段操作弹窗里的所属业务线：按编码在本页的业务线里取到名称时是「名称（编码）」，取不到时仍是编码。 */
function formatStageProjectGroup(code: string) {
  const line = projectGroups.value.find((item) => item.businessLineCode === code)
  return line ? businessLineLabel(line.businessLineCode, line.businessLineName) : code
}

let detailRequestToken = 0
let developmentAnalysisRequestToken = 0
let clarificationAnalysisRequestToken = 0
let openDetailRequestToken = 0

async function loadBaseData() {
  await Promise.all([loadProjectGroups(), loadIntakeRecords(), loadDevelopmentDeveloperOptions()])
}

async function loadProjectGroups() {
  try {
    projectGroups.value = await fetchProjectGroups()
  } catch (error) {
    console.error(error)
  }
}

let listRequestToken = 0
async function loadIntakeRecords() {
  return refreshList(false)
}

async function refreshList(quiet: boolean) {
  if (quiet && loading.value) return
  const token = ++listRequestToken
  if (!quiet) {
    loading.value = true
    listLoadError.value = false
  }
  try {
    const releasedDateRange = Array.isArray(filters.releasedDateRange) ? filters.releasedDateRange : []
    const response = await fetchIntakeRecords({
      keyword: filters.keyword.trim() || undefined,
      developmentOwnerUserName: filters.developmentOwnerUserName.trim() || undefined,
      businessLine: filters.businessLine || undefined,
      requirementType: filters.requirementType || undefined,
      demandStatus: filters.demandStatus || undefined,
      releasedStartDate: releasedDateRange[0] || undefined,
      releasedEndDate: releasedDateRange[1] || undefined,
      page: pagination.page,
      pageSize: pagination.pageSize,
    })
    if (token !== listRequestToken) return
    intakeRecords.value = response.items
    total.value = response.total
  } catch (error) {
    if (quiet || token !== listRequestToken) return
    // 枢纽风格用页内错误面板加重试，经典风格维持消息提示
    if (uiStyle.isHub) {
      listLoadError.value = true
    } else {
      ElMessage.error('加载需求管理列表失败')
    }
    console.error(error)
  } finally {
    if (!quiet && token === listRequestToken) loading.value = false
  }
}

// 列表只在有分析任务时静默刷新。详情只在本单的分析结束时重新读取，保留其他需求未保存的输入。
const pageActive = ref(true)
const detailPhase = computed(() => {
  if (!detailVisible.value || !selectedDetail.value) return null
  return selectedDetail.value.analysisPhase
    || intakeRecords.value.find(row => row.id === selectedDetail.value?.id)?.analysisPhase || null
})
const pollNeeded = computed(() => pageActive.value && Boolean(
  detailPhase.value || intakeRecords.value.some(row => row.analysisPhase),
))
let pollTimer: number | undefined
let polling = false

function stopAnalysisPolling() {
  if (pollTimer !== undefined) window.clearTimeout(pollTimer)
  pollTimer = undefined
}

function scheduleAnalysisPoll() {
  stopAnalysisPolling()
  if (!pollNeeded.value || polling) return
  pollTimer = window.setTimeout(pollAnalyses, 4000)
}

async function pollAnalyses() {
  if (!pollNeeded.value || polling) return
  polling = true
  const detail = selectedDetail.value
  const phase = detailPhase.value
  const version = detailRequestToken
  try {
    if (intakeRecords.value.some(row => row.analysisPhase)) await refreshList(true)
    if (!pageActive.value || !detailVisible.value || !phase || !detail || detail !== selectedDetail.value) return
    if (intakeRecords.value.find(row => row.id === detail.id)?.analysisPhase) return
    const fresh = normalizeIntakeDetail(await fetchIntakeDetail(detail.id, false))
    if (!pageActive.value || !detailVisible.value || detail !== selectedDetail.value || version !== detailRequestToken) return
    if (!fresh.analysisPhase) {
      const options = { expectedDetailId: detail.id }
      if (phase === 'CLARIFICATION') await loadClarificationAnalysis(detail.id, options)
      else await loadDevelopmentAnalysis(detail.id, options)
    }
    if (detail === selectedDetail.value && version === detailRequestToken && detailVisible.value) {
      applyRefreshedDetail(fresh)
    }
  } catch (error) {
    console.warn('刷新需求分析状态失败', error)
  } finally {
    polling = false
    scheduleAnalysisPoll()
  }
}

function markAnalysisStarted(id: number, phase: IntakeAnalysisPhase) {
  const row = intakeRecords.value.find(item => item.id === id)
  if (row) row.analysisPhase = phase
  if (selectedDetail.value?.id === id) selectedDetail.value.analysisPhase = phase
}

watch(pollNeeded, scheduleAnalysisPoll)
onActivated(() => { pageActive.value = true })
onDeactivated(() => {
  pageActive.value = false
  stopAnalysisPolling()
})
onBeforeUnmount(() => {
  pageActive.value = false
  stopAnalysisPolling()
})

/** 枢纽风格下「没有符合条件的需求」时的出口：清空筛选条件（研发负责人也一起清空，回到全部需求），页码回到第一页 */
function clearFilters() {
  filters.keyword = ''
  filters.developmentOwnerUserName = ''
  searchConditionFieldOrder.forEach((field) => { filters[field] = '' })
  pickedFields.splice(0)
  resetPickerField()
  filters.releasedDateRange = []
  pagination.page = 1
  loadIntakeRecords()
}

function handleSearch() {
  loadIntakeRecords()
}

function handlePageChange(page: number) {
  pagination.page = page
  loadIntakeRecords()
}

function handlePageSizeChange(pageSize: number) {
  pagination.pageSize = pageSize
  pagination.page = 1
  loadIntakeRecords()
}

function syncDevelopmentForms(detail: IntakeDetail | null) {
  zentaoForm.url = detail?.structuredData?.zentaoUrl || ''
  developmentBranchForm.name = detail?.structuredData?.developmentBranchName || ''
}

function normalizeIntakeDetail(detail: IntakeDetail) {
  detail.todos ||= []
  detail.todos.forEach((todo) => {
    todo.screenshots ||= []
  })
  detail.attachments ||= []
  detail.histories ||= []
  detail.relatedWorkItems ||= []
  detail.involvedSystems ||= []
  return detail
}

function openBusinessLineDialog() {
  if (!selectedDetail.value) {
    return
  }
  businessLineForm.businessLine = selectedDetail.value.structuredData?.businessLineCode
    || selectedDetail.value.structuredData?.businessLine
    || ''
  businessLineDialogVisible.value = true
}

function resetBusinessLineDialog() {
  businessLineForm.businessLine = ''
}

async function submitBusinessLine() {
  if (!selectedDetail.value) {
    return
  }
  const businessLine = businessLineForm.businessLine.trim()
  if (!businessLine) {
    ElMessage.warning('请选择业务线')
    return
  }
  const intakeId = selectedDetail.value.id
  businessLineSubmitting.value = true
  try {
    const detail = normalizeIntakeDetail(await updateIntakeBusinessLine(intakeId, { businessLineCode: businessLine }))
    if (!selectedDetail.value || selectedDetail.value.id !== intakeId) {
      return
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    stageActionForm.projectGroup = detail.structuredData?.businessLineCode || detail.structuredData?.businessLine || ''
    if (isDevelopmentRequirement(detail) && stageActionForm.projectGroup) {
      await loadDevelopmentTaskOptions()
    }
    businessLineDialogVisible.value = false
    ElMessage.success('业务线已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存业务线失败'))
    console.error(error)
  } finally {
    businessLineSubmitting.value = false
  }
}

function openPriorityDialog(row: IntakeSummary) {
  priorityTarget.value = row
  priorityForm.priority = row.priority || ''
  priorityDialogVisible.value = true
}

function resetPriorityDialog() {
  priorityTarget.value = null
  priorityForm.priority = ''
}

async function submitPriority() {
  if (!priorityTarget.value) {
    return
  }
  if (!priorityOptions.includes(priorityForm.priority)) {
    ElMessage.warning('请选择优先级')
    return
  }
  const intakeId = priorityTarget.value.id
  prioritySubmitting.value = true
  try {
    await updateIntakePriority(intakeId, { priority: priorityForm.priority })
    priorityDialogVisible.value = false
    ElMessage.success('优先级已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存优先级失败'))
    console.error(error)
  } finally {
    prioritySubmitting.value = false
  }
}

function openRequirementTypeDialog() {
  if (!selectedDetail.value) {
    return
  }
  requirementTypeForm.requirementType = selectedDetail.value.structuredData?.requirementType || ''
  requirementTypeDialogVisible.value = true
}

function resetRequirementTypeDialog() {
  requirementTypeForm.requirementType = ''
}

async function submitRequirementType() {
  if (!selectedDetail.value) {
    return
  }
  if (!requirementTypeOptions.includes(requirementTypeForm.requirementType)) {
    ElMessage.warning('请选择需求类型')
    return
  }
  const intakeId = selectedDetail.value.id
  requirementTypeSubmitting.value = true
  try {
    const detail = normalizeIntakeDetail(await updateIntakeRequirementType(intakeId, { requirementType: requirementTypeForm.requirementType }))
    if (!selectedDetail.value || selectedDetail.value.id !== intakeId) {
      return
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    requirementTypeDialogVisible.value = false
    ElMessage.success('需求类型已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存需求类型失败'))
    console.error(error)
  } finally {
    requirementTypeSubmitting.value = false
  }
}

function openApprovalCodeDialog() {
  if (!selectedDetail.value) {
    return
  }
  approvalCodeForm.approvalCode = selectedDetail.value.structuredData?.approvalCode || ''
  approvalCodeDialogVisible.value = true
}

function resetApprovalCodeDialog() {
  approvalCodeForm.approvalCode = ''
}

/** 只提示、不拦保存：其他格式的审批编号允许保留，留空表示清空。 */
function resolveApprovalCodeFormatHint(approvalCode: string) {
  const value = approvalCode.trim()
  if (!value || /^\d{12}$/.test(value)) {
    return ''
  }
  return '与常见格式（12 位数字）不一致，请确认'
}

/** 只有「待人工核对」的需求保存编号后识别才算完成；识别失败的需求要重试识别。 */
function resolveApprovalCodeSaveNote(enrichmentStatus: string | null | undefined) {
  const base = '请对照需求截图逐位核对连续的 0。'
  const archiveNote = '已归档的研发评估目录和评估记录不会改名。'
  if (enrichmentStatus === 'UNVERIFIED') {
    return `${base}保存后识别完成，需求材料按新编号归档；${archiveNote}`
  }
  if (enrichmentStatus === 'FAILED') {
    return `${base}保存只更新编号，识别状态不变，仍需重试识别；${archiveNote}`
  }
  return base + archiveNote
}

async function submitApprovalCode() {
  if (!selectedDetail.value) {
    return
  }
  const intakeId = selectedDetail.value.id
  approvalCodeSubmitting.value = true
  try {
    const detail = normalizeIntakeDetail(await updateIntakeApprovalCode(intakeId, approvalCodeForm.approvalCode))
    if (!selectedDetail.value || selectedDetail.value.id !== intakeId) {
      return
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    approvalCodeDialogVisible.value = false
    ElMessage.success('审批编号已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存审批编号失败'))
    console.error(error)
  } finally {
    approvalCodeSubmitting.value = false
  }
}

function resolvePriorityTagType(priority: string | null | undefined) {
  switch (priority) {
    case '高':
      return 'danger'
    case '中':
      return 'warning'
    case '低':
      return 'info'
    default:
      return 'info'
  }
}

function openCreateTodoDialog() {
  if (!selectedDetail.value) {
    return
  }
  todoFormMode.value = 'create'
  editingTodo.value = null
  todoForm.title = ''
  todoForm.content = ''
  todoForm.assigneeUserName = authStore.userName || ''
  todoForm.plannedAt = ''
  todoFormCreatedTodoId.value = null
  todoFormSaved.value = false
  resetTodoScreenshotDraft([])
  todoFormVisible.value = true
}

function openEditTodoDialog(todo: IntakeTodo) {
  todoFormMode.value = 'edit'
  editingTodo.value = todo
  todoForm.title = todo.title || ''
  todoForm.content = todo.content || ''
  todoForm.assigneeUserName = todo.assigneeUserName || ''
  todoForm.plannedAt = normalizePickerDateTimeValue(todo.plannedAt)
  todoFormCreatedTodoId.value = null
  todoFormSaved.value = false
  resetTodoScreenshotDraft(todo.screenshots)
  todoFormVisible.value = true
}

function resetTodoFormDialog() {
  editingTodo.value = null
  todoForm.title = ''
  todoForm.content = ''
  todoForm.assigneeUserName = ''
  todoForm.plannedAt = ''
  todoFormMode.value = 'create'
  todoFormCreatedTodoId.value = null
  todoFormSaved.value = false
  resetTodoScreenshotDraft([])
}

/** 先保存待办字段，再提交截图变更；截图失败时保留弹框内容，重试不会重复新增待办。 */
async function submitTodoForm() {
  // 提交中或已保存后直接返回：按钮的加载态要到下一次渲染才生效，不依赖它来防重复提交
  if (!selectedDetail.value || todoFormSubmitting.value || todoFormSaved.value) {
    return
  }
  const validationMessage = validateIntakeTodoEditableForm(todoForm)
  if (validationMessage) {
    ElMessage.warning(validationMessage)
    return
  }
  const isEdit = todoFormMode.value === 'edit' && Boolean(editingTodo.value)
  const intakeId = selectedDetail.value.id
  const payload = {
    title: todoForm.title.trim(),
    content: cleanNullableBusinessValue(todoForm.content),
    assigneeUserName: cleanNullableBusinessValue(todoForm.assigneeUserName),
    plannedAt: cleanNullableBusinessValue(todoForm.plannedAt),
  }
  let todoSaved = false
  todoFormSubmitting.value = true
  try {
    let todoId: number
    if (isEdit && editingTodo.value) {
      // 只改截图、可编辑字段没变时不提交字段更新，避免留下“未发生字段变化”的历史
      if (hasTodoFieldChanges(editingTodo.value, payload)) {
        await updateIntakeTodo(intakeId, editingTodo.value.id, payload)
      }
      todoId = editingTodo.value.id
    } else if (todoFormCreatedTodoId.value === null) {
      todoId = (await createIntakeTodo(intakeId, payload)).id
      todoFormCreatedTodoId.value = todoId
    } else {
      todoId = todoFormCreatedTodoId.value
    }
    todoSaved = true
    const screenshotChange = isEdit
      ? resolveTodoScreenshotChange(todoScreenshotExisting.value, todoScreenshotKeptIds.value, todoScreenshotFiles.value)
      : { removedIds: [], files: todoScreenshotFiles.value }
    if (screenshotChange.files.length || screenshotChange.removedIds.length) {
      await syncIntakeTodoScreenshots(intakeId, todoId, screenshotChange)
      dropTodoScreenshotUrls(screenshotChange.removedIds)
    }
  } catch (error) {
    ElMessage.error(
      todoSaved
        ? `待办已保存，但截图更新失败：${resolveErrorMessage(error, '请重试')}`
        : resolveErrorMessage(error, isEdit ? '更新待办失败' : '新增待办失败'),
    )
    console.error(error)
    // 待办已经落库，后台刷新让列表与它一致；弹框保持打开供重试
    if (todoSaved) {
      void refreshDetailQuietly(intakeId)
    }
    return
  } finally {
    todoFormSubmitting.value = false
  }
  todoFormSaved.value = true
  todoFormVisible.value = false
  ElMessage.success(isEdit ? '待办已更新' : '待办已新增')
  await refreshDetailQuietly(intakeId, '保存成功，但详情刷新失败，请重新打开详情')
}

/** 刷新详情与列表；失败时按需提示，不向调用方抛错。 */
async function refreshDetailQuietly(intakeId: number, failureMessage = '') {
  try {
    await refreshSelectedDetail(intakeId)
    await loadIntakeRecords()
  } catch (error) {
    if (failureMessage) {
      ElMessage.error(failureMessage)
    }
    console.error(error)
  }
}

function resetTodoScreenshotDraft(existing: IntakeAttachment[]) {
  releaseTodoScreenshotLocalUrls()
  todoScreenshotExisting.value = existing
  todoScreenshotKeptIds.value = existing.map((item) => item.id)
  todoScreenshotFiles.value = []
}

function releaseTodoScreenshotLocalUrls() {
  todoScreenshotLocalUrls.forEach((url) => URL.revokeObjectURL(url))
  todoScreenshotLocalUrls.clear()
}

function appendTodoScreenshots(files: File[]) {
  const picked = pickTodoScreenshotFiles(files)
  const merged = mergeFiles(todoScreenshotFiles.value, picked.files)
  merged.forEach((file) => {
    const key = fileIdentity(file)
    if (!todoScreenshotLocalUrls.has(key)) {
      todoScreenshotLocalUrls.set(key, URL.createObjectURL(file))
    }
  })
  todoScreenshotFiles.value = merged
  if (picked.ignored) {
    ElMessage.warning(`已忽略 ${picked.ignored} 个非图片文件`)
  }
}

function handleTodoScreenshotChange(event: Event) {
  const target = event.target as HTMLInputElement
  appendTodoScreenshots(Array.from(target.files ?? []))
  target.value = ''
}

function handleDroppedTodoScreenshots(event: DragEvent) {
  appendTodoScreenshots(Array.from(event.dataTransfer?.files ?? []))
}

/** 待办弹框打开期间在文档层监听粘贴：移除截图等操作会让焦点离开表单，不能只靠弹框内元素冒泡。 */
function handleTodoPaste(event: ClipboardEvent) {
  const pasted = pickPastedTodoScreenshots(event.clipboardData)
  if (!pasted.length) {
    return
  }
  appendTodoScreenshots(pasted)
  ElMessage.success(`已粘贴 ${pasted.length} 张截图`)
  event.preventDefault()
}

function removeTodoScreenshot(item: TodoScreenshotDraftItem) {
  if (item.attachment) {
    const { id } = item.attachment
    todoScreenshotKeptIds.value = todoScreenshotKeptIds.value.filter((keptId) => keptId !== id)
    return
  }
  const key = fileIdentity(item.file)
  todoScreenshotFiles.value = todoScreenshotFiles.value.filter((file) => fileIdentity(file) !== key)
  const url = todoScreenshotLocalUrls.get(key)
  if (url) {
    URL.revokeObjectURL(url)
    todoScreenshotLocalUrls.delete(key)
  }
}

async function loadTodoScreenshotUrl(item: IntakeAttachment) {
  if (todoScreenshotUrls.has(item.id) || todoScreenshotLoading.has(item.id)) {
    return
  }
  const version = todoScreenshotCacheVersion
  todoScreenshotLoading.add(item.id)
  try {
    const blob = await downloadAttachment(item.id)
    const url = URL.createObjectURL(blob)
    if (version !== todoScreenshotCacheVersion) {
      URL.revokeObjectURL(url)
      return
    }
    todoScreenshotUrls.set(item.id, url)
  } catch (error) {
    console.error(error)
  } finally {
    todoScreenshotLoading.delete(item.id)
  }
}

function clearTodoScreenshotUrls() {
  todoScreenshotCacheVersion += 1
  todoScreenshotUrls.forEach((url) => URL.revokeObjectURL(url))
  todoScreenshotUrls.clear()
}

function dropTodoScreenshotUrls(attachmentIds: number[]) {
  attachmentIds.forEach((id) => {
    const url = todoScreenshotUrls.get(id)
    if (url) {
      URL.revokeObjectURL(url)
      todoScreenshotUrls.delete(id)
    }
  })
}

function openTodoStatusDialog(todo: IntakeTodo) {
  statusEditingTodo.value = todo
  todoStatusForm.status = todo.status || '待处理'
  todoStatusForm.processResult = todo.processResult || ''
  todoStatusForm.completedAt = normalizePickerDateTimeValue(todo.completedAt)
  todoStatusVisible.value = true
}

function resetTodoStatusDialog() {
  statusEditingTodo.value = null
  todoStatusForm.status = ''
  todoStatusForm.processResult = ''
  todoStatusForm.completedAt = ''
}

async function submitTodoStatus() {
  if (!selectedDetail.value || !statusEditingTodo.value) {
    return
  }
  const validationMessage = validateIntakeTodoStatusForm(todoStatusForm)
  if (validationMessage) {
    ElMessage.warning(validationMessage)
    return
  }
  const intakeId = selectedDetail.value.id
  todoStatusSubmitting.value = true
  try {
    await updateIntakeTodoStatus(intakeId, statusEditingTodo.value.id, {
      status: todoStatusForm.status,
      processResult: cleanNullableBusinessValue(todoStatusForm.processResult),
      completedAt: cleanNullableBusinessValue(todoStatusForm.completedAt),
    })
    todoStatusVisible.value = false
    ElMessage.success('待办状态已更新')
    await refreshSelectedDetail(intakeId)
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '更新待办状态失败'))
    console.error(error)
  } finally {
    todoStatusSubmitting.value = false
  }
}

async function deleteTodoFromDetail(todo: IntakeTodo) {
  if (!selectedDetail.value) {
    return
  }
  try {
    await ElMessageBox.confirm(`确认删除待办“${todo.title || todo.id}”？`, '删除需求待办', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  const intakeId = selectedDetail.value.id
  deletingTodoId.value = todo.id
  try {
    await deleteIntakeTodo(intakeId, todo.id)
    dropTodoScreenshotUrls(todo.screenshots.map((item) => item.id))
    ElMessage.success('待办已删除')
    await refreshSelectedDetail(intakeId)
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '删除待办失败'))
    console.error(error)
  } finally {
    deletingTodoId.value = null
  }
}

async function loadDetail(id: number, recordView = true) {
  const requestToken = ++detailRequestToken
  detailLoading.value = true
  try {
    const detail = normalizeIntakeDetail(await fetchIntakeDetail(id, recordView))
    if (requestToken !== detailRequestToken) {
      return null
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    return detail
  } catch (error) {
    if (requestToken === detailRequestToken) {
      ElMessage.error('加载需求详情失败')
    }
    console.error(error)
    return null
  } finally {
    if (requestToken === detailRequestToken) {
      detailLoading.value = false
    }
  }
}

// 只同步未编辑的字段，切换页签和轮询都不能丢失本地输入。
function applyRefreshedDetail(detail: IntakeDetail) {
  const previous = selectedDetail.value?.structuredData
  if (zentaoForm.url === (previous?.zentaoUrl || '')) zentaoForm.url = detail.structuredData?.zentaoUrl || ''
  if (developmentBranchForm.name === (previous?.developmentBranchName || '')) {
    developmentBranchForm.name = detail.structuredData?.developmentBranchName || ''
  }
  selectedDetail.value = detail
}

async function refreshSelectedDetail(intakeId: number) {
  const previous = selectedDetail.value
  const detail = normalizeIntakeDetail(await fetchIntakeDetail(intakeId, false))
  if (previous?.id === intakeId && previous === selectedDetail.value) {
    applyRefreshedDetail(detail)
  }
  return detail
}

/** 切换详情 tab 即重新查询该 tab 最新状态：澄清/研发任务走各自接口，其余 tab 数据都在详情里。 */
async function handleDetailTabChange(name: string | number) {
  const id = selectedDetail.value?.id
  if (!id || detailLoading.value) {
    return
  }
  if (name === 'clarification') {
    await loadClarificationAnalysis(id, { expectedDetailId: id })
    return
  }
  if (name === 'evaluation') {
    const analysis = await loadDevelopmentAnalysis(id, { expectedDetailId: id })
    if (!analysis && selectedDetail.value?.id === id && selectedDetail.value.demandStatus === '待评估') {
      ensureManualDevelopmentDraft()
    }
    return
  }
  await refreshSelectedDetail(id)
}

async function openDetail(id: number) {
  const openRequestToken = ++openDetailRequestToken
  if (!stageActionVisible.value) {
    stageActionRow.value = null
  }
  developmentAnalysisRequestToken += 1
  clarificationAnalysisRequestToken += 1
  detailVisible.value = true
  detailActiveTab.value = 'basic'
  const detail = await loadDetail(id, true)
  if (openRequestToken !== openDetailRequestToken) {
    return
  }
  if (!detail) {
    detailVisible.value = false
    return
  }
  aiDevelopment.value = null
  submitTestReview.value = null
  if (isDevelopmentRequirement(detail)) {
    await loadAiDevelopmentFor(id)
    try {
      submitTestReview.value = await fetchSubmitTestReview(id)
    } catch (error) {
      submitTestReview.value = null
    }
  }
  stageActionForm.projectGroup = ''
  if (isDevelopmentRequirement(detail)) {
    await loadClarificationAnalysis(id, { expectedDetailId: id, clearBeforeLoad: true })
  }
  const analysis = await loadDevelopmentAnalysis(id, { expectedDetailId: id, clearBeforeLoad: true })
  if (openRequestToken === openDetailRequestToken && !analysis && isDevelopmentRequirement(detail)
    && detail.demandStatus === '待评估') {
    ensureManualDevelopmentDraft()
  }
}

function resetDetailDialog() {
  if (detailVisible.value) {
    return
  }
  openDetailRequestToken += 1
  detailRequestToken += 1
  developmentAnalysisRequestToken += 1
  clarificationAnalysisRequestToken += 1
  detailLoading.value = false
  selectedDetail.value = null
  detailActiveTab.value = 'basic'
  syncDevelopmentForms(null)
  clearDevelopmentAnalysisState()
  clearClarificationAnalysisState()
  developmentSystemOptions.value = []
  developmentDeveloperOptions.value = []
}

function clearDevelopmentAnalysisState() {
  developmentAnalysis.value = null
  developmentHistory.value = []
  stageActionForm.projectGroup = ''
}

function clearClarificationAnalysisState() {
  clarificationAnalysis.value = null
  clarificationHistory.value = []
}

function currentDevelopmentContextRow() {
  if (stageActionVisible.value && isDevelopmentTaskEvaluationDialog.value) {
    return stageActionRow.value
  }
  return null
}

function currentDevelopmentContextIntakeId() {
  return currentDevelopmentContextRow()?.id || selectedDetail.value?.id || stageActionRow.value?.id || 0
}

function currentDevelopmentContextDetail() {
  const intakeId = currentDevelopmentContextIntakeId()
  return selectedDetail.value?.id === intakeId ? selectedDetail.value : null
}

async function loadDevelopmentAnalysis(id: number, options: { expectedDetailId?: number; clearBeforeLoad?: boolean } = {}) {
  const requestToken = ++developmentAnalysisRequestToken
  if (options.clearBeforeLoad) {
    developmentAnalysis.value = null
  }
  try {
    const analysis = await fetchDevelopmentAnalysis(id)
    if (requestToken !== developmentAnalysisRequestToken) {
      return null
    }
    if (options.expectedDetailId && selectedDetail.value?.id !== options.expectedDetailId) {
      return null
    }
    developmentAnalysis.value = normalizeDevelopmentAnalysisEffort(analysis)
    loadDevelopmentHistory(id)
    await loadDevelopmentTaskOptions()
    return analysis
  } catch (error) {
    if (requestToken === developmentAnalysisRequestToken) {
      developmentAnalysis.value = null
    }
    console.error(error)
    return null
  }
}

async function loadClarificationAnalysis(id: number, options: { expectedDetailId?: number; clearBeforeLoad?: boolean } = {}) {
  const requestToken = ++clarificationAnalysisRequestToken
  if (options.clearBeforeLoad) {
    clarificationAnalysis.value = null
    clarificationHistory.value = []
  }
  try {
    const analysis = await fetchClarificationAnalysis(id)
    if (requestToken !== clarificationAnalysisRequestToken) {
      return null
    }
    if (options.expectedDetailId && selectedDetail.value?.id !== options.expectedDetailId) {
      return null
    }
    clarificationAnalysis.value = analysis
    loadClarificationHistory(id)
    return analysis
  } catch (error) {
    if (requestToken === clarificationAnalysisRequestToken) {
      clarificationAnalysis.value = null
    }
    console.error(error)
    return null
  }
}

async function loadDevelopmentSystemOptions() {
  const normalizedProjectGroup = resolveDevelopmentProjectGroup()
  if (!normalizedProjectGroup) {
    developmentSystemOptions.value = []
    return
  }
  try {
    developmentSystemOptions.value = await fetchSelectableProjectInvolvedSystems(normalizedProjectGroup)
  } catch (error) {
    developmentSystemOptions.value = []
    ElMessage.error(resolveErrorMessage(error, '加载涉及系统清单失败'))
    console.error(error)
  }
}

async function loadDevelopmentDeveloperOptions() {
  try {
    developmentDeveloperOptions.value = await fetchDeveloperOptions()
  } catch (error) {
    developmentDeveloperOptions.value = []
    ElMessage.error('加载负责人候选项失败')
    console.error(error)
  }
}

async function loadDevelopmentTaskOptions() {
  stageActionForm.projectGroup = resolveDevelopmentProjectGroup()
  await Promise.all([
    loadDevelopmentSystemOptions(),
    loadDevelopmentDeveloperOptions(),
  ])
}

function developmentSystemSelectOptions() {
  const byName = new Map<string, Pick<ProjectInvolvedSystem, 'id' | 'systemScope' | 'systemName' | 'enabled'>>()
  for (const system of developmentSystemOptions.value) {
    byName.set(system.systemName, system)
  }
  const workItems = developmentAnalysis.value?.draft?.workItems || []
  for (const item of workItems) {
    for (const systemName of sanitizeStringList(item.systemTags)) {
      if (!byName.has(systemName)) {
        byName.set(systemName, {
          id: -byName.size - 1,
          systemScope: 'PROJECT_GROUP',
          systemName,
          enabled: false,
        })
      }
    }
  }
  return Array.from(byName.values())
}

function developmentDeveloperSelectOptions() {
  // 人员候选统一来自账号管理（sys_user），不再合并草稿池、历史负责人等自由文本。
  return developmentDeveloperOptions.value.filter((developer) => Boolean(developer.userName))
}

function formatDeveloperOption(developer: UserOption) {
  return developer.displayName && developer.displayName !== developer.userName
    ? `${developer.displayName}（${developer.userName}）`
    : developer.userName
}

/** 列表「研发负责人」列的显示：账号管理里有对应记录时显示显示名，否则显示账号本身（REQ-ebc50a88）。 */
function ownerDisplay(developmentOwnerUserName: string | null) {
  const account = developmentOwnerUserName?.trim()
  if (!account) return ''
  const developer = developmentDeveloperOptions.value.find((item) => item.userName === account)
  return developer?.displayName && developer.displayName !== developer.userName ? developer.displayName : account
}

function openCreateDialog() {
  if (createBusy.value) return
  createSource.value = 'wecom'
  // 企微页签的默认研发负责人是当前登录人；预览给出表单建议时跟着变，用户手动改过之后不再被覆盖。
  createDefaultOwnerUser.value = authStore.userName || ''
  createForm.developmentOwnerUserName = createDefaultOwnerUser.value
  createOwnerEdited.value = false
  createOwnerFromSuggestion.value = false
  createForm.developmentStandard = 'SDD'
  createForm.projectGroup = ''
  createForm.aiAgentId = ''
  // 数字员工下拉只有企微收录用得到；没有录入权限的人不查。
  if (canCreateRecord.value) loadCreateAgentOptions()
  createDialogVisible.value = true
}

/** 提交需求单或收录企微单期间不能切页签。 */
function canLeaveCreateTab() {
  return !createBusy.value
}

/** 用户手动改了「默认研发负责人」之后，预览给的表单建议不再覆盖它。 */
function markCreateOwnerEdited() {
  createOwnerEdited.value = true
  createOwnerFromSuggestion.value = false
}

/** 企微页签预览换了一张单：表单的开发负责人换算得出账号时，默认研发负责人变成它；换不出时保持当前登录人。 */
function applyWecomPreviewed(preview: WecomApprovalPreview | null) {
  const suggestion = preview?.suggestedOwnerUserName?.trim() || ''
  createForm.developmentOwnerUserName = resolveWecomDefaultOwner(
    { value: createForm.developmentOwnerUserName, edited: createOwnerEdited.value },
    suggestion,
    createDefaultOwnerUser.value,
  )
  createOwnerFromSuggestion.value = !createOwnerEdited.value && suggestion !== ''
}

/** 新建需求单页签的提交按钮在弹窗页脚，实际提交与成功提示在面板里。 */
function submitCreateRequest() {
  void requestPanel.value?.submit()
}

function onIntakeRequestCreated() {
  createDialogVisible.value = false
}

/** 录入弹窗的数字员工下拉：只列启用的 Agent，加载失败静默隐藏选项（回退系统默认）。 */
async function loadCreateAgentOptions() {
  if (createAgentOptions.value.length > 0) {
    return
  }
  try {
    const page = await fetchAgents(1)
    createAgentOptions.value = (page.items || []).filter((agent) => agent.enabled !== false).map((agent) => ({ id: agent.id, name: agent.configuration?.name || agent.id }))
  } catch (error) {
    console.warn('加载数字员工列表失败，录入时可选数字员工暂不可用', error)
  }
}

function openAiAgentDialog(row: { id: number; aiAgentId?: string | null }) {
  aiAgentDialogRow.value = row
  aiAgentFormAgentId.value = row.aiAgentId || ''
  aiAgentDialogVisible.value = true
  loadCreateAgentOptions()
}

async function submitAiAgentUpdate() {
  const row = aiAgentDialogRow.value
  if (!row || aiAgentSaving.value) {
    return
  }
  aiAgentSaving.value = true
  try {
    await updateIntakeAiAgent(row.id, aiAgentFormAgentId.value || null)
    ElMessage.success(aiAgentFormAgentId.value ? '已设置开发数字员工' : '已清除开发数字员工')
    aiAgentDialogVisible.value = false
    if (selectedDetail.value?.id === row.id) {
      await refreshSelectedDetail(row.id)
    }
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '设置开发数字员工失败'))
    console.error(error)
  } finally {
    aiAgentSaving.value = false
  }
}

function isBlankBusinessValue(value: string | null | undefined) {
  const normalized = value?.trim()
  return !normalized || normalized === '-' || normalized === '无' || ['null', 'undefined'].includes(normalized.toLowerCase())
}

function cleanBusinessValue(value: string | null | undefined) {
  return isBlankBusinessValue(value) ? '' : value!.trim()
}

function cleanNullableBusinessValue(value: string | null | undefined) {
  const cleaned = cleanBusinessValue(value)
  return cleaned || null
}

function normalizeDevelopmentAnalysisEffort(analysis: DevelopmentAnalysisResponse | null) {
  if (!analysis?.draft) {
    return analysis
  }
  analysis.draft.totalEstimatedEffort = cleanNullableBusinessValue(analysis.draft.totalEstimatedEffort)
  analysis.draft.developmentEstimatedEffort = cleanNullableBusinessValue(analysis.draft.developmentEstimatedEffort)
  analysis.draft.testingEstimatedEffort = cleanNullableBusinessValue(analysis.draft.testingEstimatedEffort)
  return analysis
}

function todayPickerDate() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}/${month}/${day}`
}

function todayIsoDate() {
  return todayPickerDate().replaceAll('/', '-')
}

function firstDisplayValue(...values: Array<string | null | undefined>) {
  for (const value of values) {
    if (!isBlankBusinessValue(value)) {
      return value!.trim()
    }
  }
  return '-'
}

function sanitizeStringList(values: string[] | null | undefined) {
  return (values || []).map((value) => value.trim()).filter(Boolean)
}

function displayChangePoints(item: DevelopmentWorkItemDraft) {
  const changePoints = sanitizeStringList(item.changePoints)
  if (changePoints.length) {
    return changePoints
  }
  const description = cleanBusinessValue(item.description)
  return description ? [description] : []
}

function mergeFiles(existing: File[], incoming: Iterable<File>) {
  const merged = [...existing]
  const seen = new Set(existing.map((file) => `${file.name}-${file.size}-${file.lastModified}`))
  for (const file of incoming) {
    const key = `${file.name}-${file.size}-${file.lastModified}`
    if (!seen.has(key)) {
      seen.add(key)
      merged.push(file)
    }
  }
  return merged
}

function fileIdentity(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}`
}

async function submitCreate() {
  if (submitting.value || !canCreateRecord.value || !createDialogVisible.value || !fromWecom.value) return
  submitting.value = true
  try {
    const picker = wecomPicker.value
    if (!picker || picker.blocked) return
    const actor = authStore.userName
    const active = () => canCreateRecord.value && authStore.userName === actor &&
      createDialogVisible.value && fromWecom.value && wecomPicker.value === picker
    let skipped = 0
    const { success, total } = await picker.collect(
      { ...createForm, projectGroup: createProjectGroup.value },
      async request => {
        const detail = await importWecomApproval(request)
        skipped += detail.attachmentNotices?.length ?? 0
      },
      active,
    )
    if (!active()) return
    const notice = skipped ? `。${skipped} 个附件过大未下载，请到企微审批原单查看` : ''
    // 收录后弹窗不关：已收录的单据从未收录列表移走并取消勾选，表单里的归属配置留着，接着收录下一批。
    if (success === total) {
      ElMessage.success(`已收录 ${success} 张审批单${notice}`)
    } else {
      ElMessage.warning(`已收录 ${success}/${total} 张，剩余单据已保留，请核对后重试${notice}`)
    }
    if (success) await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '企微审批收录失败，请重新核对后重试'))
  } finally {
    submitting.value = false
  }
}

async function loadAiDevelopmentFor(id: number) {
  try {
    aiDevelopment.value = await fetchIntakeAiDevelopment(id)
  } catch (error) {
    aiDevelopment.value = null
  }
}

async function retryAiDevelopmentAction() {
  if (retryingAiDevelopment.value) {
    return
  }
  const existing = aiDevelopment.value
  const intakeId = existing?.intakeId ?? selectedDetail.value?.id
  if (!intakeId) {
    return
  }
  // 无执行记录视为设计完成时选择人工开发，本次为手动首次启动
  const firstStart = !existing
  retryingAiDevelopment.value = true
  try {
    const result = await retryIntakeAiDevelopment(intakeId)
    if (selectedDetail.value?.id === intakeId || aiDevelopment.value?.intakeId === intakeId) {
      aiDevelopment.value = result
    }
    if (result.executionStatus === 'FAILED') {
      ElMessage.error(result.executionMessage || (firstStart ? '启动 AI 开发失败' : '重试 AI 开发失败'))
    } else {
      ElMessage.success(firstStart ? 'AI 开发已发起' : 'AI 开发重试已发起')
    }
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, firstStart ? '启动 AI 开发失败' : '重试 AI 开发失败'))
    console.error(error)
  } finally {
    retryingAiDevelopment.value = false
  }
}

function resolveAiDevelopmentStatusLabel(status: string | null | undefined) {
  switch (status) {
    case 'PENDING': return '待执行'
    case 'RUNNING': return '执行中'
    case 'SUCCEEDED': return 'Agent 执行中'
    case 'COMPLETED': return '自测完成'
    case 'FAILED': return '失败'
    default: return '未触发'
  }
}

function submitTestEnvironmentOptions() {
  const code = stageActionRow.value?.businessLineCode
    || (selectedDetail.value?.id === stageActionRow.value?.id ? selectedDetail.value?.structuredData?.businessLineCode : null)
  if (!code) {
    return ['TEST']
  }
  const group = projectGroups.value.find(item => item.businessLineCode === code)
  const environments = (group?.supportedEnvironments ?? []).filter(env => env !== 'PROD')
  return environments.length ? environments : ['TEST']
}

function stopSubmitTestPolling() {
  if (submitTestReviewTimer.value !== null) {
    window.clearInterval(submitTestReviewTimer.value)
    submitTestReviewTimer.value = null
  }
}

function pollSubmitTestReview() {
  stopSubmitTestPolling()
  submitTestReviewTimer.value = window.setInterval(async () => {
    if (!stageActionRow.value || !stageActionVisible.value) {
      stopSubmitTestPolling()
      return
    }
    try {
      const review = await fetchSubmitTestReview(stageActionRow.value.id)
      submitTestReview.value = review
      if (review && review.reviewStatus !== 'PENDING' && review.reviewStatus !== 'RUNNING') {
        stopSubmitTestPolling()
      }
    } catch (error) {
      stopSubmitTestPolling()
    }
  }, 4000)
}

async function startSubmitTestReviewFlow() {
  if (!stageActionRow.value) {
    return
  }
  submitTestReviewStarting.value = true
  try {
    submitTestReview.value = await startSubmitTestReview(stageActionRow.value.id)
    pollSubmitTestReview()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '触发提测 AI 审核失败'))
    console.error(error)
  } finally {
    submitTestReviewStarting.value = false
  }
}

/** AI 审核开关联动：开启时拉取/触发审核并按需轮询，关闭时停止轮询。 */
async function handleAiReviewToggle(enabled: string | number | boolean) {
  if (!stageActionRow.value) {
    return
  }
  if (!enabled) {
    stopSubmitTestPolling()
    return
  }
  try {
    const review = await fetchSubmitTestReview(stageActionRow.value.id)
    submitTestReview.value = review
    if (review && (review.reviewStatus === 'PENDING' || review.reviewStatus === 'RUNNING')) {
      pollSubmitTestReview()
    } else if (!review) {
      await startSubmitTestReviewFlow()
    }
  } catch (error) {
    console.error(error)
  }
}

function resolveSubmitTestReviewAlertType(status: string | null | undefined) {
  switch (status) {
    case 'PASSED': return 'success'
    case 'FAILED': return 'error'
    case 'PENDING': case 'RUNNING': case 'SKIPPED': return 'info'
    default: return 'warning'
  }
}

function resolveSubmitTestReviewStatusLabel(status: string | null | undefined) {
  switch (status) {
    case 'PENDING': return '排队中'
    case 'RUNNING': return '审核中'
    case 'PASSED': return '审核通过'
    case 'FAILED': return '审核不通过'
    case 'SKIPPED': return '已跳过'
    default: return '未审核'
  }
}


function isOperationsDemand(requirementType: string | null | undefined) {
  return requirementType === '数据提取/运维'
}

function isDevelopmentRequirement(detail: IntakeDetail | null) {
  return detail?.structuredData?.requirementType === '研发需求'
}

/** 开发中研发需求且尚无 AI 开发执行记录：可手动首次启动（设计完成时选择人工开发的补发入口）。 */
const aiDevelopmentStartable = computed(() => Boolean(
  canOperateStage.value
  && selectedDetail.value?.demandStatus === '开发中'
  && isDevelopmentRequirement(selectedDetail.value)
  && !aiDevelopment.value
))

/** 需求还在进行中：未完成、未关闭、未暂停。暂停与关闭都以它为前提。 */
function isDemandActive(record: { demandStatus?: string | null } | null | undefined) {
  const demandStatus = record?.demandStatus
  return Boolean(demandStatus) && !['已完成', '终止关闭', '已暂停'].includes(demandStatus as string)
}

/** 阶段动作现在能不能做：后端给了 stageActions 时以 allowedActions 为准（处理人或有代操作权限的人），没给（旧后端）时退回原来的判断。 */
function stageActionAllowed(record: { stageActions?: IntakeStageActions | null; analysisPhase?: IntakeAnalysisPhase | null } | null | undefined, action: string | null) {
  return !record?.analysisPhase && isStageActionAllowed(record?.stageActions, action)
}

/** 阶段按钮置灰时的悬停提示：没有阶段操作权限，或者当前由别人处理（按动作取处理人，回退、暂停、关闭可能与下一步不同）。 */
function stageActionBlockHint(
  record: { stageActions?: IntakeStageActions | null; analysisPhase?: IntakeAnalysisPhase | null } | null | undefined,
  action?: string | null,
) {
  if (record?.analysisPhase) return analysisLabel(record.analysisPhase) + '，请稍后再操作'
  if (!canOperateStage.value) return '没有需求阶段操作权限'
  return formatStageHandlerHint(record?.stageActions, action) || '当前阶段不由你处理'
}

function canCloseDemand(record: IntakeDetail | IntakeSummary | null) {
  return Boolean(canOperateStage.value && isDemandActive(record) && stageActionAllowed(record, STAGE_ACTION_CLOSE))
}

function canPauseDemand(record: IntakeDetail | IntakeSummary | null) {
  return Boolean(canOperateStage.value && isDemandActive(record) && stageActionAllowed(record, STAGE_ACTION_PAUSE))
}

function canResumeDemand(record: IntakeDetail | IntakeSummary | null) {
  return Boolean(canOperateStage.value && record?.demandStatus === '已暂停' && stageActionAllowed(record, STAGE_ACTION_RESUME))
}

function openCloseDemandDialog(row: IntakeSummary) {
  if (!canCloseDemand(row)) {
    ElMessage.warning(stageActionAllowed(row, STAGE_ACTION_CLOSE) ? '当前需求不允许关闭' : stageActionBlockHint(row, STAGE_ACTION_CLOSE))
    return
  }
  closeDemandTarget.value = row
  closeDemandForm.closeReason = ''
  closeDemandForm.occurredAt = normalizePickerDateValue(new Date().toISOString())
  closeDemandVisible.value = true
}

function resetCloseDemandDialog() {
  closeDemandTarget.value = null
  closeDemandForm.closeReason = ''
  closeDemandForm.occurredAt = ''
}

async function submitCloseDemand() {
  if (!closeDemandTarget.value) {
    return
  }
  if (!closeDemandForm.closeReason.trim()) {
    ElMessage.warning('请输入关闭原因')
    return
  }
  closeDemandSubmitting.value = true
  try {
    const targetId = closeDemandTarget.value.id
    const detail = await advanceIntakeStage(targetId, {
      action: 'CLOSE_REQUIREMENT',
      closeReason: closeDemandForm.closeReason.trim(),
      occurredAt: closeDemandForm.occurredAt || undefined,
    })
    if (selectedDetail.value?.id === targetId) {
      selectedDetail.value = detail
    }
    closeDemandVisible.value = false
    ElMessage.success('需求已终止关闭')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '关闭需求失败'))
    console.error(error)
  } finally {
    closeDemandSubmitting.value = false
  }
}

function openPauseDemandDialog(row: IntakeSummary) {
  if (!canPauseDemand(row)) {
    ElMessage.warning(stageActionAllowed(row, STAGE_ACTION_PAUSE) ? '当前需求不允许暂停' : stageActionBlockHint(row, STAGE_ACTION_PAUSE))
    return
  }
  pauseDemandTarget.value = row
  pauseDemandForm.reason = ''
  pauseDemandForm.pauseDate = todayIsoDate()
  pauseDemandVisible.value = true
}

function resetPauseDemandDialog() {
  pauseDemandTarget.value = null
  pauseDemandForm.reason = ''
  pauseDemandForm.pauseDate = ''
}

async function submitPauseDemand() {
  if (!pauseDemandTarget.value) {
    return
  }
  if (!pauseDemandForm.reason.trim()) {
    ElMessage.warning('请输入暂停原因')
    return
  }
  if (!pauseDemandForm.pauseDate) {
    ElMessage.warning('请选择暂停日期')
    return
  }
  pauseDemandSubmitting.value = true
  try {
    const targetId = pauseDemandTarget.value.id
    const detail = await pauseIntakeDemand(targetId, {
      reason: pauseDemandForm.reason.trim(),
      pauseDate: pauseDemandForm.pauseDate,
    })
    if (selectedDetail.value?.id === targetId) {
      selectedDetail.value = detail
    }
    pauseDemandVisible.value = false
    ElMessage.success('需求已暂停')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '暂停需求失败'))
    console.error(error)
  } finally {
    pauseDemandSubmitting.value = false
  }
}

async function resumeDemandFromRow(row: IntakeSummary) {
  if (!canResumeDemand(row)) {
    ElMessage.warning(stageActionAllowed(row, STAGE_ACTION_RESUME) ? '当前需求不允许恢复' : stageActionBlockHint(row, STAGE_ACTION_RESUME))
    return
  }
  try {
    await ElMessageBox.confirm('确认恢复该需求到暂停前状态？', '恢复需求', {
      type: 'warning',
      confirmButtonText: '确认恢复',
      cancelButtonText: '取消',
    })
    const detail = await resumeIntakeDemand(row.id)
    if (selectedDetail.value?.id === row.id) {
      selectedDetail.value = detail
    }
    ElMessage.success('需求已恢复')
    await loadIntakeRecords()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      ElMessage.error(resolveErrorMessage(error, '恢复需求失败'))
      console.error(error)
    }
  }
}

function resolveActionForRow(row: IntakeSummary) {
  if (!canOperateStage.value || row.analysisPhase) {
    return null
  }
  if (isOperationsDemand(row.requirementType)) {
    switch (row.demandStatus) {
      case '已收录':
        return 'CONFIRM_RECORDED'
      case '待澄清':
        return 'CONFIRM_CLARIFICATION'
      case '待处理':
        return 'START_PROCESSING'
      case '处理中':
        return 'SUBMIT_ACCEPTANCE'
      case '待验收':
        return 'CONFIRM_ACCEPTANCE'
      default:
        return null
    }
  }
  switch (row.demandStatus) {
    case '已收录':
      return 'START_CLARIFICATION'
    case '待澄清':
      return 'CONFIRM_CLARIFICATION'
    case '待评估':
      return 'COMPLETE_EVALUATION'
    case '待排期':
      return 'CONFIRM_SCHEDULING'
    case '待设计':
      return 'CONFIRM_DESIGN'
    case '开发中':
    case '开发完成':
      return 'SUBMIT_TESTING'
    case '测试中':
      return 'PASS_TESTING'
    case '待上线':
      return 'CONFIRM_RELEASE'
    case '待验收':
      return 'CONFIRM_ACCEPTANCE'
    default:
      return null
  }
}

function resolveActionLabel(action: string | null) {
  switch (action) {
    case 'START_CLARIFICATION':
      return '开始澄清'
    case 'CONFIRM_RECORDED':
      return '确认收录'
    case 'CONFIRM_CLARIFICATION':
      return '澄清完成'
    case 'START_PROCESSING':
      return '开始处理'
    case 'SUBMIT_ACCEPTANCE':
      return '提交验收'
    case 'COMPLETE_EVALUATION':
      return '去评估'
    case 'CONFIRM_SCHEDULING':
      return '排期确认'
    case 'CONFIRM_DESIGN':
      return '设计完成'
    case 'SUBMIT_TESTING':
      return '提交测试'
    case 'PASS_TESTING':
      return '测试通过'
    case 'CONFIRM_ACCEPTANCE':
      return '验收通过'
    case 'CONFIRM_RELEASE':
      return '确认上线'
    case 'CLOSE_REQUIREMENT':
      return '关闭需求'
    default:
      return ''
  }
}

function resolveTaskTypeLabel(type: string | null | undefined) {
  switch (type) {
    case 'CODE_CHANGE':
      return '代码改造'
    case 'CONFIG_CHANGE':
      return '配置变更'
    case 'DATA_CHANGE':
      return '数据变更'
    case 'SQL_SCRIPT':
      return 'SQL脚本'
    case 'OPS_ACTION':
      return '运维操作'
    case 'VERIFY':
      return '验证项'
    case 'UNKNOWN':
      return '待确认'
    default:
      return '-'
  }
}

function resolveTaskTypeTagType(type: string | null | undefined) {
  switch (type) {
    case 'CODE_CHANGE':
      return ''
    case 'CONFIG_CHANGE':
      return 'warning'
    case 'DATA_CHANGE':
    case 'SQL_SCRIPT':
      return 'success'
    case 'VERIFY':
      return 'info'
    case 'OPS_ACTION':
      return 'danger'
    default:
      return 'info'
  }
}

function resolveConfidenceLabel(confidence: string | null | undefined) {
  switch (confidence) {
    case 'HIGH':
      return '高'
    case 'MEDIUM':
      return '中'
    case 'LOW':
      return '低'
    default:
      return '-'
  }
}

function resetStageActionForm() {
  stageActionForm.action = ''
  stageActionForm.plannedDueDate = ''
  stageActionForm.plannedDevelopmentStartDate = ''
  stageActionForm.plannedTestingStartDate = ''
  stageActionForm.plannedReleaseDate = ''
  stageActionForm.actualEffort = ''
  stageActionForm.actualCompletedTime = ''
  stageActionForm.scheduledAcceptanceDate = ''
  stageActionForm.actualTestingEffort = ''
  stageActionForm.actualTestingCompletedDate = ''
  stageActionForm.acceptanceTime = ''
  stageActionForm.occurredAt = normalizePickerDateValue(new Date().toISOString())
  Object.assign(stageActionForm, initialAnalysisChoices())
  stageActionForm.aiDevelopmentEnabled = true
  stageActionForm.projectGroup = ''
}

async function openStageActionDialog(row: IntakeSummary) {
  const action = resolveActionForRow(row)
  if (!action) {
    ElMessage.warning('当前阶段没有可执行的推进动作')
    return
  }
  if (!stageActionAllowed(row, action)) {
    ElMessage.warning(stageActionBlockHint(row, action))
    return
  }
  stageActionRow.value = row
  resetStageActionForm()
  stageActionForm.action = action
  if (action === 'COMPLETE_EVALUATION') {
    if (row.requirementType === '研发需求') {
      stageActionVisible.value = true
      stageActionForm.projectGroup = ''
      const analysis = await loadDevelopmentAnalysis(row.id, { clearBeforeLoad: true })
      if (analysis?.draft) {
        const draft = analysis.draft
        stageActionForm.projectGroup = resolveDevelopmentProjectGroup()
        stageActionForm.plannedDueDate = normalizePickerDateValue(draft.plannedDueDate || row.plannedDueDate)
      }
      ensureManualDevelopmentDraft()
      await loadDevelopmentTaskOptions()
      return
    }
  }
  if (action === 'SUBMIT_TESTING' || action === 'SUBMIT_ACCEPTANCE') {
    stageActionForm.actualEffort = cleanBusinessValue(row.actualEffort)
    stageActionForm.actualCompletedTime = normalizePickerDateValue(row.actualCompletedTime) || normalizePickerDateValue(new Date().toISOString())
  }
  if (action === 'SUBMIT_TESTING') {
    submitTestReview.value = null
    submitTestForceConfirm.value = false
    submitTestAiReviewEnabled.value = false
    submitTestZentaoEnabled.value = true
    submitTestJenkinsEnabled.value = false
    deploymentSelection.value = null
    jenkinsSwitchTouched.value = false
    testTaskReceipt.value = null
    receiptRefresh.value++
    // 提测确认的测试负责人：需求上已有（需求单的质量负责人、企微表单的质量负责人）时预填，仍可改。
    submitTestOwnerUserName.value = row.testOwnerUserName || ''
    const environments = submitTestEnvironmentOptions()
    submitTestEnvironmentCode.value = environments.includes('TEST') ? 'TEST' : (environments[0] ?? '')
    try {
      const review = await fetchSubmitTestReview(row.id)
      if (stageActionRow.value?.id !== row.id) return
      submitTestReview.value = review
      const saved = review?.jenkinsEnvironmentCode?.toUpperCase()
      if (saved && environments.includes(saved)) submitTestEnvironmentCode.value = saved
    } catch (error) {
      console.error(error)
    }
  }
  if (action === 'PASS_TESTING') {
    stageActionForm.actualEffort = cleanBusinessValue(row.actualEffort)
    stageActionForm.scheduledAcceptanceDate = normalizePickerDateValue(row.scheduledAcceptanceDate) || normalizePickerDateValue(new Date().toISOString())
    stageActionForm.actualTestingEffort = cleanBusinessValue(row.actualTestingEffort)
    stageActionForm.actualTestingCompletedDate = normalizePickerDateValue(row.actualTestingCompletedDate) || normalizePickerDateValue(new Date().toISOString())
  }
  if (action === 'CONFIRM_ACCEPTANCE') {
    stageActionForm.acceptanceTime = normalizePickerDateValue(row.acceptanceTime) || normalizePickerDateValue(new Date().toISOString())
  }
  if (action === 'CONFIRM_SCHEDULING' && selectedDetail.value?.id === row.id) {
    stageActionForm.plannedDevelopmentStartDate = normalizePickerDateValue(selectedDetail.value.structuredData?.plannedDevelopmentStartDate) || todayPickerDate()
    stageActionForm.plannedTestingStartDate = normalizePickerDateValue(selectedDetail.value.structuredData?.plannedTestingStartDate)
    stageActionForm.plannedReleaseDate = normalizePickerDateValue(selectedDetail.value.structuredData?.plannedReleaseDate)
  } else if (action === 'CONFIRM_SCHEDULING') {
    stageActionForm.plannedDevelopmentStartDate = normalizePickerDateValue(row.plannedDevelopmentStartDate) || todayPickerDate()
    stageActionForm.plannedTestingStartDate = normalizePickerDateValue(row.plannedTestingStartDate)
    stageActionForm.plannedReleaseDate = normalizePickerDateValue(row.plannedReleaseDate)
  }
  stageActionVisible.value = true
}

/** 提测完成提示：按「是否提禅道测试单 × 是否触发 Jenkins 构建」组合文案。 */
function submitTestResultMessage() {
  const parts: string[] = []
  if (submitTestZentaoEnabled.value) parts.push('已关联禅道测试单')
  if (submitTestJenkinsEnabled.value) parts.push(`已登记 ${deploymentSelection.value?.count} 个系统，可在详情跟踪发布`)
  return parts.length ? `提测完成：${parts.join('，')}` : '提测完成'
}

async function submitStageAction() {
  if (!stageActionRow.value || !stageActionForm.action) {
    return
  }
  const actualEffort = cleanBusinessValue(stageActionForm.actualEffort)
  const actualTestingEffort = cleanBusinessValue(stageActionForm.actualTestingEffort)
  if (['SUBMIT_TESTING', 'PASS_TESTING'].includes(stageActionForm.action)) {
    if (!actualEffort) {
      ElMessage.warning('请填写实际开发工时')
      return
    }
    if (parseEffortHours(actualEffort) === null) {
      ElMessage.warning('实际开发工时格式不正确，请输入如 8h 或 1d')
      return
    }
  }
  if (stageActionForm.action === 'SUBMIT_TESTING') {
    if (!stageActionForm.occurredAt) {
      ElMessage.warning('请选择实际提测日期')
      return
    }
    if (!stageActionForm.actualCompletedTime) {
      ElMessage.warning('请选择实际开发完成日期')
      return
    }
  }
  if (stageActionForm.action === 'SUBMIT_ACCEPTANCE' && actualEffort && parseEffortHours(actualEffort) === null) {
    ElMessage.warning('实际工时格式不正确，请输入如 8h 或 1d')
    return
  }
  if (stageActionForm.action === 'PASS_TESTING') {
    if (!stageActionForm.scheduledAcceptanceDate) {
      ElMessage.warning('请选择预约验收日期')
      return
    }
    if (!actualTestingEffort) {
      ElMessage.warning('请填写实际测试工时')
      return
    }
    if (parseEffortHours(actualTestingEffort) === null) {
      ElMessage.warning('实际测试工时格式不正确，请输入如 8h 或 1d')
      return
    }
    if (!stageActionForm.actualTestingCompletedDate) {
      ElMessage.warning('请选择实际测试完成日期')
      return
    }
  }
  if (stageActionForm.action === 'CONFIRM_ACCEPTANCE' && !stageActionForm.acceptanceTime) {
    ElMessage.warning('请选择实际验收日期')
    return
  }
  if (stageActionForm.action === 'CONFIRM_RELEASE' && !stageActionForm.occurredAt) {
    ElMessage.warning('请选择实际上线日期')
    return
  }
  if (
    stageActionForm.action === 'CONFIRM_SCHEDULING'
    && stageActionForm.plannedDevelopmentStartDate
    && stageActionForm.plannedTestingStartDate
    && stageActionForm.plannedTestingStartDate < stageActionForm.plannedDevelopmentStartDate
  ) {
    ElMessage.warning('预估提测日期不能早于预估开发日期')
    return
  }
  if (
    stageActionForm.action === 'CONFIRM_SCHEDULING'
    && stageActionForm.plannedTestingStartDate
    && stageActionForm.plannedReleaseDate
    && stageActionForm.plannedReleaseDate < stageActionForm.plannedTestingStartDate
  ) {
    ElMessage.warning('预估上线日期不能早于预估提测日期')
    return
  }
  stageSubmitting.value = true
  try {
    if (stageActionForm.action === 'SUBMIT_TESTING') {
      if (!submitTestOwnerUserName.value.trim()) {
        ElMessage.warning('请选择测试负责人')
        return
      }
      if (!submitTestEnvironmentCode.value) {
        ElMessage.warning('请选择测试环境')
        return
      }
      if (submitTestJenkinsEnabled.value && !deploymentSelection.value?.requests.length) {
        ElMessage.warning(deploymentSelection.value?.error || '请先选择测试发布目标或关闭 Jenkins 构建')
        return
      }
      if (submitTestZentaoEnabled.value && ['SENDING', 'UNKNOWN'].includes(testTaskReceipt.value?.state ?? '')) {
        ElMessage.warning('请先核实禅道建单结果，或关闭本次提单')
        return
      }
      await confirmSubmitTest(stageActionRow.value.id, {
        testOwnerUserName: submitTestOwnerUserName.value.trim(),
        environmentCode: submitTestEnvironmentCode.value,
        forceConfirm: submitTestForceConfirm.value,
        skipAiReview: !submitTestAiReviewEnabled.value,
        createZentaoTestTask: submitTestZentaoEnabled.value,
        triggerJenkins: submitTestJenkinsEnabled.value,
        actualEffort: actualEffort || undefined,
        actualCompletedTime: stageActionForm.actualCompletedTime || undefined,
        occurredAt: stageActionForm.occurredAt || undefined,
        testDeployments: submitTestJenkinsEnabled.value ? deploymentSelection.value?.requests : undefined,
      })
      stopSubmitTestPolling()
      stageActionVisible.value = false
      ElMessage.success(submitTestResultMessage())
      await loadIntakeRecords()
      if (selectedDetail.value?.id === stageActionRow.value.id) {
        try {
          await refreshSelectedDetail(stageActionRow.value.id)
        } catch (error) {
          console.error(error)
        }
      }
      return
    }
    const payload = {
      action: stageActionForm.action,
      plannedDueDate: stageActionForm.plannedDueDate || undefined,
      plannedDevelopmentStartDate: stageActionForm.plannedDevelopmentStartDate || undefined,
      plannedTestingStartDate: stageActionForm.plannedTestingStartDate || undefined,
      plannedReleaseDate: stageActionForm.plannedReleaseDate || undefined,
      actualEffort: actualEffort || undefined,
      actualCompletedTime: stageActionForm.actualCompletedTime || undefined,
      scheduledAcceptanceDate: stageActionForm.scheduledAcceptanceDate || undefined,
      actualTestingEffort: actualTestingEffort || undefined,
      actualTestingCompletedDate: stageActionForm.actualTestingCompletedDate || undefined,
      acceptanceTime: stageActionForm.acceptanceTime || undefined,
      occurredAt: stageActionForm.occurredAt || undefined,
      ...analysisChoicesForStage(stageActionForm.action, stageActionForm),
      aiDevelopmentEnabled: stageActionForm.action === 'CONFIRM_DESIGN'
        ? stageActionForm.aiDevelopmentEnabled
        : undefined,
    }
    // REQ-e28a2785：「测试通过」先过测试门禁；被拦且能放行的，问一句理由随请求提交
    let testWaiverReason: string | undefined
    if (stageActionForm.action === 'PASS_TESTING') {
      const waiver = await requestTestWaiver(stageActionRow.value.id)
      if (waiver.kind === 'STOPPED') return
      testWaiverReason = waiver.kind === 'WAIVED' ? waiver.reason : undefined
    }
    const detail = await advanceIntakeStage(stageActionRow.value.id, { ...payload, testWaiverReason })
    if (detail.analysisPhase) markAnalysisStarted(detail.id, detail.analysisPhase)
    if (selectedDetail.value?.id === detail.id) {
      selectedDetail.value = detail
      if (isDevelopmentRequirement(detail)) {
        if (stageActionForm.action === 'START_CLARIFICATION' && stageActionForm.aiClarificationEnabled) {
          await loadClarificationAnalysis(detail.id, { expectedDetailId: detail.id, clearBeforeLoad: true })
        }
        if (stageActionForm.action === 'CONFIRM_CLARIFICATION') {
          await loadDevelopmentAnalysis(detail.id, { expectedDetailId: detail.id, clearBeforeLoad: true })
        }
      }
    }
    stageActionVisible.value = false
    ElMessage.success(analysisLabel(detail.analysisPhase) || '需求已进入' + detail.demandStatus)
    await loadIntakeRecords()
  } catch (error) {
    if (stageActionForm.action === 'SUBMIT_TESTING') receiptRefresh.value++
    ElMessage.error(resolveErrorMessage(error, '推进需求阶段失败'))
    console.error(error)
  } finally {
    stageSubmitting.value = false
  }
}

async function submitZentaoLink() {
  if (!selectedDetail.value) {
    return
  }
  const intakeId = selectedDetail.value.id
  zentaoSubmitting.value = true
  try {
    const detail = await updateIntakeZentaoLink(intakeId, zentaoForm.url)
    if (!selectedDetail.value || selectedDetail.value.id !== intakeId) {
      return
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    ElMessage.success('禅道地址已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存禅道地址失败'))
    console.error(error)
  } finally {
    zentaoSubmitting.value = false
  }
}

async function submitDevelopmentBranch() {
  if (!selectedDetail.value) {
    return
  }
  const branchName = developmentBranchForm.name.trim()
  if (!branchName) {
    ElMessage.warning('请输入研发分支')
    return
  }
  const intakeId = selectedDetail.value.id
  developmentBranchSubmitting.value = true
  try {
    const detail = await updateIntakeDevelopmentBranch(intakeId, branchName)
    if (!selectedDetail.value || selectedDetail.value.id !== intakeId) {
      return
    }
    selectedDetail.value = detail
    syncDevelopmentForms(detail)
    ElMessage.success('研发分支已保存')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存研发分支失败'))
    console.error(error)
  } finally {
    developmentBranchSubmitting.value = false
  }
}

async function copyDevelopmentBranch(branchName: string | null) {
  const normalizedBranchName = branchName?.trim()
  if (!normalizedBranchName) {
    ElMessage.warning('当前需求没有研发分支')
    return
  }
  try {
    await copyTextToClipboard(normalizedBranchName)
    ElMessage.success('研发分支已复制')
  } catch {
    ElMessage.error('复制研发分支失败')
  }
}

async function copyRequirementValue(label: string, value: string | null | undefined) {
  const normalizedValue = value?.trim()
  if (!normalizedValue) {
    ElMessage.warning(`当前需求没有${label}`)
    return
  }
  try {
    await copyTextToClipboard(normalizedValue)
    ElMessage.success(`${label}已复制`)
  } catch {
    ElMessage.error(`${label}复制失败`)
  }
}

function openExternalLink(url: string | null) {
  const normalizedUrl = url?.trim()
  if (!normalizedUrl) {
    ElMessage.warning('请先填写禅道地址')
    return
  }
  window.open(normalizedUrl, '_blank', 'noopener,noreferrer')
}

type DevelopmentCollaborationSource = Pick<
  IntakeSummary,
  'requirementName' | 'approvalCode' | 'developmentBranchName' | 'zentaoUrl'
>

function buildDevelopmentCollaborationInfo(source: DevelopmentCollaborationSource) {
  const requirementName = cleanBusinessValue(source.requirementName) || '-'
  const approvalCode = cleanBusinessValue(source.approvalCode) || '-'
  const branchName = cleanBusinessValue(source.developmentBranchName) || '-'
  const zentaoUrl = cleanBusinessValue(source.zentaoUrl) || '-'
  return `需求名称：${requirementName}\n审批编号：${approvalCode}\n研发分支：${branchName}\n禅道地址：${zentaoUrl}`
}

async function copyDevelopmentCollaborationInfo(source?: DevelopmentCollaborationSource | null) {
  const structuredData = source || selectedDetail.value?.structuredData
  if (!structuredData) {
    ElMessage.warning('当前需求没有研发协同信息')
    return
  }
  try {
    await copyTextToClipboard(buildDevelopmentCollaborationInfo(structuredData))
    ElMessage.success('研发协同信息已复制')
  } catch {
    ElMessage.error('复制研发协同信息失败')
  }
}

async function copyTextToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'readonly')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.select()
  const succeeded = document.execCommand('copy')
  document.body.removeChild(textarea)
  if (!succeeded) {
    throw new Error('execCommand copy failed')
  }
}

async function generateSqlDraft() {
  if (!selectedDetail.value) {
    return
  }
  sqlDraftSubmitting.value = true
  try {
    const detail = await generateIntakeSqlDraft(selectedDetail.value.id)
    selectedDetail.value = detail
    ElMessage.success('SQL 草稿已生成，请人工确认后再执行')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '生成 SQL 草稿失败'))
    console.error(error)
  } finally {
    sqlDraftSubmitting.value = false
  }
}

function clarificationItems(type: 'QUESTION' | 'RISK') {
  return (clarificationAnalysis.value?.items || []).filter((item) => item.itemType === type)
}

function resolveClarificationStatusLabel(status: string | null | undefined) {
  switch (status) {
    case 'PENDING':
      return '排队中'
    case 'RUNNING':
      return '分析中'
    case 'DRAFT':
      return '待处理'
    case 'FAILED':
      return '失败'
    case 'CONFIRMED':
      return '已确认'
    default:
      return '未开始'
  }
}

function resolveClarificationItemStatusLabel(item: IntakeClarificationItem) {
  if (item.status === 'RESPONDED') {
    return '已回复'
  }
  if (item.status === 'ACKNOWLEDGED') {
    return '已确认'
  }
  return '待处理'
}

function resolveClarificationItemStatusType(item: IntakeClarificationItem) {
  return item.status === 'PENDING' ? 'warning' : 'success'
}

function clarificationReplyKey(item: IntakeClarificationItem) {
  return `${item.itemType}:${item.index}`
}

function isClarificationInProgress(analysis: IntakeClarificationAnalysisResponse | null | undefined) {
  return isAnalysisRunInProgress(analysis?.status, analysis?.retryable)
}

const clarificationRounds = computed<IntakeClarificationAnalysisResponse[]>(() => {
  const rounds: IntakeClarificationAnalysisResponse[] = []
  if (clarificationAnalysis.value) {
    rounds.push(clarificationAnalysis.value)
  }
  for (const run of clarificationHistory.value) {
    if (!clarificationAnalysis.value || run.id !== clarificationAnalysis.value.id) {
      rounds.push(run)
    }
  }
  return rounds
})

const AI_STATUS_VISUALS: Record<string, { icon: unknown; tone: string; spin?: boolean }> = {
  PENDING: { icon: Clock, tone: 'info' },
  RUNNING: { icon: Loading, tone: 'primary', spin: true },
  DRAFT: { icon: EditPen, tone: 'warning' },
  CONFIRMED: { icon: CircleCheckFilled, tone: 'success' },
  FAILED: { icon: CircleCloseFilled, tone: 'danger' },
}

function aiStatusVisual(status: string | null | undefined) {
  return AI_STATUS_VISUALS[status || ''] || { icon: Clock, tone: 'info' }
}

function resolveClarificationRunStatusType(status: string | null | undefined) {
  switch (status) {
    case 'FAILED':
      return 'danger'
    case 'CONFIRMED':
      return 'success'
    case 'DRAFT':
      return 'primary'
    case 'RUNNING':
      return 'warning'
    default:
      return 'info'
  }
}

function clarifyRoundFinishedText(run: IntakeClarificationAnalysisResponse) {
  if (run.finishedAt) {
    return formatClarificationTime(run.finishedAt)
  }
  return run.status === 'DRAFT' || run.status === 'CONFIRMED' || run.status === 'FAILED'
    ? formatClarificationTime(run.updatedAt)
    : '进行中'
}

function clarificationHistoryItems(run: IntakeClarificationAnalysisResponse | null | undefined, type: 'QUESTION' | 'RISK') {
  return (run?.items || []).filter((item) => item.itemType === type)
}

const clarificationRoundDialogVisible = ref(false)
const clarificationRoundDialogId = ref<number | null>(null)

const clarificationRoundDialogRun = computed<IntakeClarificationAnalysisResponse | null>(() => {
  if (clarificationRoundDialogId.value == null) {
    return null
  }
  return clarificationRounds.value.find((run) => run.id === clarificationRoundDialogId.value) || null
})

const clarificationRoundDialogTitle = computed(() => {
  const run = clarificationRoundDialogRun.value
  if (!run) {
    return '澄清记录详情'
  }
  const index = clarificationRounds.value.findIndex((item) => item.id === run.id)
  const roundLabel = index >= 0 ? `第 ${clarificationRounds.value.length - index} 轮` : ''
  return `${roundLabel}澄清记录 · ${resolveClarificationStatusLabel(run.status)}`
})

function openClarificationRoundDialog(run: IntakeClarificationAnalysisResponse) {
  clarificationRoundDialogId.value = run.id
  clarificationRoundDialogVisible.value = true
}

function isClarificationRoundLatest(run: IntakeClarificationAnalysisResponse) {
  return clarificationAnalysis.value?.id === run.id
}

function runStartedText(run: IntakeClarificationAnalysisResponse) {
  return formatClarificationTime(run.startedAt || run.createdAt)
}

function formatClarificationTime(value: string | null | undefined) {
  if (!value) {
    return '—'
  }
  return value.replace('T', ' ').replace(/\.\d+$/, '')
}

function isAnalysisRunInProgress(status: string | null | undefined, retryable?: boolean) {
  return (status === 'PENDING' || status === 'RUNNING') && retryable !== true
}

async function loadClarificationHistory(id: number) {
  try {
    const version = clarificationAnalysisRequestToken
    const history = await fetchClarificationAnalysisHistory(id)
    if (version === clarificationAnalysisRequestToken && selectedDetail.value?.id === id) clarificationHistory.value = history
  } catch (error) {
    console.error(error)
  }
}

async function runClarificationAnalysis() {
  if (!selectedDetail.value) {
    return
  }
  const id = selectedDetail.value.id
  if (detailPhase.value || clarificationAnalysisSubmitting.value) return
  clarificationAnalysisSubmitting.value = true
  try {
    const run = await startClarificationAnalysis(id)
    if (isClarificationInProgress(run)) markAnalysisStarted(id, 'CLARIFICATION')
    if (selectedDetail.value?.id !== id) return
    clarificationAnalysisRequestToken++
    clarificationAnalysis.value = run
    ElMessage.success('已提交需求澄清分析')
    loadClarificationHistory(id)
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '提交需求澄清分析失败'))
    console.error(error)
  } finally {
    clarificationAnalysisSubmitting.value = false
  }
}

async function saveClarificationReply(item: IntakeClarificationItem) {
  if (!selectedDetail.value) {
    return
  }
  if (item.itemType === 'QUESTION' && !cleanBusinessValue(item.responseText)) {
    ElMessage.warning('请先填写回复内容')
    return
  }
  const key = clarificationReplyKey(item)
  clarificationReplySubmittingKey.value = key
  try {
    clarificationAnalysis.value = await replyClarificationItem(selectedDetail.value.id, {
      itemType: item.itemType,
      itemIndex: item.index,
      responseText: cleanNullableBusinessValue(item.responseText),
    })
    ElMessage.success(item.itemType === 'QUESTION' ? '回复已保存' : '风险已确认')
    loadClarificationHistory(selectedDetail.value.id)
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存澄清项失败'))
    console.error(error)
  } finally {
    clarificationReplySubmittingKey.value = ''
  }
}

async function handleDelete(row: IntakeSummary) {
  try {
    await ElMessageBox.confirm(
      `删除后该需求将不再出现在需求管理列表中。是否删除“${intakeTitle(row)}”？`,
      '删除需求',
      {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }

  try {
    await deleteIntake(row.id)
    if (selectedDetail.value?.id === row.id) {
      detailVisible.value = false
      selectedDetail.value = null
    }
    ElMessage.success('需求已删除')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '删除需求失败'))
    console.error(error)
  }
}

async function openRequirementFolder(row: IntakeSummary) {
  requirementFolderOpeningId.value = row.id
  try {
    const result = await openIntakeRequirementFolder(row.id)
    ElMessage.success(`已打开需求文件：${result.folderPath}`)
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '打开需求文件失败'))
    console.error(error)
  } finally {
    requirementFolderOpeningId.value = null
  }
}

async function openDevelopmentPlanFolder(row: IntakeSummary) {
  developmentPlanFolderOpeningId.value = row.id
  try {
    const result = await openIntakeDevelopmentPlanFolder(row.id)
    ElMessage.success(`已打开开发方案：${result.folderPath}`)
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '打开开发方案失败'))
    console.error(error)
  } finally {
    developmentPlanFolderOpeningId.value = null
  }
}

function canGenerateSqlDraft(detail: IntakeDetail | null) {
  return canOperateAi.value && !detail?.analysisPhase && detail?.structuredData?.requirementType === '数据提取/运维'
}

function deliveryDataAttachments(detail: IntakeDetail | null) {
  return (detail?.attachments || []).filter((item) => item.category === '数据文件')
}

function ensureManualDevelopmentDraft() {
  if (developmentAnalysis.value?.draft || developmentBusy()) {
    return
  }
  const intakeId = currentDevelopmentContextIntakeId()
  const detail = currentDevelopmentContextDetail()
  const row = currentDevelopmentContextRow()
  const structuredData = detail?.structuredData
  const projectGroup = resolveDevelopmentProjectGroup()
  stageActionForm.projectGroup = projectGroup
  developmentAnalysis.value = {
    id: 0,
    intakeId,
    status: 'DRAFT',
    message: '人工录入研发任务草稿',
    retryable: true,
    startedAt: null,
    finishedAt: null,
    draft: {
      status: 'DRAFT',
      businessLine: projectGroup,
      projectGroup,
      projectId: null,
      projectName: null,
      repositoryUrl: null,
      requirementRawPath: null,
      requirementWikiPath: null,
      requirementWikiUrl: null,
      summary: structuredData?.requirementSummary || structuredData?.requirementName || '人工录入研发任务草稿',
      requirementChangePoints: [],
      impactedModules: [],
      risks: [],
      questions: [],
      developerPool: [],
      workItems: [],
      totalEstimatedEffort: null,
      developmentEstimatedEffort: null,
      testingEstimatedEffort: null,
	      plannedDueDate: null,
      plannedDevelopmentStartDate: null,
      plannedTestingStartDate: null,
      plannedTestingEndDate: null,
      plannedReleaseDate: null,
	      zentaoSyncStatus: 'RESERVED',
      zentaoSyncMessage: '禅道同步接口已预留，当前不会调用禅道。',
      generatedAt: new Date().toISOString(),
      generator: 'manual',
      sddDocuments: null,
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function parseEffortHours(value: string | null | undefined) {
  const normalized = value?.trim()
  if (!normalized) {
    return null
  }
  const matcher = normalized.match(/^([0-9]+(?:\.[0-9]+)?)\s*(d|day|days|天|人天|工作日|h|hour|hours|小时)?$/i)
  if (!matcher) {
    return null
  }
  const amount = Number(matcher[1])
  if (!Number.isFinite(amount)) {
    return null
  }
  const unit = (matcher[2] || 'h').toLowerCase()
  return ['d', 'day', 'days', '天', '人天', '工作日'].includes(unit) ? amount * 8 : amount
}

function formatEffortHours(hours: number) {
  return `${Number(hours.toFixed(2)).toString()}h`
}

function sumWorkItemEffortHours() {
  const workItems = developmentAnalysis.value?.draft?.workItems || []
  let total = 0
  let hasEffort = false
  for (const item of workItems) {
    const hours = parseEffortHours(item.estimatedEffort)
    if (hours === null) {
      continue
    }
    total += hours
    hasEffort = true
  }
  return hasEffort ? total : null
}

function syncDevelopmentTotalEffort() {
  const draft = developmentAnalysis.value?.draft
  if (!draft) {
    return
  }
  const developmentHours = sumWorkItemEffortHours()
  const testingHours = parseEffortHours(draft.testingEstimatedEffort)
  draft.totalEstimatedEffort = developmentHours === null && testingHours === null
    ? null
    : formatEffortHours((developmentHours || 0) + (testingHours || 0))
  draft.developmentEstimatedEffort = developmentHours === null ? null : formatEffortHours(developmentHours)
}

function deleteDevelopmentWorkItem(index: number) {
  if (!canEditDevelopmentDraft()) {
    ElMessage.warning('当前需求不允许调整研发任务')
    return
  }
  developmentAnalysis.value?.draft?.workItems.splice(index, 1)
  syncDevelopmentTotalEffort()
}

function addDevelopmentWorkItem() {
  if (!canEditDevelopmentDraft()) {
    ElMessage.warning('当前需求不允许调整研发任务')
    return
  }
  ensureManualDevelopmentDraft()
  const draft = developmentAnalysis.value?.draft
  if (!draft) {
    return
  }
  draft.workItems.push({
    title: `新增任务项 ${draft.workItems.length + 1}`,
    description: null,
    requirementChangePoint: null,
    taskType: null,
    targetResources: [],
    changePoints: [],
    systemTags: [],
    evidenceRefs: [],
    confidence: null,
    moduleName: null,
    relatedFiles: [],
    estimatedEffort: null,
    ownerUserName: null,
    priority: null,
    plannedStartDate: null,
    plannedEndDate: null,
    dependency: null,
    risk: null,
  })
}

function buildDevelopmentDraftItems() {
  const workItems = developmentAnalysis.value?.draft?.workItems || []
  return workItems.map((item) => ({
    title: cleanBusinessValue(item.title) || cleanBusinessValue(item.description),
    description: cleanNullableBusinessValue(item.description),
    requirementChangePoint: cleanNullableBusinessValue(item.requirementChangePoint),
    taskType: cleanNullableBusinessValue(item.taskType),
    targetResources: sanitizeStringList(item.targetResources),
    changePoints: sanitizeStringList(item.changePoints),
    systemTags: sanitizeStringList(item.systemTags),
    evidenceRefs: sanitizeStringList(item.evidenceRefs),
    confidence: cleanNullableBusinessValue(item.confidence),
    moduleName: cleanNullableBusinessValue(item.moduleName),
    relatedFiles: sanitizeStringList(item.relatedFiles),
    estimatedEffort: cleanNullableBusinessValue(item.estimatedEffort),
    ownerUserName: cleanNullableBusinessValue(item.ownerUserName),
    priority: cleanNullableBusinessValue(item.priority),
    plannedStartDate: cleanNullableBusinessValue(item.plannedStartDate),
    plannedEndDate: cleanNullableBusinessValue(item.plannedEndDate),
    dependency: cleanNullableBusinessValue(item.dependency),
    risk: cleanNullableBusinessValue(item.risk),
  }))
}

function validateDevelopmentDraftItems(workItems: ReturnType<typeof buildDevelopmentDraftItems>) {
  const draft = developmentAnalysis.value?.draft
  const testingEstimatedEffort = cleanBusinessValue(draft?.testingEstimatedEffort)
  if (testingEstimatedEffort && parseEffortHours(testingEstimatedEffort) === null) {
    ElMessage.warning('测试工时格式不正确，请输入如 4h 或 0.5d')
    return false
  }
  syncDevelopmentTotalEffort()
  const totalEstimatedEffort = cleanBusinessValue(draft?.totalEstimatedEffort)
  if (totalEstimatedEffort && parseEffortHours(totalEstimatedEffort) === null) {
    ElMessage.warning('总评估工时格式不正确，请输入如 8h 或 1d')
    return false
  }
  const invalidIndex = workItems.findIndex((item) => !item.title)
  if (invalidIndex >= 0) {
    ElMessage.warning(`第 ${invalidIndex + 1} 个任务项不能为空`)
    return false
  }
  const invalidEffortIndex = workItems.findIndex((item) => item.estimatedEffort && parseEffortHours(item.estimatedEffort) === null)
  if (invalidEffortIndex >= 0) {
    ElMessage.warning(`第 ${invalidEffortIndex + 1} 个任务工时格式不正确，请输入如 8 或 8h`)
    return false
  }
  const invalidSystemIndex = workItems.findIndex((item) => item.systemTags.length === 0)
  if (invalidSystemIndex >= 0) {
    ElMessage.warning(`第 ${invalidSystemIndex + 1} 个任务必须选择涉及系统`)
    return false
  }
  return true
}

async function persistDevelopmentDraft(intakeId: number, showSuccess = true) {
  if (!developmentAnalysis.value?.draft) {
    return false
  }
  if (developmentAnalysis.value.intakeId && developmentAnalysis.value.intakeId !== intakeId) {
    ElMessage.error('研发任务上下文已切换，请重新打开当前需求后再保存')
    await loadDevelopmentAnalysis(intakeId, selectedDetail.value?.id === intakeId ? { expectedDetailId: intakeId, clearBeforeLoad: true } : { clearBeforeLoad: true })
    return false
  }
  const projectGroup = resolveDevelopmentProjectGroup()
  const workItems = buildDevelopmentDraftItems()
  if (!projectGroup) {
    ElMessage.warning('请先完善需求本身的业务线')
    return false
  }
  if (!validateDevelopmentDraftItems(workItems)) {
    return false
  }
  developmentDraftSaving.value = true
  try {
    const updatedAnalysis = await updateDevelopmentAnalysisDraft(intakeId, {
      projectGroup,
      totalEstimatedEffort: cleanNullableBusinessValue(developmentAnalysis.value.draft.totalEstimatedEffort),
      developmentEstimatedEffort: null,
      testingEstimatedEffort: cleanNullableBusinessValue(developmentAnalysis.value.draft.testingEstimatedEffort),
      plannedDueDate: null,
      workItems,
    })
    developmentAnalysis.value = normalizeDevelopmentAnalysisEffort(updatedAnalysis)
    if (selectedDetail.value?.id === intakeId) {
      const detail = await fetchIntakeDetail(intakeId, false)
      if (selectedDetail.value?.id === intakeId) {
        selectedDetail.value = detail
        syncDevelopmentForms(detail)
      }
    }
    await loadIntakeRecords()
    if (showSuccess) {
      ElMessage.success('研发任务已保存')
    }
    return true
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '保存研发任务失败'))
    if (shouldReloadDevelopmentDraftAfterSaveError(error)) {
      await loadDevelopmentAnalysis(intakeId, selectedDetail.value?.id === intakeId ? { expectedDetailId: intakeId } : {})
    }
    console.error(error)
    return false
  } finally {
    developmentDraftSaving.value = false
  }
}

async function confirmDevelopmentDraft() {
  const intakeId = currentDevelopmentContextIntakeId()
  if (!intakeId) {
    return
  }
  if (!developmentAnalysis.value?.draft || developmentAnalysis.value.status !== 'DRAFT' || !canRunDevelopmentAnalysis()) {
    ElMessage.warning('仅待评估且处于草稿状态的研发评估允许确认')
    return
  }
  if (!isStageActionAllowed(currentDevelopmentStageActions(), STAGE_ACTION_COMPLETE_EVALUATION)) {
    ElMessage.warning(formatStageHandlerHint(currentDevelopmentStageActions(), STAGE_ACTION_COMPLETE_EVALUATION) || '当前阶段不由你处理')
    return
  }
  try {
    const hasWorkItems = Boolean(developmentAnalysis.value?.draft?.workItems?.length)
    await ElMessageBox.confirm(
      hasWorkItems ? '确认后会按当前草稿批量创建正式工作项，并把需求推进到待排期，是否继续？' : '确认后会把需求推进到待排期，暂不创建正式工作项，是否继续？',
      '评估完成',
      {
      type: 'warning',
      confirmButtonText: '评估完成',
      cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }
  developmentConfirmSubmitting.value = true
  try {
    const saved = await persistDevelopmentDraft(intakeId, false)
    if (!saved) {
      return
    }
    await confirmDevelopmentAnalysis(intakeId)
    await loadDevelopmentAnalysis(intakeId, { expectedDetailId: intakeId })
    const detail = await fetchIntakeDetail(intakeId, false)
    if (selectedDetail.value?.id === intakeId) {
      selectedDetail.value = detail
      syncDevelopmentForms(detail)
    }
    if (stageActionRow.value?.id === intakeId) {
      stageActionVisible.value = false
    }
    ElMessage.success('需求已进入待排期')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '评估完成失败'))
    console.error(error)
  } finally {
    developmentConfirmSubmitting.value = false
  }
}

type StageRow = { id: number; demandStatus?: string | null; stageActions?: IntakeStageActions | null }

/** 回退上一阶段（列表行操作）：必填原因；仅改变阶段状态，不触发阶段自动化。 */
async function rollbackStageFromRow(row: StageRow) {
  if (stageRollingBack.value) {
    return
  }
  if (!stageActionAllowed(row, STAGE_ACTION_ROLLBACK)) {
    ElMessage.warning(stageActionBlockHint(row, STAGE_ACTION_ROLLBACK))
    return
  }
  let reason = ''
  try {
    const input = await ElMessageBox.prompt(
      `将把「${row.demandStatus}」阶段的该需求回退到上一阶段，不会触发澄清/评估/AI 开发等自动化动作。`,
      '回退上一阶段',
      {
        confirmButtonText: '确认回退',
        cancelButtonText: '取消',
        inputPlaceholder: '回退原因（必填，写入需求历史）',
        inputValidator: (value: string) => (value && value.trim() ? true : '回退原因不能为空'),
      },
    )
    reason = input.value.trim()
  } catch {
    return
  }
  stageRollingBack.value = true
  try {
    await rollbackIntakeStage(row.id, reason)
    ElMessage.success('已回退到上一阶段')
    if (selectedDetail.value?.id === row.id) {
      await refreshSelectedDetail(row.id)
    }
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '阶段回退失败'))
    console.error(error)
  } finally {
    stageRollingBack.value = false
  }
}

/** 阶段本身允许回退：不在首个业务阶段、未结束、未暂停。能不能点另看 stageActionAllowed。 */
function canRollbackStageRow(row: StageRow) {
  return Boolean(row?.demandStatus) && !['已收录', '已完成', '终止关闭', '已暂停'].includes(row.demandStatus as string)
}

/** 任务同步禅道：草稿可编辑时先保存当前编辑，再推送禅道（新建/更新/取消），完成后刷新评估数据。 */
async function syncDevelopmentTasksToZentao() {
  const intakeId = currentDevelopmentContextIntakeId()
  if (!intakeId) {
    return
  }
  const hasWorkItems = Boolean(developmentAnalysis.value?.draft?.workItems?.length)
  if (!hasWorkItems) {
    ElMessage.warning('当前没有可同步的研发任务拆解，请先生成任务评估')
    return
  }
  if (canEditDevelopmentDraft()) {
    const saved = await persistDevelopmentDraft(intakeId, false)
    if (!saved) {
      return
    }
  }
  developmentZentaoSyncing.value = true
  try {
    const result = await syncDevelopmentZentao(intakeId)
    if (result.syncStatus === 'SYNCED') {
      ElMessage.success(result.summary)
    } else {
      ElMessage.warning(result.summary)
    }
    await loadDevelopmentAnalysis(intakeId, { expectedDetailId: intakeId })
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '任务同步禅道失败'))
    console.error(error)
  } finally {
    developmentZentaoSyncing.value = false
  }
}

async function saveDevelopmentDraft() {
  const intakeId = currentDevelopmentContextIntakeId()
  if (!intakeId) {
    return
  }
  if (!canEditDevelopmentDraft()) {
    ElMessage.warning('当前需求不允许保存研发任务')
    return
  }
  await persistDevelopmentDraft(intakeId)
}


async function handleDownload(item: IntakeAttachment) {
  try {
    const blob = await downloadAttachment(item.id)
    saveAttachment(blob, item.fileName)
  } catch (error) {
    ElMessage.error('下载附件失败')
    console.error(error)
  }
}

function pickFiles(options: { multiple: boolean; accept?: string }, onSelected: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = options.multiple
  if (options.accept) {
    input.accept = options.accept
  }
  input.onchange = () => {
    onSelected(Array.from(input.files ?? []))
  }
  input.click()
}

function openAppendAttachmentPicker() {
  pickFiles({ multiple: true }, (files) => {
    void submitDetailAttachments(files)
  })
}

function openReplaceAttachmentPicker(item: IntakeAttachment) {
  pickFiles({ multiple: false, accept: item.category === '截图' ? 'image/*' : undefined }, (files) => {
    const [file] = files
    if (file) {
      void replaceAttachmentFromDetail(item, file)
    }
  })
}

async function submitDetailAttachments(files: File[]) {
  if (!selectedDetail.value) {
    return
  }
  if (!files.length) {
    return
  }
  attachmentUpdating.value = true
  try {
    const formData = new FormData()
    files.forEach((file) => formData.append('attachments', file))
    selectedDetail.value = normalizeIntakeDetail(await appendIntakeAttachments(selectedDetail.value.id, formData))
    ElMessage.success('需求附件已更新')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '更新需求附件失败'))
    console.error(error)
  } finally {
    attachmentUpdating.value = false
  }
}

function canRetryEnrichment(record: Pick<IntakeDetail, 'enrichmentStatus'> | Pick<IntakeSummary, 'enrichmentStatus'> | null | undefined) {
  return canOperateAi.value && (record?.enrichmentStatus === 'FAILED' || record?.enrichmentStatus === 'UNVERIFIED')
}

async function retryEnrichmentFromRow(row: IntakeSummary) {
  try {
    await ElMessageBox.confirm(
      '系统会重新读取当前需求截图和附件，并在后台异步识别结构化字段。是否重试？',
      '重试识别',
      {
        type: 'warning',
        confirmButtonText: '重试',
        cancelButtonText: '取消',
      },
    )
  } catch {
    return
  }
  await submitEnrichmentRetry(row.id)
}

async function retryEnrichmentFromDetail() {
  if (!selectedDetail.value) {
    return
  }
  await submitEnrichmentRetry(selectedDetail.value.id)
}

async function submitEnrichmentRetry(id: number) {
  enrichmentRetryingId.value = id
  try {
    const detail = await retryIntakeEnrichment(id)
    if (selectedDetail.value?.id === id) {
      selectedDetail.value = detail
    }
    ElMessage.success('已重新提交识别，后台处理中')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '重试识别失败'))
    console.error(error)
  } finally {
    enrichmentRetryingId.value = null
  }
}

async function replaceAttachmentFromDetail(item: IntakeAttachment, file: File) {
  if (!selectedDetail.value) {
    return
  }
  replacingAttachmentId.value = item.id
  try {
    const formData = new FormData()
    formData.append('file', file)
    selectedDetail.value = normalizeIntakeDetail(
      await replaceIntakeAttachment(selectedDetail.value.id, item.id, formData),
    )
    ElMessage.success('需求附件已替换')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '替换需求附件失败'))
    console.error(error)
  } finally {
    replacingAttachmentId.value = null
  }
}

async function deleteAttachmentFromDetail(item: IntakeAttachment) {
  if (!selectedDetail.value) {
    return
  }
  try {
    await ElMessageBox.confirm(`确认删除附件“${item.fileName}”？`, '删除附件', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  deletingAttachmentId.value = item.id
  try {
    selectedDetail.value = normalizeIntakeDetail(
      await deleteIntakeAttachment(selectedDetail.value.id, item.id),
    )
    ElMessage.success('需求附件已删除')
    await loadIntakeRecords()
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '删除需求附件失败'))
    console.error(error)
  } finally {
    deletingAttachmentId.value = null
  }
}

/** 弹窗关闭或换文件时释放上一份内容：对象 URL 必须回收，其余引用一并清掉。 */
function releasePreviewContent() {
  if (previewImageUrl.value) {
    URL.revokeObjectURL(previewImageUrl.value)
    previewImageUrl.value = ''
  }
  previewBuffer.value = null
  previewOfficeComponent.value = null
  previewText.value = ''
  previewTextTruncatedChars.value = 0
  previewCsvRows.value = []
  previewCsvTruncated.value = false
  previewMarkdownHtml.value = ''
  previewHtmlDocument.value = ''
}

/** 按类型准备预览内容。渲染库按需加载，加载或解析失败在这里抛出，由调用方提示。 */
async function preparePreviewContent(kind: AttachmentPreviewKind, item: IntakeAttachment, blob: Blob) {
  if (isOfficePreviewKind(kind)) {
    previewOfficeComponent.value = await loadOfficePreviewComponent(kind)
    previewBuffer.value = await blob.arrayBuffer()
    return
  }
  if (kind === 'image' || kind === 'pdf' || kind === 'audio' || kind === 'video') {
    previewImageUrl.value = URL.createObjectURL(blob)
    return
  }
  const text = await decodeTextBlob(blob)
  if (kind === 'markdown') {
    previewMarkdownHtml.value = await renderMarkdown(text)
  } else if (kind === 'html') {
    previewHtmlDocument.value = buildSandboxedHtmlDoc(text)
  } else if (kind === 'csv') {
    const csv = parseCsv(text)
    previewCsvRows.value = csv.rows
    previewCsvTruncated.value = csv.truncated
  } else {
    const preview = buildTextPreview(text, item.fileName)
    previewText.value = preview.text
    previewTextTruncatedChars.value = preview.truncatedChars
  }
}

async function showPreviewItem(item: IntakeAttachment) {
  const kind = attachmentPreviewKind(item.contentType, item.fileName)
  const blob = await downloadAttachment(item.id)
  releasePreviewContent()
  previewImageName.value = item.fileName
  previewContentType.value = item.contentType || blob.type || ''
  try {
    await preparePreviewContent(kind, item, blob)
  } catch (error) {
    releasePreviewContent()
    previewKind.value = ''
    throw error
  }
  previewKind.value = kind
  previewVisible.value = true
}

function canPreviewAttachment(item: IntakeAttachment) {
  return attachmentPreviewKind(item.contentType, item.fileName) !== ''
}

async function previewAttachment(item: IntakeAttachment) {
  if (!canPreviewAttachment(item) || previewingAttachmentId.value !== null) {
    return
  }
  previewingAttachmentId.value = item.id
  try {
    previewItems.value = []
    await showPreviewItem(item)
  } catch (error) {
    ElMessage.error('预览附件失败，请下载后查看')
    console.error(error)
  } finally {
    previewingAttachmentId.value = null
  }
}

/** 预览待办截图：把同一待办的截图放进切换列表，可左右切换。 */
async function previewTodoScreenshot(item: IntakeAttachment, siblings: IntakeAttachment[]) {
  try {
    await showPreviewItem(item)
    previewIndex.value = siblings.findIndex((sibling) => sibling.id === item.id)
    previewItems.value = siblings
  } catch (error) {
    ElMessage.error('预览截图失败')
    console.error(error)
  }
}

async function switchPreviewItem(step: number) {
  const nextIndex = previewIndex.value + step
  const item = previewItems.value[nextIndex]
  if (!item) {
    return
  }
  try {
    await showPreviewItem(item)
    previewIndex.value = nextIndex
  } catch (error) {
    ElMessage.error('预览截图失败')
    console.error(error)
  }
}

/** Office 组件渲染失败（文件损坏或格式不兼容）：弹窗回到「暂不支持预览」占位，下载不受影响。 */
function onOfficePreviewError(error: unknown) {
  previewKind.value = ''
  ElMessage.error('附件解析失败，请下载后查看')
  console.error(error)
}

const canPreviewPrev = computed(() => previewIndex.value > 0)
const canPreviewNext = computed(() => previewIndex.value < previewItems.value.length - 1)

function closePreview() {
  previewVisible.value = false
  releasePreviewContent()
  previewKind.value = ''
  previewImageName.value = ''
  previewContentType.value = ''
  previewItems.value = []
  previewIndex.value = 0
}

function resolveSubmittedTime(row: IntakeSummary) {
  return formatDisplayTime(row.submittedTime || row.receivedAt)
}

function formatDisplayTime(value: string | null | undefined) {
  const cleaned = cleanBusinessValue(value)
  if (!cleaned) {
    return '-'
  }
  const parsed = parseDateTimeParts(cleaned)
  if (!parsed) {
    return cleaned.replace('T', ' ')
  }
  const date = `${parsed.year}/${parsed.month}/${parsed.day}`
  if (!parsed.hour || !parsed.minute) {
    return date
  }
  return `${date} ${parsed.hour}:${parsed.minute}`
}

function formatDisplayDate(value: string | null | undefined) {
  const cleaned = cleanBusinessValue(value)
  if (!cleaned) {
    return '-'
  }
  const parsed = parseDateTimeParts(cleaned)
  if (!parsed) {
    return cleaned.replace('T', ' ').slice(0, 10)
  }
  return `${parsed.year}/${parsed.month}/${parsed.day}`
}

function parseDateTimeParts(value: string | null | undefined) {
  const normalized = value?.trim().replace(/-/g, '/').replace('T', ' ')
  if (!normalized) {
    return null
  }
  const matched = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::\d{1,2})?)?/)
  if (!matched) {
    return null
  }
  const [, year, month, day, hour, minute] = matched
  return {
    year,
    month: month.padStart(2, '0'),
    day: day.padStart(2, '0'),
    hour: hour?.padStart(2, '0'),
    minute: minute?.padStart(2, '0'),
  }
}

function normalizePickerDateValue(value: string | null | undefined) {
  const cleaned = cleanBusinessValue(value)
  if (!cleaned) {
    return ''
  }
  const normalized = cleaned.replace(/-/g, '/').replace('T', ' ')
  const matched = normalized.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})/)
  if (!matched) {
    return ''
  }
  const [, year, month, day] = matched
  return `${year}/${month.padStart(2, '0')}/${day.padStart(2, '0')}`
}

function normalizePickerDateTimeValue(value: string | null | undefined) {
  if (isBlankBusinessValue(value)) {
    return ''
  }
  const parsed = parseDateTimeParts(value)
  if (!parsed) {
    return ''
  }
  return `${parsed.year}-${parsed.month}-${parsed.day}T${parsed.hour || '00'}:${parsed.minute || '00'}:00`
}

function compareBusinessDate(left: string | null | undefined, right: string | null | undefined) {
  const leftDate = normalizePickerDateValue(left)
  const rightDate = normalizePickerDateValue(right)
  if (!leftDate || !rightDate) {
    return 0
  }
  return leftDate.localeCompare(rightDate)
}

function effectiveTestingDate(row: IntakeSummary) {
  return row.testingStartedDate || row.plannedTestingStartDate
}

function effectiveDevelopmentDate(row: IntakeSummary) {
  return row.developmentStartedDate || row.plannedDevelopmentStartDate
}

function effectiveReleaseDate(row: IntakeSummary) {
  return row.releasedTime || row.plannedReleaseDate
}

function isDevelopmentDateEstimated(row: IntakeSummary) {
  return !cleanBusinessValue(row.developmentStartedDate) && Boolean(cleanBusinessValue(row.plannedDevelopmentStartDate))
}

function isTestingDateEstimated(row: IntakeSummary) {
  return !cleanBusinessValue(row.testingStartedDate) && Boolean(cleanBusinessValue(row.plannedTestingStartDate))
}

function isReleaseDateEstimated(row: IntakeSummary) {
  return !cleanBusinessValue(row.releasedTime) && Boolean(cleanBusinessValue(row.plannedReleaseDate))
}

function isTestingDelayed(row: IntakeSummary | IntakeDetail['structuredData']) {
  return compareBusinessDate(row?.testingStartedDate, row?.plannedTestingStartDate) > 0
}

function isReleaseDelayed(row: IntakeSummary | IntakeDetail['structuredData']) {
  return compareBusinessDate(row?.releasedTime, row?.plannedReleaseDate) > 0
}

function resolveErrorMessage(error: unknown, fallback: string) {
  const maybeAxios = error as { response?: { data?: { message?: string } }; message?: string }
  return maybeAxios.response?.data?.message || maybeAxios.message || fallback
}

function resolveEnrichmentStatusLabel(status: string | null) {
  switch (status) {
    case 'PENDING':
      return '排队中'
    case 'RUNNING':
      return '处理中'
    case 'SUCCEEDED':
      return '已完成'
    case 'UNVERIFIED':
      return '待人工核对'
    case 'FAILED':
      return '失败'
    default:
      return '未启动'
  }
}

function resolveEnrichmentStatusType(status: string | null) {
  switch (status) {
    case 'PENDING':
      return 'info'
    case 'RUNNING':
    case 'UNVERIFIED':
      return 'warning'
    case 'SUCCEEDED':
      return 'success'
    case 'FAILED':
      return 'danger'
    default:
      return 'info'
  }
}

function resolveEnrichmentIndicatorClass(status: string | null) {
  switch (status) {
    case 'PENDING':
      return 'enrichment-dot--pending'
    case 'RUNNING':
      return 'enrichment-dot--running'
    case 'SUCCEEDED':
      return 'enrichment-dot--success'
    case 'UNVERIFIED':
      return 'enrichment-dot--unverified'
    case 'FAILED':
      return 'enrichment-dot--failed'
    default:
      return 'enrichment-dot--idle'
  }
}

function resolveDevelopmentAnalysisStatusLabel(status: string | null | undefined) {
  switch (status) {
    case 'PENDING':
      return '排队中'
    case 'RUNNING':
      return '评估中'
    case 'DRAFT':
      return '待确认'
    case 'FAILED':
      return '失败'
    case 'CONFIRMED':
      return '已确认'
    default:
      return '未开始'
  }
}

function resolveDevelopmentAnalysisAlertType(status: string | null | undefined) {
  switch (status) {
    case 'FAILED':
      return 'error'
    case 'DRAFT':
    case 'CONFIRMED':
      return 'success'
    default:
      return 'info'
  }
}

function isDevelopmentAnalysisInProgress(analysis: DevelopmentAnalysisResponse | null | undefined) {
  return isAnalysisRunInProgress(analysis?.status, analysis?.retryable)
}

const developmentRounds = computed<DevelopmentAnalysisResponse[]>(() => {
  const rounds: DevelopmentAnalysisResponse[] = []
  if (developmentAnalysis.value?.id) {
    rounds.push(developmentAnalysis.value)
  }
  for (const run of developmentHistory.value) {
    if (!developmentAnalysis.value || run.id !== developmentAnalysis.value.id) {
      rounds.push(run)
    }
  }
  return rounds
})

const developmentRoundDialogRun = computed<DevelopmentAnalysisResponse | null>(() => {
  if (developmentRoundDialogId.value == null) {
    return null
  }
  return developmentRounds.value.find((run) => run.id === developmentRoundDialogId.value) || null
})

const developmentRoundDialogTitle = computed(() => {
  const run = developmentRoundDialogRun.value
  if (!run) {
    return '研发任务记录详情'
  }
  const index = developmentRounds.value.findIndex((item) => item.id === run.id)
  const roundLabel = index >= 0 ? `第 ${developmentRounds.value.length - index} 轮` : ''
  return `${roundLabel}研发任务记录 · ${resolveDevelopmentAnalysisStatusLabel(run.status)}`
})

async function loadDevelopmentHistory(id: number) {
  try {
    const version = developmentAnalysisRequestToken
    const history = await fetchDevelopmentAnalysisHistory(id)
    if (version === developmentAnalysisRequestToken && currentDevelopmentContextIntakeId() === id) developmentHistory.value = history
  } catch (error) {
    console.error(error)
  }
}

async function retryDevelopmentRound() {
  if (!selectedDetail.value) {
    return
  }
  const id = selectedDetail.value.id
  if (detailPhase.value || developmentRoundRetrying.value) return
  developmentRoundRetrying.value = true
  try {
    const run = await startDevelopmentAnalysis(id)
    if (isDevelopmentAnalysisInProgress(run)) markAnalysisStarted(id, 'DEVELOPMENT')
    if (selectedDetail.value?.id !== id) return
    developmentAnalysisRequestToken++
    developmentAnalysis.value = run
    ElMessage.success('已提交研发任务评估')
    loadDevelopmentHistory(id)
  } catch (error) {
    ElMessage.error(resolveErrorMessage(error, '提交研发任务评估失败'))
    console.error(error)
  } finally {
    developmentRoundRetrying.value = false
  }
}

async function refreshClarificationData() {
  if (!selectedDetail.value) {
    return
  }
  clarificationRefreshing.value = true
  try {
    await loadClarificationAnalysis(selectedDetail.value.id, { expectedDetailId: selectedDetail.value.id })
  } finally {
    clarificationRefreshing.value = false
  }
}

async function refreshDevelopmentData() {
  if (!selectedDetail.value) {
    return
  }
  developmentRefreshing.value = true
  try {
    await handleDetailTabChange('evaluation')
  } finally {
    developmentRefreshing.value = false
  }
}

function openDevelopmentRoundDialog(run: DevelopmentAnalysisResponse) {
  developmentRoundDialogId.value = run.id
  developmentRoundDialogVisible.value = true
}

function developmentRoundStartedText(run: DevelopmentAnalysisResponse) {
  return formatClarificationTime(run.startedAt || run.createdAt)
}

function developmentRoundFinishedText(run: DevelopmentAnalysisResponse) {
  if (run.finishedAt) {
    return formatClarificationTime(run.finishedAt)
  }
  return run.status === 'DRAFT' || run.status === 'CONFIRMED' || run.status === 'FAILED'
    ? formatClarificationTime(run.updatedAt)
    : '进行中'
}

function developmentRoundStatusType(status: string | null | undefined) {
  switch (status) {
    case 'FAILED':
      return 'danger'
    case 'CONFIRMED':
      return 'success'
    case 'DRAFT':
      return 'primary'
    case 'RUNNING':
      return 'warning'
    default:
      return 'info'
  }
}

function developmentRoundWorkItems(run: DevelopmentAnalysisResponse) {
  return run.draft?.workItems || []
}

function resolveDemandStatusClass(status: string | null | undefined) {
  switch (status) {
    case '已收录':
      return 'demand-status-chip--recorded'
    case '待澄清':
      return 'demand-status-chip--clarifying'
    case '待处理':
      return 'demand-status-chip--pending-processing'
    case '处理中':
      return 'demand-status-chip--processing'
    case '待评估':
      return 'demand-status-chip--pending-review'
    case '待排期':
      return 'demand-status-chip--pending-scheduling'
    case '待设计':
      return 'demand-status-chip--pending-design'
    case '开发中':
    case '开发完成':
      return 'demand-status-chip--developing'
    case '测试中':
      return 'demand-status-chip--testing'
    case '待上线':
      return 'demand-status-chip--pending-release'
    case '待验收':
      return 'demand-status-chip--pending-acceptance'
    case '已暂停':
      return 'demand-status-chip--paused'
    case '已完成':
      return 'demand-status-chip--completed'
    case '终止关闭':
      return 'demand-status-chip--closed'
    default:
      return 'demand-status-chip--default'
  }
}

function resolveTodoStatusType(status: string | null | undefined) {
  switch (status) {
    case '待处理':
      return 'warning'
    case '处理中':
      return 'primary'
    case '已完成':
      return 'success'
    case '已取消':
      return 'info'
    default:
      return 'info'
  }
}

function resolveIntakeRowClassName({ row }: { row: IntakeSummary }) {
  return (row.activeTodoCount || 0) > 0 ? 'intake-table-row--active-todo' : ''
}

function buildDemandStageTimeline(detail: IntakeDetail | null, analysis: DevelopmentAnalysisResponse | null) {
  const structuredData = detail?.structuredData
	  const currentStatus = detail?.demandStatus || ''
	  const operationsDemand = isOperationsDemand(structuredData?.requirementType)
	  const receivedAt = detail?.receivedAt
	  const evaluationMetrics = buildEvaluationStageMetrics(analysis, detail?.processInfo)
	  const schedulingMetrics = buildSchedulingStageMetrics(structuredData)
  const developmentMetrics = buildDevelopmentStageMetrics(structuredData)
  const testingMetrics = buildTestingStageMetrics(structuredData)
  const acceptanceMetrics = buildAcceptanceStageMetrics(structuredData)
  const releaseMetrics = buildReleaseStageMetrics(structuredData)
  const stages = operationsDemand
    ? [
      { status: '已收录', title: '需求收录', time: receivedAt },
      { status: '待澄清', title: '待澄清', time: findHistoryTime(detail, ['开始澄清']) },
      { status: '待处理', title: '待处理', time: findHistoryTime(detail, ['确认收录', '澄清完成']) || receivedAt },
      { status: '处理中', title: '处理中', time: findHistoryTime(detail, ['开始处理']) },
      { status: '待验收', title: '待验收', time: structuredData?.actualCompletedTime || findHistoryTime(detail, ['提交验收']) },
      { status: '已完成', title: '已完成', time: structuredData?.acceptanceTime || findHistoryTime(detail, ['验收通过']) },
    ]
    : [
      { status: '已收录', title: '需求收录', time: receivedAt },
      { status: '待澄清', title: '需求澄清', time: findHistoryTime(detail, ['开始澄清']) },
      {
        status: '待评估',
        title: '需求评估',
        time: isDevelopmentAnalysisInProgress(analysis)
          ? (analysis?.createdAt || analysis?.updatedAt || findHistoryTime(detail, ['澄清完成']) || receivedAt)
          : findHistoryTime(detail, ['澄清完成']) || receivedAt,
        metrics: evaluationMetrics,
      },
	      { status: '待排期', title: '需求排期', time: findHistoryTime(detail, ['评估完成', '确认研发评估']), metrics: schedulingMetrics },
      { status: '待设计', title: '设计', time: findHistoryTime(detail, ['排期确认']) },
      { status: '开发中', title: '研发', time: structuredData?.developmentStartedDate || findHistoryTime(detail, ['设计完成']), metrics: developmentMetrics },
      { status: '开发完成', title: '自测完成', time: findHistoryTime(detail, ['AI 自测完成']) },
      { status: '测试中', title: '测试', time: structuredData?.testingStartedDate || findHistoryTime(detail, ['提交测试']), metrics: testingMetrics },
      { status: '待验收', title: '验收', time: structuredData?.acceptanceTime || findHistoryTime(detail, ['测试通过']), metrics: acceptanceMetrics },
      { status: '待上线', currentStatuses: ['待上线', '已完成'], title: '上线', time: structuredData?.releasedTime, metrics: releaseMetrics },
    ]
  const visibleStages = currentStatus === '终止关闭'
    ? [
      ...stages,
      { status: '终止关闭', title: '终止关闭', time: structuredData?.closedTime || findHistoryTime(detail, ['关闭需求']) },
    ]
    : stages
  const currentIndex = visibleStages.findIndex((stage) => stageMatchesCurrentStatus(stage, currentStatus))
  return visibleStages.map((stage, stageIndex) => {
    const active = stageMatchesCurrentStatus(stage, currentStatus)
    const completed = currentIndex >= 0 && stageIndex >= 0 && stageIndex < currentIndex
    return {
      ...stage,
      active,
      completed,
      color: active ? '#409eff' : completed ? '#33b074' : '#c8d0dc',
      timestamp: formatStageTimestamp(stage.time),
    }
  })
}

function stageMatchesCurrentStatus(stage: { status: string; currentStatuses?: string[] }, currentStatus: string) {
  return (stage.currentStatuses || [stage.status]).includes(currentStatus)
}

function buildEvaluationStageMetrics(analysis: DevelopmentAnalysisResponse | null, processInfo: IntakeDetail['processInfo']) {
  const draft = processInfo?.values || analysis?.draft
  if (!draft) {
    return []
  }
  return compactMetrics([
    { label: '总预估工时', value: draft.totalEstimatedEffort },
    { label: '测试预估工时', value: draft.testingEstimatedEffort },
  ])
	}

function buildSchedulingStageMetrics(structuredData: IntakeDetail['structuredData'] | null | undefined) {
  if (!structuredData) {
    return []
  }
  return compactMetrics([
    { label: '预估开发日期', value: structuredData.plannedDevelopmentStartDate, tag: '预估' },
    { label: '预估提测日期', value: structuredData.plannedTestingStartDate, tag: '预估' },
    { label: '预估上线日期', value: structuredData.plannedReleaseDate, tag: '预估' },
  ])
}

function buildDevelopmentStageMetrics(structuredData: IntakeDetail['structuredData'] | null | undefined) {
  if (!structuredData) {
    return []
  }
  return compactMetrics([
    { label: '开发日期', value: structuredData.developmentStartedDate },
    { label: '实际开发工时', value: structuredData.actualEffort },
    { label: '实际开发完成日期', value: structuredData.actualCompletedTime },
  ])
}

function buildTestingStageMetrics(structuredData: IntakeDetail['structuredData'] | null | undefined) {
  if (!structuredData) {
    return []
  }
  return compactMetrics([
    {
      label: structuredData.testingStartedDate ? '实际提测日期' : '预估提测日期',
      value: structuredData.testingStartedDate || structuredData.plannedTestingStartDate,
      tag: structuredData.testingStartedDate ? (isTestingDelayed(structuredData) ? '延期' : '') : '预估',
      type: structuredData.testingStartedDate && isTestingDelayed(structuredData) ? 'danger' : 'info',
    },
    { label: '实际测试工时', value: structuredData.actualTestingEffort },
    { label: '实际测试完成日期', value: structuredData.actualTestingCompletedDate },
  ])
}

function buildAcceptanceStageMetrics(structuredData: IntakeDetail['structuredData'] | null | undefined) {
  if (!structuredData) {
    return []
  }
  return compactMetrics([
    { label: '预约验收日期', value: structuredData.scheduledAcceptanceDate },
    { label: '实际验收日期', value: structuredData.acceptanceTime },
  ])
}

function buildReleaseStageMetrics(structuredData: IntakeDetail['structuredData'] | null | undefined) {
  if (!structuredData) {
    return []
  }
  return compactMetrics([
    {
      label: structuredData.releasedTime ? '实际上线日期' : '预估上线日期',
      value: structuredData.releasedTime || structuredData.plannedReleaseDate,
      tag: structuredData.releasedTime ? (isReleaseDelayed(structuredData) ? '延期' : '') : '预估',
      type: structuredData.releasedTime && isReleaseDelayed(structuredData) ? 'danger' : 'info',
    },
  ])
}

interface DemandStageMetric {
  label: string
  value: string | null | undefined
  tag?: string
  type?: 'info' | 'danger'
}

function compactMetrics(metrics: DemandStageMetric[]) {
  return metrics.filter((metric) => !isBlankBusinessValue(metric.value))
}

function findHistoryTime(detail: IntakeDetail | null, actionSummaries: string[]) {
  const histories = detail?.histories || []
  const matched = histories
    .filter((history) => actionSummaries.includes(history.actionSummary))
    .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())
  return matched[0]?.createdAt || null
}

function formatStageTimestamp(value: string | null | undefined) {
  const formatted = formatDisplayTime(value)
  return formatted === '-' ? '' : formatted
}

function resolveStageActionDialogTitle(action: string) {
  return resolveActionLabel(action) || '推进阶段'
}

function resolveOccurredAtLabel(action: string) {
  switch (action) {
    case 'CONFIRM_DESIGN':
      return '开发日期'
    case 'START_PROCESSING':
      return '处理开始日期'
    case 'SUBMIT_TESTING':
      return '实际提测日期'
    case 'SUBMIT_ACCEPTANCE':
      return '完成时间'
    case 'PASS_TESTING':
      return '测试通过日期'
    case 'CONFIRM_RELEASE':
      return '实际上线日期'
    case 'CLOSE_REQUIREMENT':
      return '关闭日期'
    default:
      return '操作日期'
  }
}

function requiresOccurredAt(action: string) {
  return ['CONFIRM_DESIGN', 'START_PROCESSING', 'SUBMIT_TESTING', 'CONFIRM_RELEASE'].includes(action)
}

const route = useRoute()
const router = useRouter()

// 支持从需求看板等入口跳转：/demands/list?intakeId=xx 自动打开对应需求详情
watch(
  () => route.query.intakeId,
  (value) => {
    const id = Number(value)
    if (!value || !Number.isInteger(id) || id <= 0) {
      return
    }
    void openDetail(id)
    void router.replace({ query: { ...route.query, intakeId: undefined } })
  },
  { immediate: true },
)

// 待办截图缩略图只在「需求待办」页签激活时拉取；切换需求或关闭详情后，上一个需求的缩略图不再使用
const todoThumbnailItems = computed(() =>
  detailActiveTab.value === 'todos' ? detailTodos.value.flatMap((todo) => todo.screenshots) : [],
)

watch(todoThumbnailItems, (items) => items.forEach((item) => void loadTodoScreenshotUrl(item)), { immediate: true })

watch(
  () => (detailVisible.value ? selectedDetail.value?.id : null),
  () => clearTodoScreenshotUrls(),
)

watch(todoFormVisible, (open) => {
  if (open) {
    document.addEventListener('paste', handleTodoPaste)
  } else {
    document.removeEventListener('paste', handleTodoPaste)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('paste', handleTodoPaste)
  clearTodoScreenshotUrls()
})

onMounted(async () => {
  try {
    openFolderEnabled.value = (await fetchDesktopCapabilities()).openFolderEnabled === true
  } catch {
    openFolderEnabled.value = false
  }
})
onMounted(loadBaseData)
</script>

<template>
  <div class="page-card table-card intake-list-page">
    <!-- 筛选区：关键词、研发负责人、上线日期和按钮常显一行，标签右对齐紧贴控件；点「搜索」展开条件区。
         条件区只有一行选择器，选定取值即以标签显示在常显行下方，点 × 直接去掉并重新查询（REQ-ce377ad4）。 -->
    <el-form inline class="filter-form" label-position="right" label-width="88px" @submit.prevent="handleSearch">
      <div class="filter-row">
        <el-form-item label="关键词">
          <el-input
            v-model="filters.keyword"
            placeholder="需求编号、提出人或需求名称"
            clearable
            style="width: 300px"
            @keydown.enter.prevent="handleSearch"
          />
        </el-form-item>
        <el-form-item label="研发负责人">
          <el-select
            v-model="filters.developmentOwnerUserName"
            filterable
            clearable
            placeholder="全部研发负责人"
            style="width: 200px"
            @change="handleSearch"
          >
            <el-option
              v-for="item in developmentDeveloperSelectOptions()"
              :key="item.userName"
              :label="formatDeveloperOption(item)"
              :value="item.userName"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="上线日期">
          <el-date-picker
            v-model="filters.releasedDateRange"
            type="daterange"
            start-placeholder="上线开始"
            end-placeholder="上线结束"
            range-separator="至"
            value-format="YYYY/MM/DD"
            clearable
            style="width: 260px"
          />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="handleSearch">查询</el-button>
          <el-button @click="openCreateDialog">{{ createButtonLabel }}</el-button>
        </el-form-item>
        <el-button :icon="Search" :type="searchOpen ? 'primary' : 'default'" :plain="searchOpen" @click="toggleSearch">搜索</el-button>
      </div>

      <!-- 已生效的条件：条件区收起后也看得到，点 × 直接去掉并重新查询 -->
      <div v-if="activeConditionTags.length" class="search-tags">
        <el-tag
          v-for="tag in activeConditionTags"
          :key="tag.field"
          closable
          @close="removeSearchConditionByField(tag.field)"
        >{{ tag.text }}</el-tag>
      </div>

      <el-collapse-transition>
        <div v-show="searchOpen" class="search-panel">
          <!-- 单行选择器：先选字段再选取值，选定即成为一条条件显示在上方，选择器切到下一个未用字段 -->
          <div v-if="pickerField" class="search-condition">
            <el-select v-model="pickerField" class="search-condition__field" aria-label="条件字段">
              <el-option
                v-for="field in pickerFieldOptions"
                :key="field"
                :label="searchFieldLabels[field]"
                :value="field"
              />
            </el-select>
            <el-select
              v-if="pickerField === 'businessLine'"
              v-model="filters.businessLine"
              filterable
              placeholder="请选择业务线"
              class="search-condition__value"
              @change="pickConditionValue"
            >
              <el-option
                v-for="item in projectGroups.filter((group) => group.enabled)"
                :key="item.id"
                :label="businessLineLabel(item.businessLineCode, item.businessLineName)"
                :value="item.businessLineCode"
              />
            </el-select>
            <el-select
              v-else-if="pickerField === 'requirementType'"
              v-model="filters.requirementType"
              placeholder="请选择需求类型"
              class="search-condition__value"
              @change="pickConditionValue"
            >
              <el-option label="研发需求" value="研发需求" />
              <el-option label="数据提取/运维" value="数据提取/运维" />
            </el-select>
            <el-select
              v-else
              v-model="filters.demandStatus"
              placeholder="请选择需求状态"
              class="search-condition__value"
              @change="pickConditionValue"
            >
              <el-option label="已收录" value="已收录" />
              <el-option label="待澄清" value="待澄清" />
              <el-option label="待处理" value="待处理" />
              <el-option label="处理中" value="处理中" />
              <el-option label="待评估" value="待评估" />
              <el-option label="待排期" value="待排期" />
              <el-option label="待设计" value="待设计" />
              <el-option label="开发中" value="开发中" />
              <el-option label="开发完成" value="开发完成" />
              <el-option label="测试中" value="测试中" />
              <el-option label="待验收" value="待验收" />
              <el-option label="待上线" value="待上线" />
              <el-option label="已暂停" value="已暂停" />
              <el-option label="已完成" value="已完成" />
              <el-option label="终止关闭" value="终止关闭" />
            </el-select>
          </div>
          <div v-else class="search-condition__done">业务线、需求类型、需求状态都已添加，点标签上的 × 去掉后可以重选</div>
          <div class="search-panel__footer">
            <el-button @click="resetSearchConditions">重置</el-button>
          </div>
        </div>
      </el-collapse-transition>
    </el-form>

    <!-- 枢纽风格：加载失败用页内错误面板加重试；筛选没有结果时给出清空筛选的出口 -->
    <div v-if="uiStyle.isHub && listLoadError" class="ui-load-error" role="alert">
      <span class="ui-load-error__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false"><path d="M12 6.5v6M12 16.4v.1" /></svg>
      </span>
      <div class="ui-load-error__body">
        <p class="ui-load-error__title">需求清单加载失败</p>
        <p class="ui-load-error__text">服务暂时不可用，请稍后重试；筛选条件已保留。</p>
      </div>
      <el-button type="primary" @click="loadIntakeRecords">重试</el-button>
    </div>
    <div v-else-if="showNoResult" class="ui-noresult">
      <span>没有符合当前筛选条件的需求</span>
      <el-button link type="primary" @click="clearFilters">清空筛选</el-button>
    </div>

    <el-table
      v-show="!(uiStyle.isHub && listLoadError)"
      v-loading="loading"
      :element-loading-text="uiStyle.isHub ? '加载中…' : undefined"
      :data="intakeRecords"
      class="intake-table"
      :row-class-name="resolveIntakeRowClassName"
    >
      <el-table-column label="" width="56" align="center">
        <template #default="{ row }">
          <el-tooltip :content="`识别状态：${resolveEnrichmentStatusLabel(row.enrichmentStatus)}`" placement="top">
            <span class="enrichment-dot" :class="resolveEnrichmentIndicatorClass(row.enrichmentStatus)" />
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column label="需求" min-width="340">
        <template #default="{ row }">
          <el-tooltip placement="top-start" effect="light" popper-class="requirement-cell-tooltip" :show-after="200">
            <template #content>
              <div class="requirement-tooltip">
                <div class="requirement-tooltip-title">{{ intakeTitle(row) }}</div>
                <div class="requirement-tooltip-row"><span>审批编号</span><strong>{{ row.approvalCode || '-' }}</strong></div>
                <div class="requirement-tooltip-row"><span>提出人</span><strong>{{ row.proposerName || '-' }}</strong></div>
                <div class="requirement-tooltip-row"><span>提交时间</span><strong>{{ resolveSubmittedTime(row) }}</strong></div>
                <div class="requirement-tooltip-row"><span>业务线</span><strong>{{ formatIntakeBusinessLine(row.businessLineCode, row.businessLine) }}</strong></div>
                <div v-if="row.activeTodoCount" class="requirement-tooltip-row"><span>未完成待办</span><strong>{{ row.activeTodoCount }}</strong></div>
              </div>
            </template>
            <div class="requirement-cell">
              <div class="requirement-cell-line">
                <span class="requirement-cell-title">{{ intakeTitle(row) }}</span>
                <span v-if="row.activeTodoCount" class="active-todo-badge">
                  {{ formatActiveTodoLabel(row.activeTodoCount) }}
                </span>
                <el-button
                  v-if="canCopyCollaboration"
                  class="requirement-copy-button"
                  :icon="DocumentCopy"
                  link
                  size="small"
                  title="复制协同信息"
                  @click.stop="copyDevelopmentCollaborationInfo(row)"
                />
              </div>
              <div class="requirement-cell-line requirement-cell-line--meta">
                <span class="requirement-cell-meta">审批编号：{{ row.approvalCode || '-' }}</span>
                <el-button
                  v-if="canCopyCollaboration"
                  class="requirement-copy-button"
                  :icon="DocumentCopy"
                  link
                  size="small"
                  title="复制审批编号"
                  @click.stop="copyRequirementValue('审批编号', row.approvalCode)"
                />
              </div>
            </div>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column label="优先级" width="96" align="center">
        <template #default="{ row }">
          <el-tag v-if="row.priority" size="small" :type="resolvePriorityTagType(row.priority)" effect="plain">
            {{ row.priority }}
          </el-tag>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column prop="proposerName" label="提出人" width="120" />
      <el-table-column label="研发负责人" width="120">
        <template #default="{ row }">
          {{ ownerDisplay(row.developmentOwnerUserName) || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="需求状态" width="150">
        <template #default="{ row }">
          <span class="demand-status-chip" :class="resolveDemandStatusClass(row.demandStatus)">
            {{ analysisLabel(row.analysisPhase) || row.demandStatus || '-' }}
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="requirementType" label="需求类型" width="140" />
      <el-table-column label="总工时" width="120">
        <template #default="{ row }">
          {{ displayTotalEffort(row.totalEstimatedEffort) }}
        </template>
      </el-table-column>
      <el-table-column label="开发日期" width="140">
        <template #default="{ row }">
          <div class="date-effort-cell">
            <span>
              {{ formatDisplayDate(effectiveDevelopmentDate(row)) }}
              <el-tag v-if="isDevelopmentDateEstimated(row)" size="small" type="info" effect="plain">预估</el-tag>
            </span>
            <small>开发：{{ firstDisplayValue(row.actualEffort, row.developmentEstimatedEffort) }}</small>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="测试日期" width="150">
        <template #default="{ row }">
          <div class="date-effort-cell">
            <small>
              提测：{{ formatDisplayDate(buildTestingDateDisplay(row).submitted.value) }}
              <el-tag
                v-if="buildTestingDateDisplay(row).submitted.tag"
                size="small"
                :type="buildTestingDateDisplay(row).submitted.type"
                effect="plain"
              >
                {{ buildTestingDateDisplay(row).submitted.tag }}
              </el-tag>
            </small>
            <small>完成：{{ formatDisplayDate(buildTestingDateDisplay(row).completed.value) }}</small>
            <small>测试：{{ firstDisplayValue(row.actualTestingEffort, row.testingEstimatedEffort) }}</small>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="验收/上线" width="170">
        <template #default="{ row }">
          <div class="date-effort-cell">
            <small>
              验收：{{ formatDisplayDate(buildAcceptanceDateDisplay(row).value) }}
              <el-tag
                v-if="buildAcceptanceDateDisplay(row).tag"
                size="small"
                :type="buildAcceptanceDateDisplay(row).type"
                effect="plain"
              >
                {{ buildAcceptanceDateDisplay(row).tag }}
              </el-tag>
            </small>
            <small>
              上线：{{ formatDisplayDate(buildReleaseDateDisplay(row).value) }}
              <el-tag
                v-if="buildReleaseDateDisplay(row).tag"
                size="small"
                :type="buildReleaseDateDisplay(row).type"
                effect="plain"
              >
                {{ buildReleaseDateDisplay(row).tag }}
              </el-tag>
            </small>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="180" fixed="right" align="center">
        <template #default="{ row }">
          <div class="table-action-buttons">
            <el-button
              v-if="!row.analysisPhase && canRetryEnrichment(row)"
              link
              type="primary"
              :loading="enrichmentRetryingId === row.id"
              @click="retryEnrichmentFromRow(row)"
            >
              重新识别
            </el-button>
            <el-button v-if="canViewDetail" link type="primary" @click="openDetail(row.id)">详情</el-button>
            <el-dropdown v-if="!row.analysisPhase" trigger="hover">
              <el-button link type="primary">操作</el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item
                  v-if="canOpenZentao"
                  :disabled="!row.zentaoUrl?.trim()"
                  @click="openExternalLink(row.zentaoUrl)"
                >
                  打开禅道
                </el-dropdown-item>
                <!-- 阶段按钮：是否出现仍按权限与阶段；能不能点同时看后端返回的 allowedActions，不是处理人时置灰并提示由谁处理。 -->
                <el-tooltip
                  v-if="resolveActionForRow(row)"
                  :disabled="stageActionAllowed(row, resolveActionForRow(row))"
                  :content="stageActionBlockHint(row, resolveActionForRow(row))"
                  placement="left"
                  :show-after="200"
                >
                  <el-dropdown-item
                    :disabled="!stageActionAllowed(row, resolveActionForRow(row))"
                    @click="openStageActionDialog(row)"
                  >
                    {{ resolveActionLabel(resolveActionForRow(row)) }}
                  </el-dropdown-item>
                </el-tooltip>
                <el-tooltip
                  v-if="canRollbackStageRow(row)"
                  :disabled="stageActionAllowed(row, STAGE_ACTION_ROLLBACK)"
                  :content="stageActionBlockHint(row, STAGE_ACTION_ROLLBACK)"
                  placement="left"
                  :show-after="200"
                >
                  <el-dropdown-item
                    :disabled="!stageActionAllowed(row, STAGE_ACTION_ROLLBACK)"
                    @click="rollbackStageFromRow(row)"
                  >
                    回退上一阶段
                  </el-dropdown-item>
                </el-tooltip>
                <el-dropdown-item @click="openAiAgentDialog(row)">
                  开发数字员工
                </el-dropdown-item>
                <el-tooltip
                  v-if="canOperateStage && isDemandActive(row)"
                  :disabled="canPauseDemand(row)"
                  :content="stageActionBlockHint(row, STAGE_ACTION_PAUSE)"
                  placement="left"
                  :show-after="200"
                >
                  <el-dropdown-item :disabled="!canPauseDemand(row)" @click="openPauseDemandDialog(row)">
                    暂停需求
                  </el-dropdown-item>
                </el-tooltip>
                <el-tooltip
                  v-if="canOperateStage && row.demandStatus === '已暂停'"
                  :disabled="canResumeDemand(row)"
                  :content="stageActionBlockHint(row, STAGE_ACTION_RESUME)"
                  placement="left"
                  :show-after="200"
                >
                  <el-dropdown-item :disabled="!canResumeDemand(row)" @click="resumeDemandFromRow(row)">
                    恢复需求
                  </el-dropdown-item>
                </el-tooltip>
                <el-tooltip
                  :disabled="canCloseDemand(row)"
                  :content="isDemandActive(row) ? stageActionBlockHint(row, STAGE_ACTION_CLOSE) : '当前需求不允许关闭'"
                  placement="left"
                  :show-after="200"
                >
                  <el-dropdown-item :disabled="!canCloseDemand(row)" @click="openCloseDemandDialog(row)">
                    关闭需求
                  </el-dropdown-item>
                </el-tooltip>
                <el-dropdown-item v-if="canUpdateMetadata" @click="openPriorityDialog(row)">
                  修改优先级
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="canOpenRequirementFolder"
                  :disabled="requirementFolderOpeningId === row.id"
                  @click="openRequirementFolder(row)"
                >
                  {{ requirementFolderOpeningId === row.id ? '打开中...' : '需求文件' }}
                </el-dropdown-item>
                <el-dropdown-item
                  v-if="canOpenDevelopmentPlanFolder"
                  :disabled="developmentPlanFolderOpeningId === row.id"
                  @click="openDevelopmentPlanFolder(row)"
                >
                  {{ developmentPlanFolderOpeningId === row.id ? '打开中...' : '开发方案' }}
                </el-dropdown-item>
                <el-dropdown-item v-if="canUpdateMetadata" @click="processInfoDialog?.open(row.id)">编辑</el-dropdown-item>
                <el-dropdown-item v-if="canDeleteRecord" divided class="danger-dropdown-item" @click="handleDelete(row)">删除</el-dropdown-item>
              </el-dropdown-menu>
            </template>
            </el-dropdown>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <div v-show="!(uiStyle.isHub && listLoadError)" class="pagination-wrap">
      <el-pagination
        :current-page="pagination.page"
        :page-size="pagination.pageSize"
        :page-sizes="[10, 20, 50]"
        :total="total"
        background
        layout="total, sizes, prev, pager, next, jumper"
        @current-change="handlePageChange"
        @size-change="handlePageSizeChange"
      />
    </div>
  </div>

  <IntakeProcessInfoDialog ref="processInfoDialog" @saved="onProcessInfoSaved" />

  <el-dialog
    v-model="createDialogVisible"
    :title="canCreateRecord ? '需求录入' : '我的企微审批'"
    fullscreen
    class="intake-create-dialog"
    :body-class="fromWecom ? 'wecom-create-body' : ''"
    :show-close="!createBusy"
    :close-on-click-modal="!createBusy"
    :close-on-press-escape="!createBusy"
  >
    <!-- 两个页签各自在激活时才挂载：企微审批每次进入都重新查询，新建需求单每次打开都是空表单。提交或收录期间不能切页签。 -->
    <el-tabs v-model="createSource" class="create-tabs" :before-leave="canLeaveCreateTab">
      <el-tab-pane label="企微审批" name="wecom">
        <template v-if="fromWecom && createDialogVisible">
          <WecomApprovalPicker
            ref="wecomPicker"
            :disabled="submitting"
            :readonly="!canCreateRecord"
            :owners="wecomOwners"
            :groups="wecomGroups"
            :default-owner="createForm.developmentOwnerUserName"
            :default-group="createProjectGroup"
            @previewed="applyWecomPreviewed"
          />
          <!-- 收录表单只有能收录的人看得到；没有录入权限的人只读查看自己的审批单。 -->
          <el-form v-if="canCreateRecord" label-position="top" :disabled="submitting" class="wecom-assignment">
            <el-form-item :label="individualWecom ? '默认研发负责人' : '研发负责人'" :required="!individualWecom">
              <el-select
                v-model="createForm.developmentOwnerUserName"
                filterable
                clearable
                placeholder="选择研发负责人"
                style="width: 100%"
                @change="markCreateOwnerEdited"
              >
                <el-option
                  v-for="developer in developmentDeveloperSelectOptions()"
                  :key="developer.userName"
                  :label="formatDeveloperOption(developer)"
                  :value="developer.userName"
                >
                  <div class="user-option">
                    <span class="user-option-name">{{ developer.userName }}</span>
                    <span class="user-option-meta">{{ developer.displayName || developer.userName }}</span>
                  </div>
                </el-option>
              </el-select>
              <div v-if="createOwnerFromSuggestion" class="create-field-hint">已按所选审批单表单的「开发负责人」预选</div>
            </el-form-item>
            <el-form-item :label="individualWecom ? '默认业务线' : '业务线'" :required="!individualWecom">
              <el-select
                v-model="createProjectGroup"
                clearable
                filterable
                style="width: 100%"
                placeholder="选择业务线"
              >
                <el-option
                  v-for="item in projectGroups"
                  :key="item.id"
                  :label="formatProjectGroupOption(item)"
                  :value="item.businessLineCode"
                  :disabled="item.enabled === false"
                >
                  <div class="project-group-option">
                    <span class="project-group-option-name">{{ businessLineLabel(item.businessLineCode, item.businessLineName) }}</span>
                    <span class="project-group-option-meta">{{ item.gitlabGroupName || '未配置 GitLab 组' }}</span>
                  </div>
                </el-option>
              </el-select>
            </el-form-item>
            <el-form-item label="研发规范">
              <el-select v-model="createForm.developmentStandard" style="width: 100%">
                <el-option label="SDD（按知识库 SDD 流程做设计评估与任务拆解）" value="SDD" />
                <el-option label="常规（沿用现有 AI 研发任务）" value="STANDARD" />
              </el-select>
            </el-form-item>
            <el-form-item label="开发数字员工">
              <el-select v-model="createForm.aiAgentId" clearable filterable
                         placeholder="使用系统默认" style="width: 100%">
                <el-option v-for="agent in createAgentOptions" :key="agent.id" :label="agent.name" :value="agent.id" />
              </el-select>
            </el-form-item>
          </el-form>
        </template>
      </el-tab-pane>
      <el-tab-pane v-if="canCreateRecord" label="新建需求单" name="request">
        <IntakeRequestCreatePanel
          v-if="fromRequest && createDialogVisible"
          ref="requestPanel"
          :disabled="submitting"
          @created="onIntakeRequestCreated"
        />
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button :disabled="createBusy" @click="createDialogVisible = false">{{ canCreateRecord ? '取消' : '关闭' }}</el-button>
      <el-button
        v-if="fromRequest"
        type="primary"
        :loading="requestSubmitting"
        :disabled="createBusy || !requestPanel"
        @click="submitCreateRequest"
      >提交</el-button>
      <el-button
        v-else-if="canCreateRecord"
        type="primary"
        :loading="submitting"
        :disabled="createBusy || !wecomPicker || wecomPicker.blocked"
        @click="submitCreate"
      >{{ submitCreateLabel }}</el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="stageActionVisible"
    :title="resolveStageActionDialogTitle(stageActionForm.action)"
    :width="isDevelopmentTaskEvaluationDialog ? '94vw' : stageActionForm.action === 'SUBMIT_TESTING' ? 'min(820px, 95vw)' : '520px'"
    :top="isDevelopmentTaskEvaluationDialog || stageActionForm.action === 'SUBMIT_TESTING' ? '3vh' : '15vh'"
    @close="stopSubmitTestPolling"
    class="stage-action-dialog"
    :class="{ 'task-evaluation-dialog': isDevelopmentTaskEvaluationDialog }"
  >
    <el-form label-position="top">
      <template v-if="isDevelopmentTaskEvaluationDialog">
        <div class="task-evaluation-layout">
          <div class="task-evaluation-toolbar-card">
            <div class="task-evaluation-toolbar-main">
              <div class="task-evaluation-toolbar">
                <span class="task-evaluation-toolbar-label">所属业务线</span>
                <span class="task-project-group-select">
                  {{ formatStageProjectGroup(stageActionForm.projectGroup) || '请先完善需求本身的业务线' }}
                </span>
              </div>
            </div>
          </div>

	          <div class="task-evaluation-scroll">
	            <div class="task-evaluation-output-grid">
	              <div class="task-evaluation-info-card">
	                <div class="mini-title mini-title--actions">
	                  <span>评估输出</span>
	                  <el-link
	                    v-if="developmentAnalysis?.draft?.requirementWikiUrl"
	                    :href="developmentAnalysis.draft.requirementWikiUrl"
	                    target="_blank"
	                    type="primary"
	                    :underline="false"
	                  >
	                    需求文档
	                  </el-link>
	                </div>
	                <div class="task-metric-grid">
	                  <div class="task-metric-card">
	                    <div class="task-metric-label">任务总预估工时</div>
	                    <el-input
	                      v-if="developmentAnalysis?.draft"
	                      :model-value="firstDisplayValue(developmentAnalysis.draft.totalEstimatedEffort)"
	                      disabled
	                    />
	                    <div v-else class="task-metric-value">-</div>
	                  </div>
	                  <div class="task-metric-card">
	                    <div class="task-metric-label">任务测试预估工时</div>
	                    <el-input
	                      v-if="developmentAnalysis?.draft"
	                      v-model="developmentAnalysis.draft.testingEstimatedEffort"
	                      :disabled="!canEditDevelopmentDraft()"
	                      placeholder="例如 4h"
	                      clearable
	                      @input="syncDevelopmentTotalEffort"
	                    />
	                    <div v-else class="task-metric-value">-</div>
	                  </div>
		                </div>
                <div class="task-description-block">
                  <div class="task-description-title">{{ manualDevelopmentDraft ? '需求描述' : '分析摘要' }}</div>
                  <div class="task-description-content task-description-content--detail">
                    {{ developmentAnalysis?.draft?.summary || '—' }}
                  </div>
                </div>
              </div>
            </div>

            <template v-if="developmentAnalysis?.draft">
              <div class="task-evaluation-section">
                <div class="section-title">需求点</div>
                <div class="task-evaluation-info-card">
                  <ol v-if="developmentAnalysis.draft.requirementChangePoints?.length" class="requirement-change-list">
                    <li v-for="point in developmentAnalysis.draft.requirementChangePoints" :key="point">{{ point }}</li>
                  </ol>
                  <span v-else class="muted-text">暂无需求点。</span>
                </div>
              </div>

              <div class="task-evaluation-section">
                <div class="section-title section-title--actions">
                  <span>任务拆解</span>
                  <el-button size="small" type="primary" plain :disabled="!canEditDevelopmentDraft()" @click="addDevelopmentWorkItem">
                    新增任务项
                  </el-button>
                </div>
                <div class="task-workitem-table">
                  <el-table
                    v-loading="developmentDraftSaving"
                    :data="developmentAnalysis.draft.workItems"
                    border
                  >
                    <el-table-column label="任务项" min-width="420">
                      <template #default="{ row }">
                        <el-input
                          v-model="row.title"
                          :disabled="!canEditDevelopmentDraft()"
                          type="textarea"
                          :rows="3"
                          placeholder="请输入任务项"
                        />
                      </template>
                    </el-table-column>
                    <el-table-column label="工时（h）" width="140">
                      <template #default="{ row }">
                        <el-input v-model="row.estimatedEffort" :disabled="!canEditDevelopmentDraft()" placeholder="例如 8" @input="syncDevelopmentTotalEffort" />
                      </template>
                    </el-table-column>
                    <el-table-column label="涉及系统" min-width="260">
                      <template #default="{ row }">
                        <el-select
                          v-model="row.systemTags"
                          :disabled="!canEditDevelopmentDraft()"
                          multiple
                          filterable
                          collapse-tags
                          collapse-tags-tooltip
                          placeholder="选择涉及系统"
                          :no-data-text="stageActionForm.projectGroup ? '当前业务线暂无可选系统' : '请先完善需求本身的业务线'"
                          style="width: 100%"
                        >
                          <el-option
                            v-for="system in developmentSystemSelectOptions()"
                            :key="system.id"
                            :label="system.enabled === false ? `${system.systemName}（已保存）` : system.systemScope === 'MIDDLE_PLATFORM' ? `${system.systemName}（中台）` : system.systemName"
                            :value="system.systemName"
                          />
                        </el-select>
                      </template>
                    </el-table-column>
                    <el-table-column label="负责人" width="220">
                      <template #default="{ row }">
                        <el-select
                          v-model="row.ownerUserName"
                          :disabled="!canEditDevelopmentDraft()"
                          filterable
                          clearable
                          placeholder="选择负责人（仅限账号管理中的活跃账号）"
                          style="width: 100%"
                        >
                          <el-option
                            v-for="developer in developmentDeveloperSelectOptions()"
                            :key="developer.userName"
                            :label="formatDeveloperOption(developer)"
                            :value="developer.userName"
                          >
                            <div class="user-option">
                              <span class="user-option-name">{{ developer.userName }}</span>
                              <span class="user-option-meta">{{ developer.displayName || developer.userName }}</span>
                            </div>
                          </el-option>
                        </el-select>
                      </template>
                    </el-table-column>
                    <el-table-column label="操作" width="90" fixed="right">
                      <template #default="{ $index }">
                        <el-button link type="danger" :disabled="!canEditDevelopmentDraft()" @click="deleteDevelopmentWorkItem($index)">删除</el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                </div>
              </div>

              <div class="task-evaluation-save-actions">
                <el-button type="primary" :loading="developmentDraftSaving" :disabled="!canEditDevelopmentDraft()" @click="saveDevelopmentDraft">保存</el-button>
                <el-button
                  v-if="canOperateAi && !developmentBusy()"
                  type="warning"
                  plain
                  :loading="developmentZentaoSyncing"
                  @click="syncDevelopmentTasksToZentao"
                >
                  任务同步禅道
                </el-button>
                <el-button
                  v-if="canConfirmDevelopmentDraft()"
                  type="success"
                  :loading="developmentConfirmSubmitting"
                  @click="confirmDevelopmentDraft"
                >
                  评估完成
                </el-button>
              </div>
            </template>

            <el-empty
              v-else
              description="当前还没有任务草稿。"
            />
          </div>
        </div>
      </template>
      <template v-if="stageActionForm.action === 'START_CLARIFICATION' && stageActionRow?.requirementType === '研发需求'">
        <el-form-item label="AI 辅助澄清">
          <div class="ai-clarification-option">
            <el-switch
              v-model="stageActionForm.aiClarificationEnabled"
              active-text="启用"
              inactive-text="不启用"
            />
            <span class="ai-clarification-option__hint">
              {{ stageActionForm.aiClarificationEnabled ? '开始澄清后自动生成待确认项和风险项。' : '仅进入人工澄清，不自动生成 AI 澄清项。' }}
            </span>
          </div>
        </el-form-item>
        <el-form-item label="AI 辅助分析开发任务">
          <div class="ai-clarification-option">
            <el-switch
              v-model="stageActionForm.aiDevelopmentAnalysisEnabled"
              active-text="启用"
              inactive-text="不启用"
            />
            <span class="ai-clarification-option__hint">
              {{ stageActionForm.aiDevelopmentAnalysisEnabled ? '人工确认澄清完成后，自动生成研发任务草稿。' : '澄清完成后由人工拆解研发任务。' }}
            </span>
          </div>
        </el-form-item>
      </template>
      <el-alert
        v-if="stageActionForm.action === 'CONFIRM_CLARIFICATION'"
        :title="stageActionRow?.requirementType === '研发需求'
          ? (stageActionRow.aiDevelopmentAnalysisEnabled
            ? '确认后进入待评估，AI 将根据已确认的需求拆解研发任务。分析期间只能查看。'
            : '确认后进入待评估，由你手动拆解研发任务。')
          : '确认后进入待处理。'"
        type="info" show-icon :closable="false"
      />
      <template v-if="stageActionForm.action === 'CONFIRM_DESIGN' && stageActionRow?.requirementType === '研发需求'">
        <el-form-item label="自动 AI 开发">
          <div class="ai-clarification-option">
            <el-switch
              v-model="stageActionForm.aiDevelopmentEnabled"
              active-text="启用"
              inactive-text="不启用"
            />
            <span class="ai-clarification-option__hint">
              {{ stageActionForm.aiDevelopmentEnabled ? '设计完成后由开发数字员工在研发分支自动开发并自测。' : '仅推进到开发中，由人工开发；可稍后在需求详情的 AI 分支开发区块手动启动。' }}
            </span>
          </div>
        </el-form-item>
      </template>
	      <el-form-item v-if="requiresOccurredAt(stageActionForm.action)" :label="resolveOccurredAtLabel(stageActionForm.action)">
	        <el-date-picker
	          v-model="stageActionForm.occurredAt"
          type="date"
          style="width: 100%"
          format="YYYY/MM/DD"
          value-format="YYYY/MM/DD"
          clearable
	        />
	      </el-form-item>
	      <template v-if="stageActionForm.action === 'CONFIRM_SCHEDULING'">
	        <el-form-item label="预估开发日期">
	          <el-date-picker
	            v-model="stageActionForm.plannedDevelopmentStartDate"
	            type="date"
	            style="width: 100%"
	            format="YYYY/MM/DD"
	            value-format="YYYY/MM/DD"
	            clearable
	          />
	        </el-form-item>
	        <el-form-item label="预估提测日期">
	          <el-date-picker
	            v-model="stageActionForm.plannedTestingStartDate"
	            type="date"
	            style="width: 100%"
	            format="YYYY/MM/DD"
	            value-format="YYYY/MM/DD"
	            clearable
	          />
	        </el-form-item>
	        <el-form-item label="预估上线日期">
	          <el-date-picker
	            v-model="stageActionForm.plannedReleaseDate"
	            type="date"
	            style="width: 100%"
	            format="YYYY/MM/DD"
	            value-format="YYYY/MM/DD"
	            clearable
	          />
	        </el-form-item>
	      </template>
	      <template v-if="stageActionForm.action === 'SUBMIT_TESTING'">
        <el-form-item>
          <template #label><TestingBetaLabel>AI 提测审核</TestingBetaLabel></template>
          <div class="ai-clarification-option">
            <el-switch
              v-model="submitTestAiReviewEnabled"
              active-text="执行"
              inactive-text="跳过"
              @change="handleAiReviewToggle"
            />
            <span class="ai-clarification-option__hint">
              {{ submitTestAiReviewEnabled ? '确认提测前先执行 AI 审核；审核不通过时需人工确认强制提测。' : '跳过 AI 审核直接确认提测。' }}
            </span>
          </div>
        </el-form-item>
        <template v-if="submitTestAiReviewEnabled">
          <el-divider content-position="left">AI 提测审核</el-divider>
          <el-alert
            :title="`提测 AI 审核：${resolveSubmitTestReviewStatusLabel(submitTestReview?.reviewStatus)}`"
            :description="submitTestReview?.summary || submitTestReview?.reviewMessage || '开启后执行 AI 审核；审核不通过时需人工确认才能强制提测。'"
            :type="resolveSubmitTestReviewAlertType(submitTestReview?.reviewStatus)"
            show-icon
            :closable="false"
          />
          <el-table v-if="submitTestReview?.findings?.length" :data="submitTestReview.findings" border size="small" class="submit-test-finding-table">
            <el-table-column prop="title" label="缺陷/风险" min-width="180" />
            <el-table-column prop="severity" label="级别" width="90" />
            <el-table-column prop="description" label="说明" min-width="220" />
            <el-table-column prop="evidence" label="依据" min-width="160" />
          </el-table>
          <div v-if="submitTestReview?.reviewStatus === 'FAILED'" class="submit-test-force-confirm">
            <el-checkbox v-model="submitTestForceConfirm">
              已知悉 AI 审核不通过的缺陷，人工确认强制提测（将记录确认人）
            </el-checkbox>
          </div>
          <el-button
            v-if="!submitTestReview || submitTestReview.reviewStatus === 'FAILED'"
            size="small"
            type="primary"
            plain
            :loading="submitTestReviewStarting"
            @click="startSubmitTestReviewFlow"
          >
            {{ submitTestReview ? '重新执行 AI 审核' : '执行 AI 审核' }}
          </el-button>
        </template>
        <el-form-item label="测试负责人" required class="submit-test-environment-field">
          <el-select
            v-model="submitTestOwnerUserName"
            filterable
            clearable
            placeholder="选择测试负责人（禅道测试单负责人）"
            style="width: 100%"
          >
            <el-option
              v-for="developer in developmentDeveloperSelectOptions()"
              :key="developer.userName"
              :label="formatDeveloperOption(developer)"
              :value="developer.userName"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="主测试环境" required>
          <el-select
            v-model="submitTestEnvironmentCode"
            placeholder="请选择测试环境"
            style="width: 100%"
          >
            <el-option
              v-for="env in submitTestEnvironmentOptions()"
              :key="env"
              :label="env"
              :value="env"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="禅道测试单">
          <div class="ai-clarification-option">
            <el-switch
              v-model="submitTestZentaoEnabled"
              active-text="提单"
              inactive-text="不提单"
            />
            <span class="ai-clarification-option__hint">
              {{ submitTestZentaoEnabled ? '同一需求复用已有测试单，首次创建使用所选测试负责人。' : '本次不创建测试单，保留已有回执。' }}
            </span>
          </div>
          <IntakeTestTaskReceipt v-if="stageActionVisible && stageActionRow" :key="'receipt-'+stageActionRow.id"
            :intake-id="stageActionRow.id" :can-resolve="canOperateStage && !stageSubmitting"
            :refresh-key="receiptRefresh" @change="testTaskReceipt = $event" />
        </el-form-item>
        <el-form-item>
          <template #label><TestingBetaLabel>触发 Jenkins 构建</TestingBetaLabel></template>
          <div class="ai-clarification-option">
            <el-switch
              v-model="submitTestJenkinsEnabled"
              :disabled="!deploymentSelection?.available && !submitTestJenkinsEnabled"
              @change="jenkinsSwitchTouched = true"
              active-text="构建"
              inactive-text="不构建"
            />
            <span class="ai-clarification-option__hint">
              {{ !deploymentSelection ? '正在读取系统清单…' : submitTestJenkinsEnabled
                ? '确认后登记所有勾选系统。TEST、SIT 的普通无参数发布确认由 WorkHub 处理。'
                : '本次不触发 Jenkins 构建。' }}
            </span>
          </div>
        </el-form-item>
        <IntakeReleaseSelection v-if="stageActionVisible && stageActionRow" :key="'select-'+stageActionRow.id"
          :intake-id="stageActionRow.id" :environment-code="submitTestEnvironmentCode"
          :disabled="stageSubmitting || (jenkinsSwitchTouched && !submitTestJenkinsEnabled)"
          @change="selectTestDeployment" />
      </template>
      <template v-if="['SUBMIT_TESTING', 'SUBMIT_ACCEPTANCE'].includes(stageActionForm.action)">
        <el-form-item :label="stageActionForm.action === 'SUBMIT_ACCEPTANCE' ? '实际工时（可选）' : '实际开发工时'">
          <el-input v-model="stageActionForm.actualEffort" placeholder="例如 24h" />
        </el-form-item>
        <el-form-item :label="stageActionForm.action === 'SUBMIT_ACCEPTANCE' ? '完成时间' : '实际开发完成日期'">
          <el-date-picker
            v-model="stageActionForm.actualCompletedTime"
            type="date"
            style="width: 100%"
            format="YYYY/MM/DD"
            value-format="YYYY/MM/DD"
            clearable
          />
        </el-form-item>
      </template>
      <template v-if="stageActionForm.action === 'PASS_TESTING'">
        <el-form-item label="实际开发工时" required>
          <el-input v-model="stageActionForm.actualEffort" placeholder="累计实际开发工时，例如 66h" />
        </el-form-item>
        <el-form-item label="预约验收日期">
          <el-date-picker
            v-model="stageActionForm.scheduledAcceptanceDate"
            type="date"
            style="width: 100%"
            format="YYYY/MM/DD"
            value-format="YYYY/MM/DD"
            clearable
          />
        </el-form-item>
        <el-form-item label="实际测试工时">
          <el-input v-model="stageActionForm.actualTestingEffort" placeholder="例如 8h" />
        </el-form-item>
        <el-form-item label="实际测试完成日期">
          <el-date-picker
            v-model="stageActionForm.actualTestingCompletedDate"
            type="date"
            style="width: 100%"
            format="YYYY/MM/DD"
            value-format="YYYY/MM/DD"
            clearable
          />
        </el-form-item>
      </template>
      <el-form-item v-if="stageActionForm.action === 'CONFIRM_ACCEPTANCE'" label="实际验收日期">
        <el-date-picker
          v-model="stageActionForm.acceptanceTime"
          type="date"
          style="width: 100%"
          format="YYYY/MM/DD"
          value-format="YYYY/MM/DD"
          clearable
        />
      </el-form-item>
	      <el-alert
	        v-if="['START_CLARIFICATION', 'CONFIRM_RECORDED', 'START_PROCESSING', 'SUBMIT_ACCEPTANCE', 'CONFIRM_SCHEDULING', 'CONFIRM_DESIGN', 'PASS_TESTING', 'CONFIRM_RELEASE', 'CONFIRM_ACCEPTANCE', 'SUBMIT_TESTING'].includes(stageActionForm.action)"
        :title="`确认执行“${resolveActionLabel(stageActionForm.action)}”后，需求状态将自动推进。`"
        type="info"
        show-icon
        :closable="false"
      />
    </el-form>

    <template v-if="!isDevelopmentTaskEvaluationDialog" #footer>
      <el-button @click="stageActionVisible = false">取消</el-button>
      <el-button
        type="primary"
        :loading="stageSubmitting"
        :disabled="stageActionForm.action === 'COMPLETE_EVALUATION' && stageActionRow?.requirementType === '研发需求' && (!developmentAnalysis?.draft || developmentAnalysis.status !== 'DRAFT')
          || stageActionForm.action === 'SUBMIT_TESTING' && !deploymentSelection"
        @click="submitStageAction"
      >
        {{ stageActionForm.action === 'SUBMIT_TESTING' ? (submitTestJenkinsEnabled ? '确认提测并构建 ' + deploymentSelection?.count + ' 个系统' : '确认提测') : '确认' }}
      </el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="detailVisible"
    title="需求详情"
    width="86vw"
    top="5vh"
    class="intake-detail-dialog"
    destroy-on-close
    @closed="resetDetailDialog"
  >
    <el-skeleton :loading="detailLoading" animated>
      <template #template>
        <el-skeleton-item variant="h3" style="width: 55%" />
        <el-skeleton-item variant="text" style="margin-top: 16px" />
        <el-skeleton-item variant="text" />
        <el-skeleton-item variant="text" />
      </template>

      <template #default>
        <template v-if="selectedDetail">
          <el-alert v-if="detailPhase" type="info" show-icon :closable="false"
                    :title="analysisLabel(detailPhase) + '，当前仅可查看，分析结束后自动恢复编辑。'" />
          <el-tabs v-model="detailActiveTab" class="detail-tabs" @tab-change="handleDetailTabChange">
            <el-tab-pane label="基本信息" name="basic">
              <template v-if="selectedDetail.structuredData">
                <div class="detail-basic-layout">
                  <div class="detail-basic-main">
                    <el-descriptions :column="2" border>
                      <el-descriptions-item label="需求状态">
                        <span class="demand-status-chip" :class="resolveDemandStatusClass(selectedDetail.demandStatus)">
                          {{ analysisLabel(detailPhase) || selectedDetail.demandStatus || '-' }}
                        </span>
                      </el-descriptions-item>
                      <template v-if="selectedDetail.demandStatus === '已暂停'">
                        <el-descriptions-item label="暂停前状态">
                          {{ selectedDetail.pausePreviousDemandStatus || '-' }}
                        </el-descriptions-item>
                        <el-descriptions-item label="暂停日期">
                          {{ formatDisplayDate(selectedDetail.pauseDate) }}
                        </el-descriptions-item>
                        <el-descriptions-item label="暂停原因" :span="2">
                          {{ selectedDetail.pauseReason || '-' }}
                        </el-descriptions-item>
                      </template>
                      <el-descriptions-item label="审批编号">
                        <span class="copyable-detail-value">
                          <span>{{ selectedDetail.structuredData.approvalCode || '-' }}</span>
                          <el-button
                            class="requirement-copy-button"
                            :icon="DocumentCopy"
                            link
                            size="small"
                            title="复制审批编号"
                            @click.stop="copyRequirementValue('审批编号', selectedDetail.structuredData.approvalCode)"
                          />
                          <el-button v-if="!detailPhase && canUpdateMetadata" link size="small" @click.stop="openApprovalCodeDialog">编辑</el-button>
                        </span>
                      </el-descriptions-item>
                      <el-descriptions-item label="提出人">
                        {{ selectedDetail.structuredData.proposerName || selectedDetail.senderName || '-' }}
                      </el-descriptions-item>
                      <el-descriptions-item label="提交时间">{{ formatDisplayTime(selectedDetail.structuredData.submittedTime) }}</el-descriptions-item>
                      <el-descriptions-item label="需求类型">
                        <span class="copyable-detail-value">
                          <span>{{ selectedDetail.structuredData.requirementType || '-' }}</span>
                          <el-button v-if="!detailPhase && canUpdateMetadata" link size="small" @click.stop="openRequirementTypeDialog">编辑</el-button>
                        </span>
                      </el-descriptions-item>
                      <el-descriptions-item label="需求名称" :span="2">
                        <span class="copyable-detail-value">
                          <span>{{ selectedDetail.structuredData.requirementName || '-' }}</span>
                          <el-button
                            v-if="selectedDetail.structuredData.requirementName"
                            class="requirement-copy-button"
                            :icon="DocumentCopy"
                            link
                            size="small"
                            title="复制需求名称"
                            @click.stop="copyRequirementValue('需求名称', selectedDetail.structuredData.requirementName)"
                          />
                        </span>
                      </el-descriptions-item>
                      <el-descriptions-item label="审批标题" :span="2">{{ selectedDetail.structuredData.approvalTitle || '-' }}</el-descriptions-item>
                      <el-descriptions-item label="所在部门">{{ selectedDetail.structuredData.department || '-' }}</el-descriptions-item>
                      <el-descriptions-item label="业务线">
                        <span class="copyable-detail-value">
                          <span>{{ formatIntakeBusinessLine(selectedDetail.structuredData.businessLineCode, selectedDetail.structuredData.businessLine) }}</span>
                          <el-button v-if="!detailPhase && canUpdateMetadata" link size="small" @click.stop="openBusinessLineDialog">编辑</el-button>
                        </span>
                      </el-descriptions-item>
                      <el-descriptions-item v-if="isDevelopmentRequirement(selectedDetail)" label="涉及系统" :span="2">
                        {{ selectedDetail.involvedSystems?.length ? selectedDetail.involvedSystems.join('、') : '-' }}
                      </el-descriptions-item>
                      <el-descriptions-item label="备注" :span="2">{{ selectedDetail.structuredData.remark || '-' }}</el-descriptions-item>
                    </el-descriptions>

	                    <div class="section-title">需求描述</div>
	                    <div class="detail-block">{{ selectedDetail.structuredData.requirementSummary || '-' }}</div>

	                    <template v-if="canGenerateSqlDraft(selectedDetail)">
                      <div class="section-title">交付数据文件</div>
                      <el-table
                        v-if="deliveryDataAttachments(selectedDetail).length"
                        :data="deliveryDataAttachments(selectedDetail)"
                        size="small"
                        border
                      >
                        <el-table-column prop="fileName" label="文件名" min-width="280" />
                        <el-table-column prop="contentType" label="内容类型" min-width="180" />
                        <el-table-column label="上传时间" width="180">
                          <template #default="{ row }">
                            {{ formatDisplayTime(row.createdAt) }}
                          </template>
                        </el-table-column>
                        <el-table-column label="操作" width="96">
                          <template #default="{ row }">
                            <el-button link type="primary" @click="handleDownload(row)">下载</el-button>
                          </template>
                        </el-table-column>
                      </el-table>
                      <el-empty v-else description="暂无交付数据文件" />
                    </template>

                    <template v-if="isDevelopmentRequirement(selectedDetail)">
                      <div class="section-title section-title--actions">
                        <span>研发协同</span>
                        <el-button v-if="canCopyCollaboration" type="primary" plain size="small" @click="copyDevelopmentCollaborationInfo()">
                          复制协同信息
                        </el-button>
                      </div>
                      <el-descriptions :column="2" border>
                        <el-descriptions-item label="研发分支" :span="2">
                          <div class="collaboration-field">
                            <el-input v-model="developmentBranchForm.name" :readonly="!!detailPhase" placeholder="feature/..." />
                            <el-button
                              type="primary"
                              link
                              :disabled="!developmentBranchForm.name.trim()"
                              @click="copyDevelopmentBranch(developmentBranchForm.name)"
                            >
                              复制
                            </el-button>
                            <el-button v-if="!detailPhase && canUpdateMetadata" type="primary" :loading="developmentBranchSubmitting" @click="submitDevelopmentBranch">
                              保存
                            </el-button>
                          </div>
                        </el-descriptions-item>
                        <el-descriptions-item label="禅道地址" :span="2">
                          <div class="collaboration-field">
                            <el-input v-model="zentaoForm.url" :readonly="!!detailPhase" placeholder="https://zentao.example.com/..." />
                            <el-button
                              type="primary"
                              link
                              :disabled="!zentaoForm.url.trim()"
                              @click="openExternalLink(zentaoForm.url)"
                            >
                              打开
                            </el-button>
                            <el-button v-if="!detailPhase && canUpdateMetadata" type="primary" :loading="zentaoSubmitting" @click="submitZentaoLink">
                              保存
                            </el-button>
                          </div>
                        </el-descriptions-item>
                      </el-descriptions>
                    </template>

                    <template v-if="canGenerateSqlDraft(selectedDetail)">
                      <div class="section-title">SQL 草稿</div>
                      <div class="sql-draft-panel">
                        <div class="sql-draft-header">
                          <div>
                            <div class="sql-draft-title">AI 仅生成草稿，不连接数据库、不执行 SQL</div>
                            <div class="sql-draft-subtitle">如果表名、字段或口径不明确，AI 会在待确认问题中列出。</div>
                          </div>
                          <el-button type="primary" :loading="sqlDraftSubmitting" @click="generateSqlDraft">
                            {{ selectedDetail.structuredData.sqlDraft ? '重新生成 SQL 草稿' : '生成 SQL 草稿' }}
                          </el-button>
                        </div>
                        <template v-if="selectedDetail.structuredData.sqlDraft">
                          <el-descriptions :column="2" border class="sql-draft-meta">
                            <el-descriptions-item label="方言">{{ selectedDetail.structuredData.sqlDraft.dialect || 'MySQL' }}</el-descriptions-item>
                            <el-descriptions-item label="生成时间">{{ formatDisplayTime(selectedDetail.structuredData.sqlDraft.generatedAt) }}</el-descriptions-item>
                            <el-descriptions-item label="生成来源">{{ selectedDetail.structuredData.sqlDraft.generator || '-' }}</el-descriptions-item>
                            <el-descriptions-item label="用途说明">{{ selectedDetail.structuredData.sqlDraft.explanation || '-' }}</el-descriptions-item>
                          </el-descriptions>
                          <pre class="sql-block">{{ selectedDetail.structuredData.sqlDraft.sql || '-- 无可用 SQL 草稿，请先确认问题后重新生成' }}</pre>
                          <div class="sql-draft-grid">
                            <div>
                              <div class="mini-title">参数说明</div>
                              <ul v-if="selectedDetail.structuredData.sqlDraft.parameters.length" class="plain-list">
                                <li v-for="item in selectedDetail.structuredData.sqlDraft.parameters" :key="item">{{ item }}</li>
                              </ul>
                              <span v-else class="muted-text">无</span>
                            </div>
                            <div>
                              <div class="mini-title">AI 推断</div>
                              <ul v-if="selectedDetail.structuredData.sqlDraft.assumptions.length" class="plain-list">
                                <li v-for="item in selectedDetail.structuredData.sqlDraft.assumptions" :key="item">{{ item }}</li>
                              </ul>
                              <span v-else class="muted-text">无</span>
                            </div>
                            <div>
                              <div class="mini-title">待确认问题</div>
                              <ul v-if="selectedDetail.structuredData.sqlDraft.questions.length" class="plain-list warning-list">
                                <li v-for="item in selectedDetail.structuredData.sqlDraft.questions" :key="item">{{ item }}</li>
                              </ul>
                              <span v-else class="muted-text">无</span>
                            </div>
                            <div>
                              <div class="mini-title">执行风险提示</div>
                              <ul v-if="selectedDetail.structuredData.sqlDraft.riskWarnings.length" class="plain-list warning-list">
                                <li v-for="item in selectedDetail.structuredData.sqlDraft.riskWarnings" :key="item">{{ item }}</li>
                              </ul>
                              <span v-else class="muted-text">无</span>
                            </div>
                          </div>
                        </template>
                      </div>
                    </template>
                  </div>

                  <aside class="detail-lifecycle-panel">
                    <el-timeline class="stage-timeline">
                      <el-timeline-item
                        v-for="item in detailStageTimeline"
                        :key="item.status"
                        :timestamp="item.timestamp"
                        placement="top"
                        :color="item.color"
                      >
                        <div class="stage-timeline-item" :class="{ 'stage-timeline-item--active': item.active }">
                          <div class="stage-timeline-title">
                            <span>{{ item.title }}</span>
                            <el-tag v-if="item.completed" size="small" type="success" effect="plain">已完成</el-tag>
                          </div>
                          <div v-if="item.metrics?.length" class="stage-timeline-metrics">
                            <span v-for="metric in item.metrics" :key="metric.label" class="stage-timeline-metric">
                              {{ metric.label }}：{{ metric.value }}
                              <el-tag v-if="metric.tag" size="small" :type="metric.type || 'info'" effect="plain">
                                {{ metric.tag }}
                              </el-tag>
                            </span>
                          </div>
                        </div>
                      </el-timeline-item>
                    </el-timeline>
                  </aside>
                </div>
              </template>
              <el-empty v-else description="尚未抽取出结构化字段" />
            </el-tab-pane>

            <el-tab-pane v-if="isDevelopmentRequirement(selectedDetail)" label="需求澄清" name="clarification">
              <div class="task-evaluation-layout task-evaluation-layout--detail">
                <div class="task-evaluation-toolbar-card ai-status-toolbar">
                  <div class="ai-status-display" :class="`ai-status-display--${aiStatusVisual(clarificationAnalysis?.status).tone}`">
                    <div class="ai-status-icon">
                      <el-icon :size="38">
                        <component
                          :is="aiStatusVisual(clarificationAnalysis?.status).icon"
                          :class="{ 'ai-status-icon--spin': aiStatusVisual(clarificationAnalysis?.status).spin }"
                        />
                      </el-icon>
                    </div>
                    <div class="ai-status-text">
                      <div class="ai-status-label">{{ resolveClarificationStatusLabel(clarificationAnalysis?.status) }}</div>
                      <div v-if="clarificationAnalysis?.message" class="ai-status-message">{{ clarificationAnalysis.message }}</div>
                    </div>
                  </div>
                  <div class="ai-status-actions">
                    <el-button
                      type="primary"
                      plain
                      v-if="canOperateAi && selectedDetail.demandStatus === '待澄清'"
                      :loading="clarificationAnalysisSubmitting"
                      :disabled="!!detailPhase || isClarificationInProgress(clarificationAnalysis)"
                      @click="runClarificationAnalysis"
                    >
                      {{ clarificationAnalysis ? '重新分析' : '分析澄清项' }}
                    </el-button>
                    <el-button
                      circle
                      :icon="Refresh"
                      :loading="clarificationRefreshing"
                      title="刷新最新澄清数据"
                      @click="refreshClarificationData"
                    />
                  </div>
                </div>

                <div v-if="clarificationRounds.length" class="task-evaluation-section">
                  <el-table :data="clarificationRounds" size="small" class="clarification-round-table">
                    <el-table-column label="轮次" width="80">
                      <template #default="{ $index }">第 {{ clarificationRounds.length - $index }} 轮</template>
                    </el-table-column>
                    <el-table-column label="状态" width="90">
                      <template #default="{ row }">
                        <el-tag size="small" :type="resolveClarificationRunStatusType(row.status)" effect="plain">
                          {{ resolveClarificationStatusLabel(row.status) }}
                        </el-tag>
                      </template>
                    </el-table-column>
                    <el-table-column label="开始时间" min-width="160">
                      <template #default="{ row }">{{ runStartedText(row) }}</template>
                    </el-table-column>
                    <el-table-column label="结束时间" min-width="160">
                      <template #default="{ row }">{{ clarifyRoundFinishedText(row) }}</template>
                    </el-table-column>
                    <el-table-column label="待确认项" width="80" align="center">
                      <template #default="{ row }">{{ clarificationHistoryItems(row, 'QUESTION').length }}</template>
                    </el-table-column>
                    <el-table-column label="风险项" width="80" align="center">
                      <template #default="{ row }">{{ clarificationHistoryItems(row, 'RISK').length }}</template>
                    </el-table-column>
                    <el-table-column label="失败原因" min-width="180" show-overflow-tooltip>
                      <template #default="{ row }">{{ row.status === 'FAILED' ? (row.message || '—') : '—' }}</template>
                    </el-table-column>
                    <el-table-column label="操作" width="90" fixed="right">
                      <template #default="{ row }">
                        <el-button link type="primary" size="small" @click="openClarificationRoundDialog(row)">
                          详情
                        </el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                </div>
                <el-empty v-else description="暂无澄清记录。待澄清阶段可手动发起 AI 分析。" />

                <el-dialog
                  v-model="clarificationRoundDialogVisible"
                  :title="clarificationRoundDialogTitle"
                  width="760px"
                  append-to-body
                >
                  <div v-if="clarificationRoundDialogRun">
                    <div class="muted-text clarification-round-meta">
                      开始：{{ runStartedText(clarificationRoundDialogRun) }}
                      · 结束：{{ clarifyRoundFinishedText(clarificationRoundDialogRun) }}
                    </div>
                    <div
                      v-if="clarificationRoundDialogRun.status === 'FAILED' && clarificationRoundDialogRun.message"
                      class="clarification-round-failure"
                    >
                      失败原因：{{ clarificationRoundDialogRun.message }}
                    </div>

                    <template v-if="!detailPhase && canOperateAi && isClarificationRoundLatest(clarificationRoundDialogRun)">
                  <div class="task-evaluation-section">
                    <div class="section-title">待确认项</div>
                    <div v-if="clarificationItems('QUESTION').length" class="clarification-item-list">
                      <div v-for="item in clarificationItems('QUESTION')" :key="clarificationReplyKey(item)" class="task-evaluation-info-card clarification-item-card">
                        <div class="mini-title mini-title--actions">
                          <span>{{ item.index + 1 }}. {{ item.title }}</span>
                          <el-tag size="small" :type="resolveClarificationItemStatusType(item)" effect="plain">
                            {{ resolveClarificationItemStatusLabel(item) }}
                          </el-tag>
                        </div>
                        <div v-if="item.description" class="task-description-content">{{ item.description }}</div>
                        <div v-if="item.evidence" class="muted-text">依据：{{ item.evidence }}</div>
                        <el-input
                          v-model="item.responseText"
                          type="textarea"
                          :rows="3"
                          placeholder="填写人工回复或确认口径"
                        />
                        <div class="task-evaluation-save-actions task-evaluation-save-actions--inline">
                          <el-button
                            type="primary"
                            size="small"
                            :loading="clarificationReplySubmittingKey === clarificationReplyKey(item)"
                            @click="saveClarificationReply(item)"
                          >
                            保存回复
                          </el-button>
                        </div>
                      </div>
                    </div>
                    <el-empty v-else description="当前没有待确认项" />
                  </div>

                  <div class="task-evaluation-section">
                    <div class="section-title">风险项</div>
                    <div v-if="clarificationItems('RISK').length" class="clarification-item-list">
                      <div v-for="item in clarificationItems('RISK')" :key="clarificationReplyKey(item)" class="task-evaluation-info-card clarification-item-card">
                        <div class="mini-title mini-title--actions">
                          <span>{{ item.index + 1 }}. {{ item.title }}</span>
                          <el-tag size="small" :type="resolveClarificationItemStatusType(item)" effect="plain">
                            {{ resolveClarificationItemStatusLabel(item) }}
                          </el-tag>
                        </div>
                        <div v-if="item.description" class="task-description-content">{{ item.description }}</div>
                        <div v-if="item.evidence" class="muted-text">依据：{{ item.evidence }}</div>
                        <el-input
                          v-model="item.responseText"
                          type="textarea"
                          :rows="2"
                          placeholder="可补充风险处理说明"
                        />
                        <div class="task-evaluation-save-actions task-evaluation-save-actions--inline">
                          <el-button
                            type="primary"
                            size="small"
                            :loading="clarificationReplySubmittingKey === clarificationReplyKey(item)"
                            @click="saveClarificationReply(item)"
                          >
                            确认风险
                          </el-button>
                        </div>
                      </div>
                    </div>
                    <el-empty v-else description="当前没有风险项" />
                  </div>
                    </template>

                    <template v-else>
                      <div v-if="(clarificationRoundDialogRun?.items || []).length" class="task-evaluation-section">
                        <div class="section-title">待确认项（只读）</div>
                        <div v-if="clarificationHistoryItems(clarificationRoundDialogRun, 'QUESTION').length" class="clarification-item-list">
                          <div
                            v-for="item in clarificationHistoryItems(clarificationRoundDialogRun, 'QUESTION')"
                            :key="`${clarificationRoundDialogRun?.id}-q-${item.index}`"
                            class="task-evaluation-info-card clarification-item-card"
                          >
                            <div class="mini-title mini-title--actions">
                              <span>{{ item.index + 1 }}. {{ item.title }}</span>
                              <el-tag size="small" :type="resolveClarificationItemStatusType(item)" effect="plain">
                                {{ resolveClarificationItemStatusLabel(item) }}
                              </el-tag>
                            </div>
                            <div v-if="item.description" class="task-description-content">{{ item.description }}</div>
                            <div v-if="item.evidence" class="muted-text">依据：{{ item.evidence }}</div>
                            <div v-if="item.responseText" class="muted-text">回复：{{ item.responseText }}</div>
                            <div v-if="item.respondedBy" class="muted-text">回复人：{{ item.respondedBy }} · {{ formatClarificationTime(item.respondedAt) }}</div>
                          </div>
                        </div>
                        <el-empty v-else description="该轮没有待确认项" :image-size="48" />

                        <div class="section-title clarification-round-subsection">风险项（只读）</div>
                        <div v-if="clarificationHistoryItems(clarificationRoundDialogRun, 'RISK').length" class="clarification-item-list">
                          <div
                            v-for="item in clarificationHistoryItems(clarificationRoundDialogRun, 'RISK')"
                            :key="`${clarificationRoundDialogRun?.id}-r-${item.index}`"
                            class="task-evaluation-info-card clarification-item-card"
                          >
                            <div class="mini-title mini-title--actions">
                              <span>{{ item.index + 1 }}. {{ item.title }}</span>
                              <el-tag size="small" :type="resolveClarificationItemStatusType(item)" effect="plain">
                                {{ resolveClarificationItemStatusLabel(item) }}
                              </el-tag>
                            </div>
                            <div v-if="item.description" class="task-description-content">{{ item.description }}</div>
                            <div v-if="item.evidence" class="muted-text">依据：{{ item.evidence }}</div>
                            <div v-if="item.responseText" class="muted-text">回复：{{ item.responseText }}</div>
                            <div v-if="item.respondedBy" class="muted-text">回复人：{{ item.respondedBy }} · {{ formatClarificationTime(item.respondedAt) }}</div>
                          </div>
                        </div>
                        <el-empty v-else description="该轮没有风险项" :image-size="48" />
                      </div>
                      <div v-else class="muted-text">该轮未生成澄清项</div>
                    </template>
                  </div>
                </el-dialog>
              </div>
            </el-tab-pane>

            <el-tab-pane v-if="isDevelopmentRequirement(selectedDetail)" label="研发任务" name="evaluation">
              <div class="task-evaluation-layout task-evaluation-layout--detail">
                <div class="task-evaluation-toolbar-card ai-status-toolbar">
                  <div class="ai-status-display" :class="`ai-status-display--${aiStatusVisual(developmentAnalysis?.status).tone}`">
                    <div class="ai-status-icon">
                      <el-icon :size="38">
                        <component
                          :is="aiStatusVisual(developmentAnalysis?.status).icon"
                          :class="{ 'ai-status-icon--spin': aiStatusVisual(developmentAnalysis?.status).spin }"
                        />
                      </el-icon>
                    </div>
                    <div class="ai-status-text">
                      <div class="ai-status-label">{{ resolveDevelopmentAnalysisStatusLabel(developmentAnalysis?.status) }}</div>
                      <div v-if="developmentAnalysis?.message" class="ai-status-message">{{ developmentAnalysis.message }}</div>
                      <details v-if="developmentAnalysis?.status === 'FAILED' && developmentAnalysis.errorStack" class="analysis-error-details">
                        <summary>查看错误堆栈</summary>
                        <pre>{{ developmentAnalysis.errorStack }}</pre>
                      </details>
                    </div>
                  </div>
                  <div class="ai-status-actions">
                    <el-button
                      v-if="canRunDevelopmentAnalysis()"
                      type="primary"
                      plain
                      :loading="developmentRoundRetrying"
                      @click="retryDevelopmentRound"
                    >
                      {{ manualDevelopmentDraft || !developmentAnalysis ? 'AI 拆解任务' : '重新分析' }}
                    </el-button>
                    <el-button
                      v-if="canRunDevelopmentAnalysis() && developmentAnalysis?.status === 'FAILED' && !developmentAnalysis.draft"
                      @click="ensureManualDevelopmentDraft"
                    >
                      手动拆解
                    </el-button>
                    <el-button
                      circle
                      :icon="Refresh"
                      :loading="developmentRefreshing"
                      title="刷新最新研发任务数据"
                      @click="refreshDevelopmentData"
                    />
                  </div>
                </div>

                <div v-if="developmentRounds.length" class="task-evaluation-section">
                  <el-table :data="developmentRounds" size="small" class="clarification-round-table">
                    <el-table-column label="轮次" width="80">
                      <template #default="{ $index }">第 {{ developmentRounds.length - $index }} 轮</template>
                    </el-table-column>
                    <el-table-column label="状态" width="90">
                      <template #default="{ row }">
                        <el-tag size="small" :type="developmentRoundStatusType(row.status)" effect="plain">
                          {{ resolveDevelopmentAnalysisStatusLabel(row.status) }}
                        </el-tag>
                      </template>
                    </el-table-column>
                    <el-table-column label="开始时间" min-width="150">
                      <template #default="{ row }">{{ developmentRoundStartedText(row) }}</template>
                    </el-table-column>
                    <el-table-column label="结束时间" min-width="150">
                      <template #default="{ row }">{{ developmentRoundFinishedText(row) }}</template>
                    </el-table-column>
                    <el-table-column label="任务数" width="80" align="center">
                      <template #default="{ row }">{{ developmentRoundWorkItems(row).length }}</template>
                    </el-table-column>
                    <el-table-column label="失败原因" min-width="180" show-overflow-tooltip>
                      <template #default="{ row }">{{ row.status === 'FAILED' ? (row.message || '—') : '—' }}</template>
                    </el-table-column>
                    <el-table-column label="操作" width="130" fixed="right">
                      <template #default="{ row }">
                        <el-button link type="primary" size="small" @click="openDevelopmentRoundDialog(row)">详情</el-button>
                        <el-button
                          v-if="canRunDevelopmentAnalysis()"
                          link
                          type="warning"
                          size="small"
                          :loading="developmentRoundRetrying"
                          @click="retryDevelopmentRound"
                        >
                          重试
                        </el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                </div>

                <template v-if="developmentAnalysis?.draft && !manualDevelopmentDraft">
                  <div class="task-evaluation-section">
                    <div class="task-evaluation-info-card">
                      <div class="mini-title mini-title--actions">
                        <span>AI评估摘要</span>
                        <el-link
                          v-if="developmentAnalysis.draft.requirementWikiUrl"
                          :href="developmentAnalysis.draft.requirementWikiUrl"
                          target="_blank"
                          type="primary"
                          :underline="false"
                        >
                          需求文档
                        </el-link>
                      </div>
                      <div class="task-description-content task-description-content--detail">
                        {{ developmentAnalysis.draft.summary || '-' }}
                      </div>
                    </div>
                  </div>

                  <div class="task-evaluation-section">
                    <div class="section-title">AI识别需求点</div>
                    <div class="task-evaluation-info-card">
                      <ol v-if="developmentAnalysis.draft.requirementChangePoints?.length" class="requirement-change-list">
                        <li v-for="point in developmentAnalysis.draft.requirementChangePoints" :key="point">{{ point }}</li>
                      </ol>
                      <span v-else class="muted-text">无</span>
                    </div>
                  </div>
                </template>
                <div class="task-evaluation-toolbar-card">
                  <div class="task-evaluation-toolbar-main">
                    <div class="task-evaluation-toolbar">
                    </div>
                  </div>
                </div>

	                <div class="task-evaluation-scroll task-evaluation-scroll--detail">
	                  <div class="task-evaluation-output-grid">
	                    <div class="task-evaluation-info-card">
	                      <div class="mini-title mini-title--actions">
	                        <span>评估输出</span>
	                        <el-link
	                          v-if="developmentAnalysis?.draft?.requirementWikiUrl"
	                          :href="developmentAnalysis.draft.requirementWikiUrl"
	                          target="_blank"
	                          type="primary"
	                          :underline="false"
	                        >
	                          需求文档
	                        </el-link>
	                      </div>
	                      <div class="task-metric-grid">
	                        <div class="task-metric-card">
	                          <div class="task-metric-label">任务总预估工时</div>
	                          <el-input
	                            v-if="developmentAnalysis?.draft"
	                            :model-value="firstDisplayValue(developmentAnalysis.draft.totalEstimatedEffort)"
                            disabled
                          />
	                          <div v-else class="task-metric-value">-</div>
	                        </div>
	                        <div class="task-metric-card">
	                          <div class="task-metric-label">任务测试预估工时</div>
	                          <el-input
	                            v-if="developmentAnalysis?.draft"
	                            v-model="developmentAnalysis.draft.testingEstimatedEffort"
	                            :disabled="!canEditDevelopmentDraft()"
	                            placeholder="例如 4h"
	                            clearable
	                            @input="syncDevelopmentTotalEffort"
	                          />
	                          <div v-else class="task-metric-value">-</div>
	                        </div>
		                      </div>
                      <div class="task-description-block">
                        <div class="task-description-title">{{ manualDevelopmentDraft ? '需求描述' : '分析摘要' }}</div>
                        <div class="task-description-content task-description-content--detail">
                          {{ developmentAnalysis?.draft?.summary || '—' }}
                        </div>
                      </div>
                    </div>
                  </div>

                  <template v-if="developmentAnalysis?.draft">
                    <div class="task-evaluation-section">
                      <div class="section-title">需求点</div>
                      <div class="task-evaluation-info-card">
                        <ol v-if="developmentAnalysis.draft.requirementChangePoints?.length" class="requirement-change-list">
                          <li v-for="point in developmentAnalysis.draft.requirementChangePoints" :key="point">{{ point }}</li>
                        </ol>
                        <span v-else class="muted-text">暂无需求点。</span>
                      </div>
                    </div>

                    <div class="task-evaluation-section">
                      <div class="section-title section-title--actions">
                        <span>任务拆解</span>
                        <el-button size="small" type="primary" plain :disabled="!canEditDevelopmentDraft()" @click="addDevelopmentWorkItem">
                          新增任务项
                        </el-button>
                      </div>
                      <div class="task-workitem-table">
                        <el-table
                          v-loading="developmentDraftSaving"
                          :data="developmentAnalysis.draft.workItems"
                          border
                        >
                          <el-table-column label="任务项" min-width="420">
                            <template #default="{ row }">
                              <el-input
                                v-model="row.title"
                                :disabled="!canEditDevelopmentDraft()"
                                type="textarea"
                                :rows="3"
                                placeholder="请输入任务项"
                              />
                            </template>
                          </el-table-column>
                          <el-table-column label="改动点" min-width="320">
                            <template #default="{ row }">
                              <el-input
                                v-model="row.description"
                                :disabled="!canEditDevelopmentDraft()"
                                type="textarea"
                                :rows="3"
                                placeholder="简述改动点"
                              />
                            </template>
                          </el-table-column>
                          <el-table-column label="工时（h）" width="140">
                            <template #default="{ row }">
                              <el-input v-model="row.estimatedEffort" :disabled="!canEditDevelopmentDraft()" placeholder="例如 8" @input="syncDevelopmentTotalEffort" />
                            </template>
                          </el-table-column>
                          <el-table-column label="涉及系统" min-width="260">
                            <template #default="{ row }">
                              <el-select
                                v-model="row.systemTags"
                                :disabled="!canEditDevelopmentDraft()"
                                multiple
                                filterable
                                collapse-tags
                                collapse-tags-tooltip
                                placeholder="选择涉及系统"
                                :no-data-text="stageActionForm.projectGroup ? '当前业务线暂无可选系统' : '请先完善需求本身的业务线'"
                                style="width: 100%"
                              >
                                  <el-option
                                  v-for="system in developmentSystemSelectOptions()"
                                  :key="system.id"
                                  :label="system.enabled === false ? `${system.systemName}（已保存）` : system.systemScope === 'MIDDLE_PLATFORM' ? `${system.systemName}（中台）` : system.systemName"
                                  :value="system.systemName"
                                />
                              </el-select>
                            </template>
                          </el-table-column>
                          <el-table-column label="负责人" width="220">
                            <template #default="{ row }">
                              <el-select
                                v-model="row.ownerUserName"
                                :disabled="!canEditDevelopmentDraft()"
                                filterable
                                clearable
                                placeholder="选择负责人（仅限账号管理中的活跃账号）"
                                style="width: 100%"
                              >
                                <el-option
                                  v-for="developer in developmentDeveloperSelectOptions()"
                                  :key="developer.userName"
                                  :label="formatDeveloperOption(developer)"
                                  :value="developer.userName"
                                >
                                  <div class="user-option">
                                    <span class="user-option-name">{{ developer.userName }}</span>
                                    <span class="user-option-meta">{{ developer.displayName || developer.userName }}</span>
                                  </div>
                                </el-option>
                              </el-select>
                            </template>
                          </el-table-column>
                          <el-table-column label="禅道任务" width="90">
                            <template #default="{ row }">
                              <el-link v-if="row.zentaoTaskUrl" :href="row.zentaoTaskUrl" target="_blank" type="primary">#{{ row.zentaoTaskId }}</el-link>
                              <span v-else class="muted-text">—</span>
                            </template>
                          </el-table-column>
                          <el-table-column label="操作" width="90" fixed="right">
                            <template #default="{ $index }">
                              <el-button link type="danger" :disabled="!canEditDevelopmentDraft()" @click="deleteDevelopmentWorkItem($index)">删除</el-button>
                            </template>
                          </el-table-column>
                        </el-table>
                      </div>
                    </div>
                    <div class="task-evaluation-save-actions">
                      <el-button type="primary" :loading="developmentDraftSaving" :disabled="!canEditDevelopmentDraft()" @click="saveDevelopmentDraft">保存</el-button>
                      <el-button
                        v-if="canOperateAi && !developmentBusy()"
                        type="warning"
                        plain
                        :loading="developmentZentaoSyncing"
                        @click="syncDevelopmentTasksToZentao"
                      >
                        任务同步禅道
                      </el-button>
                      <el-button
                        v-if="canConfirmDevelopmentDraft()"
                        type="success"
                        :loading="developmentConfirmSubmitting"
                        @click="confirmDevelopmentDraft"
                      >
                        评估完成
                      </el-button>
                    </div>
                  </template>

                  <el-empty v-else-if="!detailPhase" description="当前还没有任务草稿。" />

                <div v-if="aiDevelopment || aiDevelopmentStartable" class="task-evaluation-section">
                  <div class="section-title section-title--actions">
                    <span>AI 分支开发</span>
                    <el-button
                      v-if="!detailPhase && aiDevelopment && canOperateStage && selectedDetail?.demandStatus === '开发中' && (aiDevelopment.executionStatus === 'FAILED' || (aiDevelopment.executionStatus === 'PENDING' && !aiDevelopment.agentConversationId))"
                      size="small" type="primary" plain :loading="retryingAiDevelopment" @click="retryAiDevelopmentAction"
                      >重试</el-button>
                    <el-button
                      v-else-if="!detailPhase && aiDevelopmentStartable"
                      size="small" type="primary" plain :loading="retryingAiDevelopment" @click="retryAiDevelopmentAction"
                      >启动 AI 开发</el-button>
                  </div>
                  <div class="task-evaluation-info-card">
                    <div class="task-metric-grid">
                      <div class="task-metric-card">
                        <div class="task-metric-label">执行状态</div>
                        <div class="task-metric-value">{{ aiDevelopment ? resolveAiDevelopmentStatusLabel(aiDevelopment.executionStatus) : '未启动' }}</div>
                      </div>
                      <div class="task-metric-card">
                        <div class="task-metric-label">研发分支</div>
                        <div class="task-metric-value">{{ aiDevelopment?.developmentBranch || selectedDetail?.structuredData?.developmentBranchName || '-' }}</div>
                      </div>
                      <div class="task-metric-card">
                        <div class="task-metric-label">开发对话</div>
                        <div class="task-metric-value">
                          <el-button
                            v-if="aiDevelopment?.agentId && aiDevelopment.agentConversationId"
                            link type="primary"
                            @click="router.push({ name: 'agent-conversations', params: { agentId: aiDevelopment.agentId, conversationId: aiDevelopment.agentConversationId } })"
                          >查看对话</el-button>
                          <span v-else>-</span>
                        </div>
                      </div>
                    </div>
                    <div v-if="aiDevelopment?.executionMessage" class="muted-text">{{ aiDevelopment.executionMessage }}</div>
                    <div v-else-if="!aiDevelopment" class="muted-text">设计完成时选择了人工开发；如需 AI 接手，点击「启动 AI 开发」。</div>
                  </div>
                </div>

                <IntakeTestDeploymentPanel v-if="detailVisible && detailActiveTab === 'evaluation' && selectedDetail" :key="'test-'+selectedDetail.id"
                  :intake-id="selectedDetail.id" :environment-code="submitTestReview?.jenkinsEnvironmentCode || undefined"
                  :can-publish="!detailPhase && canOperateStage && ['开发中', '开发完成', '测试中'].includes(selectedDetail.demandStatus)" />
                <div v-if="submitTestReview" class="task-evaluation-section">
                  <div class="section-title">提测 AI 审核与回执</div>
                    <div class="task-evaluation-info-card">
                    <div class="task-metric-grid">
                      <div class="task-metric-card">
                        <div class="task-metric-label">审核结论</div>
                        <div class="task-metric-value">{{ resolveSubmitTestReviewStatusLabel(submitTestReview.reviewStatus) }}</div>
                      </div>
                      <div class="task-metric-card">
                        <div class="task-metric-label">提测环境</div>
                        <div class="task-metric-value">{{ submitTestReview.jenkinsEnvironmentCode ?? '-' }}</div>
                      </div>
                      <div class="task-metric-card">
                        <div class="task-metric-label">禅道测试单</div>
                        <div class="task-metric-value">
                          <el-link v-if="submitTestReview.zentaoTestTaskUrl" :href="submitTestReview.zentaoTestTaskUrl" target="_blank" type="primary">
                            {{ submitTestReview.zentaoTestTaskNo }}
                          </el-link>
                          <template v-else>-</template>
                        </div>
                      </div>
                      <div class="task-metric-card">
                        <div class="task-metric-label">Jenkins 构建</div>
                        <div class="task-metric-value">
                          <el-link v-if="submitTestReview.jenkinsBuildUrl" :href="submitTestReview.jenkinsBuildUrl" target="_blank" type="primary">
                            Jenkins #{{ submitTestReview.jenkinsBuildNumber ?? '排队中' }}
                          </el-link>
                          <template v-else-if="submitTestReview.jenkinsBuildStatus === 'MULTI'">见各系统发布记录</template>
                          <template v-else>-</template>
                        </div>
                      </div>
                    </div>
                    <div v-if="submitTestReview.humanConfirmedBy" class="muted-text">
                      人工确认强制提测：{{ submitTestReview.humanConfirmedBy }}
                    </div>
                  </div>
                </div>

                </div>
              </div>
            </el-tab-pane>

            <!-- REQ-e28a2785：测试页签。测试负责人、提测信息、测试点覆盖、关联用例；有「用例库」权限才显示 -->
            <el-tab-pane v-if="isDevelopmentRequirement(selectedDetail) && authStore.hasPermission('test:case:view')" label="测试" name="test">
              <IntakeTestPanel :key="'test-panel-' + selectedDetail.id + String(!!detailPhase)"
                               :intake-id="selectedDetail.id" :read-only="!!detailPhase" :active="detailVisible && detailActiveTab === 'test'" />
            </el-tab-pane>

            <el-tab-pane :label="formatTodoTabLabel(activeDetailTodoCount)" name="todos">
              <div class="todo-tab">
                <div class="section-title section-title--actions">
                  <span>需求待办</span>
                  <el-button v-if="!detailPhase && canManageTodo" type="primary" plain size="small" @click="openCreateTodoDialog">
                    新增待办
                  </el-button>
                </div>
                <el-table
                  v-if="detailTodos.length"
                  :data="detailTodos"
                  size="small"
                  border
                  class="todo-table"
                >
                  <el-table-column label="待办标题" min-width="180">
                    <template #default="{ row }">
                      <div class="todo-title-cell">
                        <span class="todo-title-text" :title="row.title">{{ row.title }}</span>
                        <div v-if="row.screenshots.length" class="todo-screenshot-list">
                          <button
                            v-for="item in splitTodoScreenshots(row.screenshots).visible"
                            :key="item.id"
                            type="button"
                            class="todo-screenshot-thumb"
                            :title="item.fileName"
                            @click="previewTodoScreenshot(item, row.screenshots)"
                          >
                            <img v-if="todoScreenshotUrls.get(item.id)" :src="todoScreenshotUrls.get(item.id)" :alt="item.fileName" />
                            <el-icon v-else><Picture /></el-icon>
                          </button>
                          <button
                            v-if="splitTodoScreenshots(row.screenshots).hiddenCount"
                            type="button"
                            class="todo-screenshot-more"
                            :title="`共 ${row.screenshots.length} 张截图`"
                            @click="previewTodoScreenshot(row.screenshots[splitTodoScreenshots(row.screenshots).visible.length], row.screenshots)"
                          >
                            +{{ splitTodoScreenshots(row.screenshots).hiddenCount }}
                          </button>
                        </div>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column prop="content" label="内容" min-width="220" show-overflow-tooltip>
                    <template #default="{ row }">
                      {{ row.content || '-' }}
                    </template>
                  </el-table-column>
                  <el-table-column label="状态" width="96">
                    <template #default="{ row }">
                      <el-tag
                        size="small"
                        :type="resolveTodoStatusType(row.status)"
                        :effect="isActiveIntakeTodoStatus(row.status) ? 'dark' : 'plain'"
                        :class="{ 'todo-status-tag--active': isActiveIntakeTodoStatus(row.status) }"
                      >
                        {{ row.status || '-' }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="处理人" width="120">
                    <template #default="{ row }">
                      {{ row.assigneeUserName || '-' }}
                    </template>
                  </el-table-column>
                  <el-table-column label="计划处理" width="150">
                    <template #default="{ row }">
                      {{ formatDisplayTime(row.plannedAt) }}
                    </template>
                  </el-table-column>
                  <el-table-column label="完成时间" width="150">
                    <template #default="{ row }">
                      {{ formatDisplayTime(row.completedAt) }}
                    </template>
                  </el-table-column>
                  <el-table-column prop="processResult" label="处理结果" min-width="180" show-overflow-tooltip>
                    <template #default="{ row }">
                      {{ row.processResult || '-' }}
                    </template>
                  </el-table-column>
                  <el-table-column label="操作" width="192" fixed="right">
                    <template #default="{ row }">
                      <el-button v-if="!detailPhase && canManageTodo" link type="primary" @click="openEditTodoDialog(row)">编辑</el-button>
                      <el-button v-if="!detailPhase && canManageTodo" link type="primary" @click="openTodoStatusDialog(row)">状态</el-button>
                      <el-button
                        v-if="!detailPhase && canManageTodo"
                        link
                        type="danger"
                        :loading="deletingTodoId === row.id"
                        @click="deleteTodoFromDetail(row)"
                      >
                        删除
                      </el-button>
                    </template>
                  </el-table-column>
                </el-table>
                <el-empty v-else description="暂无需求待办" :image-size="96" />
              </div>

              <el-dialog
                v-model="developmentRoundDialogVisible"
                :title="developmentRoundDialogTitle"
                width="760px"
                append-to-body
              >
                <div v-if="developmentRoundDialogRun">
                  <div class="muted-text clarification-round-meta">
                    开始：{{ developmentRoundStartedText(developmentRoundDialogRun) }}
                    · 结束：{{ developmentRoundFinishedText(developmentRoundDialogRun) }}
                  </div>
                  <div
                    v-if="developmentRoundDialogRun.status === 'FAILED' && developmentRoundDialogRun.message"
                    class="clarification-round-failure"
                  >
                    失败原因：{{ developmentRoundDialogRun.message }}
                  </div>
                  <details v-if="developmentRoundDialogRun.status === 'FAILED' && developmentRoundDialogRun.errorStack" class="analysis-error-details">
                    <summary>查看错误堆栈</summary>
                    <pre>{{ developmentRoundDialogRun.errorStack }}</pre>
                  </details>
                  <div v-else-if="developmentRoundDialogRun.status === 'FAILED'" class="muted-text">该轮未保存错误堆栈。</div>
                  <template v-if="developmentRoundDialogRun.draft">
                    <div class="task-description-block">
                      <div class="task-description-title">评估摘要</div>
                      <div class="task-description-content">{{ developmentRoundDialogRun.draft.summary || '—' }}</div>
                    </div>
                    <div v-if="(developmentRoundDialogRun.draft.requirementChangePoints || []).length" class="task-description-block">
                      <div class="task-description-title">需求点</div>
                      <div class="task-description-content">
                        <div v-for="(point, i) in developmentRoundDialogRun.draft.requirementChangePoints" :key="i">{{ i + 1 }}. {{ point }}</div>
                      </div>
                    </div>
                    <div class="task-description-block">
                      <div class="task-description-title">拆解任务（{{ developmentRoundWorkItems(developmentRoundDialogRun).length }}）</div>
                      <el-table :data="developmentRoundWorkItems(developmentRoundDialogRun)" size="small">
                        <el-table-column type="index" label="#" width="50" />
                        <el-table-column prop="title" label="任务" min-width="200" show-overflow-tooltip />
                        <el-table-column label="涉及系统" min-width="140" show-overflow-tooltip>
                          <template #default="{ row }">{{ (row.systemTags || []).join('、') || '—' }}</template>
                        </el-table-column>
                        <el-table-column prop="ownerUserName" label="负责人" width="90" />
                        <el-table-column prop="estimatedEffort" label="预估工时" width="90" />
                        <el-table-column prop="risk" label="风险" min-width="140" show-overflow-tooltip />
                      </el-table>
                    </div>
                  </template>
                  <el-empty v-else description="该轮未生成任务拆解" :image-size="48" />
                </div>
              </el-dialog>
            </el-tab-pane>

            <el-tab-pane label="识别与附件" name="materials">
              <div class="section-title section-title--actions">
                <span>识别状态</span>
                <el-button
                  v-if="!detailPhase && canRetryEnrichment(selectedDetail)"
                  type="primary"
                  plain
                  size="small"
                  :loading="enrichmentRetryingId === selectedDetail.id"
                  @click="retryEnrichmentFromDetail"
                >
                  重试识别
                </el-button>
              </div>
              <el-alert
                :title="`当前状态：${resolveEnrichmentStatusLabel(selectedDetail.enrichmentStatus)}`"
                :description="selectedDetail.enrichmentErrorSummary || undefined"
                :type="selectedDetail.enrichmentStatus === 'FAILED' ? 'error' : selectedDetail.enrichmentStatus === 'RUNNING' || selectedDetail.enrichmentStatus === 'UNVERIFIED' ? 'warning' : selectedDetail.enrichmentStatus === 'SUCCEEDED' ? 'success' : 'info'"
                show-icon
                :closable="false"
              />

              <div class="section-title">原始材料</div>
              <el-descriptions :column="1" border>
                <el-descriptions-item label="来源">{{ selectedDetail.sourceType }}</el-descriptions-item>
                <el-descriptions-item label="渠道">{{ selectedDetail.sourceChannel }}</el-descriptions-item>
                <el-descriptions-item label="发送人">{{ selectedDetail.senderName }}</el-descriptions-item>
                <el-descriptions-item label="外部消息 ID">{{ selectedDetail.externalMessageId || '-' }}</el-descriptions-item>
                <el-descriptions-item label="原始内容">
                  <pre class="raw-block">{{ selectedDetail.rawContent }}</pre>
                </el-descriptions-item>
              </el-descriptions>

              <template v-if="selectedDetail.structuredData">
                <div class="section-title">识别字段</div>
                <div class="field-table-wrap">
                  <el-table :data="selectedDetail.structuredData.fields" size="small" border>
                    <el-table-column prop="label" label="字段" width="160" />
                    <el-table-column prop="value" label="值" min-width="360" />
                  </el-table>
                </div>
              </template>

              <div class="section-title section-title--actions">
                <span>截图与附件</span>
                <el-button v-if="!detailPhase && canManageAttachment" type="primary" plain size="small" :loading="attachmentUpdating" @click="openAppendAttachmentPicker">
                  新增附件
                </el-button>
              </div>
              <template v-if="materialRows.length">
                <el-table :data="materialRows" size="small" border>
                  <el-table-column prop="category" label="类型" width="100" />
                  <el-table-column prop="fileName" label="文件名" min-width="280" />
                  <el-table-column :label="selectedDetail.attachmentNotices?.length ? '内容类型 / 说明' : '内容类型'" min-width="160">
                    <template #default="{ row }">
                      {{ row.note || row.contentType }}
                    </template>
                  </el-table-column>
                  <el-table-column v-if="selectedDetail.attachments.length" label="操作" width="210">
                    <template #default="{ row }">
                      <template v-if="row.id != null">
                        <el-button
                          v-if="canPreviewAttachment(row)"
                          link
                          type="primary"
                          :loading="previewingAttachmentId === row.id"
                          @click="previewAttachment(row)"
                        >预览</el-button>
                        <el-button link type="primary" @click="handleDownload(row)">下载</el-button>
                        <el-button
                          v-if="!detailPhase && canManageAttachment && row.category !== '数据文件'"
                          link
                          type="primary"
                          :loading="replacingAttachmentId === row.id"
                          @click="openReplaceAttachmentPicker(row)"
                        >
                          替换
                        </el-button>
                        <el-button
                          v-if="!detailPhase && canManageAttachment && row.category !== '数据文件'"
                          link
                          type="danger"
                          :loading="deletingAttachmentId === row.id"
                          @click="deleteAttachmentFromDetail(row)"
                        >
                          删除
                        </el-button>
                      </template>
                    </template>
                  </el-table-column>
                </el-table>
              </template>
              <el-empty v-else description="没有附件" />
            </el-tab-pane>

            <el-tab-pane label="修改历史" name="history">
              <template v-if="updateHistories.length">
                <el-table :data="updateHistories" size="small" border>
                  <el-table-column label="时间" width="180">
                    <template #default="{ row }">
                      {{ formatDisplayTime(row.createdAt) }}
                    </template>
                  </el-table-column>
                  <el-table-column prop="actionSummary" label="动作" width="160" />
                  <el-table-column prop="operatorUserName" label="操作人" width="140" />
                  <el-table-column label="详情" min-width="300">
                    <template #default="{ row }">
                      <div class="history-detail">{{ row.detailText || '-' }}</div>
                    </template>
                  </el-table-column>
                </el-table>
              </template>
              <el-empty v-else description="暂无历史记录" />
            </el-tab-pane>
          </el-tabs>
        </template>
      </template>
    </el-skeleton>
  </el-dialog>

  <el-dialog v-model="previewVisible" :title="previewImageName || '附件预览'" width="960px" @closed="closePreview">
    <div v-if="previewKind === 'image'" class="preview-stage">
      <button
        v-if="canPreviewPrev"
        type="button"
        class="preview-nav preview-nav--prev"
        title="上一张"
        @click="switchPreviewItem(-1)"
      >
        <el-icon><ArrowLeft /></el-icon>
      </button>
      <img :src="previewImageUrl" class="preview-image" alt="附件预览" />
      <button
        v-if="canPreviewNext"
        type="button"
        class="preview-nav preview-nav--next"
        title="下一张"
        @click="switchPreviewItem(1)"
      >
        <el-icon><ArrowRight /></el-icon>
      </button>
    </div>
    <iframe v-else-if="previewKind === 'pdf'" :src="previewImageUrl" class="preview-frame" title="附件预览" />
    <!-- Office：组件按需加载。docx/pptx 随内容撑高在容器里滚动；xlsx 组件靠容器给定的高度铺开表格 -->
    <div
      v-else-if="previewKind === 'docx' || previewKind === 'xlsx' || previewKind === 'pptx'"
      class="preview-office"
      :class="`preview-office--${previewKind}`"
    >
      <component
        :is="previewOfficeComponent"
        v-if="previewOfficeComponent"
        :src="previewBuffer"
        class="preview-office__component"
        @error="onOfficePreviewError"
      />
    </div>
    <!-- HTML 附件：sandbox 为空即不执行脚本、独立源；配合注入的 CSP 不加载任何外部资源 -->
    <iframe
      v-else-if="previewKind === 'html'"
      :srcdoc="previewHtmlDocument"
      class="preview-frame"
      sandbox=""
      title="附件预览"
    />
    <article v-else-if="previewKind === 'markdown'" class="preview-document preview-markdown" v-html="previewMarkdownHtml" />
    <div v-else-if="previewKind === 'csv'" class="preview-table-wrap">
      <table class="preview-csv">
        <thead v-if="previewCsvRows.length">
          <tr>
            <th v-for="(cell, cellIndex) in previewCsvRows[0]" :key="cellIndex">{{ cell }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in previewCsvRows.slice(1)" :key="rowIndex">
            <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="previewCsvTruncated" class="preview-note">内容较多，仅显示前 {{ previewCsvRows.length }} 行；完整内容请下载。</p>
    </div>
    <template v-else-if="previewKind === 'text'">
      <pre class="preview-text">{{ previewText }}</pre>
      <p v-if="previewTextTruncatedChars" class="preview-note">内容较多，仅显示前 {{ previewText.length }} 个字符；完整内容请下载。</p>
    </template>
    <video v-else-if="previewKind === 'video'" :src="previewImageUrl" class="preview-video" controls preload="metadata" />
    <audio v-else-if="previewKind === 'audio'" :src="previewImageUrl" class="preview-audio" controls preload="metadata" />
    <el-empty v-else description="当前文件暂不支持预览" />
    <div v-if="previewKind === 'image' && previewItems.length > 1" class="preview-counter">
      {{ previewIndex + 1 }} / {{ previewItems.length }}
    </div>
  </el-dialog>

  <el-dialog v-model="businessLineDialogVisible" title="修改业务线" width="520px" @closed="resetBusinessLineDialog">
    <el-form label-position="top">
      <el-form-item label="业务线" required>
        <el-select v-model="businessLineForm.businessLine" filterable placeholder="请选择业务线" style="width: 100%">
          <el-option
            v-for="item in projectGroups.filter((group) => group.enabled)"
            :key="item.id"
            :label="formatProjectGroupOption(item)"
            :value="item.businessLineCode"
          />
        </el-select>
      </el-form-item>
      <el-alert title="只修改该需求归属业务线，不会自动重跑 AI 评估或迁移已生成的需求文档。" type="info" show-icon :closable="false" />
    </el-form>

    <template #footer>
      <el-button @click="businessLineDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="businessLineSubmitting" @click="submitBusinessLine">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="priorityDialogVisible" title="修改优先级" width="420px" @closed="resetPriorityDialog">
    <el-form label-position="top">
      <el-form-item label="优先级" required>
        <el-radio-group v-model="priorityForm.priority">
          <el-radio-button v-for="item in priorityOptions" :key="item" :label="item" :value="item" />
        </el-radio-group>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="priorityDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="prioritySubmitting" @click="submitPriority">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="requirementTypeDialogVisible" title="修改需求类型" width="420px" @closed="resetRequirementTypeDialog">
    <el-form label-position="top">
      <el-form-item label="需求类型" required>
        <el-radio-group v-model="requirementTypeForm.requirementType">
          <el-radio-button v-for="item in requirementTypeOptions" :key="item" :label="item" :value="item" />
        </el-radio-group>
      </el-form-item>
    </el-form>
    <el-alert
      title="切换为数据提取/运维会清空研发分支名，后续走 SQL 草稿与运维处理流程；切换为研发需求会保留或自动生成研发分支名。修改类型不会自动重跑 AI 评估或迁移已生成的文档。"
      type="info"
      show-icon
      :closable="false"
    />

    <template #footer>
      <el-button @click="requirementTypeDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="requirementTypeSubmitting" @click="submitRequirementType">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="approvalCodeDialogVisible" title="修正审批编号" width="460px" @closed="resetApprovalCodeDialog">
    <el-form label-position="top">
      <el-form-item label="审批编号" :error="resolveApprovalCodeFormatHint(approvalCodeForm.approvalCode) || undefined">
        <el-input v-model="approvalCodeForm.approvalCode" placeholder="对照截图逐位填写，例如 202611060003" maxlength="64" clearable />
      </el-form-item>
    </el-form>
    <el-alert
      :title="resolveApprovalCodeSaveNote(selectedDetail?.enrichmentStatus)"
      type="info"
      show-icon
      :closable="false"
    />

    <template #footer>
      <el-button @click="approvalCodeDialogVisible = false">取消</el-button>
      <el-button type="primary" :loading="approvalCodeSubmitting" @click="submitApprovalCode">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="todoFormVisible" :title="todoFormTitle" width="560px" @closed="resetTodoFormDialog">
    <el-form label-position="top">
      <el-form-item label="待办标题" required>
        <el-input v-model="todoForm.title" maxlength="120" show-word-limit placeholder="请输入待办标题" />
      </el-form-item>
      <el-form-item label="待办内容">
        <el-input
          v-model="todoForm.content"
          type="textarea"
          :rows="4"
          maxlength="1000"
          show-word-limit
          placeholder="补充处理背景、口径或交付要求"
        />
      </el-form-item>
      <el-form-item label="截图">
        <label class="todo-screenshot-field" @dragover.prevent @drop.prevent="handleDroppedTodoScreenshots">
          <input
            class="todo-screenshot-input"
            type="file"
            accept="image/*"
            multiple
            @change="handleTodoScreenshotChange"
          />
          <div v-if="todoScreenshotDraft.length" class="todo-screenshot-strip">
            <span v-for="item in todoScreenshotDraft" :key="item.key" class="todo-screenshot-item" :title="item.name">
              <img v-if="item.url" :src="item.url" class="todo-screenshot-image" :alt="item.name" />
              <el-icon v-else class="todo-screenshot-pending"><Loading /></el-icon>
              <button type="button" class="todo-screenshot-remove" title="移除" @click.stop.prevent="removeTodoScreenshot(item)">
                <el-icon><Close /></el-icon>
              </button>
            </span>
          </div>
          <span class="todo-screenshot-hint">
            <el-icon><Plus /></el-icon>
            点击选择、拖入或粘贴截图
          </span>
        </label>
      </el-form-item>
      <el-form-item label="处理人">
        <el-input v-model="todoForm.assigneeUserName" maxlength="64" placeholder="请输入处理人用户名" />
      </el-form-item>
      <el-form-item label="计划处理时间">
        <el-date-picker
          v-model="todoForm.plannedAt"
          type="datetime"
          style="width: 100%"
          format="YYYY/MM/DD HH:mm"
          value-format="YYYY-MM-DDTHH:mm:ss"
          clearable
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="todoFormVisible = false">取消</el-button>
      <el-button type="primary" :loading="todoFormSubmitting" @click="submitTodoForm">保存</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="todoStatusVisible" title="更新待办状态" width="520px" @closed="resetTodoStatusDialog">
    <el-form label-position="top">
      <el-form-item label="处理状态" required>
        <el-select v-model="todoStatusForm.status" style="width: 100%" placeholder="请选择处理状态">
          <el-option v-for="status in todoStatusOptions" :key="status" :label="status" :value="status" />
        </el-select>
      </el-form-item>
      <el-form-item label="处理结果" :required="todoStatusForm.status === '已完成'">
        <el-input
          v-model="todoStatusForm.processResult"
          type="textarea"
          :rows="4"
          maxlength="1000"
          show-word-limit
          placeholder="状态为已完成时必须填写处理结果"
        />
      </el-form-item>
      <el-form-item label="完成时间">
        <el-date-picker
          v-model="todoStatusForm.completedAt"
          type="datetime"
          style="width: 100%"
          format="YYYY/MM/DD HH:mm"
          value-format="YYYY-MM-DDTHH:mm:ss"
          :disabled="todoStatusForm.status !== '已完成'"
          clearable
        />
      </el-form-item>
      <el-alert
        title="状态改为非已完成时，后端会清空完成时间。"
        type="info"
        show-icon
        :closable="false"
      />
    </el-form>

    <template #footer>
      <el-button @click="todoStatusVisible = false">取消</el-button>
      <el-button type="primary" :loading="todoStatusSubmitting" @click="submitTodoStatus">保存状态</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="pauseDemandVisible" title="暂停需求" width="520px" @closed="resetPauseDemandDialog">
    <el-form label-position="top">
      <el-form-item label="暂停原因">
        <el-input
          v-model="pauseDemandForm.reason"
          type="textarea"
          :rows="4"
          maxlength="500"
          show-word-limit
          placeholder="请输入暂停原因，例如等待外部联调环境、业务资料暂缺等"
        />
      </el-form-item>
      <el-form-item label="暂停日期">
        <el-date-picker
          v-model="pauseDemandForm.pauseDate"
          type="date"
          style="width: 100%"
          format="YYYY/MM/DD"
          value-format="YYYY-MM-DD"
          clearable
        />
      </el-form-item>
      <el-alert title="恢复时系统会自动回到暂停前的需求状态。" type="info" show-icon :closable="false" />
    </el-form>

    <template #footer>
      <el-button @click="pauseDemandVisible = false">取消</el-button>
      <el-button type="primary" :loading="pauseDemandSubmitting" @click="submitPauseDemand">确认暂停</el-button>
    </template>
  </el-dialog>

  <el-dialog v-model="closeDemandVisible" title="关闭需求" width="520px" @closed="resetCloseDemandDialog">
    <el-form label-position="top">
      <el-form-item label="关闭原因">
        <el-input
          v-model="closeDemandForm.closeReason"
          type="textarea"
          :rows="4"
          maxlength="500"
          show-word-limit
          placeholder="请输入关闭原因，例如业务取消、重复需求、暂不处理等"
        />
      </el-form-item>
      <el-form-item label="关闭日期">
        <el-date-picker
          v-model="closeDemandForm.occurredAt"
          type="date"
          style="width: 100%"
          format="YYYY/MM/DD"
          value-format="YYYY/MM/DD"
          clearable
        />
      </el-form-item>
      <el-alert title="关闭后该需求进入终态，不能继续推进阶段。" type="warning" show-icon :closable="false" />
    </el-form>

    <template #footer>
      <el-button @click="closeDemandVisible = false">取消</el-button>
      <el-button type="danger" :loading="closeDemandSubmitting" @click="submitCloseDemand">确认关闭</el-button>
    </template>
  </el-dialog>

    <el-dialog v-model="aiAgentDialogVisible" title="设置开发数字员工" width="480px" append-to-body>
      <el-select
        v-model="aiAgentFormAgentId"
        clearable
        filterable
        placeholder="选择后设计完成触发的 AI 开发由该数字员工执行；清空则用系统默认"
        style="width: 100%"
      >
        <el-option v-for="agent in createAgentOptions" :key="agent.id" :label="agent.name" :value="agent.id" />
      </el-select>
      <template #footer>
        <el-button @click="aiAgentDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="aiAgentSaving" @click="submitAiAgentUpdate">保存</el-button>
      </template>
    </el-dialog>
</template>

<style scoped>
/* 全屏弹框：纵向 flex 把剩余高度交给企微审批的列表与预览，内容超出时只在弹框正文内滚动。
   el-dialog 的 class 落在 .el-dialog 元素自身，弹框内的其他节点用后代选择器。 */
:global(.el-dialog.intake-create-dialog) {
  display: flex;
  flex-direction: column;
}

:global(.intake-create-dialog .el-dialog__body) {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

:global(.wecom-create-body) {
  display: flex;
  flex-direction: column;
}

/* 页签本身与页签内容都纵向 flex：企微审批页签里列表与预览撑满剩余高度，新建需求单页签里表单按内容高度排。 */
.create-tabs {
  display: flex;
  flex-direction: column;
  /* 只增长不收缩：视口够高时把剩余高度让给列表与预览，不够高时保持内容高度，由正文滚动。 */
  flex: 1 0 auto;
}

.create-tabs :deep(.el-tabs__content) {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
}

.create-tabs :deep(.el-tab-pane) {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
}

.create-field-hint {
  width: 100%;
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}

@media (min-width: 680px) {
  .wecom-assignment {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 16px;
  }
}

@media (min-width: 950px) {
  .wecom-assignment {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .wecom-assignment :deep(.el-form-item) {
    margin-bottom: 4px;
  }
}

.table-card {
  padding: 24px;
}

/* 筛选区：常显行放关键词、上线日期、按钮和「搜索」；点「搜索」在下方展开条件区。
   行内间距用 gap 给出：项自带的外边距在行尾也占宽度，会让折行提前。 */
.filter-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  /* 末行到表单下沿的留白。放在内边距上，不与表单外元素的间距折叠 */
  padding-bottom: 16px;
}

.filter-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px 24px;
}

.filter-row :deep(.el-form-item) {
  margin: 0;
}

/* 已生效的条件标签：单独一行，多了自动换行，常显行的排布不受影响 */
.search-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

/* 条件区：一行选择器（字段下拉 + 对应控件），选定即成为上方的一条标签；底部是重置 */
.search-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 20px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
}

.search-condition {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.search-condition__field {
  width: 132px;
}

.search-condition__value {
  width: 260px;
}

/* 三个字段都已生效时选择器不再显示，留一行说明 */
.search-condition__done {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 32px;
}

.search-panel__footer {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.project-group-option,
.user-option {
  display: grid;
  grid-template-columns: minmax(120px, 0.9fr) minmax(140px, 1.1fr);
  gap: 16px;
  align-items: center;
}

.project-group-option-name,
.user-option-name {
  color: #0f172a;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-group-option-meta,
.user-option-meta {
  color: #64748b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.danger-dropdown-item {
  color: var(--el-color-danger);
}

.table-action-buttons {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  white-space: nowrap;
}

.requirement-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  cursor: default;
}

.requirement-cell-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.requirement-cell-line--meta {
  align-items: baseline;
}

.requirement-cell-title {
  flex: 0 1 auto;
  min-width: 0;
  color: #1f2d3d;
  font-weight: 600;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.requirement-cell-meta {
  flex: 0 1 auto;
  min-width: 0;
  color: #8a94a6;
  font-size: 12px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.requirement-copy-button {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  padding: 0;
  color: #8a94a6;
  vertical-align: middle;
}

.requirement-copy-button:hover {
  color: var(--el-color-primary);
}

.active-todo-badge {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 56px;
  height: 22px;
  padding: 0 8px;
  border: 1px solid #f59e0b;
  border-radius: 999px;
  color: #b45309;
  background: #fff7ed;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
}

:deep(.intake-table .el-table__body tr.intake-table-row--active-todo > td:first-child) {
  box-shadow: inset 4px 0 0 #f59e0b;
}

:deep(.intake-table .el-table__body tr.intake-table-row--active-todo > td) {
  background: #fff7ed;
}

:deep(.intake-table .el-table__body tr.intake-table-row--active-todo:hover > td) {
  background: #ffedd5;
}

.todo-status-tag--active {
  font-weight: 700;
}

.todo-title-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.todo-title-text {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.todo-screenshot-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 3px;
}

/* 4 格合计 36×4 + 3×3 = 153px，刚好排进 180px 标题列的内容区，不换行也不加宽列 */
.todo-screenshot-thumb,
.todo-screenshot-more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 12px;
}

.todo-screenshot-thumb {
  overflow: hidden;
  color: var(--el-text-color-placeholder);
  cursor: zoom-in;
}

.todo-screenshot-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.todo-screenshot-thumb:hover,
.todo-screenshot-more:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}

.todo-screenshot-more {
  border-style: dashed;
  cursor: pointer;
}

.todo-screenshot-field {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 76px;
  padding: 8px 12px;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  cursor: pointer;
  transition: border-color 0.2s;
}

.todo-screenshot-field:hover,
.todo-screenshot-field:focus-within {
  border-color: var(--el-color-primary);
}

.todo-screenshot-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.todo-screenshot-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.todo-screenshot-item {
  position: relative;
  width: 56px;
  height: 56px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  background: var(--el-fill-color-light);
}

.todo-screenshot-image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.todo-screenshot-pending {
  position: absolute;
  top: 50%;
  left: 50%;
  color: var(--el-text-color-placeholder);
  transform: translate(-50%, -50%);
}

.todo-screenshot-remove {
  position: absolute;
  top: 0;
  right: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 0 0 0 6px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 12px;
  cursor: pointer;
}

.todo-screenshot-remove:hover {
  background: var(--el-color-danger);
}

.todo-screenshot-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.copyable-detail-value {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
}

.copyable-detail-value > span:first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}

:global(.requirement-cell-tooltip.el-popper) {
  border: 1px solid rgba(64, 95, 140, 0.16) !important;
  border-radius: 16px !important;
  background: linear-gradient(180deg, #ffffff 0%, #f7fbff 100%) !important;
  box-shadow:
    0 24px 48px rgba(15, 23, 42, 0.22),
    0 8px 18px rgba(64, 95, 140, 0.12),
    inset 0 1px 0 rgba(255, 255, 255, 0.92) !important;
  transform: translateY(-4px);
}

:global(.requirement-cell-tooltip.el-popper .el-popper__arrow::before) {
  border-color: rgba(64, 95, 140, 0.16) !important;
  background: #f7fbff !important;
}

.requirement-tooltip {
  min-width: 360px;
  max-width: 560px;
  padding: 6px 4px;
}

.requirement-tooltip-title {
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid #e5edf7;
  color: #172033;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.5;
  word-break: break-word;
}

.requirement-tooltip-row {
  display: grid;
  grid-template-columns: 86px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
  padding: 6px 0;
  color: #667085;
  line-height: 1.5;
}

.requirement-tooltip-row strong {
  color: #27364a;
  font-weight: 600;
  word-break: break-word;
}

.date-effort-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  line-height: 1.35;
}

.date-effort-cell small {
  color: #8a94a6;
  font-size: 12px;
}

:deep(.intake-detail-dialog) {
  max-width: 1400px;
}

:deep(.intake-detail-dialog .el-dialog__body) {
  max-height: calc(90vh - 112px);
  overflow-y: auto;
  padding-top: 8px;
}

.task-evaluation-toolbar {
  display: grid;
  grid-template-columns: auto minmax(240px, 320px) repeat(2, auto);
  align-items: center;
  gap: 10px;
  justify-content: end;
}

.task-project-group-select {
  min-width: 0;
  width: 100%;
}

.task-evaluation-toolbar .el-button {
  width: 120px;
}

.task-evaluation-toolbar .el-button + .el-button {
  margin-left: 0;
}

.task-evaluation-toolbar-label {
  color: #68768a;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.task-evaluation-save-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

.submit-test-finding-table {
  margin-top: 12px;
}

.submit-test-force-confirm {
  margin: 12px 0;
}

.submit-test-environment-field {
  margin-top: 12px;
}

.task-evaluation-layout {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.task-evaluation-layout--detail {
  padding-bottom: 4px;
}

.task-evaluation-toolbar-card {
  padding: 14px 16px;
  border: 1px solid #d6e2f5;
  border-radius: 18px;
  background: linear-gradient(180deg, #f8fbff, #fdfefe);
}

.task-evaluation-toolbar-main {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}

.task-evaluation-scroll {
  overflow: auto;
  padding-right: 4px;
}

.task-evaluation-scroll--detail {
  overflow: visible;
  padding-right: 0;
}

.task-evaluation-output-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}

.task-evaluation-result-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 16px;
}

.task-evaluation-result-grid--single {
  grid-template-columns: 1fr;
}

.task-evaluation-section {
  margin-top: 16px;
}

.task-evaluation-info-card {
  padding: 18px 20px;
  border: 1px solid #d8e3ee;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 10px 24px rgba(16, 24, 40, 0.04);
}

.task-description-title,
.task-metric-label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: #7b889a;
}

.task-metric-value {
  color: #1b2a44;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.6;
}

.task-description-block {
  margin-top: 16px;
}

.task-description-content {
  margin-top: 8px;
  padding: 12px 14px;
  border-radius: 12px;
  background: #f6f8fb;
  color: #263445;
  line-height: 1.7;
  word-break: break-word;
}

.task-description-content--detail {
  white-space: pre-wrap;
}

.task-metric-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.task-metric-card {
  padding: 14px 16px;
  border: 1px solid #dde6f2;
  border-radius: 14px;
  background: linear-gradient(180deg, #f7fbff, #fff);
}

.task-metric-card :deep(.el-input),
.task-metric-card :deep(.el-date-editor) {
  width: 100%;
  margin-top: 8px;
}

.task-workitem-table {
  border: 1px solid #dbe5ef;
  border-radius: 14px;
  overflow: hidden;
  background: #fff;
}

.task-table-title {
  font-weight: 700;
  color: #1b2a44;
  line-height: 1.6;
}

.readonly-cell-text {
  color: #344054;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.system-tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.task-change-points {
  margin: 0;
  padding-left: 18px;
  color: #344054;
  font-size: 13px;
  line-height: 1.7;
}

.task-resource-list {
  margin: 0;
  padding-left: 18px;
  color: #344054;
  font-size: 13px;
  line-height: 1.7;
}

.requirement-change-list {
  margin: 0;
  padding-left: 20px;
  color: #344054;
  line-height: 1.8;
}

.demand-status-chip {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.demand-status-chip--default {
  color: #516071;
  background: #eef2f6;
  border-color: #d7dee6;
}

.demand-status-chip--recorded {
  color: #35566d;
  background: #eaf4fb;
  border-color: #bfd8eb;
}

.demand-status-chip--clarifying {
  color: #7c3aed;
  background: #f3ecff;
  border-color: #d8c2ff;
}

.demand-status-chip--pending-processing {
  color: #8a4b00;
  background: #fff6df;
  border-color: #f2d28a;
}

.demand-status-chip--processing {
  color: #0f766e;
  background: #e2f8f2;
  border-color: #aee5d6;
}

.demand-status-chip--pending-review {
  color: #9a5b00;
  background: #fff3dc;
  border-color: #f3d18f;
}

.demand-status-chip--evaluating {
  color: #1d4ed8;
  background: #eaf2ff;
  border-color: #b9d4ff;
}

.demand-status-chip--pending-confirmation {
  color: #0f4db8;
  background: #e8f0ff;
  border-color: #bed2ff;
}

.demand-status-chip--reviewed {
  color: #5e3ab3;
  background: #f1eafe;
  border-color: #d7c6fb;
}

.demand-status-chip--developing {
  color: #0f4db8;
  background: #e8f0ff;
  border-color: #bed2ff;
}

.demand-status-chip--pending-test {
  color: #0d6c6e;
  background: #e6f7f7;
  border-color: #b7e4e4;
}

.demand-status-chip--testing {
  color: #0f766e;
  background: #ddf9f2;
  border-color: #ace9db;
}

.demand-status-chip--pending-acceptance {
  color: #b45309;
  background: #fff1e4;
  border-color: #f5cda5;
}

.demand-status-chip--pending-release {
  color: #a61b58;
  background: #fde7f1;
  border-color: #f3bfd4;
}

.demand-status-chip--paused {
  color: #7a3f05;
  background: #fff7ed;
  border-color: #fdba74;
}

.demand-status-chip--released {
  color: #166534;
  background: #e7f8eb;
  border-color: #bce7c8;
}

.demand-status-chip--closed {
  color: #5f6673;
  background: #f0f2f5;
  border-color: #cfd5df;
}

.detail-basic-layout {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(320px, 1fr);
  gap: 20px;
  align-items: start;
}

.detail-basic-main {
  min-width: 0;
}

.detail-lifecycle-panel {
  position: sticky;
  top: 0;
  min-width: 0;
  padding: 10px 12px 2px;
  border: 1px solid #e3e8f1;
  border-radius: 14px;
  background: linear-gradient(180deg, #f8fbff, #ffffff 42%);
}

.stage-timeline {
  margin-top: 0;
  padding-left: 4px;
}

.stage-timeline-item {
  padding: 8px 10px;
  border: 1px solid #e3e8f1;
  border-radius: 10px;
  background: #fff;
}

.stage-timeline-item--active {
  border-color: #9bc8ff;
  background: linear-gradient(180deg, #f3f8ff, #fff);
  box-shadow: 0 8px 22px rgb(64 158 255 / 10%);
}

.stage-timeline-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 700;
  color: #15233d;
}

.stage-timeline-metrics {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  color: #667085;
  font-size: 12px;
  line-height: 1.5;
}

.stage-timeline-metric {
  word-break: break-word;
}

@media (max-width: 1180px) {
  .detail-basic-layout {
    grid-template-columns: 1fr;
  }

  .detail-lifecycle-panel {
    position: static;
  }
}

.enrichment-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  position: relative;
  vertical-align: middle;
}

.enrichment-dot::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 999px;
  opacity: 0.28;
}

.enrichment-dot--idle {
  background: #b8c0cc;
}

.enrichment-dot--idle::after {
  background: #b8c0cc;
}

.enrichment-dot--pending {
  background: #7b8cff;
}

.enrichment-dot--pending::after {
  background: #7b8cff;
}

.enrichment-dot--running {
  background: #f2a93b;
}

.enrichment-dot--running::after {
  background: #f2a93b;
}

.enrichment-dot--success {
  background: #33b074;
}

.enrichment-dot--success::after {
  background: #33b074;
}

.enrichment-dot--failed {
  background: #e06262;
}

.enrichment-dot--failed::after {
  background: #e06262;
}

.enrichment-dot--unverified {
  background: #f2c94c;
}

.enrichment-dot--unverified::after {
  background: #f2c94c;
}

.section-title {
  margin: 20px 0 12px;
  font-size: 15px;
  font-weight: 600;
}

.section-title--actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.subsection-title {
  margin-bottom: 10px;
  font-weight: 600;
}

.field-table-wrap {
  margin-top: 12px;
}

.collaboration-field {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}

.collaboration-field .el-input {
  flex: 1 1 auto;
  min-width: 0;
}

.collaboration-field .el-button {
  flex: 0 0 auto;
}

.raw-block {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  line-height: 1.6;
}

.preview-image {
  display: block;
  max-width: 100%;
  max-height: 72vh;
  margin: 0 auto;
  object-fit: contain;
}

.preview-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.preview-nav {
  position: absolute;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
  font-size: 20px;
  transform: translateY(-50%);
  cursor: pointer;
}

.preview-nav:hover {
  background: rgba(0, 0, 0, 0.7);
}

.preview-nav--prev {
  left: 8px;
}

.preview-nav--next {
  right: 8px;
}

.preview-counter {
  margin-top: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-align: center;
}

.preview-frame {
  display: block;
  width: 100%;
  height: 72vh;
  border: 0;
}

/* Office 预览：docx/pptx 随内容撑高在容器里滚动；xlsx 组件要容器给定高度才铺得开表格 */
.preview-office {
  overflow: auto;
  max-height: 72vh;
  border-radius: 6px;
  background: var(--el-fill-color-light);
}

.preview-office--xlsx {
  height: 72vh;
}

.preview-office--xlsx .preview-office__component {
  height: 100%;
}

.preview-office__component {
  display: block;
}

/* Markdown 与文本类预览：限高滚动，行宽收窄便于阅读 */
.preview-document {
  max-height: 72vh;
  overflow: auto;
  padding: 20px 28px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  font-size: 14px;
  line-height: 1.75;
  word-break: break-word;
}

.preview-markdown :deep(h1),
.preview-markdown :deep(h2),
.preview-markdown :deep(h3),
.preview-markdown :deep(h4) {
  margin: 1.2em 0 0.5em;
  font-weight: 600;
  line-height: 1.3;
}

.preview-markdown :deep(h1) {
  font-size: 22px;
}

.preview-markdown :deep(h2) {
  font-size: 18px;
}

.preview-markdown :deep(h3) {
  font-size: 16px;
}

.preview-markdown :deep(p),
.preview-markdown :deep(ul),
.preview-markdown :deep(ol),
.preview-markdown :deep(blockquote),
.preview-markdown :deep(table),
.preview-markdown :deep(pre) {
  margin: 0 0 0.9em;
}

.preview-markdown :deep(ul),
.preview-markdown :deep(ol) {
  padding-left: 1.6em;
}

.preview-markdown :deep(blockquote) {
  padding: 4px 12px;
  border-left: 3px solid var(--el-border-color);
  color: var(--el-text-color-secondary);
}

.preview-markdown :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.06);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.92em;
}

.preview-markdown :deep(pre) {
  padding: 12px 14px;
  overflow: auto;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.06);
}

.preview-markdown :deep(pre code) {
  padding: 0;
  background: transparent;
}

.preview-markdown :deep(table) {
  border-collapse: collapse;
}

.preview-markdown :deep(th),
.preview-markdown :deep(td) {
  padding: 6px 10px;
  border: 1px solid var(--el-border-color-lighter);
}

.preview-markdown :deep(img) {
  max-width: 100%;
}

.preview-text {
  max-height: 72vh;
  margin: 0;
  padding: 16px 20px;
  overflow: auto;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre;
}

.preview-table-wrap {
  max-height: 72vh;
  overflow: auto;
  border-radius: 6px;
  background: var(--el-fill-color-light);
}

.preview-csv {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.preview-csv th,
.preview-csv td {
  padding: 6px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: left;
  white-space: nowrap;
}

.preview-csv th {
  position: sticky;
  top: 0;
  background: var(--el-fill-color-light);
  font-weight: 600;
}

.preview-note {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-align: center;
}

.preview-video {
  display: block;
  max-width: 100%;
  max-height: 72vh;
  margin: 0 auto;
  border-radius: 6px;
  background: #000;
}

.preview-audio {
  display: block;
  width: 100%;
  margin: 8px 0;
}

.history-detail {
  white-space: pre-line;
  line-height: 1.6;
}

.detail-block {
  padding: 14px 16px;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  background: var(--el-fill-color-blank);
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.8;
}

.sql-draft-panel {
  padding: 16px;
  border: 1px solid #b9d8ff;
  border-radius: 14px;
  background: linear-gradient(180deg, #f4f9ff, #fff);
}

.analysis-panel {
  padding: 16px;
  border: 1px solid #c6e3d2;
  border-radius: 14px;
  background: linear-gradient(180deg, #f4fff8, #fff);
}

.evaluation-panel {
  margin: 14px 0;
  padding: 14px;
  border: 1px solid #c6e3d2;
  border-radius: 14px;
  background: linear-gradient(180deg, #f4fff8, #fff);
}

.analysis-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.sql-draft-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.sql-draft-title {
  font-weight: 700;
  color: #1f3f6d;
}

.sql-draft-subtitle,
.muted-text {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.sql-draft-meta {
  margin-bottom: 12px;
}

.sql-block {
  margin: 0 0 14px;
  padding: 14px 16px;
  border-radius: 12px;
  background: #101828;
  color: #e8f1ff;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.7;
}

.sql-draft-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.sql-draft-grid--single {
  grid-template-columns: 1fr;
}

.mini-title {
  margin-bottom: 6px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.mini-title--actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ai-clarification-option {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
}

.ai-clarification-option__hint {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.plain-list {
  margin: 0;
  padding-left: 18px;
  color: var(--el-text-color-regular);
  line-height: 1.7;
}

.warning-list {
  color: #9f6a00;
}

.workitem-draft-list {
  display: grid;
  gap: 12px;
  margin-top: 14px;
}

.workitem-draft-card {
  padding: 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  background: #fff;
}

.workitem-draft-title {
  margin-bottom: 8px;
  font-weight: 700;
}

.workitem-draft-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

@media (max-width: 768px) {
  .collaboration-field {
    flex-wrap: wrap;
  }

  .collaboration-field .el-input {
    flex-basis: 100%;
  }

  .task-evaluation-toolbar-main,
  .task-evaluation-output-grid,
  .task-evaluation-result-grid,
  .task-metric-grid {
    grid-template-columns: 1fr;
  }

  .task-evaluation-toolbar {
    grid-template-columns: 1fr;
    justify-content: stretch;
  }

  .task-evaluation-toolbar .el-button {
    width: 100%;
  }

  .sql-draft-header {
    flex-direction: column;
  }

  .sql-draft-grid {
    grid-template-columns: 1fr;
  }

  .ai-clarification-option {
    align-items: flex-start;
    flex-direction: column;
  }
}

:deep(.task-evaluation-dialog .el-dialog) {
  max-width: 1600px;
  margin: 0 auto;
}

:deep(.task-evaluation-dialog .el-dialog__header) {
  padding: 24px 24px 18px;
  border-bottom: 1px solid #e7edf4;
}

:deep(.task-evaluation-dialog .el-dialog__title) {
  font-size: 28px;
  font-weight: 800;
  color: #142033;
}

:deep(.task-evaluation-dialog .el-dialog__body) {
  padding: 20px 24px;
  max-height: calc(88vh - 148px);
  overflow: hidden;
}

:deep(.task-evaluation-dialog .el-dialog__footer) {
  padding: 18px 24px 24px;
  border-top: 1px solid #e7edf4;
  background: #fff;
}

.clarification-round-section {
  border: 1px solid #e7edf4;
  border-radius: 8px;
}

.ai-status-display {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid #e7edf4;
  border-radius: 10px;
  background: #fff;
}

.ai-status-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.ai-status-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.ai-status-icon {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  flex-shrink: 0;
}

.ai-status-display--success .ai-status-icon { background: #67c23a; }
.ai-status-display--danger .ai-status-icon { background: #f56c6c; }
.ai-status-display--warning .ai-status-icon { background: #e6a23c; }
.ai-status-display--primary .ai-status-icon { background: #409eff; }
.ai-status-display--info .ai-status-icon { background: #909399; }

.ai-status-label {
  font-size: 22px;
  font-weight: 700;
  color: #303133;
}

.ai-status-message {
  margin-top: 2px;
  font-size: 13px;
  color: #8a94a6;
  max-width: 560px;
}

.ai-status-icon--spin {
  animation: ai-status-spin 1.2s linear infinite;
}

@keyframes ai-status-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.clarification-round-title {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.clarification-round-meta {
  font-size: 12px;
  font-weight: normal;
  color: #8a94a6;
}

.clarification-round-failure {
  margin: -6px 0 10px;
  padding: 8px 12px;
  border-radius: 6px;
  background: #fdf0f0;
  color: #c45656;
  font-size: 13px;
}

.clarification-round-subsection {
  margin-top: 12px;
}

.analysis-error-details { margin-top: 12px; min-width: 0; }
.analysis-error-details summary { cursor: pointer; }
.analysis-error-details pre {
  max-height: 360px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
  padding: 12px;
  background: var(--el-fill-color-light);
  font-size: 12px;
}
</style>
