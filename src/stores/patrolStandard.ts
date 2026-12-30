import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { fetchSeverityStandard, updateSeverityStandard } from '@/api/patrol'
import type { PatrolSeverityStandard } from '@/types/patrol'
import { useAuthStore } from './auth'

/** 多个悬浮层合用同一个在途请求。主动打开标准时刷新，保存成功立即更新当前页面。 */
export const usePatrolStandardStore = defineStore('patrolStandard', () => {
  const auth = useAuthStore()
  const current = shallowRef<PatrolSeverityStandard>()
  const loading = ref(false)
  const failed = ref(false)
  let pending: Promise<void> | undefined
  let fetchedAt = 0

  watch(() => auth.token, () => {
    current.value = undefined
    pending = undefined
    failed.value = loading.value = false
    fetchedAt = 0
  }, { flush: 'sync' })

  function accept(value: PatrolSeverityStandard) {
    if (current.value && current.value.revision > value.revision) return
    current.value = value
    failed.value = false
    fetchedAt = Date.now()
  }

  function load(force = false) {
    if (pending) return pending
    if (!force && current.value && Date.now() - fetchedAt < 30_000) return Promise.resolve()
    failed.value = false
    loading.value = true
    const request = fetchSeverityStandard().then(data => {
      if (pending === request) accept(data)
    }).catch(() => {
      if (pending === request) {
        current.value = undefined
        failed.value = true
      }
    }).finally(() => {
      if (pending === request) {
        loading.value = false
        pending = undefined
      }
    })
    pending = request
    return request
  }

  async function publish(draft: PatrolSeverityStandard) {
    const token = auth.token
    const saved = await updateSeverityStandard(draft)
    if (auth.token === token) {
      pending = undefined
      loading.value = false
      accept(saved)
    }
    return saved
  }

  return { current, loading, failed, load, publish }
})
