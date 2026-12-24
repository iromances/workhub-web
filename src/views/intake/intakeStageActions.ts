import type { IntakeStageActions } from '@/types/work-item'

/** 行操作与「评估完成」会核对的动作码。 */
export const STAGE_ACTION_ROLLBACK = 'ROLLBACK_STAGE'
export const STAGE_ACTION_PAUSE = 'PAUSE'
export const STAGE_ACTION_RESUME = 'RESUME'
export const STAGE_ACTION_CLOSE = 'CLOSE_REQUIREMENT'
export const STAGE_ACTION_COMPLETE_EVALUATION = 'COMPLETE_EVALUATION'

/** 不限处理人：有阶段操作权限就能做。 */
const ANY_ROLE = 'ANY'

/** 后端只给角色码、没给角色名时的叫法。 */
const ROLE_NAMES: Record<string, string> = {
  APPLICANT: '需求提出人',
  DEV_OWNER: '研发负责人',
  TEST_OWNER: '测试负责人',
}

/**
 * 当前登录人能不能做这个动作。后端没有给 stageActions（旧后端，或不带当前登录人的接口）时退回原来的行为，
 * 由调用方按权限与阶段判断；给了就以 allowedActions 为准，有代操作权限的人全部可做。
 */
export function isStageActionAllowed(
  stageActions: IntakeStageActions | null | undefined,
  action: string | null | undefined,
): boolean {
  if (!action) {
    return false
  }
  if (!stageActions) {
    return true
  }
  if (stageActions.override) {
    return true
  }
  return Array.isArray(stageActions.allowedActions) && stageActions.allowedActions.includes(action)
}

/** 处理人的显示名；没有显示名时退回账号。角色不限或没有角色时为空数组。 */
export function stageHandlerNames(stageActions: IntakeStageActions | null | undefined): string[] {
  if (!stageActions || !stageActions.handlerRole || stageActions.handlerRole === ANY_ROLE) {
    return []
  }
  const names = (stageActions.handlerDisplayNames?.length ? stageActions.handlerDisplayNames : stageActions.handlerUserNames) ?? []
  return names.map((name) => name.trim()).filter(Boolean)
}

function stageHandlerRoleName(stageActions: IntakeStageActions): string {
  return stageActions.handlerRoleName?.trim() || ROLE_NAMES[stageActions.handlerRole ?? ''] || '处理人'
}

/** 行内显示的当前处理人，例如「研发负责人：石浩、李四」；角色不限、没有角色或没有姓名时为空串，不显示。 */
export function formatStageHandler(stageActions: IntakeStageActions | null | undefined): string {
  if (!stageActions || !stageHandlerNames(stageActions).length) {
    return ''
  }
  return `${stageHandlerRoleName(stageActions)}：${stageHandlerNames(stageActions).join('、')}`
}

/**
 * 非处理人悬停置灰按钮时的提示，例如「当前由研发负责人（石浩、李四）处理」；拼不出处理人时为空串，由调用方给兜底文案。
 * 传了动作码且后端给了这个动作的处理人时按它说（回退、暂停、关闭的处理人可能与下一步不同），
 * 否则按下一步的处理人说。
 */
export function formatStageHandlerHint(
  stageActions: IntakeStageActions | null | undefined,
  action?: string | null,
): string {
  if (!stageActions) {
    return ''
  }
  const ofAction = action ? stageActions.actionHandlers?.[action] : undefined
  if (ofAction && ofAction.role !== ANY_ROLE) {
    const names = (ofAction.displayNames?.length ? ofAction.displayNames : ofAction.userNames ?? [])
      .map((name) => name.trim())
      .filter(Boolean)
    const roleName = ofAction.roleName?.trim() || ROLE_NAMES[ofAction.role] || '处理人'
    if (names.length) {
      return `当前由${roleName}（${names.join('、')}）处理`
    }
  }
  const names = stageHandlerNames(stageActions)
  if (!names.length) {
    return ''
  }
  return `当前由${stageHandlerRoleName(stageActions)}（${names.join('、')}）处理`
}
