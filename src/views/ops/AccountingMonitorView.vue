<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AccountingSqlEvidence from './AccountingSqlEvidence.vue'
import { formatSql } from './sqlFormat'
import {
  groupScenes,
  splitRuleCode,
  splitRuleName,
  sqlKindDesc,
  sqlKindName,
  type AccountingScene,
} from './accountingScenes'

import {
  createAccountingConfig,
  createAccountingFamily,
  deleteAccountingFamily,
  editAccountingFamily,
  fetchAccountingDashboard,
  fetchAccountingRunDetail,
  fetchAccountingRuns,
  fetchAccountingRules,
  fetchAccountingScenarios,
  fetchAccountingSqlEvidence,
  fetchAccountingSqlTemplates,
  retryAccountingRun,
  saveAccountingFamilyChecks,
  saveAccountingFamilySql,
  setAccountingFamilyEnabled,
  submitAccountingManualRun,
  updateAccountingConfig,
  type AccountingSqlEvidence as AccountingSqlEvidenceRow,
} from '@/api/accounting'
import { executeFuncCall, updateFuncCallSql } from '@/api/functionCall'
import { useAuthStore } from '@/stores/auth'
import type {
  AccountingDashboard,
  AccountingFamilyCheckInput,
  AccountingMonitorConfig,
  AccountingMonitorSaveRequest,
  AccountingResult,
  AccountingRuleCheck,
  AccountingRuleFamily,
  AccountingRun,
  AccountingRunDetail,
  AccountingScenarioType,
  AccountingScenarioTypeCode,
  AccountingSqlTemplateItem,
  ExpectedCountSource,
} from '@/types/accounting'

const route = useRoute()
const authStore = useAuthStore()
const loading = ref(false)
const detailLoading = ref(false)
const submitting = ref(false)
const dashboard = ref<AccountingDashboard | null>(null)
const detail = ref<AccountingRunDetail | null>(null)
const scenarioTypes = ref<AccountingScenarioType[]>([])
const detailVisible = ref(false)
const detailTab = ref<'dimensions' | 'sql'>('dimensions')
const manualVisible = ref(false)
const configVisible = ref(false)
const editingConfigId = ref<number | null>(null)
const configDetailVisible = ref(false)
const configDetail = ref<AccountingMonitorConfig | null>(null)
const configDetailTab = ref<'info' | 'scenes' | 'runs'>('info')
const configRuns = ref<AccountingRun[]>([])
const configRunTotal = ref(0)
const configRunLoading = ref(false)

const filters = reactive({
  businessLineCode: '',
})

const configRunFilters = reactive({
  status: '',
  page: 1,
  pageSize: 10,
})

const manualForm = reactive({
  configId: undefined as number | undefined,
  checkDate: '',
})

const expectedSource = ref<ExpectedCountSource>('SQL')

const configForm = reactive({
  businessLineCode: '',
  environmentCode: 'PROD',
  systemName: '',
  displayName: '',
  scenarioType: 'BATCH_WITHHOLD' as AccountingScenarioTypeCode,
  expectedTime: '',
  checkTime: '08:30:00',
  expectedCountSqlCode: '',
  expectedFixedCount: undefined as number | undefined,
  actualCountSqlCode: '',
  successCountSqlCode: '',
  toleranceRate: 0,
  alertEnabled: false,
  enabled: false,
  remark: '',
})

const monitors = computed(() => dashboard.value?.monitors || [])
const configs = computed(() => monitors.value.map((item) => item.config))
const runnableConfigs = computed(() => configs.value.filter((item) => item.enabled))
const businessLineOptions = computed(() => {
  const map = new Map<string, string>()
  configs.value.forEach((item) => map.set(item.businessLineCode, item.businessLineName || item.businessLineCode))
  return Array.from(map.entries()).map(([value, label]) => ({ value, label }))
})
const canRun = computed(() => authStore.hasAnyPermission(['ops:accounting:run', 'ops:accounting:manage']))
const canManage = computed(() => authStore.hasPermission('ops:accounting:manage'))
const canManageSql = computed(() => authStore.hasPermission('ops:function-call:manage'))
const canExecuteSql = computed(() => authStore.hasPermission('ops:function-call:execute'))
const integrityConfig = computed(() => configForm.scenarioType === 'ACCOUNTING_INTEGRITY')
const integrityManual = computed(() => configs.value.find(c => c.id === manualForm.configId)?.scenarioType === 'ACCOUNTING_INTEGRITY')

const selectedScenario = computed(() =>
  scenarioTypes.value.find((item) => item.type === configForm.scenarioType),
)

function scenarioName(type?: string | null) {
  if (!type) return '-'
  return scenarioTypes.value.find((item) => item.type === type)?.name || type
}

function formatTimePart(value?: string | null) {
  if (!value) return '-'
  return value.length > 5 ? value.slice(0, 5) : value
}

function formatCheckDate(value?: string | null) {
  return value ? value.slice(0, 10) : '全量'
}

function expectedSourceText(config: AccountingMonitorConfig) {
  if (config.scenarioType === 'ACCOUNTING_INTEGRITY') return '内置单据及支付核验规则'
  if (config.expectedCountSqlCode) return `SQL ${config.expectedCountSqlCode}`
  return `固定 ${config.expectedFixedCount ?? 0} 笔`
}

function disabledFutureDate(date: Date) {
  const today = new Date()
  today.setHours(23, 59, 59, 999)
  return date.getTime() > today.getTime()
}

async function loadDashboard() {
  dashboard.value = await fetchAccountingDashboard(filters.businessLineCode || undefined)
}

async function loadAll() {
  loading.value = true
  try {
    await loadDashboard()
  } catch (error) {
    ElMessage.error('加载业务监测数据失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

async function loadConfigRuns() {
  if (!configDetail.value) return
  configRunLoading.value = true
  try {
    const page = await fetchAccountingRuns({
      configId: configDetail.value.id,
      status: configRunFilters.status || undefined,
      page: configRunFilters.page,
      pageSize: configRunFilters.pageSize,
    })
    configRuns.value = page.items
    configRunTotal.value = page.total
  } finally {
    configRunLoading.value = false
  }
}

function openConfigDetail(config: AccountingMonitorConfig) {
  configDetail.value = config
  configDetailTab.value = 'info'
  Object.assign(configRunFilters, { status: '', page: 1, pageSize: 10 })
  configRuns.value = []
  configRunTotal.value = 0
  configDetailVisible.value = true
  loadConfigRuns().catch((error) => {
    ElMessage.error('加载核对批次失败')
    console.error(error)
  })
}

async function refreshAfterRunChange(configId?: number) {
  await loadAll()
  if (configDetailVisible.value && configDetail.value?.id === configId) {
    await loadConfigRuns()
  }
}

async function loadScenarios() {
  try {
    scenarioTypes.value = await fetchAccountingScenarios()
  } catch (error) {
    console.error(error)
  }
}

async function search() {
  await loadAll()
}

async function searchConfigRuns() {
  configRunFilters.page = 1
  await loadConfigRuns()
}

async function changeConfigRunPage(page: number) {
  configRunFilters.page = page
  await loadConfigRuns()
}

async function changeConfigRunPageSize(pageSize: number) {
  configRunFilters.pageSize = pageSize
  configRunFilters.page = 1
  await loadConfigRuns()
}

async function openDetail(run: AccountingRun) {
  detailVisible.value = true
  detail.value = null
  selectedScene.value = null
  detailTab.value = 'dimensions'
  detailLoading.value = true
  try {
    detail.value = await fetchAccountingRunDetail(run.id)
  } catch (error) {
    ElMessage.error('加载核对批次详情失败')
    console.error(error)
  } finally {
    detailLoading.value = false
  }
}

/** REQ-372e4ce1：监测维度点击查看 SQL；REQ-7f26a063 v1.1：按大小写切分规则组，不再依赖规则目录。 */
const dimensionSqlVisible = ref(false)
const dimensionSqlRow = ref<AccountingResult | null>(null)
const dimensionSqlItems = ref<AccountingSqlEvidenceRow[]>([])
const dimensionSqlTotal = ref(0)
const dimensionSqlPage = ref(1)
const dimensionSqlLoading = ref(false)
const dimensionSqlError = ref('')

/** 维度 → 关联审计的 rule_family 过滤值：一致性按规则组编码切分，流程场景按执行用途。 */
function familiesFor(row: AccountingResult): string[] {
  if (row.category === '单据支付一致性') {
    const parts = splitRuleCode(row.ruleCode)
    return parts ? [parts.familyCode] : []
  }
  if (row.ruleCode.endsWith('_STARTED_ON_TIME')) return ['实际发起笔数']
  if (row.ruleCode.endsWith('_EXPECTED_VS_ACTUAL')) return ['应发起笔数', '实际发起笔数']
  if (row.ruleCode.endsWith('_SUCCESS_RATE')) return ['成功笔数', '实际发起笔数']
  return []
}

async function openDimensionSql(row: AccountingResult) {
  dimensionSqlRow.value = row
  dimensionSqlVisible.value = true
  dimensionSqlPage.value = 1
  await loadDimensionSql()
}

async function loadDimensionSql() {
  const runId = detail.value?.run.id
  const row = dimensionSqlRow.value
  if (!runId || !row) return
  dimensionSqlLoading.value = true
  dimensionSqlError.value = ''
  try {
    const families = familiesFor(row)
    if (!families.length) {
      // 无法映射到规则组/用途时不放宽过滤，直接给空态，避免误导为全部 SQL
      dimensionSqlItems.value = []
      dimensionSqlTotal.value = 0
      return
    }
    const page = await fetchAccountingSqlEvidence(runId, dimensionSqlPage.value, families.join(','))
    dimensionSqlItems.value = page.items
    dimensionSqlTotal.value = page.total
  } catch (error) {
    dimensionSqlError.value = '维度 SQL 读取失败，请重试'
    console.error(error)
  } finally {
    dimensionSqlLoading.value = false
  }
}

function changeDimensionSqlPage(page: number) {
  dimensionSqlPage.value = page
  loadDimensionSql()
}

/** 弹框头部展示的过滤口径（与 familiesFor 保持一致）。 */
function dimensionFamiliesText(row: AccountingResult): string {
  if (row.category === '单据支付一致性') return '规则组（按编码精确匹配）'
  if (row.ruleCode.endsWith('_STARTED_ON_TIME')) return '实际发起笔数'
  if (row.ruleCode.endsWith('_EXPECTED_VS_ACTUAL')) return '应发起笔数、实际发起笔数'
  if (row.ruleCode.endsWith('_SUCCESS_RATE')) return '成功笔数、实际发起笔数'
  return '-'
}

// ===== REQ-7f26a063 v1.1（T-11）：核对批次详情按监测场景两级展示 =====

const selectedScene = ref<AccountingScene | null>(null)
const scenes = computed<AccountingScene[]>(() => groupScenes(detail.value?.results || []))
const sceneCheckTotal = computed(() => scenes.value.reduce((sum, scene) => sum + scene.checkCount, 0))

/** 第二级“监测维度”列只显示检查项名（表头已写场景名）。 */
function checkNameOf(row: AccountingResult): string {
  return row.category === '单据支付一致性' ? splitRuleName(row.ruleName).checkName : row.ruleName
}

// ===== REQ-7f26a063（T-08）：配置详情「监测场景」tab =====

const families = ref<AccountingRuleFamily[]>([])
const familiesLoading = ref(false)
const familiesError = ref('')
const flowTemplates = ref<AccountingSqlTemplateItem[]>([])

async function loadFamilies() {
  const config = configDetail.value
  if (!config) return
  familiesLoading.value = true
  familiesError.value = ''
  try {
    if (config.scenarioType === 'ACCOUNTING_INTEGRITY') {
      families.value = await fetchAccountingRules(config.id)
      flowTemplates.value = []
    } else {
      families.value = []
      flowTemplates.value = await fetchAccountingSqlTemplates(config.id)
    }
  } catch (error) {
    familiesError.value = '监测场景读取失败，请重试'
    console.error(error)
  } finally {
    familiesLoading.value = false
  }
}

function handleConfigDetailTab(name: string | number) {
  configDetailTab.value = name as 'info' | 'scenes' | 'runs'
  if (configDetailTab.value === 'scenes') loadFamilies()
}

async function toggleFamily(family: AccountingRuleFamily, enabled: boolean) {
  if (!configDetail.value) return
  try {
    await setAccountingFamilyEnabled(configDetail.value.id, family.code, enabled)
    ElMessage.success(`规则组「${family.name}」已${enabled ? '启用' : '停用'}`)
    await loadFamilies()
  } catch (error) {
    family.enabled = !enabled
    ElMessage.error('规则组启停失败')
    console.error(error)
  }
}

// 检查项弹框
const checksVisible = ref(false)
const checksFamily = ref<AccountingRuleFamily | null>(null)
const checksRows = ref<AccountingRuleCheck[]>([])
const checksSaving = ref(false)

function openChecks(family: AccountingRuleFamily) {
  checksFamily.value = family
  checksRows.value = family.checks.map(check => ({ ...check }))
  checksVisible.value = true
}

function addCheckRow() {
  checksRows.value.push({ id: '', name: '', severity: 'WARN', note: '', enabled: true })
}

async function saveChecks() {
  const family = checksFamily.value
  const config = configDetail.value
  if (!family || !config) return
  if (family.sourceType === 'CUSTOM') {
    const invalid = checksRows.value.find(row => !row.id.trim() || !row.name.trim())
    if (invalid) {
      ElMessage.warning('自定义规则组的检查项需要填写 ID 和名称')
      return
    }
  }
  checksSaving.value = true
  try {
    if (family.sourceType === 'CUSTOM') {
      await editAccountingFamily(config.id, family.code, {
        name: family.name,
        description: family.description,
        batchSize: family.batchSize,
        checks: checksRows.value.map(row => ({
          id: row.id.trim(),
          name: row.name.trim(),
          severity: row.severity as 'WARN' | 'ERROR',
          note: row.note || null,
        })),
      })
    } else {
      await saveAccountingFamilyChecks(config.id, family.code,
        checksRows.value.map(row => ({ id: row.id, enabled: row.enabled, severity: row.severity })))
    }
    ElMessage.success('检查项已保存')
    checksVisible.value = false
    await loadFamilies()
  } catch (error) {
    ElMessage.error('检查项保存失败')
    console.error(error)
  } finally {
    checksSaving.value = false
  }
}

// SQL 弹框（一致性三段 / 流程单模板）
const sqlVisible = ref(false)
const sqlFamily = ref<AccountingRuleFamily | null>(null)
const sqlSingleTemplate = ref<AccountingSqlTemplateItem | null>(null)
const sqlBounds = ref('')
const sqlSummary = ref('')
const sqlSample = ref('')
const sqlSingleText = ref('')
const sqlSaving = ref(false)
const trialCode = ref('')
const trialParamsText = ref('{}')
const trialRunning = ref(false)
const trialResult = ref<{ sqlRendered: string; columns: string[]; rows: Record<string, unknown>[] } | null>(null)

function openFamilySql(family: AccountingRuleFamily) {
  const config = configDetail.value
  if (!config) return
  sqlFamily.value = family
  sqlSingleTemplate.value = null
  sqlBounds.value = ''
  sqlSummary.value = ''
  sqlSample.value = ''
  trialResult.value = null
  sqlVisible.value = true
  fetchAccountingSqlTemplates(config.id, family.code).then(items => {
    sqlBounds.value = formatSql(items.find(item => item.suffix === 'BOUNDS')?.sqlTemplate || '')
    sqlSummary.value = formatSql(items.find(item => item.suffix === 'SUMMARY')?.sqlTemplate || '')
    sqlSample.value = formatSql(items.find(item => item.suffix === 'SAMPLE')?.sqlTemplate || '')
    trialCode.value = items.find(item => item.suffix === 'SUMMARY')?.sqlCode || ''
    trialParamsText.value = JSON.stringify({
      startId: '1', endId: '100', startDateTime: 'NULL', endExclusiveDateTime: 'NULL',
      ruleCode: "'TOTAL_DETAILS'", sampleLimit: '5',
    })
  }).catch(error => {
    ElMessage.error('SQL 模板读取失败')
    console.error(error)
  })
}

function openSingleSql(item: AccountingSqlTemplateItem) {
  sqlFamily.value = null
  sqlSingleTemplate.value = item
  sqlSingleText.value = formatSql(item.sqlTemplate || '')
  trialResult.value = null
  trialCode.value = item.sqlCode
  trialParamsText.value = '{}'
  sqlVisible.value = true
}

async function saveSql() {
  const config = configDetail.value
  if (!config) return
  sqlSaving.value = true
  try {
    if (sqlSingleTemplate.value) {
      const item = sqlSingleTemplate.value
      await updateFuncCallSql(item.templateId!, {
        sqlCode: item.sqlCode,
        name: item.name || item.sqlCode,
        sqlTemplate: sqlSingleText.value,
        description: item.description,
        paramDesc: item.paramDesc,
        sourceModule: 'OPS_SCN',
        enabled: item.enabled,
      })
    } else if (sqlFamily.value) {
      await saveAccountingFamilySql(config.id, sqlFamily.value.code, {
        boundsSql: sqlBounds.value,
        summarySql: sqlSummary.value,
        sampleSql: sqlSample.value,
      })
    }
    ElMessage.success('SQL 模板已保存，下次核对生效')
    sqlVisible.value = false
  } catch (error) {
    ElMessage.error('SQL 模板保存失败')
    console.error(error)
  } finally {
    sqlSaving.value = false
  }
}

async function trialRunSql() {
  const config = configDetail.value
  if (!config || !trialCode.value) return
  let params: Record<string, string>
  try {
    params = JSON.parse(trialParamsText.value || '{}')
  } catch {
    ElMessage.warning('参数不是合法 JSON')
    return
  }
  trialRunning.value = true
  trialResult.value = null
  try {
    const response = await executeFuncCall({
      codeOrScenario: trialCode.value,
      params,
      businessLineCode: config.businessLineCode,
      environmentCode: config.environmentCode,
    })
    trialResult.value = { sqlRendered: response.sqlRendered, columns: response.columns, rows: response.rows }
  } catch (error) {
    ElMessage.error('试运行失败')
    console.error(error)
  } finally {
    trialRunning.value = false
  }
}

// 自定义规则组弹框（新增 / 编辑）
const customVisible = ref(false)
const customEditing = ref<AccountingRuleFamily | null>(null)
const customSubmitting = ref(false)
const customForm = reactive({
  code: '',
  name: '',
  description: '',
  batchSize: 10000,
  checks: [] as AccountingFamilyCheckInput[],
  boundsSql: '',
  summarySql: '',
  sampleSql: '',
})

function openCreateFamily() {
  customEditing.value = null
  Object.assign(customForm, {
    code: '', name: '', description: '', batchSize: 10000, checks: [],
    boundsSql: '', summarySql: '', sampleSql: '',
  })
  customVisible.value = true
}

function openEditFamily(family: AccountingRuleFamily) {
  customEditing.value = family
  Object.assign(customForm, {
    code: family.code,
    name: family.name,
    description: family.description || '',
    batchSize: family.batchSize,
    checks: family.checks.map(check => ({ id: check.id, name: check.name, severity: check.severity as 'WARN' | 'ERROR', note: check.note || '' })),
    boundsSql: '', summarySql: '', sampleSql: '',
  })
  customVisible.value = true
}

async function saveCustomFamily() {
  const config = configDetail.value
  if (!config) return
  if (!customForm.code.trim() || !customForm.name.trim()) {
    ElMessage.warning('请填写规则组编码和名称')
    return
  }
  if (!customForm.checks.length || customForm.checks.some(check => !check.id.trim() || !check.name.trim())) {
    ElMessage.warning('至少一个检查项，且检查项需要填写 ID 和名称')
    return
  }
  if (!customEditing.value && (!customForm.boundsSql.trim() || !customForm.summarySql.trim() || !customForm.sampleSql.trim())) {
    ElMessage.warning('新增规则组需要填写边界、汇总、样本三段 SQL')
    return
  }
  customSubmitting.value = true
  try {
    if (customEditing.value) {
      await editAccountingFamily(config.id, customForm.code, {
        name: customForm.name.trim(),
        description: customForm.description.trim() || null,
        batchSize: customForm.batchSize,
        checks: customForm.checks,
      })
    } else {
      await createAccountingFamily(config.id, {
        code: customForm.code.trim(),
        name: customForm.name.trim(),
        description: customForm.description.trim() || null,
        batchSize: customForm.batchSize,
        checks: customForm.checks,
        sql: { bounds: customForm.boundsSql, summary: customForm.summarySql, sample: customForm.sampleSql },
      })
    }
    ElMessage.success('规则组已保存，下次核对生效')
    customVisible.value = false
    await loadFamilies()
  } catch (error) {
    ElMessage.error('规则组保存失败')
    console.error(error)
  } finally {
    customSubmitting.value = false
  }
}

async function removeFamily(family: AccountingRuleFamily) {
  const config = configDetail.value
  if (!config) return
  await ElMessageBox.confirm(`删除自定义规则组「${family.name}」？编码不可复用，三段 SQL 模板随之停用。`, '删除确认', { type: 'warning' })
  try {
    await deleteAccountingFamily(config.id, family.code)
    ElMessage.success('规则组已删除')
    await loadFamilies()
  } catch (error) {
    ElMessage.error('规则组删除失败')
    console.error(error)
  }
}

function openManual(config?: AccountingMonitorConfig) {
  manualForm.configId = config?.id || runnableConfigs.value[0]?.id
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  manualForm.checkDate = integrityManual.value ? '' : formatCheckDate(yesterday.toISOString())
  manualVisible.value = true
}

async function submitManual() {
  if (!manualForm.configId || (!integrityManual.value && !manualForm.checkDate)) {
    ElMessage.warning('请选择场景配置和核对日期')
    return
  }
  submitting.value = true
  try {
    const run = await submitAccountingManualRun({
      configId: manualForm.configId,
      checkDate: manualForm.checkDate || null,
      requestKey: crypto.randomUUID(),
    })
    ElMessage.success(`核对批次 ${run.runNo} 已提交`)
    manualVisible.value = false
    await refreshAfterRunChange(manualForm.configId)
  } catch (error) {
    ElMessage.error('提交手动核对失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

async function retry(run: AccountingRun) {
  try {
    const created = await retryAccountingRun(run.id)
    ElMessage.success(`重试批次 ${created.runNo} 已提交`)
    await refreshAfterRunChange(run.configId)
  } catch (error) {
    ElMessage.error('提交重试失败')
    console.error(error)
  }
}

function resetConfigForm() {
  editingConfigId.value = null
  expectedSource.value = 'SQL'
  Object.assign(configForm, {
    businessLineCode: '',
    environmentCode: 'PROD',
    systemName: '',
    displayName: '',
    scenarioType: 'BATCH_WITHHOLD',
    expectedTime: '',
    checkTime: '08:30:00',
    expectedCountSqlCode: '',
    expectedFixedCount: undefined,
    actualCountSqlCode: '',
    successCountSqlCode: '',
    toleranceRate: 0,
    alertEnabled: false,
    enabled: false,
    remark: '',
  })
}

function openCreateConfig() {
  resetConfigForm()
  configVisible.value = true
}

function openEditConfig(config: AccountingMonitorConfig) {
  editingConfigId.value = config.id
  expectedSource.value = config.expectedCountSqlCode ? 'SQL' : 'FIXED'
  Object.assign(configForm, {
    businessLineCode: config.businessLineCode,
    environmentCode: config.environmentCode,
    systemName: config.systemName,
    displayName: config.displayName,
    scenarioType: config.scenarioType,
    expectedTime: config.expectedTime || '',
    checkTime: config.checkTime,
    expectedCountSqlCode: config.expectedCountSqlCode || '',
    expectedFixedCount: config.expectedFixedCount ?? undefined,
    actualCountSqlCode: config.actualCountSqlCode || '',
    successCountSqlCode: config.successCountSqlCode || '',
    toleranceRate: config.toleranceRate,
    alertEnabled: config.alertEnabled,
    enabled: config.enabled,
    remark: config.remark || '',
  })
  configVisible.value = true
}

async function saveConfig() {
  if (!configForm.businessLineCode.trim() || !configForm.systemName.trim() || !configForm.displayName.trim()) {
    ElMessage.warning('请完整填写业务线、系统和名称')
    return
  }
  if (!integrityConfig.value && expectedSource.value === 'SQL' && !configForm.expectedCountSqlCode.trim()) {
    ElMessage.warning('请填写应发起笔数的 func_call_sql 编码')
    return
  }
  if (!integrityConfig.value && expectedSource.value === 'FIXED' && (configForm.expectedFixedCount ?? -1) < 0) {
    ElMessage.warning('请填写非负的固定应发起笔数')
    return
  }
  if (!integrityConfig.value && !configForm.actualCountSqlCode?.trim()) {
    ElMessage.warning('请填写实际发起笔数的 func_call_sql 编码')
    return
  }
  submitting.value = true
  try {
    const request: AccountingMonitorSaveRequest = {
      businessLineCode: configForm.businessLineCode.trim(),
      environmentCode: configForm.environmentCode.trim().toUpperCase(),
      systemName: configForm.systemName.trim(),
      displayName: configForm.displayName.trim(),
      scenarioType: configForm.scenarioType,
      expectedTime: configForm.expectedTime || null,
      checkTime: configForm.checkTime,
      expectedCountSqlCode: !integrityConfig.value && expectedSource.value === 'SQL' ? configForm.expectedCountSqlCode.trim() : null,
      expectedFixedCount: !integrityConfig.value && expectedSource.value === 'FIXED' ? (configForm.expectedFixedCount ?? 0) : null,
      actualCountSqlCode: integrityConfig.value ? null : configForm.actualCountSqlCode?.trim() || null,
      successCountSqlCode: configForm.successCountSqlCode?.trim() || null,
      toleranceRate: configForm.toleranceRate,
      alertEnabled: integrityConfig.value ? false : configForm.alertEnabled,
      enabled: configForm.enabled,
      remark: configForm.remark?.trim() || undefined,
    }
    if (editingConfigId.value) {
      await updateAccountingConfig(editingConfigId.value, request)
    } else {
      await createAccountingConfig(request)
    }
    ElMessage.success('业务监测配置已保存')
    configVisible.value = false
    await loadAll()
  } catch (error) {
    ElMessage.error('保存业务监测配置失败')
    console.error(error)
  } finally {
    submitting.value = false
  }
}

function runStatusType(status?: string) {
  // 统一色语义：红=异常、绿=正常、黄=警告；执行中/等待为蓝色，未执行为灰色
  if (status === 'SUCCESS') return 'success'
  if (status === 'WARNING' || status === 'PARTIAL') return 'warning'
  if (status === 'FAILED') return 'danger'
  if (status === 'RUNNING' || status === 'PENDING') return 'primary'
  return 'info'
}

function resultStatusType(status: string) {
  // 统一色语义：红=异常、绿=正常、黄=警告；已跳过为灰色中性
  if (status === 'PASS') return 'success'
  if (status === 'WARN') return 'warning'
  if (status === 'SKIPPED') return 'info'
  return 'danger'
}

/** SQL 执行状态（审计行）：SUCCESS 绿、ERROR 红。 */
function sqlAuditStatusType(status: string) {
  return status === 'SUCCESS' ? 'success' : 'danger'
}

function statusName(status?: string) {
  return {
    PENDING: '等待执行',
    RUNNING: '执行中',
    SUCCESS: '正常',
    WARNING: '发现异常',
    PARTIAL: '部分完成',
    FAILED: '执行失败',
  }[status || ''] || '未执行'
}

function triggerName(trigger: string) {
  return { MANUAL: '手动', SCHEDULED: '自动', RETRY: '重试' }[trigger] || trigger
}

function resultStatusName(status: string) {
  return { PASS: '正常', WARN: '警告', ERROR: '异常', FAILED: '执行失败', SKIPPED: '已跳过' }[status] || status
}

function granularityName(granularity: string) {
  return { SCENARIO: '场景核对', HOURLY: '小时级', DAILY: '日级' }[granularity] || granularity
}

function formatMoney(value?: number) {
  return Number(value || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatSamples(value?: string) {
  if (!value || value === '[]') {
    return '无'
  }
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

watch(() => route.query.runId, async value => {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id <= 0) return
  try { await openDetail((await fetchAccountingRunDetail(id)).run) }
  catch { ElMessage.error('无法打开关联核对批次') }
}, { immediate: true })

onMounted(() => {
  loadScenarios()
  loadAll()
})
</script>

<template>
  <div class="accounting-page">
    <section class="page-card">
      <el-form inline class="filter-form" @submit.prevent="search">
        <el-form-item label="业务线">
          <el-select v-model="filters.businessLineCode" clearable placeholder="全部业务线" style="width: 220px">
            <el-option v-for="item in businessLineOptions" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="search">查询</el-button>
          <el-button :loading="loading" @click="loadAll">刷新</el-button>
          <el-button v-if="canManage" @click="openCreateConfig">新增配置</el-button>
          <el-button v-if="canRun" type="primary" @click="openManual()">手动核对</el-button>
        </el-form-item>
      </el-form>

      <el-table v-loading="loading" :data="monitors" row-key="config.id" empty-text="暂无业务监测配置">
        <el-table-column label="业务线" min-width="160">
          <template #default="{ row }">
            <strong>{{ row.config.businessLineName || row.config.businessLineCode }}</strong>
            <div class="subtle">{{ row.config.businessLineCode }}</div>
          </template>
        </el-table-column>
        <el-table-column label="系统 / 场景" min-width="185">
          <template #default="{ row }">
            <div>{{ row.config.systemName }}</div>
            <div class="subtle">{{ scenarioName(row.config.scenarioType) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="预期 / 核对时间" width="135">
          <template #default="{ row }">
            <div v-if="row.config.scenarioType === 'ACCOUNTING_INTEGRITY'">仅手动核验</div>
            <div v-else>预期 {{ formatTimePart(row.config.expectedTime) }}</div>
            <div v-if="row.config.scenarioType !== 'ACCOUNTING_INTEGRITY'" class="subtle">核对 {{ formatTimePart(row.config.checkTime) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="笔数来源" min-width="230">
          <template #default="{ row }">
            <div class="sql-code">{{ expectedSourceText(row.config) }}</div>
            <div v-if="row.config.actualCountSqlCode" class="subtle sql-code">实 {{ row.config.actualCountSqlCode }}</div>
            <div v-if="row.config.successCountSqlCode" class="subtle sql-code">成 {{ row.config.successCountSqlCode }}</div>
          </template>
        </el-table-column>
        <el-table-column label="容差" width="80">
          <template #default="{ row }">{{ (row.config.toleranceRate * 100).toFixed(2).replace(/\.?0+$/, '') }}%</template>
        </el-table-column>
        <el-table-column label="开关" width="130">
          <template #default="{ row }">
            <div><el-tag :type="row.config.enabled ? 'success' : 'info'">{{ row.config.enabled ? '监测启用' : '监测停用' }}</el-tag></div>
            <div class="tag-gap">
              <el-tag :type="row.config.alertEnabled ? 'warning' : 'info'" effect="plain">
                {{ row.config.alertEnabled ? '告警开' : '告警关' }}
              </el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="最近状态" width="120">
          <template #default="{ row }">
            <el-tag :type="runStatusType(row.latestRun?.status)">
              {{ statusName(row.latestRun?.status) }}
            </el-tag>
            <div v-if="row.latestRun" class="subtle">差 {{ row.latestRun.anomalyCount }} 笔</div>
          </template>
        </el-table-column>
        <el-table-column label="最近核对日" width="120">
          <template #default="{ row }">
            <span v-if="row.latestRun">{{ formatCheckDate(row.latestRun.startTime) }}</span>
            <span v-else class="subtle">尚未执行</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="185" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openConfigDetail(row.config)">详情</el-button>
            <el-button v-if="canRun && row.config.enabled" link type="primary" @click="openManual(row.config)">核对</el-button>
            <el-button v-if="canManage" link type="primary" @click="openEditConfig(row.config)">配置</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </div>

  <el-drawer v-model="manualVisible" title="手动核对" size="520px">
    <el-form label-position="top">
      <el-form-item label="场景配置" required>
        <el-select v-model="manualForm.configId" filterable style="width: 100%">
          <el-option
            v-for="item in runnableConfigs"
            :key="item.id"
            :label="`${item.businessLineName || item.businessLineCode} / ${item.systemName} / ${scenarioName(item.scenarioType)}`"
            :value="item.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="integrityManual ? '核对日期（可选，留空核对全量）' : '核对日期（窗口为该日全天）'" :required="!integrityManual">
        <el-date-picker
          v-model="manualForm.checkDate"
          type="date"
          value-format="YYYY-MM-DD"
          format="YYYY-MM-DD"
          :placeholder="integrityManual ? '留空核对全量' : '选择核对日期'"
          :disabled-date="disabledFutureDate"
          style="width: 100%"
        />
      </el-form-item>
      <div class="readonly-note">
        {{ integrityManual ? '核验单据生成、主从明细、结算和支付渠道一致性。日期按来源创建时间筛选，留空全量分批。差额按规则统计，不能相加作为资金损失。仅手动执行。' : '只读核对应发起、实际发起与成功笔数，不修改业务库。' }}
      </div>
    </el-form>
    <template #footer>
      <el-button @click="manualVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submitManual">提交核对</el-button>
    </template>
  </el-drawer>

  <el-drawer v-model="configVisible" :title="editingConfigId ? '编辑场景监测配置' : '新增场景监测配置'" size="600px">
    <el-form label-position="top">
      <div class="two-columns">
        <el-form-item label="业务线编码" required>
          <el-input v-model="configForm.businessLineCode" placeholder="BL000001" />
        </el-form-item>
        <el-form-item label="环境" required>
          <el-input v-model="configForm.environmentCode" placeholder="PROD" />
        </el-form-item>
      </div>
      <div class="two-columns">
        <el-form-item label="系统名称" required>
          <el-input v-model="configForm.systemName" placeholder="lease-saps" />
        </el-form-item>
        <el-form-item label="显示名称" required>
          <el-input v-model="configForm.displayName" />
        </el-form-item>
      </div>
      <el-form-item label="场景类型" required>
        <el-select v-model="configForm.scenarioType" style="width: 100%">
          <el-option
            v-for="item in scenarioTypes"
            :key="item.type"
            :label="`${item.name}（${item.description}）`"
            :value="item.type"
          />
        </el-select>
      </el-form-item>
      <div v-if="!integrityConfig" class="two-columns">
        <el-form-item label="预期发生时间">
          <el-time-picker
            v-model="configForm.expectedTime"
            value-format="HH:mm:ss"
            format="HH:mm"
            placeholder="如代扣 08:00"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="每日核对时间" required>
          <el-time-picker
            v-model="configForm.checkTime"
            value-format="HH:mm:ss"
            format="HH:mm"
            placeholder="核对时间"
            style="width: 100%"
          />
        </el-form-item>
      </div>
      <el-form-item v-if="!integrityConfig" label="应发起笔数来源" required>
        <el-radio-group v-model="expectedSource">
          <el-radio value="SQL">func_call_sql 编码</el-radio>
          <el-radio value="FIXED">固定笔数</el-radio>
        </el-radio-group>
        <el-input
          v-if="expectedSource === 'SQL'"
          v-model="configForm.expectedCountSqlCode"
          placeholder="如 OPS_SCN_WITHHOLD_EXPECTED（须已登记并启用）"
          style="margin-top: 8px"
        />
        <el-input-number
          v-else
          v-model="configForm.expectedFixedCount"
          :min="0"
          :step="1"
          step-strictly
          placeholder="固定应发起笔数"
          style="margin-top: 8px; width: 100%"
        />
      </el-form-item>
      <el-form-item v-if="!integrityConfig" label="实际发起笔数 SQL 编码" required>
        <el-input v-model="configForm.actualCountSqlCode" placeholder="如 OPS_SCN_WITHHOLD_ACTUAL" />
      </el-form-item>
      <el-form-item v-if="!integrityConfig" label="成功笔数 SQL 编码（留空则跳过成功率维度）">
        <el-input v-model="configForm.successCountSqlCode" placeholder="如 OPS_SCN_WITHHOLD_SUCCESS" />
      </el-form-item>
      <div class="two-columns">
        <el-form-item v-if="!integrityConfig" label="容差比例（0-1）">
          <el-input-number
            v-model="configForm.toleranceRate"
            :min="0"
            :max="1"
            :step="0.005"
            :precision="4"
            style="width: 100%"
          />
        </el-form-item>
        <div class="switch-row switches-inline">
          <el-form-item v-if="!integrityConfig" label="差异告警">
            <el-switch v-model="configForm.alertEnabled" />
          </el-form-item>
          <el-form-item label="启用监测">
            <el-switch v-model="configForm.enabled" />
          </el-form-item>
        </div>
      </div>
      <el-alert
        v-if="selectedScenario"
        :title="`${selectedScenario.name}：${selectedScenario.description}`"
        type="info"
        :closable="false"
        class="manual-alert"
      />
      <el-form-item label="备注">
        <el-input v-model="configForm.remark" type="textarea" :rows="3" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="configVisible = false">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="saveConfig">保存</el-button>
    </template>
  </el-drawer>

    <el-dialog v-model="configDetailVisible" :title="`场景监测配置详情：${configDetail?.displayName || ''}`" width="1080px">
      <el-tabs :model-value="configDetailTab" @tab-change="handleConfigDetailTab">
        <el-tab-pane label="配置信息" name="info">
        <el-descriptions v-if="configDetail" :column="2" border class="config-descriptions">
          <el-descriptions-item label="业务线">
            {{ configDetail.businessLineName || configDetail.businessLineCode }}（{{ configDetail.businessLineCode }}）
          </el-descriptions-item>
          <el-descriptions-item label="环境">{{ configDetail.environmentCode }}</el-descriptions-item>
          <el-descriptions-item label="系统">{{ configDetail.systemName }}</el-descriptions-item>
          <el-descriptions-item label="显示名称">{{ configDetail.displayName }}</el-descriptions-item>
          <el-descriptions-item label="场景类型">{{ scenarioName(configDetail.scenarioType) }}</el-descriptions-item>
          <el-descriptions-item label="预期 / 核对时间">
            <span v-if="configDetail.scenarioType === 'ACCOUNTING_INTEGRITY'">仅手动核验</span>
            <span v-else>预期 {{ formatTimePart(configDetail.expectedTime) }} / 核对 {{ formatTimePart(configDetail.checkTime) }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="笔数来源" :span="2">
            <div class="sql-code">{{ expectedSourceText(configDetail) }}</div>
            <div v-if="configDetail.actualCountSqlCode" class="subtle sql-code">实 {{ configDetail.actualCountSqlCode }}</div>
            <div v-if="configDetail.successCountSqlCode" class="subtle sql-code">成 {{ configDetail.successCountSqlCode }}</div>
          </el-descriptions-item>
          <el-descriptions-item label="容差比例">
            {{ (configDetail.toleranceRate * 100).toFixed(2).replace(/\.?0+$/, '') }}%
          </el-descriptions-item>
          <el-descriptions-item label="开关">
            <span class="switch-tags">
              <el-tag :type="configDetail.enabled ? 'success' : 'info'">{{ configDetail.enabled ? '监测启用' : '监测停用' }}</el-tag>
              <el-tag :type="configDetail.alertEnabled ? 'warning' : 'info'" effect="plain">
                {{ configDetail.alertEnabled ? '告警开' : '告警关' }}
              </el-tag>
            </span>
          </el-descriptions-item>
          <el-descriptions-item label="备注" :span="2">{{ configDetail.remark || '-' }}</el-descriptions-item>
          <el-descriptions-item label="创建 / 更新时间" :span="2">{{ configDetail.createdAt }} / {{ configDetail.updatedAt }}</el-descriptions-item>
        </el-descriptions>
          <el-button
            v-if="configDetail?.scenarioType === 'ACCOUNTING_INTEGRITY'"
            link
            type="primary"
            @click="handleConfigDetailTab('scenes')"
          >
            查看监测场景（规则组与 SQL）
          </el-button>
        </el-tab-pane>
        <el-tab-pane label="监测场景" name="scenes">
          <div class="scenes-toolbar">
            <span class="subtle">修改后下次核对生效；停用的规则组不执行、不产出结果行。</span>
            <el-button v-if="canManage && canManageSql && configDetail?.scenarioType === 'ACCOUNTING_INTEGRITY'" type="primary" @click="openCreateFamily">
              新增规则组
            </el-button>
          </div>
          <el-alert v-if="familiesError" :title="familiesError" type="error" :closable="false" />

          <!-- 一致性配置：规则组列表 -->
          <el-table
            v-if="configDetail?.scenarioType === 'ACCOUNTING_INTEGRITY'"
            v-loading="familiesLoading"
            :data="families.filter(family => !family.deleted)"
            row-key="code"
            empty-text="暂无规则组；内置规则组将在首次访问时自动登记"
          >
            <el-table-column label="启用" width="80">
              <template #default="{ row }">
                <el-switch v-if="canManage" :model-value="row.enabled" @change="(value: boolean) => toggleFamily(row, value)" />
                <el-tag v-else :type="row.enabled ? 'success' : 'info'" size="small">{{ row.enabled ? '启用' : '停用' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="名称 / 编码" min-width="200">
              <template #default="{ row }">
                <div>{{ row.name }}</div>
                <div class="subtle sql-code">{{ row.code }}</div>
              </template>
            </el-table-column>
            <el-table-column label="来源" width="80">
              <template #default="{ row }">
                <el-tag :type="row.sourceType === 'CUSTOM' ? 'primary' : 'info'" size="small" effect="plain">
                  {{ row.sourceType === 'CUSTOM' ? '自定义' : '内置' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="检查项" width="90">
              <template #default="{ row }">{{ row.checks.filter((check: AccountingRuleCheck) => check.enabled).length }} / {{ row.checks.length }}</template>
            </el-table-column>
            <el-table-column label="SQL（边界 / 汇总 / 样本）" min-width="280">
              <template #default="{ row }">
                <div v-for="(code, index) in row.sqlCodes" :key="code" class="sql-code">
                  <el-tag size="small" effect="plain">{{ ['边界', '汇总', '样本'][index] }}</el-tag>
                  <span class="sql-code">{{ code }}</span>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="215" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" @click="openChecks(row)">检查项</el-button>
                <el-button link type="primary" @click="openFamilySql(row)">SQL</el-button>
                <template v-if="row.sourceType === 'CUSTOM'">
                  <el-button link type="primary" @click="openEditFamily(row)">编辑</el-button>
                  <el-button link type="danger" @click="removeFamily(row)">删除</el-button>
                </template>
              </template>
            </el-table-column>
          </el-table>

          <!-- 流程配置：三个固定维度及 SQL 编码 -->
          <el-table
            v-else
            v-loading="familiesLoading"
            :data="flowTemplates"
            row-key="sqlCode"
            empty-text="该配置使用固定应发起笔数，无 SQL 模板"
          >
            <el-table-column prop="purpose" label="维度" min-width="120" />
            <el-table-column label="SQL 编码" min-width="240">
              <template #default="{ row }">
                <span class="sql-code">{{ row.sqlCode }}</span>
                <el-tag v-if="!row.enabled" size="small" type="info" effect="plain" class="tag-gap">模板停用</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="120" fixed="right">
              <template #default="{ row }">
                <el-button v-if="row.templateId && canManageSql" link type="primary" @click="openSingleSql(row)">编辑 SQL</el-button>
                <span v-else class="subtle">-</span>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>
      <el-tab-pane label="核对批次" name="runs">
        <el-form inline class="filter-form" @submit.prevent="searchConfigRuns">
          <el-form-item label="批次状态">
            <el-select v-model="configRunFilters.status" clearable placeholder="全部状态" style="width: 150px">
              <el-option label="等待执行" value="PENDING" />
              <el-option label="执行中" value="RUNNING" />
              <el-option label="正常" value="SUCCESS" />
              <el-option label="发现异常" value="WARNING" />
              <el-option label="部分完成" value="PARTIAL" />
              <el-option label="执行失败" value="FAILED" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="searchConfigRuns">查询</el-button>
          </el-form-item>
        </el-form>
        <el-table v-loading="configRunLoading" :data="configRuns" row-key="id" empty-text="暂无核对批次">
          <el-table-column prop="runNo" label="批次号" min-width="190" show-overflow-tooltip />
          <el-table-column label="来源" width="85">
            <template #default="{ row }">{{ triggerName(row.triggerType) }}</template>
          </el-table-column>
          <el-table-column label="核对日" width="115">
            <template #default="{ row }">{{ formatCheckDate(row.startTime) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="110">
            <template #default="{ row }">
              <el-tag :type="runStatusType(row.status)">{{ statusName(row.status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="anomalyCount" label="差异数" width="90" />
          <el-table-column prop="requestedBy" label="发起人" width="110" />
          <el-table-column prop="createdAt" label="创建时间" width="175" />
          <el-table-column label="操作" width="135" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openDetail(row)">详情</el-button>
              <el-button
                v-if="canRun && ['FAILED', 'PARTIAL', 'WARNING'].includes(row.status)"
                link
                type="primary"
                @click="retry(row)"
              >
                重试
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="pagination">
          <el-pagination
            background
            layout="total, sizes, prev, pager, next"
            :total="configRunTotal"
            :current-page="configRunFilters.page"
            :page-size="configRunFilters.pageSize"
            :page-sizes="[10, 20, 50, 100]"
            @current-change="changeConfigRunPage"
            @size-change="changeConfigRunPageSize"
          />
        </div>
      </el-tab-pane>
    </el-tabs>
  </el-dialog>

  <el-dialog v-model="detailVisible" title="核对批次详情" width="1180px">
    <div v-if="detail?.run" class="detail-head">
      <div><span>批次号</span><strong>{{ detail.run.runNo }}</strong></div>
      <div><span>状态</span><el-tag :type="runStatusType(detail.run.status)">{{ statusName(detail.run.status) }}</el-tag></div>
      <div><span>系统</span><strong>{{ detail.run.displayName }}</strong></div>
      <div><span>核对日</span><strong>{{ formatCheckDate(detail.run.startTime) }}</strong></div>
    </div>
    <el-alert
      v-if="detail?.run.errorMessage"
      :title="detail.run.errorMessage"
      type="error"
      :closable="false"
      show-icon
      class="detail-alert"
    />
    <el-tabs v-model="detailTab" class="detail-tabs">
      <el-tab-pane label="监测维度" name="dimensions">
        <!-- REQ-7f26a063 v1.1：第一级监测场景，点击进入该场景的检查项 -->
        <el-table
      v-if="!selectedScene"
      v-loading="detailLoading"
      :data="scenes"
      row-key="key"
      max-height="560"
      class="scene-table"
      @row-click="selectedScene = $event"
    >
      <el-table-column label="监测场景" min-width="260">
        <template #default="{ row }">
          <el-button link type="primary" class="dimension-link">{{ row.name }}</el-button>
          <div class="subtle sql-code">{{ row.key }}</div>
        </template>
      </el-table-column>
      <el-table-column label="检查项数" width="95">
        <template #default="{ row }">{{ row.checkCount }}</template>
      </el-table-column>
      <el-table-column label="结果" width="100">
        <template #default="{ row }">
          <el-tag :type="resultStatusType(row.status)">{{ resultStatusName(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="差异数" width="90">
        <template #default="{ row }">{{ row.anomalyCount }}</template>
      </el-table-column>
      <el-table-column label="异常 / 警告的检查项" min-width="300">
        <template #default="{ row }">
          <div v-if="row.abnormal.length" class="abnormal-list">
            <span v-for="item in row.abnormal.slice(0, 4)" :key="item.ruleCode" class="abnormal-item">
              <el-tag size="small" :type="resultStatusType(item.status)" effect="plain">{{ resultStatusName(item.status) }}</el-tag>
              <span>{{ checkNameOf(item) }}<template v-if="item.anomalyCount"> ×{{ item.anomalyCount }}</template></span>
            </span>
            <span v-if="row.abnormal.length > 4" class="subtle">等 {{ row.abnormal.length }} 项</span>
          </div>
          <span v-else-if="row.status === 'SKIPPED'" class="subtle">无适用样本，未验证</span>
          <span v-else class="subtle">-</span>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="110" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="selectedScene = row">查看检查项</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!selectedScene && !detailLoading" class="subtle scene-summary">
      共 {{ scenes.length }} 个监测场景、{{ sceneCheckTotal }} 个检查项。差异数为各检查项累计命中，不是去重笔数。
    </div>

    <!-- 第二级：该场景的检查项（列沿用平铺表，去掉每行相同的场景/粒度） -->
    <template v-if="selectedScene">
      <div class="scene-head">
        <div class="scene-head-left">
          <el-button link type="primary" @click="selectedScene = null">← 返回监测场景</el-button>
          <strong>监测场景：{{ selectedScene.name }}</strong>
          <el-tag :type="resultStatusType(selectedScene.status)">{{ resultStatusName(selectedScene.status) }}</el-tag>
        </div>
        <span class="subtle">{{ selectedScene.checkCount }} 个检查项 · 差异数 {{ selectedScene.anomalyCount }}</span>
      </div>
      <el-table v-loading="detailLoading" :data="selectedScene.results" row-key="id" max-height="560">
        <el-table-column label="监测维度" min-width="200">
          <template #default="{ row }">
            <el-button link type="primary" class="dimension-link" @click="openDimensionSql(row)">
              {{ checkNameOf(row) }}
            </el-button>
            <div class="subtle">{{ row.ruleCode }}</div>
          </template>
        </el-table-column>
        <el-table-column label="结果" width="105">
          <template #default="{ row }">
            <el-tag :type="resultStatusType(row.status)">{{ resultStatusName(row.status) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="anomalyCount" label="差异数" width="90" />
        <el-table-column label="差异金额" width="130">
          <template #default="{ row }">{{ formatMoney(row.differenceAmount) }}</template>
        </el-table-column>
        <el-table-column prop="durationMs" label="耗时(ms)" width="100" />
        <el-table-column prop="message" label="说明" min-width="280" show-overflow-tooltip />
        <el-table-column label="实际 SQL" width="95">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDimensionSql(row)">查看</el-button>
          </template>
        </el-table-column>
        <el-table-column label="样例" width="90">
          <template #default="{ row }">
            <el-popover v-if="row.sampleJson && row.sampleJson !== '[]'" placement="left" :width="520" trigger="click">
              <template #reference><el-button link type="primary">查看</el-button></template>
              <pre class="sample-json">{{ formatSamples(row.sampleJson) }}</pre>
            </el-popover>
            <span v-else class="subtle">-</span>
          </template>
        </el-table-column>
      </el-table>
    </template>
      </el-tab-pane>
      <el-tab-pane label="实际 SQL 执行记录" name="sql" lazy>
        <AccountingSqlEvidence v-if="detailVisible && detail?.run" :run-id="detail.run.id" />
      </el-tab-pane>
    </el-tabs>
  </el-dialog>

  <el-dialog
    v-model="dimensionSqlVisible"
    :title="`监测维度 SQL · ${dimensionSqlRow?.ruleName || ''}`"
    width="980px"
    append-to-body
  >
    <div v-if="dimensionSqlRow" class="detail-head">
      <div><span>规则编码</span><strong class="sql-code">{{ dimensionSqlRow.ruleCode }}</strong></div>
      <div><span>规则组过滤</span><strong>{{ dimensionFamiliesText(dimensionSqlRow) }}</strong></div>
    </div>
    <el-alert v-if="dimensionSqlError" :title="dimensionSqlError" type="error" :closable="false" />
    <el-table
      v-else
      v-loading="dimensionSqlLoading"
      :data="dimensionSqlItems"
      row-key="id"
      max-height="480"
      empty-text="该维度没有关联的 SQL 审计；旧批次不按时间推测关联，不能据此判定核验通过。"
    >
      <el-table-column type="expand">
        <template #default="{ row }">
          <div class="snapshot">
            <p>证据 #{{ row.id }} · 规则组 {{ row.ruleFamily }}</p>
            <p>模板 SHA-256：{{ row.templateHash }}</p>
            <p>参数：{{ row.parametersJson }}</p>
            <p>{{ row.startedAt }} — {{ row.finishedAt }}</p>
                <el-alert v-if="row.errorMessage" :title="row.errorMessage" type="error" :closable="false" />
                <pre>{{ formatSql(row.renderedSql) }}</pre>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="sqlCode" label="SQL 编码" min-width="260" />
      <el-table-column label="用途" width="90">
        <template #default="{ row }">
          <el-tooltip :content="sqlKindDesc(row.sqlCode)" placement="top" :disabled="!sqlKindDesc(row.sqlCode)">
            <el-tag v-if="sqlKindName(row.sqlCode)" size="small" effect="plain">{{ sqlKindName(row.sqlCode) }}</el-tag>
            <span v-else class="subtle">-</span>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column prop="ruleFamily" label="规则组" min-width="120" show-overflow-tooltip />
      <el-table-column label="执行状态" width="100">
        <template #default="{ row }">
          <el-tag :type="sqlAuditStatusType(row.status)" size="small">{{ row.status === 'SUCCESS' ? '正常' : '异常' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="startedAt" label="执行时间" width="180" />
      <el-table-column prop="rowCount" label="返回行数" width="95" />
      <el-table-column prop="durationMs" label="耗时(ms)" width="95" />
    </el-table>
    <div class="pagination">
      <el-pagination
        background
        layout="total, prev, pager, next"
        :total="dimensionSqlTotal"
        :current-page="dimensionSqlPage"
        :page-size="20"
        @current-change="changeDimensionSqlPage"
      />
    </div>
  </el-dialog>

  <!-- 检查项弹框：内置只改启停与级别；自定义可增删检查项（全量替换） -->
  <el-dialog v-model="checksVisible" :title="`检查项：${checksFamily?.name || ''}`" width="760px" append-to-body>
    <div class="readonly-note">
      {{ checksFamily?.sourceType === 'CUSTOM'
        ? '自定义规则组可增删检查项（保存后按本次提交全量替换）；ID 为大写字母开头的大写/数字/下划线。'
        : '内置规则组的检查项只能启停和调整级别，不能增删。' }}
    </div>
    <el-table :data="checksRows" row-key="id" max-height="420">
      <el-table-column label="启用" width="80">
        <template #default="{ row }">
          <el-switch v-model="row.enabled" />
        </template>
      </el-table-column>
      <el-table-column label="ID" width="180">
        <template #default="{ row }">
          <span v-if="checksFamily?.sourceType !== 'CUSTOM'" class="sql-code">{{ row.id }}</span>
          <el-input v-else v-model="row.id" placeholder="TOTAL_DETAILS" />
        </template>
      </el-table-column>
      <el-table-column label="名称" min-width="160">
        <template #default="{ row }">
          <span v-if="checksFamily?.sourceType !== 'CUSTOM'">{{ row.name }}</span>
          <el-input v-else v-model="row.name" placeholder="总额与明细" />
        </template>
      </el-table-column>
      <el-table-column label="级别" width="120">
        <template #default="{ row }">
          <el-select v-model="row.severity">
            <el-option label="警告" value="WARN" />
            <el-option label="异常" value="ERROR" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column prop="note" label="说明" min-width="180" show-overflow-tooltip />
      <el-table-column v-if="checksFamily?.sourceType === 'CUSTOM'" label="操作" width="80">
        <template #default="{ $index }">
          <el-button link type="danger" @click="checksRows.splice($index, 1)">移除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-button v-if="checksFamily?.sourceType === 'CUSTOM'" class="tag-gap" @click="addCheckRow">新增检查项</el-button>
    <template #footer>
      <el-button @click="checksVisible = false">取消</el-button>
      <el-button type="primary" :loading="checksSaving" @click="saveChecks">保存</el-button>
    </template>
  </el-dialog>

  <!-- SQL 弹框：一致性三段原子保存 + 试运行；流程配置为单模板形态 -->
  <el-dialog
    v-model="sqlVisible"
    :title="sqlSingleTemplate ? `SQL 模板：${sqlSingleTemplate.purpose}` : `规则组 SQL：${sqlFamily?.name || ''}`"
    width="860px"
    append-to-body
  >
    <div class="readonly-note">
      保存只更新模板文本（编码、名称、启停不变），下次核对生效；历史批次的审计与详情保持当次快照。打开时已按关键字换行便于阅读，保存将保留该格式（多行模板合法）。
    </div>
    <el-form v-if="sqlFamily" label-position="top">
      <el-form-item label="边界（取驱动表主键范围，不允许参数）">
        <el-input v-model="sqlBounds" type="textarea" :rows="3" class="sql-code" />
      </el-form-item>
      <el-form-item label="汇总（必须含 :startId/:endId 与 checked_count）">
        <el-input v-model="sqlSummary" type="textarea" :rows="7" class="sql-code" />
      </el-form-item>
      <el-form-item label="样本（必须含 :startId/:endId/:ruleCode/:sampleLimit）">
        <el-input v-model="sqlSample" type="textarea" :rows="5" class="sql-code" />
      </el-form-item>
    </el-form>
    <el-form v-else label-position="top">
      <el-form-item label="SQL 模板">
        <el-input v-model="sqlSingleText" type="textarea" :rows="10" class="sql-code" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="sqlVisible = false">取消</el-button>
      <el-button v-if="canManageSql" type="primary" :loading="sqlSaving" @click="saveSql">保存</el-button>
    </template>

    <el-divider v-if="canExecuteSql" content-position="left">试运行（只读，参数为 JSON）</el-divider>
    <div v-if="canExecuteSql" class="trial-row">
      <el-select v-model="trialCode" filterable style="width: 320px">
        <el-option
          v-for="code in (sqlFamily ? sqlFamily.sqlCodes : [sqlSingleTemplate?.sqlCode].filter(Boolean))"
          :key="code"
          :label="code"
          :value="code"
        />
      </el-select>
      <el-input v-model="trialParamsText" type="textarea" :rows="3" class="trial-params" />
      <el-button :loading="trialRunning" @click="trialRunSql">试运行</el-button>
    </div>
    <div v-if="trialResult" class="snapshot">
      <p>渲染后 SQL：</p>
      <pre>{{ formatSql(trialResult.sqlRendered) }}</pre>
      <p v-if="trialResult.rows.length">返回 {{ trialResult.rows.length }} 行（页面展示前 5 行）：</p>
      <pre v-if="trialResult.rows.length">{{ trialResult.rows.slice(0, 5) }}</pre>
    </div>
  </el-dialog>

  <!-- 自定义规则组弹框：新增含三段 SQL；编辑只改名称/说明/批大小/检查项 -->
  <el-dialog
    v-model="customVisible"
    :title="customEditing ? `编辑规则组：${customEditing.name}` : '新增自定义规则组'"
    width="860px"
    append-to-body
  >
    <el-form label-position="top">
      <div class="two-columns">
        <el-form-item label="编码（小写字母/数字/下划线，创建后不可改）" required>
          <el-input v-model="customForm.code" :disabled="!!customEditing" placeholder="demo_bill_check" />
        </el-form-item>
        <el-form-item label="名称（不能包含「·」）" required>
          <el-input v-model="customForm.name" placeholder="自定义账单核对" />
        </el-form-item>
      </div>
      <div class="two-columns">
        <el-form-item label="说明">
          <el-input v-model="customForm.description" />
        </el-form-item>
        <el-form-item label="批大小（1-20000）" required>
          <el-input-number v-model="customForm.batchSize" :min="1" :max="20000" :step="1000" step-strict style="width: 100%" />
        </el-form-item>
      </div>
      <el-form-item label="检查项（ID 大写开头；名称不能包含「·」）" required>
        <el-table :data="customForm.checks" row-key="id" size="small">
          <el-table-column label="ID" width="180">
            <template #default="{ row }"><el-input v-model="row.id" placeholder="TOTAL_DETAILS" /></template>
          </el-table-column>
          <el-table-column label="名称" width="160">
            <template #default="{ row }"><el-input v-model="row.name" placeholder="总额与明细" /></template>
          </el-table-column>
          <el-table-column label="级别" width="110">
            <template #default="{ row }">
              <el-select v-model="row.severity">
                <el-option label="警告" value="WARN" />
                <el-option label="异常" value="ERROR" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="说明" min-width="160">
            <template #default="{ row }"><el-input v-model="row.note" /></template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="customForm.checks.splice($index, 1)">移除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-button class="tag-gap" @click="customForm.checks.push({ id: '', name: '', severity: 'WARN', note: '' })">新增检查项</el-button>
      </el-form-item>
      <template v-if="!customEditing">
        <el-form-item label="边界 SQL（取驱动表主键范围，不允许参数）" required>
          <el-input v-model="customForm.boundsSql" type="textarea" :rows="3" class="sql-code" />
        </el-form-item>
        <el-form-item label="汇总 SQL（必须含 :startId/:endId 与 checked_count；每个检查项对应 <ID>_n / <ID>_diff 结果列）" required>
          <el-input v-model="customForm.summarySql" type="textarea" :rows="6" class="sql-code" />
        </el-form-item>
        <el-form-item label="样本 SQL（必须含 :startId/:endId/:ruleCode/:sampleLimit）" required>
          <el-input v-model="customForm.sampleSql" type="textarea" :rows="4" class="sql-code" />
        </el-form-item>
      </template>
    </el-form>
    <template #footer>
      <el-button @click="customVisible = false">取消</el-button>
      <el-button type="primary" :loading="customSubmitting" @click="saveCustomFamily">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.accounting-page {
  display: grid;
  gap: 16px;
}

.page-card {
  padding: 22px 24px;
}

.filter-form {
  margin-top: 18px;
}

.page-card > .filter-form {
  margin-top: 0;
}

.subtle {
  margin-top: 3px;
  color: #94a3b8;
  font-size: 12px;
}

.sql-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
}

.tag-gap {
  margin-top: 5px;
}

.pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 18px;
}

.manual-alert,
.detail-alert {
  margin-bottom: 18px;
}

.readonly-note {
  padding: 12px 14px;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  line-height: 1.6;
}

.two-columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.switch-row {
  display: grid;
  gap: 16px;
}

.switches-inline {
  grid-template-columns: 1fr 1fr;
  align-items: end;
}

.detail-head {
  display: grid;
  grid-template-columns: 1.3fr 0.7fr 1fr 0.8fr;
  gap: 12px;
  margin-bottom: 18px;
  padding: 14px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  align-items: start;
}

/* 每格标签与内容纵向对齐，状态标签色块不偏移 */
.detail-head > div {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.detail-head span {
  display: block;
  margin-bottom: 0;
  color: #64748b;
  font-size: 12px;
}

.config-descriptions {
  margin-bottom: 16px;
}

.switch-tags .el-tag + .el-tag {
  margin-left: 8px;
}

.sample-json {
  max-height: 380px;
  margin: 0;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}

.dimension-link {
  height: auto;
  padding: 0;
  white-space: normal;
  text-align: left;
}

.snapshot {
  padding: 12px 24px;
  overflow-wrap: anywhere;
}

.snapshot pre {
  max-height: 360px;
  padding: 16px;
  margin: 0;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #f5f7fa;
}

/* REQ-7f26a063：监测场景两级展示与监测场景 tab */
.scene-table .el-table__row { cursor: pointer; }
.scene-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
  padding: 12px 14px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.scene-head-left { display: flex; align-items: center; gap: 12px; }
.scene-summary { margin-top: 10px; }
.abnormal-list { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.abnormal-item { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; }
.scenes-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.trial-row { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 12px; }
.trial-params { flex: 1; min-width: 320px; }
</style>
