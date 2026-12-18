import type { MenuItem, MenuLeaf } from '@/types/menu'

export const MCP_MENU_PATH = '/system/mcp-resources'

const MCP_MENU_ITEM: MenuItem = { key: 'system-mcp-resources', label: 'MCP', path: MCP_MENU_PATH, injected: true }

/**
 * 后端菜单树 → 侧边栏项。前端没有对应路由的菜单不显示，目录按处理后的子项决定去留；
 * 只有 MCP 个人令牌自助资格的账号，菜单树里没有 MCP 项，按 canEnter 补一个入口。
 * menus 缺失或不是数组时返回空数组。
 */
export function buildSidebarMenus(
  menus: unknown,
  hasRoute: (path: string) => boolean,
  canEnterMcp: boolean,
): MenuItem[] {
  const items = pruneMenus(menus, hasRoute)
  return canEnterMcp && !containsPath(items, MCP_MENU_PATH) ? injectMcpEntry(items) : items
}

/** 侧边栏里可以点开的叶子菜单，按显示顺序。 */
export function flattenMenuLeaves(items: MenuItem[]): MenuLeaf[] {
  const leaves: MenuLeaf[] = []
  for (const item of items) {
    if (item.children?.length) {
      leaves.push(...flattenMenuLeaves(item.children))
    } else if (item.path) {
      leaves.push({ ...item, path: item.path })
    }
  }
  return leaves
}

function pruneMenus(value: unknown, hasRoute: (path: string) => boolean): MenuItem[] {
  if (!Array.isArray(value)) {
    return []
  }
  const result: MenuItem[] = []
  for (const raw of value) {
    if (!isMenuLike(raw)) {
      continue
    }
    const children = pruneMenus(raw.children, hasRoute)
    if (children.length) {
      result.push({ key: raw.key, label: raw.label, children })
    } else if (typeof raw.path === 'string' && raw.path && hasRoute(raw.path)) {
      result.push({ key: raw.key, label: raw.label, path: raw.path })
    }
  }
  return result
}

function injectMcpEntry(items: MenuItem[]): MenuItem[] {
  // 挂在系统管理目录的最后；菜单树里没有系统管理时作为顶层入口
  const index = items.findIndex((item) => item.children?.some((child) => child.path?.startsWith('/system/')))
  if (index < 0) {
    return [...items, MCP_MENU_ITEM]
  }
  return items.map((item, position) =>
    position === index ? { ...item, children: [...(item.children ?? []), MCP_MENU_ITEM] } : item,
  )
}

function containsPath(items: MenuItem[], path: string): boolean {
  return items.some((item) => item.path === path || containsPath(item.children ?? [], path))
}

function isMenuLike(value: unknown): value is MenuItem {
  return Boolean(value) && typeof value === 'object'
    && typeof (value as MenuItem).key === 'string'
    && typeof (value as MenuItem).label === 'string'
}
