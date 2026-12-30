import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../src/views/intake/IntakeListView.vue', import.meta.url), 'utf8')
const api = readFileSync(new URL('../src/api/intake.ts', import.meta.url), 'utf8')
const hubCss = readFileSync(new URL('../src/styles/hub/intake-list.css', import.meta.url), 'utf8')

function sliceBetween(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker)
  assert.ok(start >= 0, `找得到「${startMarker}」`)
  const end = text.indexOf(endMarker, start)
  assert.ok(end > start, `找得到「${endMarker}」`)
  return text.slice(start, end)
}

/** 筛选区整块：常显行 + 点「搜索」展开的条件区 */
const filterForm = () => sliceBetween(page, '<el-form inline class="filter-form"', '</el-form>')
/** 常显行：关键词、上线日期、两个按钮和「搜索」 */
const visibleRow = () => sliceBetween(filterForm(), '<div class="filter-row">', '<el-collapse-transition>')
/** 条件区：默认收起，点「搜索」展开 */
const searchPanel = () => sliceBetween(filterForm(), '<div v-show="searchOpen" class="search-panel">', '</el-collapse-transition>')
const labelsOf = (body) => [...body.matchAll(/<el-form-item label="([^"]+)">/g)].map(([, label]) => label)

test('需求清单在提出人后单列研发负责人，显示名优先、空值显示 -', () => {
  const ownerColumn = page.indexOf('<el-table-column label="研发负责人" width="120">')
  const proposerColumn = page.indexOf('prop="proposerName" label="提出人"')
  const statusColumn = page.indexOf('label="需求状态" width="150"')
  assert.ok(proposerColumn > 0)
  assert.ok(ownerColumn > proposerColumn, '负责人列在提出人之后')
  assert.ok(ownerColumn < statusColumn, '负责人列在需求状态之前')
  assert.match(page, /ownerDisplay\(row\.developmentOwnerUserName\) \|\| '-'/)
  assert.match(page, /function ownerDisplay\(developmentOwnerUserName: string \| null\)/)
})

test('需求状态列只显示状态标签，不在下方重复显示研发负责人', () => {
  const statusColumn = sliceBetween(page, '<el-table-column label="需求状态" width="150">', '<el-table-column prop="requirementType"')
  assert.match(
    statusColumn,
    /<span class="demand-status-chip" :class="resolveDemandStatusClass\(row\.demandStatus\)">\s*\{\{ analysisLabel\(row\.analysisPhase\) \|\| row\.demandStatus \|\| '-' \}\}\s*<\/span>/,
    '状态列只有一个标签，与其他列一样垂直居中',
  )
  assert.ok(
    !/stage-handler|formatStageHandler\(|demand-status-cell/.test(page),
    '状态下方不再显示当前处理人，连同只为此存在的容器与样式一起去掉',
  )
})

test('需求编号、提出人、研发负责人、需求名称合并成一个关键词框，随查询提交', () => {
  const form = filterForm()
  assert.match(
    form,
    /<el-form-item label="关键词">\s*<el-input\s+v-model="filters\.keyword"\s+placeholder="需求编号、提出人、研发负责人或需求名称"/,
    '常显行只有一个关键词框，提示语列出它覆盖的字段',
  )
  for (const label of ['需求编号', '提出人', '研发负责人', '需求名称']) {
    assert.ok(!form.includes(`<el-form-item label="${label}">`), `不再有单独的「${label}」筛选项`)
  }
  assert.ok(
    !/filters\.(approvalCode|proposerName|developmentOwnerUserName|requirementName)\b/.test(page),
    '这四个字段不再各存一份筛选值',
  )
  assert.match(page, /keyword: filters\.keyword\.trim\(\) \|\| undefined/, '去掉首尾空格后作为 keyword 提交')
  assert.match(api, /keyword\?: string/)
})

test('常显行只留关键词、上线日期和按钮，业务线、需求类型、需求状态收进点「搜索」展开的条件区', () => {
  const row = visibleRow()
  assert.deepEqual(labelsOf(row), ['关键词', '上线日期'], '常显行只有这两个筛选项')
  assert.match(
    row,
    /<el-form-item>\s*<el-button type="primary" @click="handleSearch">查询<\/el-button>\s*<el-button @click="openCreateDialog">\{\{ createButtonLabel \}\}<\/el-button>\s*<\/el-form-item>/,
    '查询与新建需求在常显行的同一个表单项里',
  )
  assert.match(
    row,
    /<el-button :icon="Search" :type="searchOpen \? 'primary' : 'default'" :plain="searchOpen" @click="toggleSearch">搜索<\/el-button>/,
    '「搜索」按钮控制条件区展开，展开时呈选中态',
  )

  const panel = searchPanel()
  assert.match(panel, /v-show="searchOpen"/, '条件区默认收起')
  assert.match(
    page,
    /const searchConditionFieldOrder = \['businessLine', 'requirementType', 'demandStatus'\] as const/,
    '条件区只能从业务线、需求类型、需求状态里选字段',
  )
  assert.match(panel, /v-if="condition\.field === 'businessLine'"[\s\S]*?v-model="filters\.businessLine"/)
  assert.match(panel, /v-else-if="condition\.field === 'requirementType'"[\s\S]*?v-model="filters\.requirementType"/)
  assert.match(panel, /v-else\s+v-model="filters\.demandStatus"/)
  for (const field of ['businessLine', 'requirementType', 'demandStatus']) {
    assert.ok(!row.includes(`v-model="filters.${field}"`), `「${field}」不在常显行`)
  }
  assert.match(panel, /:model-value="condition\.field"[\s\S]*?@update:model-value="changeConditionField\(condition, \$event\)"/, '先选字段')
  assert.match(
    page,
    /function availableConditionFields\(condition: SearchCondition\)[\s\S]*?field === condition\.field \|\| !searchConditions\.some\(\(item\) => item\.field === field\)/,
    '已被别的组占用的字段不再出现：每个字段最多一组',
  )
  assert.match(
    page,
    /function changeConditionField\([\s\S]*?filters\[condition\.field\] = ''\s+condition\.field = field/,
    '换字段时清掉原字段的值，不留看不见的生效条件',
  )
  assert.match(
    panel,
    /:disabled="searchConditions\.length >= searchConditionFieldOrder\.length"\s+@click="addSearchCondition"/,
    '三个字段都用上了就不能再加条件',
  )
  assert.match(panel, /@click="resetSearchConditions"/, '条件区有重置')
})

test('已生效的条件以标签显示在常显行下方，点 × 去掉这一组并立即重新查询', () => {
  assert.match(
    filterForm(),
    /class="search-tags">[\s\S]*?v-for="tag in activeConditionTags"[\s\S]*?\bclosable\s+@close="removeSearchConditionByField\(tag\.field\)"/,
    '标签单独一行，不挤动常显行',
  )
  assert.match(
    page,
    /function removeSearchConditionByField\([\s\S]*?removeSearchCondition\(condition\)\s+handleSearch\(\)/,
    '去掉标签后立即重新查询',
  )
  assert.match(
    page,
    /function removeSearchCondition\(condition[\s\S]*?filters\[condition\.field\] = ''\s+const index = searchConditions\.indexOf\(condition\)/,
    '去掉一组时连同它的值一起清掉',
  )
})

test('常显行标签等宽对齐，间距由行容器的 gap 给出', () => {
  const form = filterForm()
  assert.match(form, /^<el-form inline class="filter-form" label-position="left" label-width="\d+px"/, '标签宽度与对齐设在整张表单上')
  assert.ok(!/<el-form-item label="[^"]+" [^>]*label-width=/.test(form), '单个筛选项不另设标签宽度')
  assert.match(
    page,
    /\.filter-row\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*gap: 16px 24px;[^}]*\}/,
    '常显行可折行，间距由行容器的 gap 给出',
  )
  assert.match(page, /\.filter-row :deep\(\.el-form-item\)\s*\{\s*margin: 0;\s*\}/, '筛选项自身不带外边距：行尾的外边距会让折行提前')
  assert.ok(!/\.filter-form \.el-form-item\s*\{[^}]*margin/.test(hubCss), '枢纽样式不再给筛选项加外边距')
})
