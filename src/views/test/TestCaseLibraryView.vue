<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { ElTree } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { TestCaseHistoryResponse, TestCaseResponse, TestModuleResponse, TestOptionsResponse } from '@/types/test'
import {
  changeTestCaseStatus,
  createTestModule,
  downloadTestCaseTemplate,
  exportTestCases,
  fetchTestCase,
  fetchTestCaseHistory,
  fetchTestCaseLeafCounts,
  fetchTestCases,
  fetchTestModules,
  fetchTestOptions,
  fetchTestSystemNames,
  importTestCases,
  importTestModulesFromIntake,
  linkTestCase,
  renameTestModule,
  setTestModuleStatus,
  unlinkTestCase,
} from '@/api/test'
import TestReviewPanel from './TestReviewPanel.vue'
import TestCaseEditDialog from './TestCaseEditDialog.vue'
import {
  CASE_SOURCE_LABELS,
  CASE_STATUS_LABELS,
  CASE_TYPE_OPTIONS,
  PRIORITY_OPTIONS,
  buildLibraryTree,
  filterForNode,
  ownershipLabel,
  saveBlob,
  targetOfNode,
  testErrorText,
  type LibraryNode,
} from './caseLibrary'

/**
 * 用例库（REQ-e28a2785）：左边「业务线 → 系统 → 模块树」，右边用例列表。
 * 点某个节点，默认只显示直接挂在它下面的用例，可以切成「含下级」。
 */
const authStore = useAuthStore()
const canEdit = computed(() => authStore.hasPermission('test:case:edit'))
const canManageModules = computed(() => authStore.hasPermission('test:module:manage'))

const options = ref<TestOptionsResponse>({ businessLines: [], users: [] })
const systemsByLine = ref<Record<string, string[]>>({})
const modulesByLine = ref<Record<string, TestModuleResponse[]>>({})
const leafCounts = ref<Record<string, number>>({})

const treeRef = ref<InstanceType<typeof ElTree>>()
const treeKeyword = ref('')
const selected = ref<LibraryNode | null>(null)
const includeChildren = ref(false)
const activeTab = ref('cases')

const loading = ref(false)
const rows = ref<TestCaseResponse[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const filters = ref<{ keyword: string; status: string; priority: string; caseType: string }>({ keyword: '', status: '', priority: '', caseType: '' })

const editRef = ref<InstanceType<typeof TestCaseEditDialog>>()
const fileInputRef = ref<HTMLInputElement | null>(null)

const tree = computed(() =>
  buildLibraryTree({ businessLines: options.value.businessLines, systems: systemsByLine.value, modules: modulesByLine.value }, leafCounts.value),
)
const currentNode = computed(() => selected.value ?? tree.value[0] ?? null)
const nodeLabel = computed(() => (currentNode.value ? `${currentNode.value.label}${includeChildren.value ? '（含下级）' : ''}` : '未选择'))
const currentTarget = computed(() => targetOfNode(currentNode.value))

const nodeFilter = (value: string, data: LibraryNode) => !value || data.label.includes(value)

watch(treeKeyword, (value) => treeRef.value?.filter(value))

onMounted(async () => {
  try {
    options.value = await fetchTestOptions()
    await loadTree()
    await loadCases()
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载用例库失败'))
  }
})

/** 每个业务线各取一次系统、模块树和各级的用例数。 */
async function loadTree() {
  const systems: Record<string, string[]> = {}
  const modules: Record<string, TestModuleResponse[]> = {}
  const counts: Record<string, number> = {}
  await Promise.all(
    options.value.businessLines.map(async (line) => {
      const [names, treeData, lineCounts] = await Promise.all([
        fetchTestSystemNames(line.code),
        fetchTestModules(line.code),
        fetchTestCaseLeafCounts(line.code),
      ])
      systems[line.code] = names
      modules[line.code] = treeData
      Object.assign(counts, lineCounts)
    }),
  )
  systemsByLine.value = systems
  modulesByLine.value = modules
  leafCounts.value = counts
}

function onTreeSelect(data: LibraryNode) {
  selected.value = data
  page.value = 1
  void loadCases()
}

async function loadCases() {
  if (!currentNode.value) return
  loading.value = true
  try {
    const response = await fetchTestCases({
      ...filterForNode(currentNode.value, includeChildren.value),
      keyword: filters.value.keyword || undefined,
      status: filters.value.status || undefined,
      priority: filters.value.priority || undefined,
      caseType: filters.value.caseType || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = response.items
    total.value = response.total
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载用例失败'))
  } finally {
    loading.value = false
  }
}

function reload() {
  page.value = 1
  void loadCases()
}

function search() {
  reload()
}

/** 改了用例或模块后，树上的数字要跟着变。 */
async function refreshAll() {
  await loadTree()
  await loadCases()
}

// ---- 用例操作 ----

function openCreate() {
  editRef.value?.openForCreate()
}

function openEdit(row: TestCaseResponse) {
  editRef.value?.openForEdit(row)
}

const detailVisible = ref(false)
const detail = ref<TestCaseResponse | null>(null)
const detailHistory = ref<TestCaseHistoryResponse[]>([])
const detailLoading = ref(false)
const linkIntakeId = ref('')
const linkType = ref<'NEW' | 'REUSE'>('NEW')

async function openDetail(row: { id: number }) {
  detailVisible.value = true
  detailLoading.value = true
  detail.value = null
  detailHistory.value = []
  linkIntakeId.value = ''
  try {
    const [item, history] = await Promise.all([fetchTestCase(row.id), fetchTestCaseHistory(row.id)])
    detail.value = item
    detailHistory.value = history
  } catch (error) {
    ElMessage.error(testErrorText(error, '读用例失败'))
  } finally {
    detailLoading.value = false
  }
}

async function linkToIntake() {
  if (!/^\d+$/.test(linkIntakeId.value.trim())) {
    ElMessage.warning('需求编号是数字')
    return
  }
  if (!detail.value) return
  try {
    detail.value = await linkTestCase(detail.value.id, Number(linkIntakeId.value), linkType.value)
    detailHistory.value = await fetchTestCaseHistory(detail.value.id)
    linkIntakeId.value = ''
    ElMessage.success('已挂到需求')
  } catch (error) {
    ElMessage.error(testErrorText(error, '挂需求失败'))
  }
}

async function unlinkFromIntake(intakeId: number) {
  if (!detail.value) return
  try {
    detail.value = await unlinkTestCase(detail.value.id, intakeId)
    detailHistory.value = await fetchTestCaseHistory(detail.value.id)
  } catch (error) {
    ElMessage.error(testErrorText(error, '解除失败'))
  }
}

async function toggleStatus(row: TestCaseResponse) {
  const toDeprecated = row.status !== 'DEPRECATED'
  try {
    await ElMessageBox.confirm(
      toDeprecated ? `废弃后「${row.title}」不能再修改，也不能再加入新的测试轮次。` : `把「${row.title}」恢复成草稿？`,
      toDeprecated ? '废弃用例' : '恢复用例',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    await changeTestCaseStatus(row.id, toDeprecated ? 'DEPRECATED' : 'DRAFT', row.version)
    ElMessage.success(toDeprecated ? '已废弃' : '已恢复为草稿')
    await refreshAll()
  } catch (error) {
    ElMessage.error(testErrorText(error, '操作失败'))
  }
}

// ---- 导入导出 ----

async function exportCurrent() {
  try {
    const blob = await exportTestCases({
      ...filterForNode(currentNode.value, includeChildren.value),
      keyword: filters.value.keyword || undefined,
      status: filters.value.status || undefined,
      priority: filters.value.priority || undefined,
      caseType: filters.value.caseType || undefined,
    })
    saveBlob(blob, `用例-${currentNode.value?.label ?? '全部'}.xlsx`)
  } catch (error) {
    ElMessage.error(testErrorText(error, '导出失败'))
  }
}

async function downloadTemplate() {
  try {
    saveBlob(await downloadTestCaseTemplate(), '用例导入模板.xlsx')
  } catch (error) {
    ElMessage.error(testErrorText(error, '下载模板失败'))
  }
}

function pickImportFile() {
  fileInputRef.value?.click()
}

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const target = currentTarget.value
  const where = [options.value.businessLines.find((line) => line.code === target.businessLineCode)?.name, target.systemName, currentNode.value?.moduleId ? currentNode.value.label : '']
    .filter(Boolean)
    .join(' / ')
  try {
    await ElMessageBox.confirm(`把「${file.name}」里的用例导入到：${where}。导入的用例都是草稿。`, '导入用例', { type: 'info' })
  } catch {
    return
  }
  try {
    const result = await importTestCases(file, target)
    ElMessage({
      type: result.failureCount ? 'warning' : 'success',
      message: `成功 ${result.successCount} 条${result.failureCount ? `，失败 ${result.failureCount} 条` : ''}`,
      duration: result.failureCount ? 6000 : 3000,
    })
    result.failures.slice(0, 10).forEach((failure) => ElMessage.error({ message: `第 ${failure.row} 行：${failure.reason}`, duration: 6000 }))
    await refreshAll()
  } catch (error) {
    ElMessage.error(testErrorText(error, '导入失败'))
  }
}

// ---- 模块树维护 ----

async function promptName(title: string, initialValue = ''): Promise<string | null> {
  try {
    const result = await ElMessageBox.prompt('模块名', title, {
      inputValue: initialValue,
      inputPattern: /\S+/,
      inputErrorMessage: '请填写模块名',
    })
    return result.value.trim()
  } catch {
    return null
  }
}

async function runModuleAction(action: () => Promise<unknown>, failure: string) {
  try {
    await action()
    await refreshAll()
  } catch (error) {
    ElMessage.error(testErrorText(error, failure))
  }
}

function addModule(node: LibraryNode, parentId: number | null) {
  const name = promptName(parentId ? `在「${node.label}」下新建下级模块` : `在「${node.label}」下新建模块`)
  void name.then((value) => {
    if (value) void runModuleAction(
      () => createTestModule({ businessLineCode: node.businessLineCode, systemName: node.systemName!, parentId, moduleName: value }),
      '新建模块失败',
    )
  })
}

function renameModule(node: LibraryNode) {
  if (node.moduleId === null) return
  void promptName('改模块名', node.label).then((value) => {
    if (value && value !== node.label) void runModuleAction(() => renameTestModule(node.moduleId!, value, null, node.version), '改名失败')
  })
}

async function disableModule(node: LibraryNode) {
  try {
    await ElMessageBox.confirm(`停用「${node.label}」。它下面还有在用的用例或启用的下级时会停不了。`, '停用模块', { type: 'warning' })
  } catch {
    return
  }
  await runModuleAction(() => setTestModuleStatus(node.moduleId!, 'DISABLED', node.version), '停用失败')
}

async function importModules() {
  let intakeIdText: string
  try {
    const result = await ElMessageBox.prompt(
      '填需求编号（例如 303）。会把研发任务里填的「模块」导入成各涉及系统的顶层模块，已有的同名模块跳过。',
      '从研发任务导入模块',
      { inputPattern: /^\d+$/, inputErrorMessage: '需求编号是数字' },
    )
    intakeIdText = result.value
  } catch {
    return
  }
  try {
    const result = await importTestModulesFromIntake(Number(intakeIdText))
    ElMessage.success(`新建 ${result.created.length} 个模块${result.existing.length ? `，已有 ${result.existing.length} 个` : ''}`)
    await loadTree()
  } catch (error) {
    ElMessage.error(testErrorText(error, '导入模块失败'))
  }
}
</script>

<template>
  <section class="page-card library-page">
    <div class="page-header">
      <div>
        <h2>用例库</h2>
        <p class="subtitle">公司的用例资产。按「业务线 → 系统 → 模块树」存放，一条用例可以挂多个需求。</p>
      </div>
      <div class="header-actions">
        <el-button @click="downloadTemplate">下载导入模板</el-button>
        <el-button :disabled="!canEdit" @click="pickImportFile">导入</el-button>
        <el-button :disabled="!canEdit" @click="exportCurrent">导出</el-button>
        <el-button type="primary" :disabled="!canEdit" @click="openCreate">新建用例</el-button>
        <input ref="fileInputRef" type="file" accept=".xlsx,.xlsm" hidden @change="onImportFile" />
      </div>
    </div>

    <el-tabs v-model="activeTab" class="scope-tabs">
      <el-tab-pane label="用例" name="cases" />
      <el-tab-pane label="评审" name="reviews" />
    </el-tabs>

    <TestReviewPanel v-if="activeTab === 'reviews'" :options="options" :cases="rows" @open-case="openDetail" @changed="refreshAll" />

    <div v-else class="library-body">
      <aside class="tree-panel">
        <div class="tree-toolbar">
          <el-input v-model="treeKeyword" size="small" clearable placeholder="搜系统或模块" />
          <el-tooltip v-if="canManageModules" content="把研发任务里填的模块导入成顶层模块" placement="top">
            <el-button size="small" link type="primary" @click="importModules">导入模块</el-button>
          </el-tooltip>
        </div>
        <el-tree
          ref="treeRef"
          :data="tree"
          node-key="key"
          :props="{ label: 'label', children: 'children' }"
          :filter-node-method="nodeFilter"
          :expand-on-click-node="false"
          highlight-current
          default-expand-all
          @current-change="onTreeSelect"
        >
          <template #default="{ data }">
            <div class="tree-node">
              <span class="tree-label">{{ data.label }}</span>
              <span class="tree-count">{{ data.caseCount }}</span>
              <span v-if="canManageModules" class="tree-actions">
                <el-button v-if="data.kind === 'system'" link size="small" @click.stop="addModule(data, null)">加模块</el-button>
                <template v-else-if="data.kind === 'module'">
                  <el-button v-if="data.depth < 4" link size="small" @click.stop="addModule(data, data.moduleId)">加下级</el-button>
                  <el-button link size="small" @click.stop="renameModule(data)">改名</el-button>
                  <el-button link size="small" type="danger" @click.stop="disableModule(data)">停用</el-button>
                </template>
              </span>
            </div>
          </template>
        </el-tree>
      </aside>

      <div class="list-panel">
        <div class="list-toolbar">
          <span class="node-label">{{ nodeLabel }}</span>
          <el-switch v-model="includeChildren" active-text="含下级" @change="reload" />
          <el-input v-model="filters.keyword" size="small" clearable placeholder="搜标题" style="width: 180px" @keyup.enter="search" @clear="search" />
          <el-select v-model="filters.status" size="small" clearable placeholder="状态" style="width: 110px" @change="search">
            <el-option v-for="(label, value) in CASE_STATUS_LABELS" :key="value" :label="label" :value="value" />
          </el-select>
          <el-select v-model="filters.priority" size="small" clearable placeholder="优先级" style="width: 120px" @change="search">
            <el-option v-for="item in PRIORITY_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-select v-model="filters.caseType" size="small" clearable placeholder="类型" style="width: 100px" @change="search">
            <el-option v-for="item in CASE_TYPE_OPTIONS" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
          <el-button size="small" @click="search">查询</el-button>
        </div>

        <el-table v-loading="loading" :data="rows" border>
          <el-table-column label="编号" width="150">
            <template #default="{ row }">
              <el-link type="primary" @click="openDetail(row)">{{ row.caseNo }}</el-link>
            </template>
          </el-table-column>
          <el-table-column prop="title" label="标题" min-width="220" show-overflow-tooltip />
          <el-table-column label="归属" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ ownershipLabel(row) }}</template>
          </el-table-column>
          <el-table-column label="优先级" width="80">
            <template #default="{ row }">
              <el-tag :type="row.priority === 'P0' ? 'danger' : row.priority === 'P1' ? 'warning' : 'info'" size="small" disable-transitions>{{ row.priority }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="类型" width="70">
            <template #default="{ row }">{{ CASE_TYPE_OPTIONS.find((item) => item.value === row.caseType)?.label ?? row.caseType }}</template>
          </el-table-column>
          <el-table-column label="状态" width="90">
            <template #default="{ row }">
              <el-tag :type="row.status === 'REVIEWED' ? 'success' : row.status === 'DEPRECATED' ? 'info' : row.status === 'IN_REVIEW' ? 'warning' : ''" size="small" disable-transitions>
                {{ CASE_STATUS_LABELS[row.status] ?? row.status }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="来源" width="80">
            <template #default="{ row }">{{ CASE_SOURCE_LABELS[row.source] ?? row.source }}</template>
          </el-table-column>
          <el-table-column label="维护人" prop="ownerUserName" width="100" show-overflow-tooltip />
          <el-table-column label="需求" width="60" align="center">
            <template #default="{ row }">{{ row.linkedIntakes.length }}</template>
          </el-table-column>
          <el-table-column label="操作" width="170" fixed="right">
            <template #default="{ row }">
              <el-button link size="small" @click="openDetail(row)">详情</el-button>
              <el-button v-if="canEdit && row.status !== 'DEPRECATED'" link size="small" type="primary" @click="openEdit(row)">编辑</el-button>
              <el-button v-if="canEdit" link size="small" :type="row.status === 'DEPRECATED' ? 'success' : 'danger'" @click="toggleStatus(row)">
                {{ row.status === 'DEPRECATED' ? '恢复' : '废弃' }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>

        <div class="pagination-bar">
          <el-pagination
            v-model:current-page="page"
            v-model:page-size="pageSize"
            :total="total"
            :page-sizes="[10, 20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            @current-change="loadCases"
            @size-change="reload"
          />
        </div>
      </div>
    </div>

    <TestCaseEditDialog
      ref="editRef"
      :target="currentTarget"
      :options="options"
      :owner-user-name="authStore.userName"
      @saved="refreshAll"
      @stale="refreshAll"
    />

    <el-drawer v-model="detailVisible" title="用例详情" size="640px">
      <div v-loading="detailLoading" class="detail">
        <template v-if="detail">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="编号">{{ detail.caseNo }}</el-descriptions-item>
            <el-descriptions-item label="状态">{{ CASE_STATUS_LABELS[detail.status] ?? detail.status }}</el-descriptions-item>
            <el-descriptions-item label="标题" :span="2">{{ detail.title }}</el-descriptions-item>
            <el-descriptions-item label="归属" :span="2">{{ ownershipLabel(detail) }}</el-descriptions-item>
            <el-descriptions-item label="优先级">{{ detail.priority }}</el-descriptions-item>
            <el-descriptions-item label="类型">{{ CASE_TYPE_OPTIONS.find((item) => item.value === detail?.caseType)?.label ?? detail?.caseType }}</el-descriptions-item>
            <el-descriptions-item label="维护人">{{ detail.ownerUserName }}</el-descriptions-item>
            <el-descriptions-item label="来源">{{ CASE_SOURCE_LABELS[detail.source] ?? detail.source }}</el-descriptions-item>
          </el-descriptions>

          <h4>前置条件</h4>
          <p class="pre">{{ detail.preconditions || '—' }}</p>
          <h4>操作步骤</h4>
          <el-table :data="detail.steps" size="small" border>
            <el-table-column prop="no" label="#" width="48" align="center" />
            <el-table-column prop="action" label="操作" />
            <el-table-column prop="expected" label="这一步的预期" width="220" />
          </el-table>
          <h4>整体预期</h4>
          <p class="pre">{{ detail.expectedResult || '—' }}</p>
          <h4>测试数据要求</h4>
          <p class="pre">{{ detail.dataRequirements || '—' }}</p>

          <h4>关联需求</h4>
          <p v-if="!detail.linkedIntakes.length" class="muted">还没挂需求</p>
          <el-tag v-for="linked in detail.linkedIntakes" :key="linked.intakeId" size="small" closable class="linked" @close="unlinkFromIntake(linked.intakeId)">
            #{{ linked.intakeId }} {{ linked.title || '' }}（{{ linked.linkType === 'REUSE' ? '复用' : '新写' }}）
          </el-tag>
          <div v-if="canEdit && detail.status !== 'DEPRECATED'" class="link-form">
            <el-input v-model="linkIntakeId" size="small" placeholder="需求编号" style="width: 140px" />
            <el-select v-model="linkType" size="small" style="width: 100px">
              <el-option label="新写" value="NEW" />
              <el-option label="复用" value="REUSE" />
            </el-select>
            <el-button size="small" @click="linkToIntake">挂到需求</el-button>
          </div>

          <h4>修改记录</h4>
          <el-timeline>
            <el-timeline-item v-for="item in detailHistory" :key="item.id" :timestamp="item.createdAt || ''" placement="top">
              <div class="history-head">{{ item.changeSummary }}<span class="muted"> · {{ item.operatorUserName }}</span></div>
              <ul v-if="item.changes.length" class="history-changes">
                <li v-for="change in item.changes" :key="change.field">{{ change.label }}：{{ change.before ?? '空' }} → {{ change.after ?? '空' }}</li>
              </ul>
            </el-timeline-item>
          </el-timeline>
          <div class="detail-actions">
            <el-button v-if="canEdit && detail.status !== 'DEPRECATED'" type="primary" @click="openEdit(detail); detailVisible = false">编辑</el-button>
            <el-button @click="detailVisible = false">关闭</el-button>
          </div>
        </template>
      </div>
    </el-drawer>
  </section>
</template>

<style scoped>
.library-page { padding: 22px; display: grid; gap: 16px; }
.page-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.page-header h2 { margin: 0; font-size: 20px; color: #0f172a; }
.subtitle { margin: 4px 0 0; font-size: 13px; color: #64748b; }
.header-actions { display: flex; gap: 8px; flex-shrink: 0; align-items: center; }
.header-actions .el-button + .el-button { margin-left: 0; }
.scope-tabs { margin-bottom: -6px; }
.library-body { display: grid; grid-template-columns: 300px 1fr; gap: 16px; min-height: 520px; }
.tree-panel { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; overflow: auto; }
.tree-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.tree-node { display: flex; align-items: center; gap: 6px; width: 100%; padding-right: 6px; }
.tree-label { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tree-count { font-size: 12px; color: #94a3b8; }
.tree-actions { display: none; }
.tree-node:hover .tree-actions { display: inline-flex; }
.list-panel { display: grid; gap: 12px; align-content: start; }
.list-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.node-label { font-weight: 600; color: #0f172a; margin-right: 4px; }
.pagination-bar { display: flex; justify-content: flex-end; }
.detail h4 { margin: 16px 0 6px; font-size: 14px; color: #0f172a; }
.pre { white-space: pre-wrap; margin: 0; font-size: 13px; line-height: 1.6; }
.muted { color: #94a3b8; font-size: 12px; }
.linked { margin: 0 6px 6px 0; }
.link-form { display: flex; gap: 8px; margin-top: 8px; }
.history-head { font-size: 13px; }
.history-changes { margin: 4px 0 0; padding-left: 18px; font-size: 12px; color: #475569; }
.detail-actions { margin-top: 16px; display: flex; gap: 8px; }
</style>
