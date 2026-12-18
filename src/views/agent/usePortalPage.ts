import { inject, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { readPage } from '@/api/agentCollaboration'

// 每个列表独立取页。请求启动时立即清空旧内容，迟到的响应不能跨团队或身份提交。
export function usePortalPage<T>(source:()=>{path:string;params?:Record<string,unknown>}|undefined) {
  const rows=shallowRef<T[]>([])
  const total=ref(0), page=ref(1), error=ref(false), loading=ref(false)
  const invalidate=inject<()=>void>('invalidateCollaboration')
  let epoch=0
  async function fetchPage(target=1) {
    const seq=++epoch
    const query=source()
    error.value=false
    loading.value=!!query
    rows.value=[]
    total.value=0
    page.value=target
    if(!query) return
    try {
      const data=await readPage<T>(query.path,target,query.params)
      if(seq!==epoch) return
      if(!data.items.length && target>1) {
        if(!data.total && invalidate) return invalidate()
        return void fetchPage()
      }
      rows.value=data.items
      total.value=data.total
    } catch {
      if(seq===epoch) {
        if(target>1 && invalidate) return invalidate()
        error.value=true
      }
    } finally {
      if(seq===epoch) loading.value=false
    }
  }
  watch(source,()=>void fetchPage(),{immediate:true,flush:'sync'})
  onScopeDispose(()=>{epoch++})
  return {rows,total,page,error,loading,fetchPage}
}
