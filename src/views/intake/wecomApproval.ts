import { ref, shallowRef } from 'vue'
import type {
  WecomApprovalImport, WecomApprovalPage, WecomApprovalPreview,
  WecomApprovalQuery, WecomApprovalSummary, WecomTemplateType,
} from '@/types/wecom-approval'

const DAY = 86400

function approvalQuery(templateType: WecomTemplateType | '', dates: Date[] | null): WecomApprovalQuery {
  const now = Math.floor(Date.now() / 1000)
  const startTime = dates?.length ? Math.floor(dates[0].getTime() / 1000) : now - 7 * DAY
  const end = dates?.length ? new Date(dates[1]) : null
  const endTime = end ? Math.min(now, Math.floor(end.setHours(23, 59, 59, 999) / 1000)) : now
  if (startTime >= endTime || endTime - startTime > 31 * DAY) {
    throw new Error('请选择不超过 31 天的有效时间范围')
  }
  return { startTime, endTime, templateType: templateType || undefined }
}

function errorMessage(error: unknown) {
  const failure = error as { response?: { data?: { message?: string } }; message?: string }
  return failure?.response?.data?.message || failure?.message || '暂时无法获取企微审批单，请重试或切换到手工录入'
}

interface ApprovalReader {
  search: (query: WecomApprovalQuery) => Promise<WecomApprovalPage>
  preview: (code: string) => Promise<WecomApprovalPreview>
}

export function useWecomApprovals(reader: ApprovalReader) {
  const items = shallowRef<WecomApprovalSummary[]>([])
  const preview = shallowRef<WecomApprovalPreview | null>(null)
  const nextCursor = ref('')
  const listLoading = ref(false)
  const pendingCode = ref('')
  const listError = ref('')
  const previewError = ref('')
  const seenCursors = new Set<string>()
  let query: WecomApprovalQuery | undefined
  let listVersion = 0
  let previewVersion = 0

  function clearPreview() {
    previewVersion++
    preview.value = null
    pendingCode.value = ''
    previewError.value = ''
  }

  function reset() {
    clearPreview()
    listVersion++
    listLoading.value = false
    listError.value = ''
    items.value = []
    nextCursor.value = ''
    seenCursors.clear()
    query = undefined
  }

  async function search(template: WecomTemplateType | '', dates: Date[] | null) {
    reset()
    try {
      query = approvalQuery(template, dates)
    } catch (error) {
      listError.value = errorMessage(error)
      return
    }
    await loadPage()
  }

  async function loadPage() {
    if (!query || listLoading.value) return
    const current = ++listVersion
    listLoading.value = true
    listError.value = ''
    try {
      // 翻页始终复用首屏起止时间，避免时间窗滚动后游标失效。
      const page = await reader.search({ ...query, cursor: nextCursor.value || undefined })
      if (current !== listVersion) return
      const rows = new Map(items.value.map(row => [row.approvalCode, row]))
      for (const row of page.items) rows.set(row.approvalCode, row)
      items.value = Array.from(rows.values())
      const cursor = page.nextCursor
      nextCursor.value = cursor && !seenCursors.has(cursor) ? cursor : ''
      if (cursor) seenCursors.add(cursor)
    } catch (error) {
      if (current === listVersion) listError.value = errorMessage(error)
    } finally {
      if (current === listVersion) listLoading.value = false
    }
  }

  async function select(code: string) {
    clearPreview()
    const approvalCode = code.trim()
    if (!/^\d{1,64}$/.test(approvalCode)) {
      previewError.value = '请输入 1 至 64 位数字审批编号'
      return
    }
    const current = previewVersion
    pendingCode.value = approvalCode
    try {
      const result = await reader.preview(approvalCode)
      if (current !== previewVersion) return
      if (result.summary.approvalCode !== approvalCode) {
        throw new Error('返回的审批编号与所选单据不一致，请重新预览')
      }
      preview.value = result
    } catch (error) {
      if (current === previewVersion) previewError.value = errorMessage(error)
    } finally {
      if (current === previewVersion) pendingCode.value = ''
    }
  }

  return {
    items, preview, nextCursor, listLoading, pendingCode, listError, previewError,
    reset, clearPreview, search, loadPage, select,
  }
}

export function approvalBlockReason(preview: WecomApprovalPreview | null) {
  if (!preview) return '请先选择一张企微审批单'
  if (preview.summary.alreadyImported) return '该审批单已录入，请勿重复导入'
  if (![1, 2].includes(preview.summary.status)) return '仅可导入审批中或已通过的单据'
  if (!preview.fingerprint?.trim()) return '审批单版本缺失，请重新预览'
  return ''
}

interface Assignment {
  projectGroup: string
  developmentOwnerUserName: string
  developmentStandard: string
  aiAgentId: string
}

export function buildWecomImport(preview: WecomApprovalPreview | null, form: Assignment): WecomApprovalImport {
  const reason = approvalBlockReason(preview)
  if (!preview || reason) throw new Error(reason)
  const businessLineCode = form.projectGroup?.trim()
  const developmentOwnerUserName = form.developmentOwnerUserName?.trim()
  if (!businessLineCode) throw new Error('请选择业务线')
  if (!developmentOwnerUserName) throw new Error('请选择研发负责人')
  return {
    approvalCode: preview.summary.approvalCode,
    fingerprint: preview.fingerprint,
    businessLineCode,
    developmentOwnerUserName,
    developmentStandard: form.developmentStandard || undefined,
    aiAgentId: form.aiAgentId || undefined,
  }
}
