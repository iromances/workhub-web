import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  approvalAttachmentRows,
  approvalBlockReason,
  buildWecomImport,
  defaultDates,
  intakeAttachmentRows,
  useWecomApprovals,
} from '../src/views/intake/wecomApproval.ts'

function approval(approvalCode, overrides = {}) {
  return {
    summary: {
      approvalCode, templateType: 'DEVELOPMENT', templateName: '研发需求', status: 2,
      applicant: '模拟申请人', applyTime: 1800000000, alreadyImported: false, ...overrides,
    },
    department: '演示部门', fields: [{ label: '名称', value: '模拟项目' }],
    opinions: ['已核对'], comments: ['备注'], attachments: ['模拟附件.xlsx'], fingerprint: 'version-one',
  }
}

const assigned = {
  projectGroup: ' DEMO ', developmentOwnerUserName: ' developer ',
  developmentStandard: 'SDD', aiAgentId: 'agent', rawContent: '手工草稿',
}

const active = () => true
const note = '文件过大，未下载，请到企微审批原单查看（企微错误码 830002）'
const notice = (position, fileName) => ({ position, fileName, note })
const row = (code, overrides) => approval(code, overrides).summary
const pageOfTen = (start = 1, nextCursor = 'next') => ({
  items: Array.from({ length: 10 }, (_, i) => row(String(i + start))), nextCursor,
})

async function checked(...codes) {
  const picker = useWecomApprovals({ preview: async code => approval(code) })
  for (const code of codes) await picker.toggle(row(code))
  return picker
}

test('企微预览按原单位置标明未下载原因，同名附件不互相覆盖，旧响应仍能展示', () => {
  const detail = {
    ...approval('1'),
    attachments: ['同名.zip', '同名.zip', '附件3'],
    attachmentNotices: [notice(3, '实测文件.zip'), notice(2, '同名.zip')],
  }
  assert.deepEqual(approvalAttachmentRows(detail), [
    { fileName: '同名.zip', note: undefined },
    { fileName: '同名.zip', note },
    { fileName: '实测文件.zip', note },
  ])
  assert.deepEqual(approvalAttachmentRows(approval('1')), [{ fileName: '模拟附件.xlsx', note: undefined }])
  assert.deepEqual(approvalAttachmentRows(null), [])
})

test('详情只在展示列表插入说明，不向真实附件添加伪 ID、下载地址或操作', () => {
  const file = { id: 22, category: '附件', fileName: '同名.zip', downloadUrl: '/api/attachments/22/download' }
  const delivery = { id: 23, category: '数据文件', fileName: '交付.xlsx' }
  const attachments = [file, delivery]
  const attachmentNotices = [notice(3, '材料.zip'), notice(2, '同名.zip')]
  const rows = intakeAttachmentRows({ attachments, attachmentNotices })
  assert.deepEqual(rows, [
    file, { ...notice(2, '同名.zip'), category: '企微附件' },
    { ...notice(3, '材料.zip'), category: '企微附件' }, delivery,
  ])
  assert.deepEqual(attachments, [file, delivery])
  assert.deepEqual(attachmentNotices.map(item => item.position), [3, 2])
  assert.equal(intakeAttachmentRows({ attachments }), attachments)
  assert.equal(intakeAttachmentRows({ attachments: [], attachmentNotices })[0].fileName, '同名.zip')
  assert.deepEqual(intakeAttachmentRows(null), [])
})

test('仅有超大附件也可收录，提交参数不含文件名、说明或伪造的附件字段', async () => {
  const fileName = '<img src=x onerror=alert(1)>.zip'
  const preview = { ...approval('1'), attachments: [fileName], attachmentNotices: [notice(1, fileName)] }
  const picker = useWecomApprovals({ preview: async () => preview })
  await picker.toggle(row('1'))
  const requests = []
  assert.deepEqual(await picker.collect(assigned, async request => requests.push(request), active), { success: 1, total: 1 })
  assert.deepEqual(requests, [buildWecomImport(approval('1'), assigned)])
  assert.equal(picker.choices.size, 0)
})

test('清除申请时间后不限时间查询，翻页保持筛选，去重并停止重复游标', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      const codes = query.cursor ? ['002', '003'] : ['001', '002']
      return { items: codes.map(code => approval(code).summary), nextCursor: 'same-cursor' }
    },
  })
  await picker.search('OPERATIONS', null)
  const first = requests[0]
  assert.equal(first.templateType, 'OPERATIONS')
  assert.equal(first.alreadyImported, false)
  assert.equal(first.startTime, undefined)
  assert.equal(first.endTime, undefined)
  assert.equal(requests.length, 2)
  assert.deepEqual(requests[1], { ...first, cursor: 'same-cursor' })
  assert.deepEqual(picker.items.value.map(row => row.approvalCode), ['001', '002', '003'])
  assert.equal(picker.nextCursor.value, '')
})

test('默认近七天日期即查询范围；日期组件的默认值来自 defaultDates（REQ-84c3c058）', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      return { items: [], nextCursor: null }
    },
  })
  await picker.search('OPERATIONS', defaultDates())
  const first = requests[0]
  assert.equal(first.templateType, 'OPERATIONS')
  assert.ok(Math.abs(first.endTime - first.startTime - 7 * 86400) <= 1, '默认日期覆盖近七天')
  assert.ok(Math.abs(first.endTime - Date.now() / 1000) < 5)
})

test('选择器源码提供审批编号直达预览，并在挂载时填入默认日期', () => {
  const vue = readFileSync(new URL('../src/views/intake/WecomApprovalPicker.vue', import.meta.url), 'utf8')
  assert.match(vue, /审批编号/)
  assert.match(vue, /function lookup\(\)/)
  assert.match(vue, /@keyup\.enter="lookup"/)
  assert.match(vue, /dates\.value = defaultDates\(\)/)
})

test('时间筛选包含最后一天，超出 31 天不请求，筛选变化清空旧结果', async () => {
  const queries = []
  const picker = useWecomApprovals({
    async search(query) {
      queries.push(query)
      return { items: [approval('001').summary], nextCursor: null }
    },
    preview: async code => approval(code),
  })
  const from = new Date(2022, 0, 1)
  await picker.search('', [from, new Date(2022, 0, 7)])
  assert.equal(queries[0].templateType, undefined)
  assert.equal(queries[0].startTime, from.getTime() / 1000)
  assert.equal(queries[0].endTime, new Date(2022, 0, 8).getTime() / 1000 - 1)
  await picker.select('001')
  await picker.search('', [from, new Date(2022, 1, 2)])
  assert.match(picker.listError.value, /31 天/)
  assert.equal(picker.items.value.length, 0)
  assert.equal(picker.preview.value, null)
  assert.equal(queries.length, 1)
})

test('切换模板、切换单据或关闭后，迟到响应不改写状态', async () => {
  const staleList = Promise.withResolvers()
  const stalePreview = Promise.withResolvers()
  const closing = Promise.withResolvers()
  const picker = useWecomApprovals({
    search: query => query.templateType === 'DEVELOPMENT' ? staleList.promise : { items: [], nextCursor: null },
    preview: code => code === '1' ? stalePreview.promise : code === '2' ? approval(code) : closing.promise,
  })
  const first = picker.search('DEVELOPMENT', null)
  await picker.search('OPERATIONS', null)
  staleList.resolve({ items: [approval('1').summary], nextCursor: 'stale' })
  await first
  assert.deepEqual(picker.items.value, [])
  assert.equal(picker.nextCursor.value, '')
  const slow = picker.select('1')
  await picker.select('2')
  stalePreview.resolve(approval('1'))
  await slow
  assert.equal(picker.preview.value.summary.approvalCode, '2')
  const last = picker.select('3')
  assert.equal(picker.preview.value, null)
  picker.reset()
  closing.resolve(approval('3'))
  await last
  assert.equal(picker.preview.value, null)
  assert.equal(picker.pendingCode.value, '')
})

test('编号保留前导零，编辑失效，拒绝错单和非法编号', async () => {
  const calls = []
  const picker = useWecomApprovals({
    preview: async code => {
      calls.push(code)
      return approval('0001')
    },
  })
  await picker.select(' 0001 ')
  assert.equal(picker.preview.value.summary.approvalCode, '0001')
  picker.clearPreview()
  assert.equal(picker.preview.value, null)
  await picker.select('123')
  assert.match(picker.previewError.value, /不一致/)
  assert.equal(picker.preview.value, null)
  for (const code of ['', '0x10', '1'.repeat(65)]) {
    await picker.select(code)
    assert.match(picker.previewError.value, /数字/)
  }
  assert.deepEqual(calls, ['0001', '123'])
})

test('配置与权限错误可见，重试成功后清理错误', async () => {
  let ready = false
  const picker = useWecomApprovals({
    async search() {
      if (!ready) throw new Error('企微审批未启用')
      return { items: [], nextCursor: null }
    },
    async preview(code) {
      if (!ready) throw { response: { data: { message: '无权查看' } } }
      return approval(code)
    },
  })
  await picker.search('', null)
  assert.equal(picker.listError.value, '企微审批未启用')
  await picker.select('1')
  assert.equal(picker.previewError.value, '无权查看')
  assert.equal(picker.preview.value, null)
  ready = true
  await picker.search('', null)
  await picker.select('1')
  assert.equal(picker.listError.value, '')
  assert.equal(picker.previewError.value, '')
  assert.ok(picker.preview.value)
})

test('确认导入只提交预览身份、手选归属及研发配置，不提交表单、文件或手工草稿', () => {
  for (const [templateType, status] of [['DEVELOPMENT', 1], ['OPERATIONS', 2]]) {
    const preview = approval('001', { templateType, status })
    assert.equal(approvalBlockReason(preview), '')
    assert.deepEqual(buildWecomImport(preview, assigned), {
      approvalCode: '001', fingerprint: 'version-one', businessLineCode: 'DEMO',
      developmentOwnerUserName: 'developer', developmentStandard: 'SDD', aiAgentId: 'agent',
    })
  }
})

test('缺少归属、已收录、状态变化或缺少预览版本均不可提交', () => {
  const preview = approval('1')
  assert.throws(() => buildWecomImport(preview, { ...assigned, projectGroup: ' ' }), /业务线/)
  assert.throws(() => buildWecomImport(preview, { ...assigned, developmentOwnerUserName: '' }), /研发负责人/)
  assert.throws(() => buildWecomImport(null, assigned), /选择/)
  assert.throws(() => buildWecomImport(approval('1', { alreadyImported: true }), assigned), /已收录/)
  assert.throws(() => buildWecomImport(approval('1', { status: 3 }), assigned), /审批中/)
  assert.throws(() => buildWecomImport({ ...preview, fingerprint: '' }, assigned), /版本/)
})

test('收录筛选默认未收录，已收录传 true、全部省略，切换时清除勾选和预览', async () => {
  const queries = []
  const picker = useWecomApprovals({
    async search(query) {
      queries.push(query)
      return { items: [row('1'), row('2', { alreadyImported: true })], nextCursor: null }
    },
    preview: async code => approval(code),
  })
  const codes = () => picker.items.value.map(item => item.approvalCode)
  await picker.search('', null)
  assert.deepEqual(codes(), ['1'])
  await picker.toggle(picker.items.value[0])
  assert.equal(picker.choices.size, 1)
  await picker.search('', null, 'collected')
  assert.equal(queries[1].alreadyImported, true)
  assert.deepEqual(codes(), ['2'])
  assert.equal(picker.choices.size, 0)
  assert.equal(picker.preview.value, null)
  await picker.toggle(picker.items.value[0])
  assert.equal(picker.choices.size, 0)
  await picker.search('', null, 'all')
  assert.ok(!Object.hasOwn(queries[2], 'alreadyImported'))
  assert.deepEqual(codes(), ['1', '2'])
  await picker.search('', null)
  assert.deepEqual(codes(), ['1'])
})

test('稀疏页最多自动请求四页，加载更多沿用游标，跨页按编号去重并按时间倒排', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      const index = requests.length
      if (index <= 3) return { items: [], nextCursor: String(index) }
      if (index === 4) return { items: [row('1', { applyTime: 1 })], nextCursor: '4' }
      return { items: [row('2', { applyTime: 3 }), row('1', { applyTime: 2 })], nextCursor: null }
    },
    preview: async code => approval(code),
  })
  await picker.search('DEVELOPMENT', null)
  assert.deepEqual(requests.map(query => query.cursor), [undefined, '1', '2', '3'])
  assert.equal(picker.nextCursor.value, '4')
  await picker.toggle(picker.items.value[0])
  picker.choices.get('1').projectGroup = 'A'
  await picker.loadPage()
  assert.deepEqual(requests[4], { ...requests[0], cursor: '4' })
  assert.deepEqual(picker.items.value.map(item => [item.approvalCode, item.applyTime]), [['2', 3], ['1', 2]])
  assert.equal(picker.choices.get('1').projectGroup, 'A')
  assert.equal(picker.nextCursor.value, '')
})

test('翻页发现先前选中的审批已收录，取消勾选并同步当前预览', async () => {
  const picker = useWecomApprovals({
    async search({ cursor }) {
      if (cursor) return { items: [row('1', { alreadyImported: true })], nextCursor: null }
      return pageOfTen()
    },
    preview: async code => approval(code),
  })
  await picker.search('', null, 'all')
  await picker.toggle(row('1'))
  await picker.loadPage()
  assert.equal(picker.items.value.find(item => item.approvalCode === '1').alreadyImported, true)
  assert.equal(picker.choices.size, 0)
  assert.match(approvalBlockReason(picker.preview.value), /已收录/)
  await picker.toggle(picker.preview.value.summary)
  assert.equal(picker.choices.size, 0)
})

test('预览先确认已收录，迟到的分页响应不能恢复旧列表中的未收录状态', async () => {
  const page = Promise.withResolvers()
  const picker = useWecomApprovals({
    search: async ({ cursor }) => cursor ? page.promise : pageOfTen(),
    preview: async code => approval(code, { alreadyImported: true }),
  })
  await picker.search('', null, 'all')
  const loading = picker.loadPage()
  await picker.toggle(row('1'))
  await picker.toggle(row('2'))
  page.resolve({ items: [row('2'), row('11')], nextCursor: null })
  await loading
  const collected = picker.items.value.filter(item => item.alreadyImported)
  assert.deepEqual(collected.map(item => item.approvalCode), ['1', '2'])
  assert.equal(picker.items.value.length, 11)
  assert.equal(picker.choices.size, 0)
})

test('翻页先确认已收录，迟到的旧预览不能使同号单据可选，重查后按新的状态判断', async () => {
  const preview = Promise.withResolvers()
  const picker = useWecomApprovals({
    search: async ({ cursor }) => cursor ? { items: [row('1', { alreadyImported: true })], nextCursor: null } : pageOfTen(),
    preview: () => preview.promise,
  })
  await picker.search('', null, 'all')
  const loading = picker.toggle(row('1'))
  await picker.loadPage()
  preview.resolve(approval('1'))
  await loading
  assert.match(approvalBlockReason(picker.preview.value), /已收录/)
  await picker.toggle(row('1'))
  assert.equal(picker.choices.size, 0)
  await picker.search('', null)
  await picker.toggle(row('1'))
  assert.equal(picker.choices.size, 1)
})

test('翻页与收录互斥，避免加载时误写和提交进度无法清理', async () => {
  const page = Promise.withResolvers()
  const save = Promise.withResolvers()
  let attempts = 0
  let pageRequests = 0
  const picker = useWecomApprovals({
    async search({ cursor }) {
      pageRequests++
      return cursor ? page.promise : pageOfTen()
    },
    preview: async code => approval(code),
  })
  await picker.search('', null)
  await picker.toggle(row('1'))
  const next = picker.loadPage()
  await assert.rejects(picker.collect(assigned, async () => attempts++, active), /加载/)
  assert.equal(attempts, 0)
  page.resolve(pageOfTen(11, 'more'))
  await next
  assert.equal(picker.nextCursor.value, 'more')
  const saving = picker.collect(assigned, () => save.promise, active)
  await picker.loadPage()
  assert.equal(pageRequests, 2)
  save.resolve()
  await saving
  assert.equal(picker.progress.value, '')
  assert.equal(picker.choices.size, 0)
})

test('按编号预览不会自动勾选，勾选沿用预览，已收录和不可用单据不能选', async () => {
  const calls = []
  const picker = useWecomApprovals({
    async preview(code) {
      calls.push(code)
      return approval(code, { alreadyImported: code === '002' })
    },
  })
  await picker.select('001')
  assert.equal(picker.choices.size, 0)
  await picker.toggle(picker.preview.value.summary)
  assert.equal(picker.choices.get('001').detail.fingerprint, 'version-one')
  await picker.toggle(row('002'))
  assert.match(approvalBlockReason(picker.preview.value), /已收录/)
  await picker.toggle(row('002'))
  await picker.toggle(row('003', { status: 3 }))
  assert.deepEqual([...picker.choices.keys()], ['001'])
  assert.deepEqual(calls, ['001', '002'])
})

test('异步预览按勾选项分别回填，后到的响应不会覆盖其他单据，未完成前整批不提交', async () => {
  const slow = Promise.withResolvers()
  const picker = useWecomApprovals({
    preview: code => code === '1' ? slow.promise : Promise.resolve(approval(code)),
  })
  const pending = picker.toggle(row('1'))
  await picker.toggle(row('2'))
  assert.equal(picker.choices.get('1').loading, true)
  const saved = []
  await assert.rejects(picker.collect(assigned, value => saved.push(value), active), /核对.*1/)
  assert.deepEqual(saved, [])
  slow.resolve(approval('1'))
  await pending
  assert.equal(picker.preview.value.summary.approvalCode, '2')
  assert.equal(picker.choices.get('1').detail.summary.approvalCode, '1')
  assert.equal(picker.choices.get('1').loading, false)
})

test('取消后重选同一编号，清理覆盖值并忽略旧请求的成功和错误响应', async () => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const requests = [first.promise, second.promise, Promise.resolve({ ...approval('1'), fingerprint: 'new' })]
  const picker = useWecomApprovals({ preview: () => requests.shift() })
  const stale = picker.toggle(row('1'))
  picker.choices.get('1').projectGroup = 'OLD'
  picker.toggle(row('1'))
  const retry = picker.toggle(row('1'))
  assert.equal(picker.choices.get('1').projectGroup, '')
  await picker.select('1', true)
  second.reject(new Error('旧预览失败'))
  await retry
  first.resolve(approval('1', { alreadyImported: true }))
  await stale
  assert.equal(picker.choices.get('1').detail.fingerprint, 'new')
  assert.equal(picker.preview.value.fingerprint, 'new')
  assert.equal(picker.choices.get('1').error, '')
})

test('逐单覆盖业务线、负责人互不影响，清空后继承默认，提交时固定整个批次的归属', async () => {
  const picker = await checked('001', '002', '003')
  const form = { ...assigned }
  picker.choices.get('001').projectGroup = ' ZONE-A '
  picker.choices.get('002').developmentOwnerUserName = ' bob '
  const third = picker.choices.get('003')
  Object.assign(third, { projectGroup: 'ZONE-C', developmentOwnerUserName: 'chris' })
  third.projectGroup = ''
  third.developmentOwnerUserName = ''
  const requests = []
  const result = await picker.collect(form, async request => {
    requests.push(request)
    if (requests.length === 1) {
      form.projectGroup = 'CHANGED'
      picker.choices.get('002').developmentOwnerUserName = 'changed'
    }
  }, active)
  assert.deepEqual(result, { success: 3, total: 3 })
  const common = { fingerprint: 'version-one', developmentStandard: 'SDD', aiAgentId: 'agent' }
  assert.deepEqual(requests, [
    { ...common, approvalCode: '001', businessLineCode: 'ZONE-A', developmentOwnerUserName: 'developer' },
    { ...common, approvalCode: '002', businessLineCode: 'DEMO', developmentOwnerUserName: 'bob' },
    { ...common, approvalCode: '003', businessLineCode: 'DEMO', developmentOwnerUserName: 'developer' },
  ])
  assert.equal(picker.choices.size, 0)
  assert.match(approvalBlockReason(picker.preview.value), /已收录/)
  assert.equal(picker.progress.value, '')
})

test('默认归属可留空，后续单据缺任一项时定位单号并整批零写入，补齐后逐单收录', async () => {
  const picker = await checked('1', '002')
  const form = { ...assigned, projectGroup: '', developmentOwnerUserName: '' }
  const saved = []
  const save = async request => saved.push(request)
  Object.assign(picker.choices.get('1'), { projectGroup: 'A', developmentOwnerUserName: 'alice' })
  await assert.rejects(picker.collect(form, save, active), /002.*业务线/)
  const second = picker.choices.get('002')
  second.projectGroup = 'B'
  await assert.rejects(picker.collect(form, save, active), /002.*研发负责人/)
  assert.deepEqual(saved, [])
  assert.equal(picker.choices.size, 2)
  second.developmentOwnerUserName = 'bob'
  await picker.collect(form, save, active)
  assert.deepEqual(saved.map(item => [item.approvalCode, item.businessLineCode, item.developmentOwnerUserName]),
    [['1', 'A', 'alice'], ['002', 'B', 'bob']])
})

test('单据失败保留覆盖值和原因，后续继续，重新核对新版本后只重试失败单', async () => {
  const saved = []
  let refreshed = false
  const picker = useWecomApprovals({
    search: async () => ({ items: ['1', '2', '3'].map(code => row(code)), nextCursor: null }),
    preview: async code => ({ ...approval(code), fingerprint: refreshed ? 'updated' : 'initial' }),
  })
  await picker.search('', null)
  for (const item of picker.items.value) await picker.toggle(item)
  picker.choices.get('2').projectGroup = 'B'
  await picker.select('2')
  const save = async request => {
    saved.push([request.approvalCode, request.fingerprint, request.businessLineCode])
    if (request.approvalCode === '2' && !refreshed) throw new Error('附件下载失败')
  }
  assert.deepEqual(await picker.collect(assigned, save, active), { success: 2, total: 3 })
  assert.deepEqual([...picker.choices.keys()], ['2'])
  assert.deepEqual(picker.items.value.map(item => item.approvalCode), ['2'])
  assert.equal(picker.preview.value, null)
  assert.equal(picker.choices.get('2').error, '附件下载失败')
  assert.equal(picker.choices.get('2').detail, null)
  await assert.rejects(picker.collect(assigned, save, active), /核对.*2/)
  assert.equal(saved.length, 3)
  refreshed = true
  await picker.select('2', true)
  assert.equal(picker.choices.get('2').error, '')
  assert.deepEqual(await picker.collect(assigned, save, active), { success: 1, total: 1 })
  assert.deepEqual(saved, [
    ['1', 'initial', 'DEMO'], ['2', 'initial', 'B'], ['3', 'initial', 'DEMO'], ['2', 'updated', 'B'],
  ])
  assert.deepEqual(picker.items.value, [])
})

test('提交超时不自动重发，重新预览确认已收录后移除勾选并在全部列表更新状态', async () => {
  let saved = 0
  const picker = useWecomApprovals({
    search: async () => ({ items: [row('001')], nextCursor: null }),
    preview: async code => approval(code, { alreadyImported: saved > 0 }),
  })
  await picker.search('', null, 'all')
  await picker.toggle(row('001'))
  const save = async () => {
    saved++
    throw Object.assign(new Error('请求超时'), { code: 'ECONNABORTED' })
  }
  assert.deepEqual(await picker.collect(assigned, save, active), { success: 0, total: 1 })
  assert.match(picker.choices.get('001').error, /无法确认.*重新核对/)
  await picker.select('001', true)
  assert.equal(picker.items.value[0].alreadyImported, true)
  assert.equal(picker.choices.size, 0)
  await assert.rejects(picker.collect(assigned, save, active), /勾选/)
  assert.equal(saved, 1)
})

test('认证失效或权限撤销立即停止批次，保留未提交单和错误原因', async () => {
  for (const status of [401, 403]) {
    const picker = await checked('1', '2')
    const saved = []
    const result = await picker.collect(assigned, async request => {
      saved.push(request.approvalCode)
      throw { response: { status, data: { message: '不允许收录' } } }
    }, active)
    assert.deepEqual(result, { success: 0, total: 2 })
    assert.deepEqual(saved, ['1'])
    assert.equal(picker.choices.get('1').error, '不允许收录')
    assert.equal(picker.choices.get('2').error, '')
    assert.equal(picker.progress.value, '')
  }
})

test('提交中禁止重复点击，切换账号后停止后续写入，失效上下文不能发起首单', async () => {
  const picker = await checked('1', '2')
  const first = Promise.withResolvers()
  let current = true
  const saved = []
  const save = request => {
    saved.push(request.approvalCode)
    return first.promise
  }
  const submit = () => picker.collect(assigned, save, () => current)
  const pending = submit()
  assert.match(picker.progress.value, /1\/2/)
  await assert.rejects(submit())
  assert.deepEqual(saved, ['1'])
  current = false
  first.resolve()
  await pending
  assert.equal(picker.progress.value, '')
  await submit()
  assert.deepEqual(saved, ['1'])
  picker.reset()
  assert.equal(picker.choices.size, 0)
  assert.equal(picker.preview.value, null)
})

test('关闭再打开后，旧批次的迟到错误不影响新批次中的同编号单据', async () => {
  const picker = await checked('1', '2')
  const first = Promise.withResolvers()
  const saved = []
  const pending = picker.collect(assigned, request => {
    saved.push(request.approvalCode)
    return first.promise
  }, active)
  picker.reset()
  await picker.toggle(row('1'))
  first.reject(new Error('旧批次超时'))
  await pending
  assert.deepEqual(saved, ['1'])
  assert.equal(picker.choices.get('1').error, '')
  assert.equal(picker.choices.get('1').detail.fingerprint, 'version-one')
  assert.equal(picker.progress.value, '')
})

// REQ-d4ba7da5 T-09：企微收录的研发负责人默认取审批单表单的开发负责人。
test('批量收录时没单独指定负责人的行优先用这张单预览的建议，没有建议沿用表单默认值', async () => {
  const picker = useWecomApprovals({
    search: async () => ({ items: ['1', '2', '3'].map(code => row(code)), nextCursor: null }),
    preview: async code => ({
      ...approval(code),
      suggestedOwnerUserName: code === '1' ? 'wangwenlong' : code === '2' ? null : undefined,
    }),
  })
  await picker.search('', null)
  for (const item of picker.items.value) await picker.toggle(item)
  picker.choices.get('3').developmentOwnerUserName = 'chris'
  const saved = []
  assert.deepEqual(await picker.collect(assigned, async request => {
    saved.push([request.approvalCode, request.developmentOwnerUserName])
  }, active), { success: 3, total: 3 })
  assert.deepEqual(saved, [['1', 'wangwenlong'], ['2', 'developer'], ['3', 'chris']])
})

test('只读模式（restricted）且未绑定企微：列表为空、提示绑定、审批人仍锁在「我」，不能勾选与收录', async () => {
  const requests = []
  const picker = useWecomApprovals({
    async search(query) {
      requests.push(query)
      return { items: [], nextCursor: null, approvers: [], me: null, restricted: true }
    },
    preview: async code => approval(code),
  })
  await picker.search('', null)
  assert.equal(picker.restricted.value, true)
  assert.equal(picker.approver.value, '@me', '只读模式下拉不回退成全部')
  assert.equal(picker.approverHint.value, '当前账号未绑定企业微信账号，请联系管理员绑定后查看自己的审批单')
  assert.deepEqual(picker.items.value, [])
  await picker.searchByApprover('')
  assert.equal(picker.approver.value, '@me')
  assert.equal(requests[1].mineOnly, true, '仍按「我」查询')
  assert.equal(requests[1].approverUserid, undefined)
  await picker.select('1')
  assert.ok(picker.preview.value, '只读模式仍可预览')
  await picker.toggle(picker.preview.value.summary)
  assert.equal(picker.choices.size, 0, '只读模式不能勾选')
  await assert.rejects(picker.collect(assigned, async () => {}, active), /勾选/)
})

test('有录入权限（restricted=false）时行为不变：未绑定仍回退为全部，勾选与收录照常', async () => {
  const unbound = useWecomApprovals({
    async search() {
      return { items: [row('001')], nextCursor: null, approvers: [], me: null, restricted: false }
    },
    preview: async code => approval(code),
  })
  await unbound.search('', null)
  assert.equal(unbound.restricted.value, false)
  assert.equal(unbound.approver.value, '')
  assert.match(unbound.approverHint.value, /已显示全部审批单/)
  const picker = await checked('1', '2')
  const saved = []
  assert.deepEqual(await picker.collect(assigned, async request => saved.push(request.approvalCode), active), { success: 2, total: 2 })
  assert.deepEqual(saved, ['1', '2'])
})
