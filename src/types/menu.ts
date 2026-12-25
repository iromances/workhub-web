export interface MenuItem {
  key: string
  label: string
  /** 菜单路由；目录没有路由 */
  path?: string
  children?: MenuItem[]
}

/** 可以点开的叶子菜单，一定有路由 */
export type MenuLeaf = MenuItem & { path: string }
