import type { MenuItem, MenuLeaf } from '@/types/menu'

/**
 * 后端菜单树 → 侧边栏项。前端没有对应路由的菜单不显示，目录按处理后的子项决定去留。
 * menus 缺失或不是数组时返回空数组。
 */
export function buildSidebarMenus(menus: unknown, hasRoute: (path: string) => boolean): MenuItem[] {
  return pruneMenus(menus, hasRoute)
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

/** 目录地址按当前账号实际可见的子菜单落地，不能假设账号有监测或需求清单权限。 */
export function directoryLandingPath(menus: unknown, directory: string, canOpen: (path: string) => boolean): string {
  const root = buildSidebarMenus(menus, canOpen).find((menu) => menu.key === directory)
  return flattenMenuLeaves(root?.children ?? [])[0]?.path ?? '/403'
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

function isMenuLike(value: unknown): value is MenuItem {
  return Boolean(value) && typeof value === 'object'
    && typeof (value as MenuItem).key === 'string'
    && typeof (value as MenuItem).label === 'string'
}
