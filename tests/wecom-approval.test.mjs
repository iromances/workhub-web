import assert from 'node:assert/strict'
import test from 'node:test'
import {
  approvalBlockReason,
  buildWecomImport,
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

test('自动查询近七天，翻页保持时间范围和模板，去重并停止重复游标', async () => {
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
  assert.equal(first.endTime - first.startTime, 7 * 86400)
  assert.ok(Math.abs(first.endTime - Date.now() / 1000) < 5)
  await picker.loadPage()
  assert.deepEqual(requests[1], { ...first, cursor: 'same-cursor' })
  assert.deepEqual(picker.items.value.map(row => row.approvalCode), ['001', '002', '003'])
  assert.equal(picker.nextCursor.value, '')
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

test('缺少归属、已导入、状态变化或缺少预览版本均不可提交', () => {
  const preview = approval('1')
  assert.throws(() => buildWecomImport(preview, { ...assigned, projectGroup: ' ' }), /业务线/)
  assert.throws(() => buildWecomImport(preview, { ...assigned, developmentOwnerUserName: '' }), /研发负责人/)
  assert.throws(() => buildWecomImport(null, assigned), /选择/)
  assert.throws(() => buildWecomImport(approval('1', { alreadyImported: true }), assigned), /已录入/)
  assert.throws(() => buildWecomImport(approval('1', { status: 3 }), assigned), /审批中/)
  assert.throws(() => buildWecomImport({ ...preview, fingerprint: '' }, assigned), /版本/)
})
