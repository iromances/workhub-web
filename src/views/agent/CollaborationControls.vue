<script setup lang="ts">
import OrganizationChanges from './OrganizationChanges.vue'
import { inject, ref, shallowRef, watch, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PortalPager from './PortalPager.vue'
import { usePortalPage } from './usePortalPage'
import { scopeText } from './agentOrganization'
import { delegationRecoverable, delegationStatusLabels, delegationStatuses, delegationSummary, delegationTagType, emptyGrantForm, grantCreateRequest, grantFields, grantFormFromView, grantModeLabels, grantTextPending, grantUpdateRequest, intentKeys, modeLabels, newRequestKey, peerDelegationRequest, recoverRequest, recoverTaskIdError } from './agentA2a'
import type { GrantForm } from './agentA2a'
import { errorText, localTime } from './agentPresentation'
import { readCollaboration as readOne, writeA2a, writeCollaboration as write } from '@/api/agentCollaboration'
import type { AgentOptions } from '@/types/agent'
import type { A2aDelegationView, A2aGrantView } from '@/types/agentA2a'
import type { Capability, Scope, Team } from '@/types/agentCollaboration'
import http from '@/api/http'

interface Peer { differences?:{label:string;before:string;after:string;changed:boolean}[]; inspections?:{checkedAt:string;accepted:boolean;cardVersion:string}[]; id:string; teamId:string; alias:string; version:number; enabled:boolean; cardHash?:string; tenant:string; failures:number; reviewRequired:boolean; canRestore:boolean; endpointChanged:boolean; pendingCard?:string; protocolVersion:string; delegationEnabled?:boolean }
const titles:Record<string,string>={
  SUCCEEDED:'执行成功',FAILED:'执行失败',FINISH:'完成执行',CREATED:'已创建',DELIVERED:'已交付',WAITING:'待处理',DISPATCH:'派发',START:'开始执行',QUEUED:'已排队',CREATE_TEAM:'新建团队',UPDATE_TEAM:'变更团队',CREATE_ITEM:'派发事项',DIGEST:'生成日报',MANUAL:'转人工',TERMINAL_CONFLICT:'终态冲突',EXPORT:'导出',ASSIST_REQUEST:'申请协助',REVIEWED:'已复查',PEER_PAUSED:'暂停连接',FIVE_FAILURES:'连续失败五次',ZONE:'组织时区',READY:'已就绪',APPLIED:'已执行',CHANGE:'治理申请',CANCELED:'已取消',
  MISSED:'漏检',WRONG_RETURN:'错误退回',EFFECTIVE:'有效补查',INSUFFICIENT:'证据不足',ACCEPTED:'通过',RETURNED:'退回',REVIEWS:'报告复查',REVIEW:'复查',NORMAL:'常规',GUARANTEED:'保障',ACTIVE:'办理中',OK:'完成',ASSIGN:'事项指派',ASSIST:'跨团队协助',REMOTE:'远端委派',REMOTE_SEND:'远端发送',PENDING:'待审批',APPROVED:'已批准',REJECTED:'已驳回',CONSUMED:'已执行',EXPIRED:'已过期',APPROVE:'批准',REJECT:'驳回'}
const person=(x:string)=>x.length>30?'成员 '+x.slice(0,8):x
interface Approval { canDecide?:boolean;beforeText?:string;afterText?:string;reason?:string;currentVersion?:number; team:string;steps?:{actor:string;reason:string;decision:string;step_no:number}[]; id:string; version:number; levels:number; applicant:string; status:string; frozenHash:string; action:string; expiresAt:string }
interface Quality { due:number; onTime:number; percent:number|null; median:number|null; p95:number|null; backlog:number[] }
interface Sample { id:string; artifactId:string; itemId:string; version:number; stratum:string; decision:string|null }
interface Impact {team_id:string;batch_id:string;stratum:string;chosen:number;candidates:number;reviewed:number;missed:number;effective:number;wrong_return:number;insufficient:number}
const columns:Record<string,string>={id:'记录号',trace_id:'追踪号',item_id:'事项号',action_code:'操作',version:'版本',outcome:'结果',created_at:'记录时间'}
function cell(k:string,v:unknown) {
  if(v==null) return '—'
  const x=String(v)
  if(k==='created_at') return new Date(x).toLocaleString('zh-CN',{hour12:false})
  return (k==='id'||k.endsWith('_id'))?x.slice(0,8):titles[x] || x
}
interface Assist { requirements?:string[]; id:string; version:number; teamId:string; summary:string; expiresAt:string }
const props = defineProps<{section:string;teams:Team[];operate:boolean;cap:Capability}>()
const emit = defineEmits<{ saved:[] }>()
// 范围里的业务线写「名称（编码）」：对照由协作工作台提供，没有时范围仍是「编码/环境」。
const lineScopes = inject<Ref<AgentOptions['scopes']>>('agentLineScopes', ref<AgentOptions['scopes']>([]))
const scopeLine=(scope:Scope)=>scopeText(scope.businessLineCode,scope.environmentCode,lineScopes.value)
const quality = ref<Quality>()
const teamId = ref(''), alias = ref(''), message = ref('')
const busy = ref(false)
const sampleMonth=ref('')
const sampleTeam=()=>props.teams.find(t=>t.id===teamId.value && t.myGrants.some(g=>g.actions.includes('SAMPLE') && g.actions.includes('GOVERN')))
interface Policy { team_id:string; line_code:string; env_code:string; action_code:string; version:number; levels:number; valid_until:string }
const policyAction=ref('ASSIST'), levels=ref(1), policyVersion=ref(0), policyUntil=ref<Date>()
const grantIndex=ref<number>()
const grants=()=>props.teams.find(t=>t.id===teamId.value)?.myGrants.filter(g=>g.actions.includes('GOVERN')) || []
async function publish() {
  const grant=grants()[grantIndex.value??-1]
  if (!grant || !policyUntil.value) return
  await submit('policies',{expectedVersion:policyVersion.value,teamId:teamId.value,scope:grant.scope,
    action:policyAction.value,levels:levels.value,validUntil:policyUntil.value.toISOString()},'确认发布审批策略？旧版待执行审批会失效。')
}
const canExport = () => props.teams.some(t=>t.myGrants.some(g=>g.actions.includes('EXPORT') && g.actions.includes('AUDIT')))
const approvalsList=usePortalPage<Approval>(()=>props.section==='governance' ? {path:'approvals'} : undefined)
const approvals=approvalsList.rows
const rowsList=usePortalPage<Record<string,unknown>>(()=>props.section==='governance' ? {path:'audit'} : undefined)
const rows=rowsList.rows
const impactsList=usePortalPage<Impact>(()=>props.section==='governance' ? {path:'samples/impact'} : undefined)
const impacts=impactsList.rows
const policiesList=usePortalPage<Policy>(()=>props.section==='governance' ? {path:'policies'} : undefined)
const policies=policiesList.rows
const samplesList=usePortalPage<Sample>(()=>props.section==='governance' ? {path:'samples'} : undefined)
const samples=samplesList.rows
const assistsList=usePortalPage<Assist>(()=>props.section==='inbox' ? {path:'assists'} : undefined)
const assists=assistsList.rows
const peersList=usePortalPage<Peer>(()=>props.section==='peers' ? {path:'peers'} : undefined)
const peers=peersList.rows
let epoch = 0
watch([()=>props.section,teamId],async()=>{
  const seq=++epoch
  message.value=''
  quality.value=undefined
  if(props.section!=='governance' || !teamId.value) return
  try {
    const value=await readOne<Quality>('quality',{teamId:teamId.value})
    if(seq===epoch) quality.value=value
  } catch { if(seq===epoch) message.value='无法读取当前数据，请核对权限' }
},{flush:'sync'})
watch(teamId,()=>{grantIndex.value=undefined;policyVersion.value=0;sampleMonth.value=''})
async function submit(path:string,data:object,title:string,method:'post'|'put'='post') {
  if (busy.value) return
  busy.value=true
  try {
    await ElMessageBox.confirm(title,'确认处理')
    await write(path,{...data,requestKey:crypto.randomUUID()},method)
    emit('saved')
  } catch (e) {
    if (typeof e!=='string') {
      ElMessage.error('操作未完成，请核对权限、版本或核验记录')
      emit('saved')
    }
  } finally { busy.value=false }
}
async function peer(p:Peer,verify=false) {
  await submit('peers/'+p.id+(verify?'/verify':''),{alias:p.alias,teamId:p.teamId,expectedVersion:p.version,enabled:!verify&&!p.enabled},
    verify?'核验该测试连接的身份与卡片？':p.enabled?'暂停新增派发？未决任务仍需核对。':'启用已核验的隔离连接？',verify?'post':'put')
}
async function decide(a:Approval,decision:string) {
  const answer=await ElMessageBox.prompt('请填写决定理由','审批 '+a.action,{inputPattern:/\S/}).catch(()=>null)
  if (answer) await submit('approvals/'+a.id+'/decisions',{expectedVersion:a.version,frozenHash:a.frozenHash,reason:answer.value,decision},
    (decision==='APPROVE'?'批准':'拒绝')+'本级动作？请核对冻结摘要 '+a.frozenHash)
}
async function reply(a:Assist,accept:boolean) {
  const reason=await ElMessageBox.prompt('填写处理原因','响应协助',{inputPattern:/\S/}).catch(()=>null)
  if(!reason) return
  const agent=accept?await ElMessageBox.prompt('员工 ID，截止时间沿用协助到期时间','指定执行人',{inputPattern:/\S/}).catch(()=>null):null
  if (accept && !agent) return
  await submit('assists/'+a.id+'/decisions',{expectedVersion:a.version,reason:reason.value,decision:accept?'ACCEPT':'DECLINE',
    assigneeAgentId:agent?.value,dueAt:accept?a.expiresAt:undefined},accept?'接受申请并创建一个子事项？':'拒绝本次协助？')
}
async function judge(s:Sample,decision:string) {
  const reason=await ElMessageBox.prompt('裁决原因','质量抽检',{inputPattern:/\S/}).catch(()=>null)
  if(reason) await submit('samples/'+s.id+'/decisions',{decision,reason:reason.value,artifactId:s.artifactId,expectedVersion:s.version},'确认对受检版本提交裁决？')
}
async function download() {
  try {
    await ElMessageBox.confirm('导出当前有权查看的全部记录，下载将记入审计。','确认导出')
    const res=await http.get('/agent-collaboration/audit',{params:{format:'csv'},responseType:'blob'})
    if(!String(res.headers['content-type']).includes('text/csv')) throw new Error()
    const link=document.createElement('a')
    link.href=URL.createObjectURL(res.data)
    link.download='audit.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  } catch(e) { if(typeof e!=='string') ElMessage.error('下载失败，请核对导出权限') }
}

// ---- 数字员工委派（REQ-79894896）：对端的「允许数字员工委派」、委派授权与委派记录。权限与校验在服务端，失败原因用服务端提示。 ----
const keys = intentKeys()
/** 展开了委派授权的对端；同一时间只展开一个。 */
const delegationPeer = ref<Peer>()
const delegationGrants = shallowRef<A2aGrantView[]>([])
const grantsLoading = ref(false)
const grantsError = ref('')
const grantDialog = ref(false)
const editingGrant = shallowRef<A2aGrantView>()
const grantForm = ref<GrantForm>(emptyGrantForm())
const grantError = ref('')
const delegationStatus = ref('')
const delegationsList = usePortalPage<A2aDelegationView>(()=>props.section==='peers'?{path:'a2a/delegations',params:{status:delegationStatus.value || undefined}}:undefined)
const delegations = delegationsList.rows
const recoverTarget = shallowRef<A2aDelegationView>()
const recoverTaskId = ref('')
const recoverError = ref('')
const grantsPath = ()=>delegationPeer.value?'peers/'+encodeURIComponent(delegationPeer.value.id)+'/delegation-grants':''
watch(()=>props.section,()=>{
  delegationPeer.value=editingGrant.value=recoverTarget.value=undefined
  delegationGrants.value=[]
  grantDialog.value=false
  grantsError.value=grantError.value=recoverError.value=recoverTaskId.value=''
},{flush:'sync'})
let grantsEpoch = 0
async function loadGrants() {
  const path=grantsPath(), seq=++grantsEpoch
  delegationGrants.value=[]
  grantsError.value=''
  if(!path) return
  grantsLoading.value=true
  try {
    const rows=await readOne<A2aGrantView[]>(path)
    if(seq===grantsEpoch) delegationGrants.value=rows
  } catch(e) { if(seq===grantsEpoch) grantsError.value=errorText(e) }
  finally { if(seq===grantsEpoch) grantsLoading.value=false }
}
function showGrants(p:Peer) {
  delegationPeer.value=delegationPeer.value?.id===p.id?undefined:p
  void loadGrants()
}
/** 对端的「允许数字员工委派」：沿用对端保存接口，只翻转这一项。接口只返回回执，所以重读清单拿新的版本号与开关值。 */
async function toggleDelegation(p:Peer) {
  const next=!p.delegationEnabled
  try {
    await ElMessageBox.confirm(next?'允许数字员工向「'+p.alias+'」委派任务？仍须逐名员工建立授权。':'停止允许数字员工向「'+p.alias+'」委派任务？已有授权在重新允许前不能使用。','允许数字员工委派',{type:'warning'})
  } catch { return }
  if(busy.value) return
  busy.value=true
  try {
    await write('peers/'+encodeURIComponent(p.id),{...peerDelegationRequest(p,next),requestKey:newRequestKey()},'put')
    ElMessage.success(next?'已允许数字员工委派':'已停止允许数字员工委派')
  } catch(e) { ElMessage.error(errorText(e)) }
  finally {
    // 失败后也重读：版本过期时拿到最新版本
    await peersList.fetchPage(peersList.page.value)
    busy.value=false
  }
}
function openGrant(grant?:A2aGrantView) {
  editingGrant.value=grant
  grantForm.value=grant?grantFormFromView(grant):emptyGrantForm()
  grantError.value=''
  grantDialog.value=true
}
async function saveGrant() {
  const path=grantsPath(), existing=editingGrant.value
  if(!path || busy.value) return
  const draft=grantFields(grantForm.value)
  if(!draft.ok) { grantError.value=draft.error; return }
  const action='grant:save:'+(existing?.id || 'new')
  const body=()=>existing?grantUpdateRequest(existing.version,draft.request):grantCreateRequest(draft.request)
  const requestKey=keys.key(action,body())
  busy.value=true
  try {
    delegationGrants.value=await writeA2a<A2aGrantView[]>(path+(existing?'/'+encodeURIComponent(existing.id):''),{...body(),requestKey},existing?'put':'post')
    keys.done(action)
    grantDialog.value=false
    ElMessage.success(existing?'授权已保存':'授权已建立')
  } catch(e) { grantError.value=errorText(e) }
  finally { busy.value=false }
}
async function removeGrant(grant:A2aGrantView) {
  const path=grantsPath()
  if(!path || busy.value) return
  try { await ElMessageBox.confirm('删除「'+(grant.agentName || grant.agentId)+'」的委派授权后，这名员工不能再向该对端发起委派。确认删除？','删除委派授权',{type:'warning'}) } catch { return }
  if(busy.value) return
  const action='grant:delete:'+grant.id, body={expectedVersion:grant.version}
  const requestKey=keys.key(action,body)
  busy.value=true
  try {
    delegationGrants.value=await writeA2a<A2aGrantView[]>(path+'/'+encodeURIComponent(grant.id),{...body,requestKey},'delete')
    keys.done(action)
    ElMessage.success('授权已删除')
  } catch(e) { ElMessage.error(errorText(e)); void loadGrants() }
  finally { busy.value=false }
}
/** 确认文本权限：治理开启时须由建立或启用授权之外的管理员操作，是不是同一人由服务端判断，拒绝原因原样提示。 */
async function confirmGrantText(grant:A2aGrantView) {
  const path=grantsPath()
  if(!path || busy.value) return
  try { await ElMessageBox.confirm('确认「'+(grant.agentName || grant.agentId)+'」可以向「'+(delegationPeer.value?.alias || '')+'」外发文本？治理开启时须由建立或启用这项授权之外的管理员确认。','确认文本权限',{type:'warning'}) } catch { return }
  if(busy.value) return
  const action='grant:confirm:'+grant.id
  busy.value=true
  try {
    delegationGrants.value=await writeA2a<A2aGrantView[]>(path+'/'+encodeURIComponent(grant.id)+'/confirm',{requestKey:keys.key(action,{})})
    keys.done(action)
    ElMessage.success(delegationGrants.value.find(row=>row.id===grant.id)?.textConfirmed?'文本权限已确认':'已处理，文本权限仍未确认')
  } catch(e) { ElMessage.error(errorText(e)) }
  finally { busy.value=false }
}
function openRecover(row:A2aDelegationView) { recoverTarget.value=row; recoverTaskId.value=''; recoverError.value='' }
/** 结果未知的发送只核对、不重发：按候选任务号找回关联，核对后的状态以服务端返回为准。 */
async function recover() {
  const row=recoverTarget.value
  if(!row || busy.value) return
  const error=recoverTaskIdError(recoverTaskId.value)
  if(error) { recoverError.value=error; return }
  const action='delegation:recover:'+row.id, body=recoverRequest(recoverTaskId.value)
  const requestKey=keys.key(action,body)
  busy.value=true
  recoverError.value=''
  try {
    const updated=await writeA2a<A2aDelegationView>('a2a/delegations/'+encodeURIComponent(row.id)+'/recover',{...body,requestKey})
    keys.done(action)
    recoverTarget.value=undefined
    ElMessage.success('核对完成，当前状态「'+(delegationStatusLabels[updated.status] || updated.status)+'」')
    await delegationsList.fetchPage(delegationsList.page.value)
  } catch(e) { recoverError.value=errorText(e) }
  finally { busy.value=false }
}
</script>

<template>
  <el-alert v-if="message" type="warning" :title="message"/>
  <template v-if="section==='peers'">
    <p>仅支持预先核准的隔离连接。暂停后请人工核对未知回执。</p>
    <div class="bar">
      <el-select v-model="teamId" placeholder="选择团队"><el-option v-for="t in teams" :key="t.id" :value="t.id" :label="t.name"/></el-select>
      <el-input v-model="alias" placeholder="已核准的连接别名"/>
      <el-button :disabled="!teamId || !alias || busy" @click="submit('peers',{teamId,alias,enabled:false},'登记为暂停连接？')">登记连接</el-button>
    </div>
    <article v-for="p in peers" :key="p.id">
      <b>{{ p.alias }} · A2A {{ p.protocolVersion }} · {{ p.enabled?'已启用':'暂停' }}</b>
      <p>连续失败 {{ p.failures }} 次</p>
      <p v-if="p.reviewRequired">{{ p.pendingCard ? "等待另一名管理员复核" : "需重新核验卡片" }} {{ p.endpointChanged ? "· 地址已变更" : "" }}</p>
      <p>技能　材料完整性核对 · {{ p.pendingCard && p.cardHash!==p.pendingCard?'卡片内容有变更':p.cardHash?'卡片已核验':'尚未核验' }}</p>
      <table v-if="p.differences" class="diff">
        <thead><tr><th>核验字段</th><th>已登记</th><th>最近核验与当前绑定</th></tr></thead>
        <tbody><tr v-for="d in p.differences" :key="d.label"><td>{{d.label}}</td><td>{{d.before}}</td>
          <td><el-tag v-if="d.changed" type="warning">{{d.after}}</el-tag><span v-else>{{d.after}}</span></td></tr></tbody>
      </table>
      <details v-if="p.inspections?.length"><summary>核验历史</summary>
        <p v-for="(x,n) in p.inspections" :key="n">{{ cell('created_at',x.checkedAt+'Z') }} · {{x.cardVersion}} · {{ x.accepted?'符合要求':'拒绝' }}</p>
      </details>
      <details v-if="p.cardHash || p.pendingCard"><summary>查看卡片校验信息</summary>
        <p>原卡片　{{ p.cardHash || '无' }}</p><p v-if="p.pendingCard">新卡片　{{ p.pendingCard }}</p>
      </details>
      <el-button :disabled="p.enabled || busy" @click="peer(p,true)">核验卡片</el-button>
      <el-button :disabled="(!p.cardHash && !p.pendingCard) || !p.canRestore || busy" @click="peer(p)">{{ p.enabled?'暂停':p.reviewRequired?'复核并恢复':'启用' }}</el-button>
      <div class="a2a-peer">
        <span>允许数字员工委派</span>
        <el-switch :model-value="!!p.delegationEnabled" :disabled="busy" aria-label="允许数字员工委派" @change="toggleDelegation(p)"/>
        <el-button :disabled="busy" @click="showGrants(p)">{{ delegationPeer?.id===p.id?'收起委派授权':'委派授权' }}</el-button>
      </div>
      <section v-if="delegationPeer?.id===p.id" class="a2a-grants">
        <div class="a2a-head"><h4>数字员工委派授权</h4><el-button type="primary" :disabled="busy" @click="openGrant()">新建授权</el-button></div>
        <el-alert v-if="grantsError" type="warning" :closable="false" :title="'委派授权读取失败：'+grantsError"/>
        <p v-else-if="grantsLoading">正在读取委派授权…</p>
        <el-table v-else :data="delegationGrants" size="small" empty-text="还没有委派授权">
          <el-table-column label="员工" min-width="130"><template #default="{row}">{{ row.agentName || row.agentId }}</template></el-table-column>
          <el-table-column label="模式" min-width="150">
            <template #default="{row}">{{ grantModeLabels(row).join('、') || '—' }}<el-tag v-if="grantTextPending(row, !!cap.governance)" type="warning" size="small" class="a2a-tag">待确认</el-tag></template>
          </el-table-column>
          <el-table-column label="技能" min-width="150" show-overflow-tooltip><template #default="{row}">{{ row.skills.join('、') || '—' }}</template></el-table-column>
          <el-table-column label="每日上限" width="92"><template #default="{row}">{{ row.dailyLimit }}</template></el-table-column>
          <el-table-column label="有效至" width="168"><template #default="{row}">{{ localTime(row.validUntil) }}</template></el-table-column>
          <el-table-column label="状态" width="76"><template #default="{row}"><el-tag :type="row.enabled?'success':'info'" size="small">{{ row.enabled?'已启用':'已停用' }}</el-tag></template></el-table-column>
          <el-table-column label="操作" width="216">
            <template #default="{row}">
              <el-button link type="primary" :disabled="busy" @click="openGrant(row)">编辑</el-button>
              <el-button link type="danger" :disabled="busy" @click="removeGrant(row)">删除</el-button>
              <el-button v-if="grantTextPending(row, !!cap.governance)" link type="warning" :disabled="busy" @click="confirmGrantText(row)">确认文本权限</el-button>
            </template>
          </el-table-column>
        </el-table>
      </section>
    </article>
    <PortalPager :list="peersList" label="测试连接"/>
    <section class="a2a-records">
      <div class="a2a-head">
        <h3>委派记录</h3>
        <el-select v-model="delegationStatus" clearable placeholder="全部状态" style="width:150px">
          <el-option v-for="s in delegationStatuses" :key="s" :value="s" :label="delegationStatusLabels[s]"/>
        </el-select>
      </div>
      <p>数字员工向对端发起的委派。结果未知的发送不重发：凭对端给出的任务号核对后找回关联，核对不上仍转人工核对。</p>
      <el-table :data="delegations" size="small" empty-text="暂无委派记录">
        <el-table-column label="状态" width="108">
          <template #default="{row}"><el-tag :type="delegationTagType(row.status)" size="small">{{ delegationStatusLabels[row.status as A2aDelegationView['status']] || row.status }}</el-tag></template>
        </el-table-column>
        <el-table-column label="员工" min-width="120" show-overflow-tooltip><template #default="{row}">{{ row.agentName || row.agentId }}</template></el-table-column>
        <el-table-column label="对端" min-width="110" show-overflow-tooltip>
          <template #default="{row}">{{ row.peerName || peers.find(peer=>peer.id===row.peerId)?.alias || row.peerId }}</template>
        </el-table-column>
        <el-table-column label="模式 / 技能" min-width="150" show-overflow-tooltip>
          <template #default="{row}">{{ modeLabels[row.mode as A2aDelegationView['mode']] || row.mode }}{{ row.skillId?' · '+row.skillId:'' }}</template>
        </el-table-column>
        <el-table-column label="远端任务号" min-width="150" show-overflow-tooltip><template #default="{row}">{{ row.remoteTaskId || '—' }}</template></el-table-column>
        <el-table-column label="创建时间" width="168"><template #default="{row}">{{ localTime(row.createdAt) }}</template></el-table-column>
        <el-table-column label="结束时间" width="168"><template #default="{row}">{{ localTime(row.finishedAt) }}</template></el-table-column>
        <el-table-column label="失败次数" width="84"><template #default="{row}">{{ row.failures }}</template></el-table-column>
        <el-table-column label="结果摘要" min-width="200" show-overflow-tooltip><template #default="{row}">{{ delegationSummary(row) || '—' }}</template></el-table-column>
        <el-table-column label="操作" width="72">
          <template #default="{row}"><el-button v-if="delegationRecoverable(row.status)" link type="primary" :disabled="busy" @click="openRecover(row)">核对</el-button></template>
        </el-table-column>
      </el-table>
      <PortalPager :list="delegationsList" label="委派记录"/>
    </section>
  </template>
  <template v-if="section==='inbox'">
    <article v-for="a in assists" :key="a.id">
      <b>协助申请 · {{ teams.find(t=>t.id===a.teamId)?.name || '接收团队' }}</b>
      <p>授权摘要　{{ a.summary }}</p>
      <p>验收范围　{{ a.requirements?.join('、') || '请核对源事项要求' }}</p>
      <p>接单截止 {{ new Date(a.expiresAt).toLocaleString('zh-CN',{hour12:false}) }}</p>
      <template v-if="operate"><el-button @click="reply(a,true)">接受并派工</el-button><el-button @click="reply(a,false)">拒绝</el-button></template>
    </article>
    <PortalPager :list="assistsList" label="协助申请"/>
  </template>
  <template v-if="section==='governance'">
    <OrganizationChanges v-if="operate" :teams="teams"/>
    <details><summary>管理审批策略</summary>
    <template v-if="operate && teams.some(t=>t.myGrants.some(g=>g.actions.includes('GOVERN')))">
      <h3>审批策略</h3>
      <article v-for="p in policies" :key="[p.team_id,p.line_code,p.env_code,p.action_code].join('/')">
        {{ teams.find(t=>t.id===p.team_id)?.name }} · {{ scopeText(p.line_code,p.env_code,lineScopes) }} · {{ titles[p.action_code] || p.action_code }}
        · V{{ p.version }} · {{ p.levels===-1?'禁止':'L'+p.levels }} · 截止 {{ p.valid_until }} UTC
      </article>
    <PortalPager :list="policiesList" label="审批策略"/>
      <h3>发布审批策略</h3>
      <p>委派与改派至少一级，外发至少两级。禁止执行可选择 -1。首次发布的原版本填 0。</p>
      <div class="bar">
        <el-select v-model="teamId" placeholder="选择团队" @change="grantIndex=undefined"><el-option v-for="t in teams" :key="t.id" :value="t.id" :label="t.name"/></el-select>
        <el-select v-model="grantIndex" placeholder="授权范围"><el-option v-for="(g,n) in grants()" :key="n" :value="n" :label="scopeLine(g.scope)"/></el-select>
        <el-select v-model="policyAction"><el-option v-for="a in ['ASSIST','ASSIGN','REMOTE']" :key="a" :value="a" :label="titles[a] || a"/></el-select>
      </div>
      <div class="bar">
        原版本 <el-input-number v-model="policyVersion" :min="0" :precision="0"/>
        审批级数 <el-select v-model="levels"><el-option v-for="n in [-1,1,2]" :key="n" :value="n"/></el-select>
        <el-date-picker v-model="policyUntil" type="datetime" placeholder="截止时间"/>
        <el-button :disabled="busy || grantIndex==null || !policyUntil" @click="publish">发布策略</el-button>
      </div>
    </template>

    </details>
    <h3>审批记录</h3>
    <el-empty v-if="!approvals.length && !approvalsList.loading.value && !approvalsList.error.value" description="无可见审批" :image-size="52"/>
    <article v-for="a in approvals" :key="a.id">
      <b>{{ titles[a.action] || '协作申请' }}　<el-tag>{{ titles[a.status] || '待核对' }}</el-tag></b>
      <p>申请人 {{person(a.applicant)}}　团队 {{a.team}}</p>
      <p>{{ a.beforeText || '历史变更前状态未记录' }} → {{ a.afterText || '历史目标未记录' }}</p>
      <p>理由　{{ a.reason || '历史申请未附理由' }}</p>
      <p v-if="!a.currentVersion && ['APPROVED','PENDING'].includes(a.status)">已过期或事项版本已改变，请重新提交。</p>
      <p v-if="!a.steps?.length && a.status==='PENDING' && a.currentVersion">尚待审批人处理</p>
      <p v-for="step in a.steps" :key="step.step_no">第 {{step.step_no}} 级 · {{person(step.actor)}} · {{titles[step.decision]}} · {{step.reason}}</p>
      <p>审批级数 {{ a.levels }}　到期 {{ new Date(a.expiresAt).toLocaleString('zh-CN',{hour12:false}) }}</p>
      <details><summary>核对冻结摘要</summary>{{ a.frozenHash }}</details>
      <template v-if="operate && a.canDecide">
        <el-button @click="decide(a,'APPROVE')">批准本级</el-button><el-button @click="decide(a,'REJECT')">驳回</el-button>
      </template>
    </article>
    <PortalPager :list="approvalsList" label="审批记录"/>
    <h3>质量与时效</h3>
    <el-select style="max-width:280px" v-model="teamId" placeholder="选择团队"><el-option v-for="t in teams" :key="t.id" :value="t.id" :label="t.name"/></el-select>
    <p v-if="quality">按时 {{ quality.onTime }} / {{ quality.due }} · {{ quality.percent==null?'无数据':quality.percent.toFixed(1)+'%' }}　复查中位数 {{ quality.median??'无数据' }}　P95 {{ quality.p95??'无数据' }}　积压 {{ quality.backlog.length }} 项（分钟）</p>
    <h3>抽检裁决</h3>
    <article v-for="g in impacts" :key="g.batch_id+g.stratum">
      {{teams.find(t=>t.id===g.team_id)?.name}} · {{titles[g.stratum]}}层　入样 {{ g.chosen }}/{{g.candidates}}　已裁决 {{g.reviewed}}/{{g.chosen}}
      <p v-if="Number(g.reviewed)">漏检 {{g.missed}}/{{g.reviewed}}　错误退回 {{g.wrong_return}}/{{g.reviewed}}　有效补查 {{g.effective}}/{{g.reviewed}}　证据不足 {{g.insufficient}}/{{g.reviewed}}</p>
      <p v-else>暂无裁决数据</p>
    </article>
    <PortalPager :list="impactsList" label="抽检效果"/>
    <div class="bar" v-if="operate && sampleTeam()">
      <el-date-picker type="month" value-format="YYYY-MM" v-model="sampleMonth" placeholder="已结束月份（团队时区）"/>
      <el-button :disabled="busy || !sampleMonth" @click="submit('samples/batches',{teamId,month:sampleMonth,expectedVersion:sampleTeam()?.version},'确认按团队冻结该月抽检样本？')">冻结抽检批次</el-button>
    </div>
    <el-empty v-if="!samples.length && !samplesList.loading.value && !samplesList.error.value" description="暂无抽检样本" :image-size="48"/>
    <article v-for="s in samples" :key="s.id">
      <router-link :to="'/agents/collaboration/items/'+s.itemId">{{ titles[s.stratum] }} · 查看受检成果</router-link>
      <p v-if="s.decision">{{ titles[s.decision] }}</p>
      <div v-else-if="operate" class="bar">
        <el-button v-for="[code,title] in [['MISSED','漏检'],['WRONG_RETURN','错误退回'],['EFFECTIVE','有效补查'],['INSUFFICIENT','证据不足']]" :key="code" @click="judge(s,code)">{{ title }}</el-button>
      </div>
    </article>
    <PortalPager :list="samplesList" label="抽检样本"/>
    <h3>授权记录</h3>
    <div class="bar">
      <el-button v-if="canExport()" @click="download">导出 CSV</el-button>
    </div>
    <el-table :data="rows" empty-text="暂无数据">
      <el-table-column v-for="key in Object.keys(rows[0]||{})" :key="key" :label="columns[key] || key" min-width="120">
        <template #default="{row}">{{cell(key,row[key])}}</template>
      </el-table-column>
    </el-table>
    <PortalPager :list="rowsList" label="授权记录"/>
  </template>
  <el-dialog v-model="grantDialog" :title="editingGrant?'修改委派授权':'新建委派授权'" width="min(640px,94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @closed="grantError=''">
    <el-alert v-if="grantError" type="error" :closable="false" show-icon :title="grantError" class="a2a-feedback"/>
    <el-form label-width="110px" :disabled="busy">
      <el-form-item label="对端"><span>{{ delegationPeer?.alias }}</span></el-form-item>
      <el-form-item label="员工 ID" required><el-input v-model="grantForm.agentId" maxlength="64" placeholder="允许向该对端发起委派的数字员工 ID"/></el-form-item>
      <el-form-item label="模式">
        <el-checkbox v-model="grantForm.allowText">文本</el-checkbox>
        <el-checkbox v-model="grantForm.allowData">结构化</el-checkbox>
      </el-form-item>
      <el-form-item label="技能">
        <el-select v-model="grantForm.skills" multiple filterable allow-create default-first-option placeholder="对端卡片里的技能标识，输入后回车" style="width:100%">
          <el-option value="task" label="task（文本任务）"/>
        </el-select>
      </el-form-item>
      <el-form-item label="每日上限"><el-input-number v-model="grantForm.dailyLimit" :min="1" :max="1000"/></el-form-item>
      <el-form-item label="有效至" required><el-date-picker v-model="grantForm.validUntil" type="datetime"/></el-form-item>
      <el-form-item label="启用"><el-switch v-model="grantForm.enabled"/></el-form-item>
      <el-form-item label="理由"><el-input v-model="grantForm.reason" maxlength="500" placeholder="建立或调整的原因，可不填"/></el-form-item>
    </el-form>
    <p v-if="cap.governance" class="a2a-note">治理已开启：允许文本的授权须经另一名管理员确认后才允许文本外发，确认人不能是建立或启用授权的人。</p>
    <template #footer>
      <el-button :disabled="busy" @click="grantDialog=false">取消</el-button>
      <el-button type="primary" :loading="busy" @click="saveGrant">{{ editingGrant?'保存修改':'建立授权' }}</el-button>
    </template>
  </el-dialog>
  <el-dialog v-if="recoverTarget" :model-value="true" title="核对委派" width="min(560px,94vw)"
    :close-on-click-modal="false" :close-on-press-escape="!busy" :show-close="!busy" @close="recoverTarget=undefined">
    <p class="a2a-note">这条委派的发送结果未确认。填入对端给出的任务号，平台按消息号和内容摘要核对后找回关联；核对不上时保持人工核对，不会重发。</p>
    <el-alert v-if="recoverError" type="error" :closable="false" show-icon :title="recoverError" class="a2a-feedback"/>
    <el-input v-model="recoverTaskId" maxlength="100" placeholder="对端的任务号" :disabled="busy" @keyup.enter="recover"/>
    <template #footer>
      <el-button :disabled="busy" @click="recoverTarget=undefined">取消</el-button>
      <el-button type="primary" :loading="busy" @click="recover">核对</el-button>
    </template>
  </el-dialog>
</template>
<style scoped>
.bar{display:flex;gap:12px;max-width:660px;margin:12px 0}
article{overflow-wrap:anywhere;border:1px solid var(--el-border-color);padding:16px;border-radius:8px;margin:8px 0}
.a2a-peer{display:flex;align-items:center;gap:12px;margin-top:12px}
.a2a-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px 0 8px}
.a2a-head h3,.a2a-head h4{margin:0;font-size:15px}
.a2a-grants{margin-top:12px;padding:14px;border:1px solid var(--el-border-color-lighter);border-radius:8px}
.a2a-records{margin-top:20px}
.a2a-records>p{margin:0 0 10px;color:var(--el-text-color-regular)}
.a2a-tag{margin-left:6px}
.a2a-feedback{margin-bottom:12px}
.a2a-note{margin:0 0 12px;color:var(--el-text-color-regular);line-height:1.6}
</style>

<style scoped>
.diff{width:100%;text-align:left;border-collapse:collapse;margin:12px 0}.diff th,.diff td{padding:7px;border-bottom:1px solid var(--el-border-color-lighter)}
</style>
