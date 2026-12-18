import type { SysPermission } from '@/types/system'

export function canDisplayRolePermissions(tree: SysPermission[], codes: string[]): boolean {
  if (!Array.isArray(tree) || tree.length === 0 || !Array.isArray(codes)) return false
  const missing = new Set(codes)
  function visit(node: SysPermission) {
    missing.delete(node.permissionCode)
    node.children?.forEach(visit)
  }
  tree.forEach(visit)
  return missing.size === 0
}

export function sameRolePermissions(left: string[], right: string[]): boolean {
  const expected = new Set(left)
  return expected.size === new Set(right).size && right.every(code => expected.has(code))
}

// 父菜单自身就是一项权限。只对本次手动操作补齐上级或移除下级，回显时不推断授权。
export function changeRolePermission(
  tree: SysPermission[],
  selectedCodes: string[],
  changedCode: string,
  checked: boolean,
): string[] {
  const selected = new Set(selectedCodes)

  function removeBranch(node: SysPermission) {
    selected.delete(node.permissionCode)
    node.children?.forEach(removeBranch)
  }

  function change(node: SysPermission): boolean {
    if (node.permissionCode === changedCode) {
      if (checked) selected.add(node.permissionCode)
      else removeBranch(node)
      return true
    }
    if (!node.children?.some(change)) return false
    if (checked) selected.add(node.permissionCode)
    return true
  }

  tree.some(change)
  return [...selected]
}
