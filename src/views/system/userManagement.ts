import type { SysUser, WecomCandidate, WecomLinkResult, WecomSyncResult } from '../../types/system'

/** 后端 LocalDateTime 序列化成带 T 的 ISO 串，页面按 yyyy-MM-dd HH:mm:ss 展示；空值显示 -。 */
export function formatDateTime(value?: string | null): string {
  return value ? value.replace('T', ' ').slice(0, 19) : '-'
}

export interface CopyDependencies {
  /** navigator.clipboard.writeText；没有 Clipboard API 时为空 */
  clipboardWriteText?: (text: string) => Promise<void>
  /** 没有 Clipboard API 时的降级复制，返回是否成功 */
  legacyCopy: (text: string) => boolean
}

/**
 * 优先用 Clipboard API。页面通过局域网 IP 以 HTTP 访问时不是安全上下文，没有这个 API；
 * 嵌入式浏览器则可能拒绝授权，两种情况都退回降级复制。两条路都不可用时抛错，由调用方提示手动复制。
 */
export async function copyTextToClipboard(
  text: string,
  deps: CopyDependencies = browserCopyDependencies(),
): Promise<void> {
  if (deps.clipboardWriteText) {
    try {
      await deps.clipboardWriteText(text)
      return
    } catch (error) {
      console.warn('Clipboard API 复制失败，改用 execCommand', error)
    }
  }
  if (!deps.legacyCopy(text)) {
    throw new Error('浏览器不允许访问剪贴板')
  }
}

function browserCopyDependencies(): CopyDependencies {
  const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
  return {
    clipboardWriteText: clipboard?.writeText ? clipboard.writeText.bind(clipboard) : undefined,
    legacyCopy,
  }
}

/** 用隐藏文本域执行 execCommand，需要文档处于焦点状态。 */
function legacyCopy(text: string): boolean {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', 'readonly')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.select()
  const succeeded = document.execCommand('copy')
  document.body.removeChild(textarea)
  return succeeded
}

/** 后端对请求错误（400）返回了可直接展示的文案时优先使用；服务端异常只给兜底文案，不把内部信息弹给用户。 */
export function requestMessage(error: unknown, fallback: string): string {
  const response = (error as { response?: { status?: number; data?: { message?: unknown } } } | null)?.response
  const message = response?.data?.message
  return response?.status != null && response.status < 500 && typeof message === 'string' && message ? message : fallback
}

export function passwordChangeError(newPassword: string, confirmPassword: string): string {
  if (!newPassword || !confirmPassword) return '请填写新密码和确认新密码'
  if (newPassword.length < 8) return '新密码至少 8 位'
  if (newPassword !== confirmPassword) return '两次输入的新密码不一致'
  return ''
}

export interface LinkNotice {
  type: 'success' | 'info' | 'warning'
  text: string
}

/** 新建账号保存时自动关联企业微信的结果提示 */
export function wecomLinkNotice(link: WecomLinkResult): LinkNotice {
  if (link.status === 'LINKED' && link.userid) {
    return { type: 'success', text: `已自动关联企业微信用户 ${link.userid}` }
  }
  if (link.status === 'SKIPPED') {
    return { type: 'info', text: '未填写手机号或邮箱，没有自动关联企业微信用户' }
  }
  return { type: 'warning', text: '未找到匹配的企业微信成员，请核对手机号或邮箱后编辑账号手工关联' }
}

export function wecomLinkFailure(reason: string): LinkNotice {
  return { type: 'warning', text: `企业微信自动关联未完成：${reason}` }
}

/** 保留镜像已有的资料和离职状态。异步结果只补到仍然绑定同一企微 ID 的账号。 */
export function needsWecomProfile(user: SysUser): boolean {
  return user.status === 'ACTIVE' && !!user.wecomUserid && (!user.wecomActive || user.wecomActive === 'NONE')
}

export function enrichLinkedUsers(users: SysUser[], profiles: WecomCandidate[]): SysUser[] {
  const byUserid = new Map(profiles.map((profile) => [profile.userid, profile]))
  return users.map((user) => {
    const profile = needsWecomProfile(user) && user.wecomUserid && byUserid.get(user.wecomUserid)
    if (!profile) return user
    return {
      ...user,
      departmentNames: profile.departmentNames ?? [],
      position: profile.position,
      wecomActive: 'ACTIVE' as const,
    }
  })
}

/** 账号关联的企微成员在职状态文案。 */
export function wecomActiveLabel(active?: string | null, userid?: string): string {
  if (active === 'ACTIVE') return '在职'
  if (active === 'LEFT') return '已离开'
  return userid ? '已关联' : '-'
}

const SYNC_ACTION_LABELS: Record<string, string> = {
  CREATE: '自动建号',
  DISABLE: '停用账号',
  SUGGEST_LINK: '建议关联',
  MANUAL: '需手工关联',
  WOULD_DISABLE: '触发保护线，未停用',
}

export function syncActionLabel(action: string): string {
  return SYNC_ACTION_LABELS[action] ?? action
}

/** 同步预览或结果的数量摘要；警示（warnings）由页面单独突出显示，不在这里。 */
export function syncSummary(result: WecomSyncResult): string[] {
  const prefix = result.dryRun ? '预览' : '同步完成'
  return [
    `${prefix}：部门 ${result.departmentCount} 个，在职成员 ${result.memberCount} 人`,
    `自动建号 ${result.created} 个，停用账号 ${result.disabled} 个，建议关联 ${result.suggestedLinks} 个`,
  ]
}

/** 服务端对明细有条数上限。建号、停用、建议关联的合计比列出的明细还多，说明明细被截断了。 */
export function syncPreviewTruncated(result: WecomSyncResult): boolean {
  return result.created + result.disabled + result.suggestedLinks > result.preview.length
}

/** 候选成员的一行展示：姓名 · 部门 · 职位，空字段不占位。 */
export function candidateText(candidate: WecomCandidate): string {
  const parts = [candidate.name, candidate.departmentNames?.join('、'), candidate.position]
  return parts.filter(Boolean).join(' · ')
}
