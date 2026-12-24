import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTsModule } from './load-ts-module.mjs'

// REQ-d4ba7da5 T-12：需求列表按后端返回的 stageActions 决定阶段按钮亮或灰，并写明由谁处理。
const { formatStageHandler, formatStageHandlerHint, isStageActionAllowed } = await loadTsModule(
  new URL('../src/views/intake/intakeStageActions.ts', import.meta.url),
)

const actions = (overrides = {}) => ({
  allowedActions: ['START_CLARIFICATION', 'ROLLBACK_STAGE', 'PAUSE', 'CLOSE_REQUIREMENT'],
  nextAction: 'START_CLARIFICATION',
  handlerRole: 'DEV_OWNER',
  handlerRoleName: '研发负责人',
  handlerUserNames: ['shihao'],
  handlerDisplayNames: ['石浩'],
  override: false,
  ...overrides,
})
const ROW_ACTIONS = ['START_CLARIFICATION', 'ROLLBACK_STAGE', 'PAUSE', 'RESUME', 'CLOSE_REQUIREMENT']

test('后端没给 stageActions（旧后端、不带登录人的接口）时退回原来的行为，一律视为可做', () => {
  for (const stageActions of [undefined, null]) {
    for (const action of ROW_ACTIONS) {
      assert.equal(isStageActionAllowed(stageActions, action), true)
    }
  }
  assert.equal(isStageActionAllowed(actions(), null), false, '没有动作码无从判断')
  assert.equal(isStageActionAllowed(actions(), ''), false)
  assert.equal(isStageActionAllowed(actions(), undefined), false)
})

test('动作在 allowedActions 里才可点；已暂停时只有恢复', () => {
  const current = actions()
  for (const action of current.allowedActions) {
    assert.equal(isStageActionAllowed(current, action), true, action)
  }
  for (const action of ['RESUME', 'COMPLETE_EVALUATION', 'CONFIRM_ACCEPTANCE', 'PASS_TESTING']) {
    assert.equal(isStageActionAllowed(current, action), false, action)
  }
  const paused = actions({ allowedActions: ['RESUME'], nextAction: null })
  assert.equal(isStageActionAllowed(paused, 'RESUME'), true)
  for (const action of ['PAUSE', 'CLOSE_REQUIREMENT', 'ROLLBACK_STAGE', 'START_CLARIFICATION']) {
    assert.equal(isStageActionAllowed(paused, action), false, action)
  }
})

test('有代操作权限的人全部可点；没有阶段操作权限的人 allowedActions 为空，全部不可点', () => {
  const override = actions({ allowedActions: [], override: true })
  for (const action of [...ROW_ACTIONS, 'COMPLETE_EVALUATION']) {
    assert.equal(isStageActionAllowed(override, action), true, action)
  }
  const noPermission = actions({ allowedActions: [] })
  for (const action of ROW_ACTIONS) {
    assert.equal(isStageActionAllowed(noPermission, action), false, action)
  }
  assert.equal(isStageActionAllowed(actions({ allowedActions: undefined }), 'PAUSE'), false, 'allowedActions 缺失时不放行')
})

test('行内处理人：角色名 + 姓名，多人用顿号；角色不限或没有角色、没有姓名时不显示', () => {
  assert.equal(formatStageHandler(actions()), '研发负责人：石浩')
  assert.equal(formatStageHandler(actions({ handlerDisplayNames: ['石浩', '王文龙'] })), '研发负责人：石浩、王文龙')
  assert.equal(formatStageHandler(actions({ handlerRole: 'APPLICANT', handlerRoleName: '需求提出人', handlerDisplayNames: ['蔡锐'] })), '需求提出人：蔡锐')
  assert.equal(formatStageHandler(actions({ handlerRole: 'ANY' })), '')
  assert.equal(formatStageHandler(actions({ handlerRole: '' })), '')
  assert.equal(formatStageHandler(actions({ handlerRole: null })), '')
  assert.equal(formatStageHandler(actions({ handlerDisplayNames: [] })), '研发负责人：shihao', '没有显示名时退回账号')
  assert.equal(formatStageHandler(actions({ handlerDisplayNames: null, handlerUserNames: [] })), '', '没有姓名时不显示')
  assert.equal(formatStageHandler(actions({ handlerRoleName: null })), '研发负责人：石浩', '缺角色名时按角色码叫')
  assert.equal(formatStageHandler(actions({ handlerRole: 'TEST_OWNER', handlerRoleName: ' ' })), '测试负责人：石浩')
  assert.equal(formatStageHandler(null), '')
  assert.equal(formatStageHandler(undefined), '')
})

test('悬停提示：当前由角色（姓名）处理；拼不出处理人时为空', () => {
  assert.equal(formatStageHandlerHint(actions()), '当前由研发负责人（石浩）处理')
  assert.equal(formatStageHandlerHint(actions({ handlerDisplayNames: ['石浩', '王文龙'] })), '当前由研发负责人（石浩、王文龙）处理')
  assert.equal(formatStageHandlerHint(actions({ handlerRole: 'TEST_OWNER', handlerRoleName: null, handlerDisplayNames: ['张红军'] })), '当前由测试负责人（张红军）处理')
  assert.equal(formatStageHandlerHint(actions({ handlerRole: 'ANY' })), '')
  assert.equal(formatStageHandlerHint(actions({ handlerRole: 'ANY', handlerDisplayNames: ['石浩'] })), '', '角色不限时不写处理人')
  assert.equal(formatStageHandlerHint(actions({ handlerDisplayNames: [], handlerUserNames: null })), '')
  assert.equal(formatStageHandlerHint(null), '')
})

test('悬停提示按动作取处理人：待验收时验收归提出人，回退、暂停、关闭仍归研发负责人', () => {
  const acceptance = actions({
    nextAction: 'CONFIRM_ACCEPTANCE',
    handlerRole: 'APPLICANT',
    handlerRoleName: '需求提出人',
    handlerUserNames: ['cairui'],
    handlerDisplayNames: ['蔡锐'],
    actionHandlers: {
      CONFIRM_ACCEPTANCE: { role: 'APPLICANT', roleName: '需求提出人', userNames: ['cairui'], displayNames: ['蔡锐'] },
      ROLLBACK_STAGE: { role: 'DEV_OWNER', roleName: '研发负责人', userNames: ['shihao'], displayNames: ['石浩'] },
      PAUSE: { role: 'DEV_OWNER', roleName: null, userNames: ['shihao'], displayNames: [] },
      CLOSE_REQUIREMENT: { role: 'ANY', roleName: '任何有权限的人', userNames: [], displayNames: [] },
    },
  })
  assert.equal(formatStageHandlerHint(acceptance, 'CONFIRM_ACCEPTANCE'), '当前由需求提出人（蔡锐）处理')
  assert.equal(formatStageHandlerHint(acceptance, 'ROLLBACK_STAGE'), '当前由研发负责人（石浩）处理')
  assert.equal(formatStageHandlerHint(acceptance, 'PAUSE'), '当前由研发负责人（shihao）处理', '没有显示名时退回账号')
  assert.equal(formatStageHandlerHint(acceptance, 'CLOSE_REQUIREMENT'), '当前由需求提出人（蔡锐）处理', '动作不限人时退回下一步的处理人')
  assert.equal(formatStageHandlerHint(acceptance, 'RESUME'), '当前由需求提出人（蔡锐）处理', '没给这个动作的处理人时退回下一步的处理人')
  assert.equal(formatStageHandlerHint(acceptance), '当前由需求提出人（蔡锐）处理', '不传动作码时看下一步')
  assert.equal(formatStageHandlerHint(actions(), 'ROLLBACK_STAGE'), '当前由研发负责人（石浩）处理', '旧后端不带 actionHandlers 时看下一步')
})
