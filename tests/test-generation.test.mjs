import assert from 'node:assert/strict'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

const logic = await loadTsModule(new URL('../src/views/test/generationLogic.ts', import.meta.url))

const pointTask = {
  taskType: 'TEST_POINT',
  status: 'SUCCESS',
  confirmedCount: null,
  errorMessage: null,
  result: {
    clarifyQuestions: [],
    hiddenRisks: [],
    coverageSummary: null,
    testPoints: [
      { title: '登录成功', description: null, moduleName: null, requirementSource: null, sceneType: null, riskLevel: null },
      { title: '  ', description: null, moduleName: null, requirementSource: null, sceneType: null, riskLevel: null },
      { title: '密码错三次锁定', description: null, moduleName: null, requirementSource: null, sceneType: null, riskLevel: null },
    ],
    cases: [],
  },
}

test('生成任务只在排队和生成中才轮询，3 秒一次；到终态停', () => {
  assert.equal(logic.generationPollDelay('PENDING'), 3000)
  assert.equal(logic.generationPollDelay('RUNNING'), 3000)
  assert.equal(logic.generationPollDelay('SUCCESS'), null)
  assert.equal(logic.generationPollDelay('FAILED'), null)
  assert.equal(logic.generationPollDelay(null), null)
  assert.equal(logic.isGenerationTerminal('SUCCESS'), true)
  assert.equal(logic.isGenerationTerminal('FAILED'), true)
  assert.equal(logic.isGenerationTerminal('RUNNING'), false)
})

test('结果条目按任务类型取；没成功就是空；默认只勾标题不为空的', () => {
  assert.equal(logic.generationItems(pointTask).length, 3, '出测试点给测试点')
  assert.deepEqual(logic.generationItems({ ...pointTask, taskType: 'TEST_CASE' }), [], '出用例给用例，这里没有')
  assert.deepEqual(logic.defaultSelected(pointTask), [0, 2], '空标题的不默认勾选')
  assert.deepEqual(logic.defaultSelected({ ...pointTask, status: 'FAILED' }), [])
  assert.deepEqual(logic.defaultSelected({ ...pointTask, result: null }), [])
  assert.equal(logic.taskCanConfirm(pointTask), true)
  assert.equal(logic.taskCanConfirm({ ...pointTask, status: 'RUNNING' }), false)
  assert.equal(logic.taskCanConfirm({ ...pointTask, confirmedCount: 2 }), false, '确认过一次就不能再确认')
  assert.equal(logic.taskCanConfirm({ ...pointTask, result: { ...pointTask.result, testPoints: [] } }), false)
})

test('勾选保持升序去重；取消后再勾回来不重复', () => {
  assert.deepEqual(logic.toggleIndex([0, 2], 1), [0, 1, 2])
  assert.deepEqual(logic.toggleIndex([0, 1, 2], 1), [0, 2])
  assert.deepEqual(logic.toggleIndex([], 4), [4])
  assert.deepEqual(logic.toggleIndex([3], 3), [])
})

test('状态文案：失败带原因，成功区分是否确认过', () => {
  assert.equal(logic.generationStatusText({ ...pointTask, status: 'FAILED', errorMessage: '模型服务不可用' }), '生成失败：模型服务不可用')
  assert.equal(logic.generationStatusText({ ...pointTask, status: 'FAILED', errorMessage: null }), '生成失败：原因没有带回来')
  assert.equal(logic.generationStatusText(pointTask), '生成了 3 条，勾选后确认采用')
  assert.equal(logic.generationStatusText({ ...pointTask, confirmedCount: 2 }), '已确认采用 2 条（共生成 3 条）')
  assert.equal(logic.generationStatusText({ ...pointTask, status: 'RUNNING' }), '生成中')
  assert.equal(logic.GENERATION_TYPE_LABELS.TEST_CASE, '用例')
})

test('出用例只能选已确认、还没挂用例的测试点', () => {
  const points = [
    { id: 1, status: 'CONFIRMED', caseId: null },
    { id: 2, status: 'CONFIRMED', caseId: 99 },
    { id: 3, status: 'PENDING', caseId: null },
    { id: 4, status: 'CONFIRMED', caseId: null },
  ]
  assert.deepEqual(logic.pointsForCases(points).map((point) => point.id), [1, 4])
})

test('TestHub 表单：地址必须是 http(s)、账号密码必填、没有业务线不能导入', () => {
  const form = { baseUrl: 'http://10.10.12.140:8000', username: 'admin', password: 'secret', project: '', previewOnly: true }
  assert.equal(logic.testHubFormError(form, 'BL000001'), null)
  assert.equal(logic.testHubFormError({ ...form, baseUrl: '' }, 'BL000001'), '请填写 TestHub 地址')
  assert.equal(logic.testHubFormError({ ...form, baseUrl: 'ftp://x' }, 'BL000001'), 'TestHub 地址要以 http:// 或 https:// 开头')
  assert.equal(logic.testHubFormError({ ...form, baseUrl: 'http://' }, 'BL000001'), 'TestHub 地址格式不对')
  assert.equal(logic.testHubFormError({ ...form, username: ' ' }, 'BL000001'), '请填写 TestHub 账号')
  assert.equal(logic.testHubFormError({ ...form, password: '' }, 'BL000001'), '请填写 TestHub 密码')
  assert.equal(logic.testHubFormError(form, null), '这个需求没有业务线，不能导入')
  assert.equal(logic.testHubBaseUrl('http://a.b:8000///'), 'http://a.b:8000')
})

test('导入结果的一句话：预览只报读到的条数，真导入报成功、跳过、失败', () => {
  const base = { total: 91, imported: 0, skipped: 0, failed: 0, failures: [], sample: [] }
  assert.equal(logic.testHubResultText({ ...base, preview: true }), 'TestHub 里读到 91 条，确认后才会导入')
  assert.equal(logic.testHubResultText({ ...base, preview: false, imported: 88, skipped: 3 }), '导入 88 条，跳过 3 条（以前导入过）')
  assert.equal(logic.testHubResultText({ ...base, preview: false, imported: 88, skipped: 2, failed: 1 }), '导入 88 条，跳过 2 条（以前导入过），失败 1 条')
})
