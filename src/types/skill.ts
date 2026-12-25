/** 技能中心（REQ-e28a2785）：公司技能和私人技能。格式和 ZCode 的技能一致：一个目录加一份 SKILL.md。 */

export type SkillScope = 'COMPANY' | 'PERSONAL'
export type SkillStatus = 'ENABLED' | 'DISABLED'
export type SkillSource = 'MANUAL' | 'TESTHUB' | 'SKILL_MD' | string

export interface SkillRef {
  id: number
  refType: 'AI_SCENE' | 'AGENT' | string
  refKey: string
}

export interface SkillSummary {
  id: number
  skillCode: string
  name: string
  description: string
  scope: SkillScope | string
  /** 作者账号。 */
  createdBy: string
  status: SkillStatus | string
  currentVersionNo: number
  source: SkillSource
  sourceOrigin: string | null
  /** 被多少个 AI 场景或数字员工引用。 */
  refCount: number
  version: number
  createdAt: string | null
  updatedAt: string | null
  /** 当前用户能不能改、能不能停用（后端按作者和管理员权限算好）。 */
  editable: boolean
}

export interface SkillDetail extends SkillSummary {
  bodyMd: string
  refs: SkillRef[]
}

export interface SkillVersion {
  id: number
  versionNo: number
  bodyHash: string
  changeNote: string | null
  createdBy: string
  createdAt: string | null
}

/** 某一版的正文，回退前预览用。 */
export interface SkillVersionBody extends SkillVersion {
  bodyMd: string
}

export interface SkillForm {
  skillCode: string
  name: string
  description: string
  scope: SkillScope
  bodyMd: string
  changeNote: string
}

export interface SkillRefTarget {
  type: 'AI_SCENE' | 'AGENT'
  key: string
  label: string
  /** 已经绑定的技能编号。 */
  skillIds: number[]
}
