import http from './http'
import type { ApiResponse } from '@/types/http'
import type { Receipt } from '@/types/agentCollaboration'

const root = '/agent-collaboration/'
export async function readCollaboration<T>(path:string, params?:Record<string,unknown>) {
  const { data } = await http.get<ApiResponse<T>>(root + path, { params })
  if (data.code !== 0) throw new Error(data.message)
  return data.data
}

export async function writeCollaboration(path:string, body:object, method:'post'|'put'='post',impactKey?:string) {
  const { data } = await http.request<ApiResponse<Receipt>>({ url:root + path, method, data:body, headers:impactKey?{'X-Impact-Key':impactKey}:undefined })
  if (data.code !== 0) throw new Error(data.message)
  return data.data
}

/**
 * A2A 委派授权、委派记录与对端的「允许数字员工委派」（REQ-79894896）。读取沿用 readCollaboration 与 readPage；
 * 写入按契约返回授权清单、委派记录或通用回执，所以类型由调用方给出。服务端拒绝时带着 message 抛出，页面原样提示。
 */
export async function writeA2a<T>(path:string, body:object, method:'post'|'put'|'delete'='post'):Promise<T> {
  const { data } = await http.request<ApiResponse<T>>({ url:root + path, method, data:body })
  if (data.code !== 0) throw new Error(data.message)
  return data.data
}

// 选择器和复合页面需要整个授权集合。分页期间权限或顺序变化时丢弃整批结果。
export async function readRows<T extends unknown[]>(path:string, params:Record<string,unknown>={}) {
  type Batch={items:T;total:number;page:number;size:number}
  const first=await readCollaboration<Batch|T>(path,params)
  if(Array.isArray(first)) return first as T
  const rows=[...first.items]
  const changed=()=>new Error('列表或权限已变化，请刷新')
  if(rows.length<first.total) {
    if(!first.size || first.page!==1) throw changed()
    const pages=[first]
    for(let page=2;page<=Math.ceil(first.total/first.size);page++) {
      const next=await readCollaboration<Batch>(path,{...params,size:first.size,page})
      if(next.total!==first.total || next.page!==page || next.size!==first.size) throw changed()
      pages.push(next)
      rows.push(...next.items)
    }
    // 仅完整选择器需要合并。末页读完后逐页重验，包括中间页等量换入换出。
    for (const batch of pages) {
      const check=await readCollaboration<Batch>(path,{...params,page:batch.page,size:first.size})
      if(check.page!==batch.page || check.size!==first.size || check.total!==first.total ||
          JSON.stringify(check.items)!==JSON.stringify(batch.items)) throw changed()
    }
  }
  const ids=rows.map(x=>(x as {id?:string}).id).filter(Boolean)
  if(rows.length!==first.total || new Set(ids).size!==ids.length) throw changed()
  return rows as T
}

export async function stopImpact(path:string,version:number) {
  const p=await readCollaboration<{version:number;pending:number;running:number;unsettled:number;future_window:number;impactKey:string}>(path+'/impact')
  if(p.version!==version || !p.impactKey) throw new Error('预览版本失效')
  return {key:p.impactKey,text:'当前可见范围内，未结待办 '+p.pending+' 项，其中在途执行 '+p.running+
    ' 项，未决回执 '+p.unsettled+' 项，未来计划窗口 '+p.future_window+' 个。原定时保持不变，在途执行和回执需继续核对。'}
}


// 原试验版本返回数组时只展示当前页。新版分页响应不与上次请求的数据合并。
export async function readPage<T>(path:string,page:number,params:Record<string,unknown>={}) {
  type Batch={items:T[];total:number;page:number;size:number}
  const data=await readCollaboration<Batch|T[]>(path,{...params,page,size:20})
  if(Array.isArray(data)) return {items:data.slice((page-1)*20,page*20),page,size:20,total:data.length}
  if(data.page!==page || data.size!==20 || data.items.length!==Math.min(20,Math.max(0,data.total-20*(page-1))))
    throw new Error('分页或授权已变化，请刷新')
  return data
}
