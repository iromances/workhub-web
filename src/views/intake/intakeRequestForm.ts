import type { IntakeRequestFormValues } from '@/types/intake-request'

/** 需求类型的两个取值，接口与表单都直接用这两个中文值。 */
export const INTAKE_REQUEST_TYPE_DEVELOPMENT = '研发需求'
export const INTAKE_REQUEST_TYPE_OPERATIONS = '数据提取/运维'

export const INTAKE_REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: INTAKE_REQUEST_TYPE_DEVELOPMENT, label: INTAKE_REQUEST_TYPE_DEVELOPMENT },
  { value: INTAKE_REQUEST_TYPE_OPERATIONS, label: INTAKE_REQUEST_TYPE_OPERATIONS },
]

/** 与接口契约一致的长度与附件限制；输入框的 maxlength 也取这里。 */
export const INTAKE_REQUEST_LIMITS = {
  titleLength: 200,
  summaryLength: 20000,
  subsidiaryLength: 128,
  estimatedEffortLength: 32,
  remarkLength: 5000,
  fileCount: 6,
  fileBytes: 20 * 1024 * 1024,
  totalBytes: 50 * 1024 * 1024,
} as const

const MB = 1024 * 1024

export function isOperationsIntakeRequest(requirementType: string | null | undefined) {
  return requirementType === INTAKE_REQUEST_TYPE_OPERATIONS
}

/** 新建需求单的空表单。 */
export function createIntakeRequestFormValues(
  requirementType: string = INTAKE_REQUEST_TYPE_DEVELOPMENT,
): IntakeRequestFormValues {
  return {
    requirementType,
    title: '',
    summary: '',
    subsidiary: '',
    businessLineCode: '',
    devOwnerUserName: '',
    qualityOwnerUserName: '',
    expectedDate: '',
    estimatedEffort: '',
    etcBusiness: null,
    remark: '',
  }
}

/** 需求简介（研发需求）与需求描述（数据提取/运维）共用 summary 字段，只是叫法不同。 */
export function intakeRequestSummaryLabel(requirementType: string | null | undefined) {
  return isOperationsIntakeRequest(requirementType) ? '需求描述' : '需求简介'
}

/** 预估时间：研发需求填的是预估启动时间，数据提取/运维填的是预估完成时间。 */
export function intakeRequestExpectedDateLabel(requirementType: string | null | undefined) {
  return isOperationsIntakeRequest(requirementType) ? '预估完成时间' : '预估启动时间'
}

function text(value: string | null | undefined) {
  return value?.trim() ?? ''
}

function lengthMessage(label: string, value: string, max: number) {
  return value.length > max ? `${label}不能超过 ${max} 字` : ''
}

/** 附件个数与大小：最多 6 个，单个不超过 20 MB，合计不超过 50 MB。返回第一条问题，没有问题返回空串。 */
export function validateIntakeRequestFiles(files: ReadonlyArray<{ name: string; size: number }>) {
  if (files.length > INTAKE_REQUEST_LIMITS.fileCount) {
    return '附件最多 6 个'
  }
  if (files.some((file) => file.size > INTAKE_REQUEST_LIMITS.fileBytes)) {
    return '单个附件不能超过 20 MB'
  }
  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > INTAKE_REQUEST_LIMITS.totalBytes) {
    return '附件总大小不能超过 50 MB'
  }
  return ''
}

/**
 * 新建需求单的前端校验：必填、长度、附件。返回给用户看的第一条提示，没有问题返回空串。
 * 提示语与接口契约里的后端提示一致。
 */
export function validateIntakeRequestForm(
  values: IntakeRequestFormValues,
  files: ReadonlyArray<{ name: string; size: number }> = [],
) {
  if (!INTAKE_REQUEST_TYPE_OPTIONS.some((option) => option.value === values.requirementType)) {
    return '请选择需求类型'
  }
  const title = text(values.title)
  if (!title) {
    return '请填写需求名称'
  }
  const summaryLabel = intakeRequestSummaryLabel(values.requirementType)
  const summary = text(values.summary)
  if (!summary) {
    return isOperationsIntakeRequest(values.requirementType) ? '请填写需求描述' : '请填写需求简介'
  }
  const subsidiary = text(values.subsidiary)
  if (!subsidiary) {
    return '请填写业务归属子公司'
  }
  if (!text(values.businessLineCode)) {
    return '请选择业务线'
  }
  if (!text(values.devOwnerUserName)) {
    return '请选择开发负责人'
  }
  const messages = [
    lengthMessage('需求名称', title, INTAKE_REQUEST_LIMITS.titleLength),
    lengthMessage(summaryLabel, summary, INTAKE_REQUEST_LIMITS.summaryLength),
    lengthMessage('业务归属子公司', subsidiary, INTAKE_REQUEST_LIMITS.subsidiaryLength),
    lengthMessage('预估工时', text(values.estimatedEffort), INTAKE_REQUEST_LIMITS.estimatedEffortLength),
    lengthMessage('备注', text(values.remark), INTAKE_REQUEST_LIMITS.remarkLength),
  ]
  return messages.find(Boolean) || validateIntakeRequestFiles(files)
}

/** 去掉首尾空格后的表单值；「是否属 ETC 业务」只对数据提取/运维有效，其余类型一律不传。 */
export function normalizeIntakeRequestForm(values: IntakeRequestFormValues): IntakeRequestFormValues {
  return {
    requirementType: text(values.requirementType),
    title: text(values.title),
    summary: text(values.summary),
    subsidiary: text(values.subsidiary),
    businessLineCode: text(values.businessLineCode),
    devOwnerUserName: text(values.devOwnerUserName),
    qualityOwnerUserName: text(values.qualityOwnerUserName),
    expectedDate: text(values.expectedDate),
    estimatedEffort: text(values.estimatedEffort),
    etcBusiness: isOperationsIntakeRequest(values.requirementType) ? values.etcBusiness : null,
    remark: text(values.remark),
  }
}

/** 附件去重用的标识：同名、同大小、同修改时间视为同一个文件。 */
export function intakeRequestFileIdentity(file: { name: string; size: number; lastModified: number }) {
  return `${file.name}-${file.size}-${file.lastModified}`
}

/** 附件大小的展示，例如 1.5 MB；不足 1 MB 时按 KB。 */
export function formatIntakeRequestFileSize(size: number) {
  if (size >= MB) {
    return `${Number((size / MB).toFixed(1))} MB`
  }
  return `${Math.max(1, Math.round(size / 1024))} KB`
}

/**
 * 把新选的附件并入已有列表（按文件标识去重）。单个超过 20 MB 的文件不并入并给出原因，其余照常并入；
 * 并入后超出个数或合计大小时整批不并入，返回原因，调用方按返回的列表与原因处理。
 */
export function mergeIntakeRequestFiles(existing: File[], incoming: Iterable<File>): { files: File[]; error: string } {
  const merged = [...existing]
  const seen = new Set(existing.map(intakeRequestFileIdentity))
  let skippedOversized = false
  for (const file of incoming) {
    if (file.size > INTAKE_REQUEST_LIMITS.fileBytes) {
      skippedOversized = true
      continue
    }
    const key = intakeRequestFileIdentity(file)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    merged.push(file)
  }
  const limitError = validateIntakeRequestFiles(merged)
  if (limitError) {
    return { files: [...existing], error: limitError }
  }
  return { files: merged, error: skippedOversized ? '单个附件不能超过 20 MB' : '' }
}
