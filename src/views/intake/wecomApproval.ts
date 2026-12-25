import { reactive, ref, shallowRef } from 'vue'
import type { IntakeAttachment, IntakeDetail } from '@/types/work-item'
import type {
  WecomApprovalImport, WecomApprovalPage, WecomApprovalPreview, WecomApprovalQuery, WecomApprovalSyncResult,
  WecomApprovalSyncState, WecomApprovalSummary, WecomApprover, WecomApproverFilter, WecomAttachmentNotice, WecomTemplateType,
} from '@/types/wecom-approval'

const DAY = 86400

/** 日期组件里默认显示的近 7 天：默认值填进组件，显示与查询一致（REQ-84c3c058）。 */
export function defaultDates(): Date[] {
  const now = Date.now()
  return [new Date(now - 7 * DAY * 1000), new Date(now)]
}

/** 选了日期按所选范围查（显式范围仍不超过 31 天）；清空日期表示不限时间，由后端按全部返回（REQ-84c3c058）。 */
function approvalQuery(templateType: WecomTemplateType | '', dates: Date[] | null): WecomApprovalQuery {
  if (!dates?.length) return { templateType: templateType || undefined }
  const startTime = Math.floor(dates[0].getTime() / 1000)
  const end = new Date(dates[1])
  const endTime = Math.min(Math.floor(Date.now() / 1000), Math.floor(end.setHours(23, 59, 59, 999) / 1000))
  if (startTime >= endTime || endTime - startTime > 31 * DAY) {
    throw new Error('请选择不超过 31 天的有效时间范围')
  }
  return { startTime, endTime, templateType: templateType || undefined }
}

function errorMessage(error: unknown) {
  const failure = error as { response?: { data?: { message?: string } }; message?: string }
  return failure?.response?.data?.message || failure?.message || '暂时无法获取企微审批单，请重试'
}

export type CollectionFilter = 'pending' | 'collected' | 'all'

export interface ApprovalChoice {
  summary: WecomApprovalSummary
  projectGroup: string
  developmentOwnerUserName: string
  version: number
  loading: boolean
  error: string
  detail: WecomApprovalPreview | null
}

interface ApprovalReader {
  search: (query: WecomApprovalQuery) => Promise<WecomApprovalPage>
  preview: (code: string) => Promise<WecomApprovalPreview>
  /** 立即同步；不提供时页面上不出现同步入口。 */
  sync?: () => Promise<WecomApprovalSyncResult>
}

const UNBOUND_HINT = '当前账号未绑定企业微信 userid，已显示全部审批单'
/** 没有录入权限的人只能看自己的审批单：没绑定企微账号时后端返回空页，不会退回全部。 */
const RESTRICTED_UNBOUND_HINT = '当前账号未绑定企业微信账号，请联系管理员绑定后查看自己的审批单'

/**
 * 企微收录某一行的研发负责人：这一行单独指定的 > 这张单预览按表单「开发负责人」换算的建议 > 表单的默认值。
 */
export function resolveWecomChoiceOwner(
  choice: Pick<ApprovalChoice, 'developmentOwnerUserName' | 'detail'>, defaultOwnerUserName: string,
): string {
  return choice.developmentOwnerUserName?.trim() || choice.detail?.suggestedOwnerUserName?.trim()
    || defaultOwnerUserName?.trim() || ''
}

/**
 * 企微页签「默认研发负责人」的取值：用户手动改过之后就不再被建议值覆盖；否则取刚预览的审批单给的建议，
 * 没有建议（表单没填、对不上账号、重名）时保持当前登录人。
 */
export function resolveWecomDefaultOwner(
  current: { value: string; edited: boolean }, suggestedOwnerUserName: string | null | undefined, currentUserUserName: string,
): string {
  if (current.edited) return current.value
  return suggestedOwnerUserName?.trim() || currentUserUserName || ''
}

export function useWecomApprovals(reader: ApprovalReader) {
  const items = shallowRef<WecomApprovalSummary[]>([])
  const preview = shallowRef<WecomApprovalPreview | null>(null)
  const nextCursor = ref('')
  const listLoading = ref(false)
  const pendingCode = ref('')
  const listError = ref('')
  const previewError = ref('')
  const choices = reactive(new Map<string, ApprovalChoice>())
  const progress = ref('')
  // REQ-1a5980f6：审批人筛选默认「我」；列表、候选审批人和同步状态都来自后端的同步表。
  const approver = ref<WecomApproverFilter>('@me')
  const approvers = shallowRef<WecomApprover[]>([])
  const me = shallowRef<WecomApprover | null>(null)
  const approverHint = ref('')
  // REQ-d4ba7da5：调用人没有需求录入权限时后端返回 restricted=true，只能看自己是审批人的单，不能收录。
  const restricted = ref(false)
  const syncState = shallowRef<WecomApprovalSyncState | null>(null)
  const syncing = ref(false)
  const syncError = ref('')
  const seenCursors = new Set<string>()
  // 同一次查询中，迟到的预览或翻页响应不能让已收录的单据再次可选。
  const collectedCodes = new Set<string>()
  let query: WecomApprovalQuery | undefined
  let lastSearch: { templateType: WecomTemplateType | ''; dates: Date[] | null; filter: CollectionFilter } | undefined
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
    choices.clear()
    progress.value = ''
    listVersion++
    listLoading.value = false
    listError.value = ''
    items.value = []
    nextCursor.value = ''
    seenCursors.clear()
    collectedCodes.clear()
    query = undefined
  }

  /** who 省略时沿用当前选中的审批人，默认「我」。后端解析不到「我」时按全部返回，这里把下拉改成「全部」并提示；只读模式始终按「我」。 */
  async function search(templateType: WecomTemplateType | '', dates: Date[] | null, filter: CollectionFilter = 'pending',
                        who: WecomApproverFilter = approver.value) {
    reset()
    lastSearch = { templateType, dates, filter }
    if (restricted.value) who = '@me'
    approver.value = who
    approverHint.value = ''
    try {
      query = approvalQuery(templateType, dates)
      if (filter !== 'all') query.alreadyImported = filter === 'collected'
      if (who === '@me') query.mineOnly = true
      else if (who) query.approverUserid = who
    } catch (error) {
      listError.value = errorMessage(error)
      return
    }
    await loadPage()
  }

  /** 切换审批人后按上一次的模板、时间和收录状态重新查询。 */
  function searchByApprover(who: WecomApproverFilter) {
    if (!lastSearch) {
      if (!restricted.value) approver.value = who
      return Promise.resolve()
    }
    return search(lastSearch.templateType, lastSearch.dates, lastSearch.filter, who)
  }

  function remember(page: WecomApprovalPage) {
    if (page.restricted !== undefined) restricted.value = page.restricted === true
    if (page.approvers) approvers.value = page.approvers
    if (page.me !== undefined) me.value = page.me
    if (page.sync) syncState.value = page.sync
  }

  /** 立即同步一轮增量。真正执行后重新查询；后端跳过（正在同步、刚同步过）时只把说明交给页面提示。 */
  async function syncNow(): Promise<WecomApprovalSyncResult | null> {
    if (syncing.value || progress.value || !reader.sync) return null
    syncing.value = true
    syncError.value = ''
    try {
      const result = await reader.sync()
      if (!result.skipped) {
        if (syncState.value) {
          syncState.value = {
            ...syncState.value, lastFinishedAt: result.finishedAt, lastStatus: 'SUCCESS', lastMessage: result.message,
            historyComplete: result.historyComplete, historyCoveredUntil: result.historyCoveredUntil, running: false,
          }
        }
        if (lastSearch) await search(lastSearch.templateType, lastSearch.dates, lastSearch.filter)
      }
      return result
    } catch (error) {
      syncError.value = errorMessage(error)
      return null
    } finally {
      syncing.value = false
    }
  }

  async function loadPage() {
    if (!query || listLoading.value || progress.value) return
    const current = ++listVersion
    listLoading.value = true
    listError.value = ''
    try {
      // 固定查询时间窗。过滤后可能连续遇到空页，单次续取有上限，剩余页交给「加载更多」。
      const target = items.value.length + 10
      for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
        const page = await reader.search({ ...query, cursor: nextCursor.value || undefined })
        if (current !== listVersion) return
        remember(page)
        if (query.mineOnly && page.me === null) {
          if (restricted.value) {
            // 只读模式：后端已按空页返回，下拉仍锁在「我」，只换成未绑定的提示。
            approver.value = '@me'
            approverHint.value = RESTRICTED_UNBOUND_HINT
          } else {
            approver.value = ''
            approverHint.value = UNBOUND_HINT
          }
        }
        const rows = new Map(items.value.map(row => [row.approvalCode, row]))
        for (const item of page.items) {
          if (item.alreadyImported) markCollected(item.approvalCode, false)
          const row = collectedCodes.has(item.approvalCode) ? { ...item, alreadyImported: true } : item
          if (query.alreadyImported == null || query.alreadyImported === row.alreadyImported) {
            rows.set(row.approvalCode, row)
          } else {
            rows.delete(row.approvalCode)
          }
        }
        items.value = Array.from(rows.values()).sort((a, b) => b.applyTime - a.applyTime)
        const cursor = page.nextCursor
        nextCursor.value = cursor && !seenCursors.has(cursor) ? cursor : ''
        if (!nextCursor.value) break
        seenCursors.add(nextCursor.value)
        if (rows.size >= target) break
      }
    } catch (error) {
      if (current === listVersion) listError.value = errorMessage(error)
    } finally {
      if (current === listVersion) listLoading.value = false
    }
  }

  function markCollected(code: string, updateList = true) {
    collectedCodes.add(code)
    choices.delete(code)
    if (updateList) {
      items.value = query?.alreadyImported === false
        ? items.value.filter(row => row.approvalCode !== code)
        : items.value.map(row => row.approvalCode === code ? { ...row, alreadyImported: true } : row)
    }
    if (preview.value?.summary.approvalCode === code) {
      preview.value = { ...preview.value, summary: { ...preview.value.summary, alreadyImported: true } }
    }
  }

  async function select(code: string, reload = false) {
    clearPreview()
    const approvalCode = code.trim()
    if (!/^\d{1,64}$/.test(approvalCode)) {
      previewError.value = '请输入 1 至 64 位数字审批编号'
      return
    }
    const choice = choices.get(approvalCode)
    if (choice?.detail && !reload) {
      preview.value = choice.detail
      return
    }
    const current = previewVersion
    pendingCode.value = approvalCode
    const version = choice ? ++choice.version : 0
    const sameChoice = () => choice && choices.get(approvalCode) === choice && choice.version === version
    if (choice) {
      choice.detail = null
      choice.loading = true
      choice.error = ''
    }
    try {
      const result = await reader.preview(approvalCode)
      if (result.summary.approvalCode !== approvalCode) {
        throw new Error('返回的审批编号与所选单据不一致，请重新预览')
      }
      if (current === previewVersion) preview.value = result
      if (current !== previewVersion && !sameChoice()) return
      if (result.summary.alreadyImported || collectedCodes.has(approvalCode)) {
        markCollected(approvalCode)
      } else if (choice && sameChoice()) {
        choice.summary = result.summary
        choice.error = approvalBlockReason(result)
        if (!choice.error) choice.detail = result
      }
    } catch (error) {
      if (current === previewVersion) previewError.value = errorMessage(error)
      if (choice && sameChoice()) choice.error = errorMessage(error)
    } finally {
      if (current === previewVersion) pendingCode.value = ''
      if (choice && sameChoice()) choice.loading = false
    }
  }

  function toggle(row: WecomApprovalSummary) {
    const code = row.approvalCode
    // 只读模式只能看，不能勾选收录。
    if (restricted.value || choices.delete(code) || row.alreadyImported || collectedCodes.has(code) || ![1, 2].includes(row.status)) return
    const shown = preview.value?.summary.approvalCode === code ? preview.value : null
    if (shown && approvalBlockReason(shown)) return
    choices.set(code, {
      summary: shown?.summary ?? row, projectGroup: '', developmentOwnerUserName: '',
      version: 0, loading: false, error: '', detail: shown,
    })
    if (!shown) return select(code)
  }

  // 按单固定预览和最终归属。整批在首次写入前校验，避免后面的单据缺项时已写入前几张。
  async function collect(form: Assignment, save: (request: WecomApprovalImport) => Promise<unknown>,
                         active: () => boolean) {
    if (syncing.value) throw new Error('请等待同步完成')
    if (listLoading.value) throw new Error('请等待审批单加载完成')
    if (progress.value || !choices.size) throw new Error('请勾选未收录的审批单')
    const batch = Array.from(choices.values(), choice => {
      const code = choice.summary.approvalCode
      if (!choice.detail || choice.loading) throw new Error(`请先核对审批单 ${code}`)
      try {
        return buildWecomImport(choice.detail, {
          ...form, projectGroup: choice.projectGroup || form.projectGroup,
          developmentOwnerUserName: resolveWecomChoiceOwner(choice, form.developmentOwnerUserName),
        })
      } catch (error) {
        throw new Error(`${code} · ${errorMessage(error)}`)
      }
    })
    let success = 0
    const generation = listVersion
    const valid = () => generation === listVersion && active()
    try {
      for (const [index, request] of batch.entries()) {
        if (!valid()) break
        progress.value = `收录中 ${index + 1}/${batch.length}`
        try {
          await save(request)
          success++
          if (valid()) markCollected(request.approvalCode)
        } catch (error) {
          if (!valid()) break
          const choice = choices.get(request.approvalCode)!
          choice.detail = null
          const failure = error as { code?: string; response?: { status?: number } }
          choice.error = ['ECONNABORTED', 'ETIMEDOUT', 'ERR_NETWORK'].includes(failure?.code || '')
            ? '暂时无法确认收录结果，请重新核对后再试'
            : errorMessage(error)
          if (preview.value?.summary.approvalCode === request.approvalCode) clearPreview()
          const status = failure?.response?.status
          if (status === 401 || status === 403) break
        }
      }
    } finally {
      if (generation === listVersion) progress.value = ''
    }
    return { success, total: batch.length }
  }

  return {
    items, preview, nextCursor, listLoading, pendingCode, listError, previewError,
    approver, approvers, me, approverHint, restricted, syncState, syncing, syncError,
    reset, clearPreview, search, searchByApprover, syncNow, loadPage, select, choices, toggle, collect, progress,
  }
}

/** 预览已有全量文件名，按序号补充未下载原因，不能用文件名匹配同名文件。 */
export function approvalAttachmentRows(preview: WecomApprovalPreview | null) {
  if (!preview) return []
  const notices = new Map(preview.attachmentNotices?.map(item => [item.position, item]))
  return preview.attachments.map((fileName, index) => {
    const notice = notices.get(index + 1)
    return { fileName: notice?.fileName || fileName, note: notice?.note }
  })
}

/** 详情只在展示时插入说明，原附件列表仍供下载、替换和交付数据文件筛选使用。 */
export function intakeAttachmentRows(detail: Pick<IntakeDetail, 'attachments' | 'attachmentNotices'> | null) {
  const files = detail?.attachments ?? []
  if (!detail?.attachmentNotices?.length) return files
  const rows: (IntakeAttachment | (WecomAttachmentNotice & { category: string }))[] = [...files]
  for (const { position, fileName, note } of [...detail.attachmentNotices].sort((a, b) => a.position - b.position)) {
    rows.splice(Math.max(0, position - 1), 0, { category: '企微附件', position, fileName, note })
  }
  return rows
}

export function approvalBlockReason(preview: WecomApprovalPreview | null) {
  if (!preview) return '请先选择一张企微审批单'
  if (preview.summary.alreadyImported) return '该审批单已收录，请勿重复收录'
  if (![1, 2].includes(preview.summary.status)) return '仅可收录审批中或已通过的单据'
  if (!preview.fingerprint?.trim()) return '审批单版本缺失，请重新预览'
  return ''
}

export interface Assignment {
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
