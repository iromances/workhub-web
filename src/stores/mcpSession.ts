import { computed, reactive, ref, shallowRef, watch, type Ref } from 'vue'

import type { McpPersonalTokenContext } from '@/types/mcp'

// 仅缓存当前登录会话的自助资格，不向普通用户授予资源查看权限，也不存储令牌。
export function useMcpSession(
  session: Ref<string>,
  canViewResources: Ref<boolean>,
  fetchContext: () => Promise<McpPersonalTokenContext>,
) {
  const context = shallowRef<McpPersonalTokenContext | null>(null)
  const failed = ref(false)
  let pending: Promise<void> | undefined

  watch(session, () => {
    pending = undefined
    context.value = null
    failed.value = false
  }, { flush: 'sync' })

  function refresh() {
    if (!session.value) return Promise.resolve()
    if (pending) return pending
    failed.value = false
    const request = fetchContext().then((data) => {
      if (pending === request) context.value = data
    }).catch(() => {
      // 更新状态失败时保留已打开的面板，避免丢失只展示一次的新令牌。
      if (pending === request) failed.value = true
    }).finally(() => {
      if (pending === request) pending = undefined
    })
    pending = request
    return request
  }

  const canEnter = computed(() => canViewResources.value
    || Boolean(context.value?.hasTokens || context.value?.clientTiers.length))

  return reactive({ context, failed, refresh, canViewResources, canEnter })
}
