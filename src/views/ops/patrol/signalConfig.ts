import type {
  PatrolTask,
  SignalBatch,
  SignalCategory,
  SignalCollectMode,
  SignalConfig,
  SignalConfigOptions,
  SignalConfigPayload,
  SignalIncident,
  SignalIncidentPhase,
  SignalIncidentReason,
  SignalIncidentStatus,
  SignalMergeRulePayload,
  SignalParams,
  SignalSourcePayload,
  SignalSourceType,
  SignalVerificationResult,
} from '@/types/signal'
import { ALL_BUSINESS_LINES, environmentLabel, scopeLabel } from './patrolConfig'

/**
 * 信号事件、信号配置、信号源登记的纯逻辑（REQ-8537152e）：只做文案、归一化与表单校验。
 * 分流判定、攒批与去重全部在后端，这里不重复实现。
 */

export const INCIDENT_STATUSES: { code: SignalIncidentPhase; label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'primary' }[] = [
  { code: 'DISCOVERED', label: '新增', tone: 'primary' },
  { code: 'RECURRENT', label: '复现', tone: 'danger' },
  { code: 'ACTIVE', label: '活跃', tone: 'warning' },
  { code: 'SPIKE', label: '激增', tone: 'danger' },
  { code: 'FALLING', label: '回落', tone: 'primary' },
  { code: 'STOPPED', label: '已处理', tone: 'info' },
]

const DISPOSITIONS: Record<string, string> = {
  NOISE: '已标噪声', MANUAL: '手动解决', TICKET: '工单解决',
  AUTO: '自动恢复', VERIFIED: '核实通过', SILENCE: '静默结束',
}

export function dispositionLabel(value: string | null): string {
  return value && DISPOSITIONS[value] || '未记录'
}

export const INCIDENT_FILTERS = INCIDENT_STATUSES.map(({ code, label }) => ({
  code: code === 'ACTIVE' ? 'LIVE' : code,
  label,
}))

export function defaultIncidentStatuses(): string[] {
  return INCIDENT_FILTERS.filter(item => item.code !== 'STOPPED').map(item => item.code)
}

export function canResolveSignal(incident: Pick<SignalIncident, 'status' | 'sourceCode'>): boolean {
  return incident.status === 'ACTIVE' && (incident.sourceCode === 'ELK' || incident.sourceCode === 'ELK_SLOW_SQL')
}

export function stopCondition(incident: SignalIncident): string {
  if (incident.status !== 'ACTIVE') return ''
  if (canResolveSignal(incident)) return '在事件上确认已解决，或由工单确认解决、上线后原环境复查通过。没有新日志也会保留本轮事件。'
  if (incident.signalType === 'STATE') return '同一监测对象连续两次检查正常后自动停止。'
  if (incident.sourceCode !== 'XXL_JOB_TASK') return '按该来源配置的静默时间或核实结果停止。'
  if (incident.loggerName === '采集通道不可用') return '同一环境全部受影响的采集目标连续两轮成功后自动停止。'
  const message = incident.representativeMessage || ''
  if (message.startsWith('卡死')) return '原卡死执行已有最终结果，且同任务没有其他卡死实例。失败结果另行跟进。'
  if (message.startsWith('调度停摆')) return '任务重新触发且不再静默后自动停止。停用或查不到任务不算恢复。'
  if (message.startsWith('调度失败')) return '同一任务后续调度成功后自动停止。执行失败单独跟进。'
  return '同一任务后续执行成功后自动停止。仅调度成功仍需等待执行结果。'
}

/** 分流原因：平台为什么派人（或不派）。 */
export const INCIDENT_REASONS: { code: SignalIncidentReason; label: string; description: string }[] = [
  { code: 'HARD_SIGNAL', label: '硬信号', description: '白名单里的监测类型翻转为失败：立刻派人核实，开了直通通报还会立即通报值班人' },
  { code: 'SPIKE', label: '激增', description: '短时间内次数超过激增阈值' },
  { code: 'NEW', label: '新问题', description: '窗口内第一次出现的指纹' },
  { code: 'RECURRENT', label: '复现', description: '同一环境、同一问题在前一轮停止后再次出现' },
  { code: 'KNOWN', label: '已知问题', description: '已有未关闭的工单或归为已知问题，不派人' },
  { code: 'STEADY', label: '慢性', description: '连续多天出现且数量稳定，不派人' },
  { code: 'NONE', label: '无需派人', description: '核实过且没有激增，也没有其他要派人的理由' },
]

export const VERIFICATION_RESULTS: { code: SignalVerificationResult; label: string; tone: 'success' | 'warning' | 'info' }[] = [
  { code: 'RESOLVED', label: '已解决', tone: 'success' },
  { code: 'UNRESOLVED', label: '仍未解决', tone: 'warning' },
  { code: 'UNVERIFIED', label: '未核实', tone: 'info' },
]

export const BATCH_STATUSES: { code: string; label: string; tone: 'info' | 'primary' | 'success' | 'danger' }[] = [
  { code: 'QUEUED', label: '排队中', tone: 'info' },
  { code: 'RUNNING', label: '核实中', tone: 'primary' },
  { code: 'REPORTED', label: '已出报告', tone: 'success' },
  { code: 'FAILED', label: '失败', tone: 'danger' },
]

export const CATEGORIES: { code: SignalCategory; label: string; description: string }[] = [
  { code: 'UNKNOWN', label: '未归类', description: '还没人判断过这个指纹' },
  { code: 'NOISE', label: '噪声', description: '同一业务线、同一环境下同一指纹的新信号不再生成事件' },
  { code: 'KNOWN_ISSUE', label: '已知问题', description: '有处置说明，不再派人核实' },
]

export const SIGNAL_TYPES: { code: SignalSourceType; label: string }[] = [
  { code: 'LOG', label: '日志类' },
  { code: 'STATE', label: '状态类' },
]

export const COLLECT_MODES: { code: SignalCollectMode; label: string; description: string }[] = [
  { code: 'SCHEDULED', label: '定时采集', description: '按采集周期由平台拉取' },
  { code: 'ON_DEMAND', label: '按需查询', description: '不定期或人工触发' },
  { code: 'PUSH', label: '实时推送', description: '由采集端推送，平台只接收' },
]

export const TRIGGER_TYPES: { code: string; label: string }[] = [
  { code: 'SIGNAL', label: '信号核实' },
  { code: 'SCHEDULE', label: '定时巡检' },
  { code: 'MANUAL', label: '即时派发' },
]

function label<T extends string>(list: { code: T; label: string }[], code: T | string | null | undefined, fallback = '—'): string {
  return list.find(item => item.code === code)?.label || (code ? String(code) : fallback)
}

function tone<T extends string>(list: { code: T; tone: string }[], code: T | string | null | undefined): string {
  return list.find(item => item.code === code)?.tone || 'info'
}

/** 已并入仅出现在证据或旧批次里，不作为事件阶段参与筛选。 */
export const incidentStatusLabel = (status: SignalIncidentStatus | string | null | undefined) =>
  status === 'MERGED' ? '已并入' : label(INCIDENT_STATUSES, status)

export const signalEventId = (row: Pick<SignalIncident, 'id' | 'summary'>) => row.summary?.eventId ?? row.id

export function signalHistoryTotal(detail: { historyTotal?: number; history: unknown[] }): number {
  return detail.historyTotal ?? detail.history.length
}

export const incidentStatusTone = (status: SignalIncidentStatus | string | null | undefined) => tone(INCIDENT_STATUSES, status)
export const incidentReasonLabel = (reason: SignalIncidentReason | string | null | undefined) => label(INCIDENT_REASONS, reason)
export const incidentReasonDescription = (reason: SignalIncidentReason | string | null | undefined) =>
  INCIDENT_REASONS.find(item => item.code === reason)?.description || ''
export const verificationLabel = (result: SignalVerificationResult | string | null | undefined) => label(VERIFICATION_RESULTS, result, '未核实')
export const verificationTone = (result: SignalVerificationResult | string | null | undefined) => tone(VERIFICATION_RESULTS, result)
export const batchStatusLabel = (status: string | null | undefined) => label(BATCH_STATUSES, status)
export const batchStatusTone = (status: string | null | undefined) => tone(BATCH_STATUSES, status)
export const categoryLabel = (category: SignalCategory | string | null | undefined) => label(CATEGORIES, category)
export const categoryDescription = (category: SignalCategory | string | null | undefined) =>
  CATEGORIES.find(item => item.code === category)?.description || ''
export const signalTypeLabel = (type: SignalSourceType | string | null | undefined) => label(SIGNAL_TYPES, type)
export const collectModeLabel = (mode: SignalCollectMode | string | null | undefined) => label(COLLECT_MODES, mode)
export const triggerTypeLabel = (type: string | null | undefined) => label(TRIGGER_TYPES, type)

type IncidentTitleSource = Pick<SignalIncident, 'signalType' | 'monitorType' | 'objectKey' | 'sourceCode' | 'exceptionClass' | 'messageTemplate' | 'representativeMessage' | 'loggerName'>

/**
 * 事件的标题：状态类是「监测类型 对象」；xxl-job 任务失败（REQ-c7c6b289）是「任务名 · 事件描述」，任务名取 logger 位的任务、
 * 不带编号；其余日志类先用能说明问题的那句话，也就是消息模板，其次代表日志的第一行，都没有才退到异常类与 logger。
 * 异常类常常是 BizException 这种看不出内容的，放在副行与详情里。
 */
export function incidentTitle(incident: IncidentTitleSource | null | undefined): string {
  if (!incident) return '—'
  if (incident.signalType === 'STATE') return `${incident.monitorType || '监测'} ${incident.objectKey || ''}`.trim()
  if (isTaskFailureIncident(incident)) {
    const task = taskName(incident.loggerName)
    const description = task ? logHeadline({ ...incident, loggerName: null }) : ''
    return task && description !== task && description !== '—' ? `${task} · ${description}` : task || logHeadline(incident)
  }
  return logHeadline(incident)
}

/** 日志类事件的描述：消息模板的首句，其次代表日志的第一行，都没有才退到异常类与 logger。 */
function logHeadline(incident: IncidentTitleSource): string {
  return headlineText(incident.messageTemplate)
    || headlineText(incident.representativeMessage)
    || exceptionShortName(incident.exceptionClass)
    || incident.loggerName
    || '—'
}

/** xxl-job 任务失败的来源：这类事件的 logger 位放的是任务 `job#ID 中文名`。 */
export const TASK_FAILURE_SOURCE = 'XXL_JOB_TASK'

export function isTaskFailureIncident(incident: Pick<SignalIncident, 'sourceCode'> | null | undefined): boolean {
  return incident?.sourceCode === TASK_FAILURE_SOURCE
}

/** 任务标题里的中文名；不是任务标题时原样返回。列表里只显示它，编号在详情里。 */
export function taskName(loggerName: string | null | undefined): string {
  const value = (loggerName || '').trim()
  const matched = /^job#\d+(?:\s+(.*))?$/.exec(value)
  return matched ? (matched[1] || '').trim() : value
}

/** 异常类的简名：`java.lang.IllegalStateException` 取 `IllegalStateException`。 */
export function exceptionShortName(value: string | null | undefined): string {
  return value?.split('.').pop() || ''
}

/**
 * 把消息模板或代表日志的第一行整理成一句话。MyBatis 的包装头（`### Error updating database. Cause: 类名: 说明`）
 * 只留最里层异常的说明，类名另有展示；日志占位符剩下的 `{}` 去掉。
 */
export function headlineText(value: string | null | undefined): string {
  const line = firstLine(value)
  if (!line) return ''
  let text = line
  if (text.startsWith('###')) {
    const cause = text.lastIndexOf('Cause: ')
    text = cause >= 0 ? text.slice(cause + 'Cause: '.length) : text.replace(/^###\s*/, '')
    // 最里层的异常：带包名的类名，后面可有可无一句说明（类名不一定以 Exception 结尾，如 MysqlDataTruncation）
    const wrapped = text.match(/^([a-z][\w$]*(?:\.[\w$]+)+)(?::\s*(.*))?$/)
    if (wrapped) text = wrapped[2]?.trim() || exceptionShortName(wrapped[1])
    // 后面接着的 `### The error may exist in …`、`### SQL: …` 是定位信息，详情里有完整模板
    text = text.split(/\s+###\s+/)[0]
  }
  return text.replace(/[，,：:]\s*\{\}\s*$/, '').replace(/\s+/g, ' ').trim()
}

export function firstLine(value: string | null | undefined): string {
  if (!value) return ''
  return (value.split(/\r?\n/).find(line => line.trim()) || '').trim()
}

/** 接口默认返回无时区的 UTC 时间。显式时区按原偏移解析，图表与文本使用相同的时间。 */
export function utcMillis(value: string | null | undefined): number {
  if (!value) return NaN
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`)
}

/** 按浏览器时区显示，空值或无法解析时返回空串。 */
export function formatUtc(value: string | null | undefined): string {
  const date = new Date(utcMillis(value))
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 采集时的本地时间（与系统预警页一致），原样显示到分钟。 */
export function formatLocal(value: string | null | undefined): string {
  return value ? value.slice(0, 19).replace('T', ' ') : ''
}

/** 来源引用 SIGNAL:业务线:环境:班次:代次 里的代次；不是这个格式时返回空串。 */
export function dutyGeneration(sourceRef: string | null | undefined): string {
  const parts = (sourceRef || '').split(':')
  return parts[0] === 'SIGNAL' && parts.length === 5 ? `第 ${parts[4]} 代` : ''
}

/** 事件当前在等什么：攒批、重派间隔、核实中；不在等待时返回空串。 */
export function waitingText(incident: SignalIncident, batch?: SignalBatch | null): string {
  if (incident.status !== 'ACTIVE') return ''
  if (batch && (batch.status === 'QUEUED' || batch.status === 'RUNNING')) {
    return batch.status === 'RUNNING' ? '巡检员工核实中' : '排队等巡检员工'
  }
  if (incident.pendingDispatch && incident.nextDispatchAt) return `${formatUtc(incident.nextDispatchAt)} 后可再次安排核实`
  if (incident.pendingDispatch) return '等待安排核实'
  return ''
}

// ---- 信号配置 ----

/** 每条业务线可覆盖的数值参数：留空取全局默认值。顺序即表单顺序。 */
export interface SignalParamField {
  key: Exclude<keyof SignalParams, 'globalSlots' | 'hardSignalTypes'>
  label: string
  unit: string
  min: number
  max: number
  hint: string
}

export const SIGNAL_PARAM_FIELDS: SignalParamField[] = [
  { key: 'newWindowHours', label: '新指纹窗口', unit: '小时', min: 1, max: 720, hint: '指纹首次出现在这段时间内才算新问题' },
  { key: 'spikeWindowMinutes', label: '激增统计窗口', unit: '分钟', min: 1, max: 1440, hint: '统计最近多长时间内的次数' },
  { key: 'spikeThreshold', label: '激增阈值', unit: '次', min: 1, max: 100000, hint: '超过阈值进入激增，降至阈值一半及以下满 5 分钟转为回落，仍属活跃' },
  { key: 'chronicDays', label: '慢性判定天数', unit: '天', min: 1, max: 90, hint: '连续这么多天出现才算慢性' },
  { key: 'chronicStableRatio', label: '慢性稳定倍数', unit: '%', min: 100, max: 1000, hint: '各天次数里最多的是最少的不超过它才算数量稳定' },
  { key: 'stopMinutes', label: '第三方日志静默时间', unit: '分钟', min: 1, max: 1440, hint: '只用于其他日志来源。ELK、XXL-JOB 和服务状态按各自的停止条件处理' },
  { key: 'batchWindowSeconds', label: '攒批窗口', unit: '秒', min: 10, max: 3600, hint: '凑不满一批时等这么久再发' },
  { key: 'batchSize', label: '批大小上限', unit: '个', min: 1, max: 20, hint: '一批最多的事件数，凑满立即发' },
  { key: 'lineSlots', label: '每线会话位', unit: '个', min: 1, max: 3, hint: '这条业务线同时进行的批次数' },
  { key: 'redispatchMinutes', label: '重派间隔', unit: '分钟', min: 1, max: 1440, hint: '没核实出结论的事件隔多久再派一次' },
  { key: 'shiftHours', label: '换班间隔', unit: '小时', min: 1, max: 168, hint: '值班会话用了这么久就换新的' },
  { key: 'shiftMaxBatches', label: '每会话批次数上限', unit: '批', min: 1, max: 200, hint: '一个值班会话里最多接多少批' },
  { key: 'backlogThreshold', label: '积压阈值', unit: '个', min: 1, max: 1000, hint: '等待核实的事件超过它就通报巡检积压' },
  { key: 'fallbackMinutes', label: '兜底时限', unit: '分钟', min: 1, max: 120, hint: '批次这么久还没开始执行就通报这批事件的要点' },
]

export function emptySignalConfigForm(businessLineCode = '', environmentCode = ''): SignalConfigPayload {
  return {
    businessLineCode,
    environmentCode,
    enabled: true,
    agentId: '',
    directNotifyEnabled: true,
    hardSignalTypes: '',
    newWindowHours: null,
    spikeWindowMinutes: null,
    spikeThreshold: null,
    recurrentQuietDays: null,
    chronicDays: null,
    chronicStableRatio: null,
    stopMinutes: null,
    batchWindowSeconds: null,
    batchSize: null,
    lineSlots: null,
    redispatchMinutes: null,
    shiftHours: null,
    shiftMaxBatches: null,
    backlogThreshold: null,
    fallbackMinutes: null,
    remark: '',
  }
}

export function configToForm(config: SignalConfig): SignalConfigPayload {
  return {
    businessLineCode: config.businessLineCode,
    environmentCode: config.environmentCode,
    enabled: config.enabled,
    agentId: config.agentId || '',
    directNotifyEnabled: config.directNotifyEnabled,
    hardSignalTypes: config.hardSignalTypes || '',
    newWindowHours: config.newWindowHours,
    spikeWindowMinutes: config.spikeWindowMinutes,
    spikeThreshold: config.spikeThreshold,
    recurrentQuietDays: config.recurrentQuietDays,
    chronicDays: config.chronicDays,
    chronicStableRatio: config.chronicStableRatio,
    stopMinutes: config.stopMinutes,
    batchWindowSeconds: config.batchWindowSeconds,
    batchSize: config.batchSize,
    lineSlots: config.lineSlots,
    redispatchMinutes: config.redispatchMinutes,
    shiftHours: config.shiftHours,
    shiftMaxBatches: config.shiftMaxBatches,
    backlogThreshold: config.backlogThreshold,
    fallbackMinutes: config.fallbackMinutes,
    remark: config.remark || '',
  }
}

/** 硬信号白名单统一成大写、去重、去空；空串表示沿用全局默认。 */
export function normalizeTypeList(value: string): string {
  return [...new Set(value.split(/[,，\s]+/).map(item => item.trim().toUpperCase()).filter(Boolean))].join(',')
}

/**
 * 信号配置表单校验：业务线可以选「全部业务线」，环境可以选「全部环境」；改到的范围里业务线必须在启用列表里，没改的范围可以已经停用。
 * 留空的参数沿四档范围取更宽的配置，再取系统默认值（在后端）。返回第一条错误文案，通过时返回空串。
 */
export function validateSignalConfigForm(form: SignalConfigPayload, options: { businessLineCodes: string[]; configs: SignalConfig[]; editingId: number | null; agentIds: string[] }): string {
  if (!form.businessLineCode) return '请选择业务线'
  const editing = options.configs.find(config => config.id === options.editingId)
  // 业务线与环境都没改就不要求业务线仍启用：配置所在的那条业务线后来停用了，参数照常能改（后端同样的口径）
  const scopeUnchanged = form.businessLineCode === editing?.businessLineCode && form.environmentCode === editing?.environmentCode
  if (form.businessLineCode !== ALL_BUSINESS_LINES && !options.businessLineCodes.includes(form.businessLineCode) && !scopeUnchanged) {
    return '该业务线不存在或未启用'
  }
  const duplicated = options.configs.find(config =>
    config.id !== options.editingId
    && config.businessLineCode === form.businessLineCode
    && config.environmentCode === form.environmentCode)
  if (duplicated) {
    return `${scopeLabel(form.businessLineCode)}在${environmentLabel(form.environmentCode)}下已有信号配置`
  }
  if (form.agentId && !options.agentIds.includes(form.agentId)) return '所选巡检员工不存在或已停用'
  const types = normalizeTypeList(form.hardSignalTypes || '').split(',').filter(Boolean)
  if (types.some(item => !/^[A-Z][A-Z0-9_]{0,31}$/.test(item))) return '硬信号类型只能是监测类型的编码，用逗号分隔'
  for (const field of SIGNAL_PARAM_FIELDS) {
    const value = form[field.key]
    if (value == null) continue
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      return `${field.label}须为 ${field.min} 到 ${field.max} ${field.unit}的整数，留空用默认值`
    }
  }
  if ((form.remark || '').length > 500) return '备注不能超过 500 个字符'
  return ''
}

// ---- 信号源 ----

export const SOURCE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{0,31}$/
/**
 * 平台已有采集器的来源，不能删除，只能停用。ELK_SLOW_SQL 是系统预警归入「慢 SQL」的日志，默认停用：慢 SQL 只留在系统预警，
 * 不参与巡检（REQ-8537152e v1.9）。XXL_JOB_TASK 是 xxl-job 任务失败，按任务、按异常归并成事件（REQ-c7c6b289）。
 */
export const BUILT_IN_SOURCES = ['ELK', 'ELK_SLOW_SQL', 'XXL_JOB', TASK_FAILURE_SOURCE]

export function emptySourceForm(): SignalSourcePayload {
  return { sourceName: '', signalType: 'LOG', collectMode: 'SCHEDULED', defaultIntervalSeconds: 60, enabled: true, description: '' }
}

/** 信号源表单校验：返回第一条错误文案，通过时返回空串。 */
export function validateSourceForm(code: string, form: SignalSourcePayload): string {
  if (!SOURCE_CODE_PATTERN.test(code.trim().toUpperCase())) return '来源编码须是 1 到 32 位的大写字母、数字或下划线，并以字母开头'
  if (!form.sourceName.trim() || form.sourceName.trim().length > 64) return '信号源名称长度须在 1 到 64 之间'
  if (form.signalType !== 'LOG' && form.signalType !== 'STATE') return '请选择信号形态'
  if (!COLLECT_MODES.some(mode => mode.code === form.collectMode)) return '请选择采集方式'
  if (form.collectMode === 'SCHEDULED' && (form.defaultIntervalSeconds == null || !Number.isInteger(form.defaultIntervalSeconds) || form.defaultIntervalSeconds <= 0)) {
    return '定时采集的信号源必须填写采集周期（秒）'
  }
  if (form.defaultIntervalSeconds != null && (!Number.isInteger(form.defaultIntervalSeconds) || form.defaultIntervalSeconds <= 0)) {
    return '采集周期须是正整数（秒）'
  }
  return ''
}

// ---- 归并特例 ----

export function emptyRuleForm(): SignalMergeRulePayload {
  return { matchType: 'LOGGER', matchValue: '', extraReplacements: '', fixedTemplate: '', enabled: true, remark: '' }
}

/** 追加替换必须是 [[正则, 替换], ...] 形式的 JSON，且每个正则都能编译。返回第一条错误文案，通过时返回空串。 */
export function validateExtraReplacements(text: string): string {
  if (!text.trim()) return ''
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return '追加替换必须是 [[正则, 替换], ...] 形式的 JSON'
  }
  if (!Array.isArray(parsed)) return '追加替换必须是 [[正则, 替换], ...] 形式的 JSON'
  for (const pair of parsed) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !pair[0].trim()) {
      return '追加替换的每一项都要是 [正则, 替换] 两个元素'
    }
    try {
      new RegExp(pair[0])
    } catch {
      return `正则无效：${pair[0]}`
    }
  }
  return ''
}

export function validateRuleForm(form: SignalMergeRulePayload): string {
  if (form.matchType !== 'LOGGER' && form.matchType !== 'EXCEPTION') return '匹配类型只能是 LOGGER 或 EXCEPTION'
  if (!form.matchValue.trim()) return '匹配值不能为空'
  return validateExtraReplacements(form.extraReplacements)
}

export function ruleToForm(rule: { matchType: string; matchValue: string; extraReplacements: string | null; fixedTemplate: string | null; enabled: boolean; remark: string | null }): SignalMergeRulePayload {
  return {
    matchType: rule.matchType as SignalMergeRulePayload['matchType'],
    matchValue: rule.matchValue,
    extraReplacements: rule.extraReplacements || '',
    fixedTemplate: rule.fixedTemplate || '',
    enabled: rule.enabled,
    remark: rule.remark || '',
  }
}

/** 任务记录的可读范围：定时巡检有窗口，信号核实关联批次。 */
export function taskScopeText(task: PatrolTask): string {
  if (task.batchId != null) return `批次 #${task.batchId}`
  if (task.windowStart && task.windowEnd) return `${formatUtc(task.windowStart)} 至 ${formatUtc(task.windowEnd)}`
  return task.serviceName || '—'
}
