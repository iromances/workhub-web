/** 企业微信登录用到的纯函数：回调参数解析、登录前目标路径的安全校验和小段会话存储。 */

const REMEMBERED_REDIRECT_KEY = 'workhub_wecom_login_redirect'

export interface WecomCallbackParams {
  code?: string
  state?: string
  error?: string
}

/** 从企微跳回回调页时带的查询参数里取出登录凭证；没有的字段为 undefined。 */
export function parseWecomCallback(query: Record<string, unknown>): WecomCallbackParams {
  return {
    code: text(query.code),
    state: text(query.state),
    error: text(query.error ?? query.error_description),
  }
}

/** 回调参数不完整时返回给用户看的原因，参数齐全返回空串。 */
export function callbackProblem(params: WecomCallbackParams): string {
  if (params.error) {
    return `企业微信登录没有完成（${params.error}），请重新发起登录`
  }
  if (!params.code || !params.state) {
    return '企业微信没有返回登录凭证，请重新发起企业微信登录'
  }
  return ''
}

/** 登录成功后只跳回站内路径：以 / 开头、不是 // 开头，也不是登录页自身。 */
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return '/'
  }
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login/wecom')) {
    return '/'
  }
  return value
}

/** 跳去企微之前记下登录前的页面；回调页是整页跳转回来的，路由里的 redirect 带不过去。 */
export function rememberRedirect(value: unknown, storage: Storage | undefined = browserStorage()): void {
  if (!storage) {
    return
  }
  try {
    storage.setItem(REMEMBERED_REDIRECT_KEY, safeRedirect(value))
  } catch {
    // 隐私模式等场景下存储不可用，登录后回到首页即可。
  }
}

/** 取出并清除登录前记下的页面，没有记录时回到首页。 */
export function takeRememberedRedirect(storage: Storage | undefined = browserStorage()): string {
  if (!storage) {
    return '/'
  }
  try {
    return safeRedirect(storage.getItem(REMEMBERED_REDIRECT_KEY))
  } finally {
    storage.removeItem(REMEMBERED_REDIRECT_KEY)
  }
}

function browserStorage(): Storage | undefined {
  return typeof sessionStorage === 'undefined' ? undefined : sessionStorage
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}
