import assert from 'node:assert/strict'
import test from 'node:test'
import { analysisChoicesForStage, analysisLabel, displayTotalEffort, initialAnalysisChoices } from '../src/views/intake/intakePresentation.ts'

test('每次开始澄清独立选择，后续确认不从浏览器传旧值', () => {
  for (const clarify of [false, true]) {
    for (const analyze of [false, true]) {
      const initial = initialAnalysisChoices()
      assert.deepEqual(initial, { aiClarificationEnabled: false, aiDevelopmentAnalysisEnabled: false })
      initial.aiClarificationEnabled = clarify
      initial.aiDevelopmentAnalysisEnabled = analyze
      assert.deepEqual(analysisChoicesForStage('START_CLARIFICATION', initial), initial)
      assert.deepEqual(analysisChoicesForStage('CONFIRM_CLARIFICATION', initial), {})
      assert.deepEqual(analysisChoicesForStage('CONFIRM_DESIGN', initial), {})
    }
  }
  assert.deepEqual(analysisChoicesForStage('START_CLARIFICATION', {}), initialAnalysisChoices())
})

test('运行文案独立于需求阶段，旧响应没有分析字段时保留阶段', () => {
  assert.equal(analysisLabel('CLARIFICATION'), '需求澄清中')
  assert.equal(analysisLabel('DEVELOPMENT'), '任务拆解中')
  assert.equal(analysisLabel(null) || '待评估', '待评估')
  assert.equal(analysisLabel() || '待澄清', '待澄清')
})

test('总工时只接受服务端统一换算的小时，旧版截图占位符不可展示', () => {
  for (const value of ['0h', '1.5h', '16h']) assert.equal(displayTotalEffort(value), value)
  for (const value of ['待填写（审批截图中尚未填写）', '约5个工作日', '', null, undefined]) {
    assert.equal(displayTotalEffort(value), '—')
  }
})
