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
/** 常显行：关键词、研发负责人、上线日期、两个按钮和「搜索」 */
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

test('关键词框只管需求编号、提出人和需求名称，随查询提交', () => {
  const form = filterForm()
  assert.match(
    form,
    /<el-form-item label="关键词">\s*<el-input\s+v-model="filters\.keyword"\s+placeholder="需求编号、提出人或需求名称"/,
    '关键词框的提示语不再列研发负责人：负责人改用单独的下拉',
  )
  for (const label of ['需求编号', '提出人', '需求名称']) {
    assert.ok(!form.includes(`<el-form-item label="${label}">`), `不再有单独的「${label}」筛选项`)
  }
  assert.ok(
    !/filters\.(approvalCode|proposerName|requirementName)\b/.test(page),
    '这三个字段不再各存一份筛选值',
  )
  assert.match(page, /keyword: filters\.keyword\.trim\(\) \|\| undefined/, '去掉首尾空格后作为 keyword 提交')
  assert.match(api, /keyword\?: string/)
})

test('研发负责人单独一个下拉，放在关键词右侧，默认是登录人，选完即查（REQ-ce377ad4）', () => {
  const row = visibleRow()
  assert.match(
    row,
    /<el-form-item label="研发负责人">\s*<el-select\s+v-model="filters\.developmentOwnerUserName"\s+filterable\s+clearable\s+placeholder="全部研发负责人"[\s\S]*?@change="handleSearch"\s*>/,
    '可搜索、可清空的下拉，选完立即查询',
  )
  assert.match(
    row,
    /v-for="item in developmentDeveloperSelectOptions\(\)"[\s\S]*?:label="formatDeveloperOption\(item\)"\s+:value="item\.userName"/,
    '候选来自账号管理，显示「显示名（账号）」，提交的是账号',
  )
  assert.ok(row.indexOf('label="关键词"') < row.indexOf('label="研发负责人"'), '在关键词框右侧')
  assert.match(page, /developmentOwnerUserName: authStore\.userName \|\| '',/, '进页面时默认是登录人')
  assert.match(page, /developmentOwnerUserName: filters\.developmentOwnerUserName\.trim\(\) \|\| undefined/, '去首尾空格后提交，清空则不传')
  assert.match(api, /developmentOwnerUserName\?: string/)
})

test('常显行是关键词、研发负责人、上线日期和按钮；业务线、需求类型、需求状态收进点「搜索」展开的条件区', () => {
  const row = visibleRow()
  assert.deepEqual(labelsOf(row), ['关键词', '研发负责人', '上线日期'], '常显行只有这三个筛选项')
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
  assert.match(panel, /v-if="pickerField === 'businessLine'"[\s\S]*?v-model="filters\.businessLine"[\s\S]*?@change="pickConditionValue"/)
  assert.match(panel, /v-else-if="pickerField === 'requirementType'"[\s\S]*?v-model="filters\.requirementType"[\s\S]*?@change="pickConditionValue"/)
  assert.match(panel, /v-else\s+v-model="filters\.demandStatus"[\s\S]*?@change="pickConditionValue"/)
  for (const field of ['businessLine', 'requirementType', 'demandStatus']) {
    assert.ok(!row.includes(`v-model="filters.${field}"`), `「${field}」不在常显行`)
  }
  assert.match(panel, /v-model="pickerField" class="search-condition__field"/, '先选字段')
  assert.match(panel, /@click="resetSearchConditions"/, '条件区有重置')
})

test('条件区只有一行选择器：选定取值即成为标签并重新查询，选择器切到下一个未用字段，不再出现第二组（REQ-ce377ad4）', () => {
  const panel = searchPanel()
  assert.match(panel, /<div v-if="pickerField" class="search-condition">/, '只有一行选择器')
  for (const removed of ['第一组', '第二组', '添加条件', '并且', '>删除<', 'searchConditions']) {
    assert.ok(!panel.includes(removed), `条件区不再有「${removed}」`)
  }
  assert.ok(page.indexOf('searchConditionLabels') < 0, '「第几组」的标签连同数组一起去掉')
  assert.match(
    page,
    /function pickConditionValue\(value: string\) \{\s*const field = pickerField\.value\s+if \(!field \|\| !value\) return\s+filters\[field\] = value\s+if \(!pickedFields\.includes\(field\)\) pickedFields\.push\(field\)\s+resetPickerField\(\)\s+handleSearch\(\)/,
    '选定取值：条件生效、记下先后、切到下一个未用字段并立即重新查询',
  )
  assert.match(
    page,
    /function resetPickerField\(\) \{\s+pickerField\.value = searchConditionFieldOrder\.find\(\(field\) => !filters\[field\]\) \|\| ''/,
    '选择器只落在还没有取值的字段上；都生效了就不显示',
  )
  assert.match(
    page,
    /const pickerFieldOptions = computed\(\(\) => \{\s+const current = pickerField\.value\s+return searchConditionFieldOrder\.filter\(\(field\) => field === current \|\| !filters\[field\]\)/,
    '已生效的字段不再出现在字段下拉里，要先在标签上 × 掉才能重选',
  )
  assert.match(panel, /<div v-else class="search-condition__done">/, '三个字段都用上后给出说明')
  assert.match(panel, /<div class="search-panel__footer">\s*<el-button @click="resetSearchConditions">重置<\/el-button>\s*<\/div>/, '底部只留重置')
})

test('已生效的条件以标签显示在常显行下方，按选定先后排列，点 × 去掉并立即重新查询', () => {
  assert.match(
    filterForm(),
    /class="search-tags">[\s\S]*?v-for="tag in activeConditionTags"[\s\S]*?\bclosable\s+@close="removeSearchConditionByField\(tag\.field\)"/,
    '标签单独一行，不挤动常显行',
  )
  assert.match(
    page,
    /const activeConditionTags = computed\(\(\) =>\s*pickedFields\s+\.filter\(\(field\) => filters\[field\]\)/,
    '标签按选定先后排列，显示与否看 filters 里有没有值',
  )
  assert.match(
    page,
    /function removeSearchConditionByField\(field[\s\S]*?if \(!filters\[field\]\) return\s+filters\[field\] = ''\s+const index = pickedFields\.indexOf\(field\)\s+if \(index >= 0\) pickedFields\.splice\(index, 1\)\s+resetPickerField\(\)\s+handleSearch\(\)/,
    '去掉标签连同值一起清掉并立即重新查询',
  )
  assert.match(
    page,
    /function resetSearchConditions\(\) \{\s+searchConditionFieldOrder\.forEach\(\(field\) => \{ filters\[field\] = '' \}\)\s+pickedFields\.splice\(0\)\s+resetPickerField\(\)\s+handleSearch\(\)/,
    '重置只清条件区的字段',
  )
})

test('枢纽风格「清空筛选」把研发负责人也清掉，回到全部需求', () => {
  const body = sliceBetween(page, 'function clearFilters() {', 'function handleSearch() {')
  assert.match(body, /filters\.developmentOwnerUserName = ''/)
  assert.match(body, /pickedFields\.splice\(0\)/)
})

test('常显行标签等宽右对齐，间距由行容器的 gap 给出', () => {
  const form = filterForm()
  assert.match(form, /^<el-form inline class="filter-form" label-position="right" label-width="\d+px"/, '标签宽度与右对齐设在整张表单上')
  assert.ok(!/<el-form-item label="[^"]+" [^>]*label-width=/.test(form), '单个筛选项不另设标签宽度')
  assert.match(
    page,
    /\.filter-row\s*\{[^}]*display: flex;[^}]*flex-wrap: wrap;[^}]*gap: 16px 24px;[^}]*\}/,
    '常显行可折行，间距由行容器的 gap 给出',
  )
  assert.match(page, /\.filter-row :deep\(\.el-form-item\)\s*\{\s*margin: 0;\s*\}/, '筛选项自身不带外边距：行尾的外边距会让折行提前')
  assert.ok(!/\.filter-form \.el-form-item\s*\{[^}]*margin/.test(hubCss), '枢纽样式不再给筛选项加外边距')
})
