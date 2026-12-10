import type { RouteLocationMatched } from 'vue-router'

/**
 * 布局内页面的 KeepAlive 缓存键：取布局下第一层路由的路径模式。
 * 同一菜单下可能是不同组件（数字员工列表 /agents 与工位 /agents/:agentId 共用菜单 /agents），
 * 按菜单作键会让它们共用缓存项；按路由模式作键时，其余页面的键仍与各自菜单路径一致。
 */
export function layoutViewKey(matched: RouteLocationMatched[], fallback: string): string {
  return matched[1]?.path || fallback
}
