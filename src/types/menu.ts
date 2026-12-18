export interface MenuItem {
  key: string
  label: string
  /** 菜单路由；目录没有路由 */
  path?: string
  /** 由前端补充的入口（如 MCP 个人令牌自助），不是后端菜单树里的节点 */
  injected?: boolean
  children?: MenuItem[]
}

/** 可以点开的叶子菜单，一定有路由 */
export type MenuLeaf = MenuItem & { path: string }
