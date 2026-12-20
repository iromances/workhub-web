import type { RouteLocationNormalized, Router } from 'vue-router'

/**
 * 界面风格（REQ-447e8c6a）：登录后的页面有两套皮肤，「枢纽」是新做的，「经典」是原来的。
 * 偏好存在浏览器本地；枢纽的样式规则全部挂在 <html data-style="hub"> 之下，这个模块只负责维护这个属性。
 * 这里是纯逻辑，不依赖组件，方便用 node --test 直接断言。
 */
export type UiStyle = 'hub' | 'classic'

export const UI_STYLE_STORAGE_KEY = 'workhub_ui_style'
export const UI_STYLE_ATTRIBUTE = 'data-style'
/** 没做过选择时默认进入枢纽 */
export const DEFAULT_UI_STYLE: UiStyle = 'hub'
/**
 * 不套外壳的独立页面：登录、企微回调、MCP 授权。这些页面不带风格属性，两种选择下外观都不变。
 * index.html 的内联脚本在应用加载之前就要做同一个判断，用的是同一个正则（tests/ui-style.test.mjs 核对两处一致）。
 */
export const STANDALONE_PATH_PATTERN = /^\/(login(\/|$)|oauth\/authorize(\/|$)|mcp\/approvals\/)/

interface StyleRoot {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

/** 只有 'classic' 和 'hub' 是合法值，其余（没存、存坏了、大小写不对）一律按默认值 */
export function normalizeUiStyle(value: unknown): UiStyle {
  return value === 'classic' || value === 'hub' ? value : DEFAULT_UI_STYLE
}

export function readUiStyle(storage?: Pick<Storage, 'getItem'>): UiStyle {
  try {
    return normalizeUiStyle((storage ?? window.localStorage).getItem(UI_STYLE_STORAGE_KEY))
  } catch {
    // 浏览器禁用了存储时读不到，按默认的枢纽处理
    return DEFAULT_UI_STYLE
  }
}

export function writeUiStyle(style: UiStyle, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.localStorage).setItem(UI_STYLE_STORAGE_KEY, normalizeUiStyle(style))
  } catch {
    // 写不进去时本次切换仍然生效，刷新后回到默认值
  }
}

/** 把风格写到 <html> 上；传 null 表示当前不在外壳里，把属性摘掉 */
export function applyUiStyle(style: UiStyle | null, root: StyleRoot = document.documentElement): void {
  if (style) {
    root.setAttribute(UI_STYLE_ATTRIBUTE, normalizeUiStyle(style))
  } else {
    root.removeAttribute(UI_STYLE_ATTRIBUTE)
  }
}

/** 布局路由（src/router/index.ts 里带 meta.shell 的那条）及其子路由就是「登录后的页面」 */
export function isShellRoute(route: Pick<RouteLocationNormalized, 'matched'>): boolean {
  return route.matched.some((record) => record.meta.shell === true)
}

/** 每次路由切换后告诉回调当前是否在登录后的页面里，由调用方决定给 <html> 带上还是摘掉风格属性 */
export function syncUiStyleWithRouter(router: Router, apply: (inShell: boolean) => void): void {
  router.afterEach((to) => {
    apply(isShellRoute(to))
  })
}

/** 别的标签页里切了风格时同步过来；摘掉了存储键按默认值处理 */
export function watchUiStyleStorage(onChange: (style: UiStyle) => void): void {
  window.addEventListener('storage', (event) => {
    if (event.key === UI_STYLE_STORAGE_KEY) {
      onChange(normalizeUiStyle(event.newValue))
    }
  })
}
