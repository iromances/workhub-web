/** SKILL.md 的文件头和正文的拆装、技能表单的校验（REQ-e28a2785）。纯逻辑，不依赖任何运行时库。 */

export const SKILL_SCOPE_LABELS: Record<string, string> = {
  COMPANY: '公司技能',
  PERSONAL: '私人技能',
}

export const SKILL_STATUS_LABELS: Record<string, string> = {
  ENABLED: '启用',
  DISABLED: '已停用',
}

export const SKILL_SOURCE_LABELS: Record<string, string> = {
  MANUAL: '手工编写',
  TESTHUB: '从 TestHub 迁入',
  SKILL_MD: '导入 SKILL.md',
}

export const REF_TYPE_LABELS: Record<string, string> = {
  AI_SCENE: 'AI 场景',
  AGENT: '数字员工',
}

/** 目录名：小写字母、数字、连字符，最多 64 个字符。 */
export const SKILL_CODE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const SKILL_LIMITS = { code: 64, name: 128, description: 1024, body: 200000, changeNote: 500 }

export interface SkillMarkdown {
  name: string
  description: string
  bodyMd: string
}

/**
 * 拆一份 SKILL.md：开头的 `---` 之间是文件头（name、description），其余是正文。
 * 没有文件头的整份都当正文。description 支持用 `>` 或 `|` 开头的多行写法里最简单的一种：一行。
 */
export function splitSkillMarkdown(text: string): SkillMarkdown {
  const normalized = text.replace(/\r\n/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) return { name: '', description: '', bodyMd: normalized.trim() }
  const header: Record<string, string> = {}
  let current = ''
  for (const line of match[1].split('\n')) {
    const pair = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/)
    if (pair) {
      current = pair[1]
      header[current] = pair[2].trim().replace(/^["']|["']$/g, '')
    } else if (current && line.startsWith('  ')) {
      header[current] += ` ${line.trim()}`
    }
  }
  return { name: header.name ?? '', description: header.description ?? '', bodyMd: normalized.slice(match[0].length).trim() }
}

/** 拼一份完整的 SKILL.md。 */
export function toSkillMarkdown(name: string, description: string, bodyMd: string): string {
  return `---\nname: ${name}\ndescription: ${singleLine(description)}\n---\n\n${bodyMd.trim()}\n`
}

function singleLine(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').trim()
}

/** 表单校验，返回给用户看的第一条错误；没有错误返回 null。 */
export function validateSkillForm(form: { skillCode: string; name: string; description: string; bodyMd: string; scope: string }, creating: boolean): string | null {
  if (creating && !SKILL_CODE_PATTERN.test(form.skillCode)) return '目录名只能用小写字母、数字和连字符，例如 test-case-review'
  if (form.skillCode.length > SKILL_LIMITS.code) return '目录名最多 64 个字符'
  if (!form.name.trim()) return '请填写技能名称'
  if (form.name.trim().length > SKILL_LIMITS.name) return '技能名称最多 128 字'
  if (form.description.trim().length > SKILL_LIMITS.description) return '什么时候用最多 1024 字'
  if (!form.bodyMd.trim()) return '请填写技能正文'
  if (form.bodyMd.length > SKILL_LIMITS.body) return '技能正文超过 20 万字'
  if (form.scope !== 'COMPANY' && form.scope !== 'PERSONAL') return '请选择归属'
  return null
}

/** 新建时从一份粘贴进来的 SKILL.md 预填表单。文件头里的 name 是目录名；显示名称文件里没有，留给人填。 */
export function formFromMarkdown(text: string): { skillCode: string; name: string; description: string; bodyMd: string } {
  const parsed = splitSkillMarkdown(text)
  return {
    skillCode: SKILL_CODE_PATTERN.test(parsed.name) ? parsed.name : '',
    name: '',
    description: parsed.description,
    bodyMd: parsed.bodyMd,
  }
}
