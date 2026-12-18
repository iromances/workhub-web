import type { SysPermission, SysPermissionSortOrder } from '@/types/system'

export const PERMISSION_CODE_PATTERN = /^[a-z0-9][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)+$/
export const ROUTE_PATH_PATTERN = /^\/[A-Za-z0-9_/-]*$/
export const PERMISSION_TYPES = ['DIR', 'MENU', 'BUTTON'] as const
/** 进入权限管理、角色管理的入口及其上级：不能停用、不能删除 */
const PROTECTED_CODES = ['system:permission:view', 'system:role:view']

export interface FlatPermission {
  node: SysPermission
  depth: number
}

export interface CodeDiff {
  added: string[]
  removed: string[]
}

export interface PermissionForm {
  permissionType: string
  permissionCode: string
  permissionName: string
  parentCode: string
  routePath: string
  visible: boolean
  sortOrder?: number
  remark: string
}

export interface ParentOption {
  permissionCode: string
  permissionName: string
  /** 不能作为上级的节点只为保留层级而展示 */
  ineligible: boolean
  children?: ParentOption[]
}

function nodesOf(tree: unknown): SysPermission[] {
  return Array.isArray(tree) ? tree : []
}

/** 先序扁平化，depth 是层级：0 为顶层。 */
export function flattenPermissionTree(tree: SysPermission[]): FlatPermission[] {
  const rows: FlatPermission[] = []
  const walk = (nodes: unknown, depth: number) => {
    for (const node of nodesOf(nodes)) {
      rows.push({ node, depth })
      walk(node.children, depth + 1)
    }
  }
  walk(tree, 0)
  return rows
}

/** 编码 → 自身加全部下级。 */
export function descendantsOf(tree: SysPermission[]): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const walk = (node: SysPermission): string[] => {
    const codes = [node.permissionCode]
    for (const child of nodesOf(node.children)) {
      for (const code of walk(child)) {
        if (!codes.includes(code)) codes.push(code)
      }
    }
    result.set(node.permissionCode, codes)
    return codes
  }
  for (const node of flattenPermissionTree(tree)) {
    if (!result.has(node.node.permissionCode)) walk(node.node)
  }
  return result
}

/** 编码 → 自身加全部上级。 */
export function ancestorsOf(tree: SysPermission[]): Map<string, string[]> {
  const result = new Map<string, string[]>()
  const walk = (nodes: unknown, trail: string[]) => {
    for (const node of nodesOf(nodes)) {
      const codes = [node.permissionCode, ...trail]
      result.set(node.permissionCode, codes)
      walk(node.children, [node.permissionCode, ...trail])
    }
  }
  walk(tree, [])
  return result
}

export function findPermission(tree: SysPermission[], code: string): SysPermission | undefined {
  return flattenPermissionTree(tree).find((row) => row.node.permissionCode === code)?.node
}

/** 树里满足条件的编码；types 限定类型，enabledOnly 只取启用的节点。 */
export function treeCodes(
  tree: SysPermission[],
  options: { types?: readonly string[]; enabledOnly?: boolean } = {},
): string[] {
  return flattenPermissionTree(tree)
    .filter((row) => !options.types || options.types.includes(row.node.permissionType))
    .filter((row) => !options.enabledOnly || row.node.enabled)
    .map((row) => row.node.permissionCode)
}

/**
 * 勾选或取消一个单元格后的授权预览，与服务端口径一致：
 * 勾选补上全部上级，取消清掉全部下级；不在树里的历史编码原样保留。
 */
export function previewToggle(tree: SysPermission[], codes: string[], code: string, granted: boolean): string[] {
  const selected = new Set(Array.isArray(codes) ? codes : [])
  const closure = granted ? ancestorsOf(tree).get(code) : descendantsOf(tree).get(code)
  for (const item of closure ?? [code]) {
    if (granted) {
      selected.add(item)
    } else {
      selected.delete(item)
    }
  }
  return [...selected]
}

/** 树内全部启用的编码：全量替换只在这些编码上进行。 */
export function enabledTreeCodes(tree: SysPermission[]): string[] {
  return treeCodes(tree, { enabledOnly: true })
}

/** 列头批量操作的目标集合：全选取树内全部启用编码，仅查看权限只取目录与菜单。 */
export function bulkTargetCodes(tree: SysPermission[], action: 'all' | 'view'): string[] {
  return treeCodes(tree, action === 'all' ? { enabledOnly: true } : { types: ['DIR', 'MENU'], enabledOnly: true })
}

/** 从其他角色复制：只复制树内启用的编码，源角色里树外的历史编码不带过来。 */
export function copyTargetCodes(tree: SysPermission[], sourceCodes: unknown): string[] {
  const enabled = new Set(treeCodes(tree, { enabledOnly: true }))
  return (Array.isArray(sourceCodes) ? sourceCodes : []).filter((code) => enabled.has(code))
}

export function diffCodes(before: string[], after: string[]): CodeDiff {
  const old = new Set(before)
  const next = new Set(after)
  return {
    added: [...next].filter((code) => !old.has(code)),
    removed: [...old].filter((code) => !next.has(code)),
  }
}

/** 全量替换后的角色授权：服务端只替换启用权限点上的授权，树外与停用的编码沿用原值。 */
export function mergeReplacedCodes(previous: string[], enabledCodes: string[], replaced: string[]): string[] {
  const enabled = new Set(enabledCodes)
  const merged = new Set([...previous.filter((code) => !enabled.has(code)), ...replaced])
  return [...merged]
}

/** 关键字过滤：命中的行连同它的上级和下级一起保留，层级不断裂。 */
export function filterRows(rows: FlatPermission[], keyword: string): FlatPermission[] {
  const text = keyword.trim().toLowerCase()
  if (!text) {
    return rows
  }
  const matched = new Set<string>()
  for (const row of rows) {
    if (row.node.permissionName.toLowerCase().includes(text) || row.node.permissionCode.toLowerCase().includes(text)) {
      matched.add(row.node.permissionCode)
    }
  }
  const keep = new Set<string>()
  const ancestors: string[] = []
  for (const row of rows) {
    ancestors.length = row.depth
    const code = row.node.permissionCode
    if (matched.has(code)) {
      keep.add(code)
      for (const ancestor of ancestors) {
        keep.add(ancestor)
      }
    } else if (ancestors.some((ancestor) => matched.has(ancestor))) {
      keep.add(code)
    }
    ancestors.push(code)
  }
  return rows.filter((row) => keep.has(row.node.permissionCode))
}

export function isProtectedNode(tree: SysPermission[], code: string): boolean {
  // 受保护的是两个入口本身加上它们的全部上级
  return PROTECTED_CODES.some((entry) => (ancestorsOf(tree).get(entry) ?? [entry]).includes(code))
}

/**
 * 表单校验，错误文案与后端一致。返回第一条错误，合法时返回空字符串。
 */
export function validatePermissionForm(tree: SysPermission[], form: PermissionForm, editing: boolean): string {
  const type = form.permissionType.trim().toUpperCase()
  if (!(PERMISSION_TYPES as readonly string[]).includes(type)) {
    return '权限类型不正确'
  }
  const code = form.permissionCode.trim()
  if (!editing && (code.length > 128 || !PERMISSION_CODE_PATTERN.test(code))) {
    return '权限编码格式不正确'
  }
  if (!editing && findPermission(tree, code)) {
    return '权限编码已存在'
  }
  const name = form.permissionName.trim()
  if (!name) {
    return '权限名称不能为空'
  }
  if (name.length > 128) {
    return '权限名称过长'
  }
  const parentCode = form.parentCode?.trim() ?? ''
  const parent = parentCode ? findPermission(tree, parentCode) : undefined
  if (parentCode) {
    if (parentCode === code || (descendantsOf(tree).get(code) ?? []).includes(parentCode)) {
      return '上级不能是自身或下级'
    }
    if (!parent) {
      return '上级权限点不存在'
    }
  }
  if (type === 'BUTTON' && parent?.permissionType !== 'MENU') {
    return '按钮只能挂在菜单下'
  }
  if (type === 'MENU' && parent && parent.permissionType !== 'DIR') {
    return '菜单的上级只能是目录'
  }
  if (type === 'DIR' && parent && parent.permissionType !== 'DIR') {
    return '目录的上级只能是目录'
  }
  if (type === 'MENU') {
    const route = form.routePath.trim()
    if (!route) {
      return '菜单必须填写路由'
    }
    if (route.length > 255 || !ROUTE_PATH_PATTERN.test(route)) {
      return '路由格式不正确'
    }
    if (form.visible) {
      const taken = flattenPermissionTree(tree).find(
        (row) =>
          row.node.permissionCode !== code
          && row.node.routePath === route
          && row.node.enabled
          && row.node.visible !== false,
      )
      if (taken) {
        return `该路由已被菜单「${taken.node.permissionName}」使用`
      }
    }
  }
  if (form.remark.trim().length > 255) {
    return '备注过长'
  }
  return ''
}

/** 上级下拉的选项树：可选的是符合层级规则的节点，其余节点只为保留层级并置灰。 */
export function eligibleParents(tree: SysPermission[], type: string, selfCode = ''): ParentOption[] {
  const excluded = new Set(selfCode ? [selfCode, ...(descendantsOf(tree).get(selfCode) ?? [])] : [])
  const wanted = type === 'BUTTON' ? 'MENU' : 'DIR'
  const build = (nodes: unknown): ParentOption[] =>
    nodesOf(nodes)
      .filter((node) => !excluded.has(node.permissionCode))
      .map((node) => ({
        permissionCode: node.permissionCode,
        permissionName: node.permissionName,
        ineligible: node.permissionType !== wanted,
        children: build(node.children),
      }))
      .filter((option) => !option.ineligible || option.children?.length)
  return build(tree)
}

export function swapSortOrders(tree: SysPermission[], code: string, direction: -1 | 1): SysPermissionSortOrder[] | null {
  const rows = flattenPermissionTree(tree)
  const index = rows.findIndex((row) => row.node.permissionCode === code)
  if (index < 0) {
    return null
  }
  const parentCode = rows[index].node.parentCode
  const siblings = rows.filter((row) => row.depth === rows[index].depth && row.node.parentCode === parentCode)
  const position = siblings.findIndex((row) => row.node.permissionCode === code)
  const target = siblings[position + direction]
  if (!target) {
    return null
  }
  const current = rows[index].node.sortOrder ?? 0
  const neighbour = target.node.sortOrder ?? 0
  return [
    { permissionCode: code, sortOrder: neighbour },
    { permissionCode: target.node.permissionCode, sortOrder: current },
  ]
}
