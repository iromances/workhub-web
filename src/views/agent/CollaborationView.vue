<script setup lang="ts">
import TicketEvidenceForm from './TicketEvidenceForm.vue'
import CollaborationControls from "./CollaborationControls.vue"
import CollaborationSetup from "./CollaborationSetup.vue"
import { nextRemoteCheck, reviewChoices } from './collaborationActions'
import { scopeText } from './agentOrganization'
import { provide, computed, ref, watch, onDeactivated, onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { fetchAgentOptions } from '@/api/agent'
import { stopImpact, readPage, readRows, readCollaboration as read, writeCollaboration as write } from '@/api/agentCollaboration'
import type { AgentOptions } from '@/types/agent'
import type { Capability, Team, Item, Page, Detail, Plan, Digest, Notice, Scope } from '@/types/agentCollaboration'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
const home = '/agents/collaboration'
const section = computed(() => String(route.params.section || 'items'))
const cap = ref<Capability>({enabled:false})
const teams = ref<Team[]>([])
const plans = ref<Plan[]>([])
const items = ref<Item[]>([])
const digests = ref<Digest[]>([])
interface Overview {from:string;to:string;special:number;risk:number;due:number;delivered:number;missing:number;pending:number;escalated:number;plans:number}
const overview=ref<Overview>()
const unread=ref(false), todo=ref(false)
const notices = ref<Notice[]>([])
const detail = ref<Detail>()
const search=ref(''), directoryPage=ref(1)
const directory=computed(()=>teams.value.filter(t=>t.name.includes(search.value.trim())))
watch(search,()=>{directoryPage.value=1})
const page = ref(1), total = ref(0), teamId = ref(''), status = ref('')
const error = ref(''), loading = ref(false), busy = ref(false)
const reason = ref(''), missing = ref(''), due = ref(''), worker = ref('')
const target = ref(''), summary = ref(''), expiresAt = ref<Date>()
const requirements = ref("")
const candidate=ref('')
const peer = ref(''), inputRef = ref(''), observed = ref('')
const mapping = computed(()=>detail.value?.remoteTasks?.slice(-1)[0])
async function inlineAction(row:Item,op:string) {
  const n=epoch
  if(busy.value || !row.allowedActions?.includes(op)) return
  busy.value=true
  try {
    const input=await ElMessageBox.prompt(row.objective+' · 请填写理由',op==='takeover'?'接管事项':'转人工处理',
      {inputPattern:/\S/,confirmButtonText:'确认',cancelButtonText:'取消'})
    if(n!==epoch) return
    await write('items/'+row.id+'/'+op,{requestKey:crypto.randomUUID(),expectedVersion:row.version,reason:input.value})
    if(n===epoch) await load()
  } catch(e) {
    if(typeof e!=='string' && n===epoch) { ElMessage.error('处理失败，请核对授权及最新版本'); await load() }
  } finally { busy.value=false }
}
function comparison(d:Digest) {
  const prev=d.prior===undefined ? digests.value.filter(x=>x.teamId===d.teamId && (x.cutoffAt<d.cutoffAt ||
    x.cutoffAt===d.cutoffAt && x.version<d.version)).sort((a,b)=>b.cutoffAt.localeCompare(a.cutoffAt)||b.version-a.version)[0] : d.prior
  if(!prev) return ''
  const delta=(n:number)=>n>0?'+'+n:String(n)
  return '与 '+time(prev.cutoffAt)+' V'+prev.version+' 相比，实交 '+delta(d.summary.delivered-prev.summary.delivered)+
    '，缺报 '+delta(d.summary.missing.length-prev.summary.missing.length)+'，验收 '+delta(d.summary.accepted-prev.summary.accepted)
}
async function unbind(p:Plan) {
  if(busy.value) return
  busy.value=true
  try {
    const impact=await stopImpact('plans/'+p.id,p.version)
    await ElMessageBox.confirm(impact.text,'解绑计划')
    await write('plans/'+p.id,{...p,id:undefined,version:undefined,nextTrigger:undefined,
      enabled:false,expectedVersion:p.version,requestKey:crypto.randomUUID()},'put',impact.key)
    await load()
  } catch(e) { if(typeof e!=='string') ElMessage.error('解绑失败，请刷新并核对计划版本') }
  finally { busy.value=false }
}
async function remoteAction(op:string) {
  const i = detail.value, seq = epoch
  if (!i || busy.value || !i.remoteTasks) return
  const prior=mapping.value
  const first=op==='remote-attempts'
  if (!first && (!prior || (!prior.task_id && op!=='recover'))) return
  const path=first?'items/'+i.id+'/'+op:'attempts/'+prior!.attempt_id+'/'+op
  const data={peerId:prior?.peer_id || peer.value.trim(), expectedVersion:i.version, taskId:op==='recover'?candidate.value.trim():prior?.task_id,
    input:first || op==='input'?{skill:'check-evidence',inputRef:inputRef.value.trim(),checkKeys:i.requiredChecks,
      observedKeys:observed.value.split(',').map(s=>s.trim()).filter(Boolean)}:undefined}
  const mark=path+JSON.stringify(data)
  if (mark!==fingerprint) { fingerprint=mark; requestKey=crypto.randomUUID() }
  busy.value=true
  try {
    await ElMessageBox.confirm('仅使用合成测试材料。未获确认时请先核对，禁止重发。','确认对端操作')
    if (seq!==epoch) return
    if (await waiting(path,{...data,requestKey})) return
    if (seq===epoch) await load()
  } catch(e) {
    if(typeof e!=='string' && seq===epoch) {
      ElMessage.warning('尚未确认远端结果，请核对回执，避免重复派工')
      await load()
    }
  } finally {busy.value=false}
}
const assistTeams = computed(()=>teams.value.filter(t=>detail.value?.assistTargets?.includes(t.id)))
const decision = ref(''), operation = ref('reviews')
const selected = computed(() => detail.value?.artifacts.find(a => a.id === detail.value?.activeArtifactId))
const choices = computed(() => reviewChoices(detail.value, selected.value))
const needsDecision = computed(() => ['reviews', 'resolutions'].includes(operation.value))
const validDecision = computed(() => {
  if (!needsDecision.value) return true
  if (decision.value === 'ACCEPT') return choices.value.accept
  if (decision.value === 'RETURN') return choices.value.return
  if (operation.value === 'reviews') return decision.value === 'ESCALATE'
  return ['REASSIGN','CANCEL'].includes(decision.value)
})
const labels:Record<string,string> = {
  HIGH:'高',NORMAL:'普通',LOW:'低',
  ASSIST_REQUESTED:'协助申请',ASSIST_DECIDED:'协助处理结果',REVIEW_DECIDED:'事项处理结果',
  APPROVAL_DECIDED:'审批进度',APPROVED_INTENT:'已使用审批授权',USAGE_SETTLED:'用量已结算',DUE_CREATED:'应交窗口已生成',
  WORK:'执行',REVIEW:'复查',VIEW:'查看',GOVERN:'治理',MANAGE:'管理',APPROVE:'审批',EXPORT:'导出',AUDIT:'审计',DIGEST:'汇总',ASSIGN:'派工',ASSIST:'协助',REMOTE:'远端委派',TAKEOVER:'接管',
  MANUAL:'人工核对',DONE:'已办结',REMOTE_CONFLICT:'远端回执争议',ATTEMPT_CHANGED:'执行变更',AUTH_REQUIRED:'待授权',SUBMITTED:'已提交',WORKING:'处理中',
  SPECIAL_INSPECTION:'专项任务',SCHEDULED_INSPECTION:'计划巡检',DEV_REVIEW:'研发核查',TEST_CHECK:'测试核查',REMOTE_CHECK:'远端核查',
  PASS:'检查通过',FAIL:'检查失败',ACCEPT:'报告通过',RETURN:'已退回',ESCALATE:'转人工',PRESENT:'已提供',NOT_VERIFIED:'未核实',
  INPUT_REQUIRED:'待补充',COMPLETED:'已完成',PENDING_RELEASE:'待发布',CLOSED:'已关闭',DEVELOPING:'研发中',PENDING_ACCEPTANCE:'待验收',TESTING:'测试中',PENDING_DEV:'待开发',RELEASED:'已上线',
  ACTIVE:'办理中', PLANNED:'待派发', ACCEPTED:'已验收', ESCALATED:'待接管', CANCELED:'已取消',
  PENDING:'待复查', NONE:'未交付', RETURNED:'已退回', CANCEL_PENDING:'取消中', QUEUED:'待入队',
  ENQUEUED:'已入队', RUNNING:'在查', SUCCEEDED:'已交付', FAILED:'失败', MISSING_RESULT:'成功未交报告',
  QUARANTINED:'已隔离', REJECTED:'未受理', UNKNOWN:'待核对', reviews:'复查', resolutions:'人工裁决',
  takeover:'认领', cancel:'申请取消', assignments:'改派', escalations:'转人工',
  INSPECTION:'巡检', DEVELOPMENT:'研发', TEST:'测试', ARTIFACT_READY:'成果待复查', DUE_MISSED:'逾期提醒', ITEM_ASSIGNED:'已派工'
}
const time = (s?:string|null) => s ? new Date(s).toLocaleString('zh-CN',{hour12:false}) : '—'
const names = (s:string) => labels[s] || s
const tabs = computed(() => [
  ['items','事项'], ['teams','团队与计划'], ['digests','日报'],
  ...(cap.value.a2a && cap.value.manage ? [['peers','测试连接']] : []),
  ...(cap.value.governance ? [['governance','企业治理']] : []),
  ['inbox','收件箱'],
])
const windowRange=ref<Date[]>([])
const metric=ref('')
const metrics = [['due','应交'],['delivered','实交'],['pending','待复查'],['missing','缺报'],['risk','风险']] as const
function focus(key:string) {
  metric.value=metric.value===key?'':key
  status.value=''
  filter()
}
const teamName=(key:string)=>teams.value.find(t=>t.id===key)?.name || '授权团队'
const clock=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false})
const failed=computed(()=>Object.values(selected.value?.snapshot.checks || {}).includes('FAIL'))
const openTickets=computed(()=>detail.value?.tickets?.filter(t=>t.status!=='CLOSED') || [])
function difference(version:number,key:string,value:string) {
  const prev=detail.value?.artifacts.find(a=>a.version===version-1)
  if(!prev) return ''
  const before=prev.snapshot.checks[key]
  return before===value?'未变化':before?'原为'+names(before):'补充证据'
}
let epoch = 0, requestKey = '', fingerprint = ''
async function waiting(path:string,body:object) {
  const receipt=await write(path,body)
  if(!receipt.approvalId) return false
  fingerprint=requestKey=''
  await ElMessageBox.alert('审批编号 '+receipt.approvalId+'。批准后请保持当前内容不变，再次提交以执行。','已提交审批')
  return true
}
async function hold() {
  const i=detail.value
  if(!i || busy.value) return
  const reason=await ElMessageBox.prompt('请填写处理依据',i.holdEvidence?'解除证据冻结':'冻结证据',{inputPattern:/\S/}).catch(()=>null)
  if (!reason || detail.value!==i) return
  busy.value=true
  try {
    await write('items/'+i.id+'/hold',{requestKey:crypto.randomUUID(),expectedVersion:i.version,
      reason:reason.value,decision:i.holdEvidence?'RELEASE':'FREEZE'})
    await load()
  } catch { ElMessage.error('未能修改冻结状态，请核对授权或版本') }
  finally { busy.value=false }
}
function clear() {
  epoch++
  overview.value=undefined
  detail.value = undefined
  items.value = []; teams.value = []; plans.value = []; digests.value = []; notices.value = []
  moreTeams.value=false
  fetchingTeams.value=false
  cap.value = {enabled:false}
  total.value = 0
}
provide('invalidateCollaboration',()=>{
  clear()
  resetForm()
  loading.value=false
  error.value='无法读取当前数据，列表或权限已变化，请刷新'
})
// 范围里的业务线写「名称（编码）」：名称取数字员工选项，进入页面时读一次并交给子组件；读不到时范围仍是「编码/环境」。
const lineScopes = ref<AgentOptions['scopes']>([])
provide('agentLineScopes',lineScopes)
void fetchAgentOptions().then(options=>{lineScopes.value=options.scopes},()=>{})
const scopeLine=(scope:Scope)=>scopeText(scope.businessLineCode,scope.environmentCode,lineScopes.value)
function resetForm() {
  candidate.value=peer.value=inputRef.value=observed.value=''
  requirements.value = ''
  reason.value = missing.value = worker.value = due.value = requestKey = fingerprint = ''
  target.value = summary.value = ''
  expiresAt.value = undefined
  decision.value = ''
}
const moreTeams=ref(false), fetchingTeams=ref(false)
async function options(seq:number,expand=false) {
  if(fetchingTeams.value) return
  fetchingTeams.value=true
  try {
    const params={size:100,mine:section.value==='peers'?undefined:true}
    if(!expand) {
      const first=await read<Page<Team>|Team[]>('teams',params)
      if(seq!==epoch) return
      const list=Array.isArray(first)?first:first.items
      moreTeams.value=!Array.isArray(first) && first.total>list.length
      if(!teamId.value || list.some(team=>team.id===teamId.value)) {
        teams.value=list
        return
      }
    }
    const list=await readRows<Team[]>('teams',params)
    if(seq!==epoch) return
    if(teamId.value && !list.some(t=>t.id===teamId.value)) throw new Error('授权已变化')
    teams.value=list
    moreTeams.value=false
  } catch {
    if(seq===epoch) {
      clear()
      loading.value=false
      error.value='团队选项已变化或加载失败，请刷新后再选择'
    }
  } finally { if(seq===epoch) fetchingTeams.value=false }
}
async function load() {
  clear()
  if (route.name !== 'agent-collaboration') return
  const seq = epoch
  loading.value = true
  error.value = ''
  try {
    const c = await read<Capability>('capabilities')
    if (seq !== epoch || !c.enabled) return
    const primary=section.value==='peers' || section.value==='digests' || section.value==='items' && !route.params.id
    if (primary) {
      // 业务数据独立鉴权。团队选择器既不决定日报分母，也不阻塞工作台。
      if(section.value==='items' || c.operate) void options(seq)
    } else {
      const list=await readRows<Team[]>('teams',{size:100,mine:section.value==='teams'?undefined:true})
      if(seq!==epoch) return
      teams.value=list
    }
    cap.value=c
    if (section.value === 'items' && route.params.id) {
      const data = await read<Detail>('items/'+encodeURIComponent(String(route.params.id)))
      if (seq === epoch) {
        detail.value = data
        operation.value = data.allowedActions[0] || ''
        decision.value = operation.value === 'reviews' && choices.value.accept ? 'ACCEPT' : ''
      }
    } else if (section.value === 'items') {
      const stats=await read<Overview>('overview',{teamId:teamId.value||undefined,from:windowRange.value?.[0]?.toISOString(),to:windowRange.value?.[1]?.toISOString()})
      if(seq!==epoch) return
      if(typeof stats.due==='number') overview.value=stats
      const result = await read<Page<Item>>('items',{ page:page.value, teamId:teamId.value || undefined, status:status.value || undefined,from:stats.from,to:stats.to,metric:metric.value || undefined })
      if(seq===epoch && !result.items.length && result.total<=(page.value-1)*20 && page.value>1) { page.value=1; return void load() }
      if (seq === epoch) { items.value = result.items; total.value = result.total }
    } else if (section.value === 'teams') {
      const rows = await readRows<Plan[]>('plans')
      if (seq === epoch) { plans.value=rows; directoryPage.value=Math.min(directoryPage.value,Math.ceil(directory.value.length/20)||1) }
    } else if (section.value === 'digests') {
      const rows=await readPage<Digest>('digests',page.value)
      if(seq!==epoch) return
      if(!rows.items.length && page.value>1) { page.value=1; return void load() }
      digests.value=rows.items
      total.value=rows.total
    } else if (section.value === 'inbox') {
      const rows = await read<Page<Notice>>('inbox',{page:page.value,unread:unread.value,pending:todo.value})
      if(seq===epoch && !rows.items.length && rows.total<=(page.value-1)*20 && page.value>1) { page.value=1; return void load() }
      if (seq === epoch) { notices.value = rows.items; total.value = rows.total }
    } else if (!tabs.value.some(tab=>tab[0]===section.value)) throw new Error('当前模块未开放')
  } catch (e) {
    if (seq === epoch) { clear(); loading.value = false; error.value = '无法读取，请核对当前权限并刷新' }
  } finally { if (seq === epoch) loading.value = false }
}
async function act() {
  const row = detail.value, op = operation.value, seq = epoch
  if (!row || busy.value || !row.allowedActions.includes(op) || !reason.value.trim() || !validDecision.value) return
  const choice = needsDecision.value ? decision.value : undefined
  const body = {
    reason:reason.value.trim(), expectedVersion:row.version, decision:choice,
    artifactId:selected.value?.id, artifactVersion:selected.value?.version,
    missingEvidence:choice==='RETURN' ? missing.value.split(',').map(s=>s.trim()).filter(Boolean) : undefined,
    dueAt:due.value ? new Date(due.value).toISOString() : undefined, assigneeAgentId:worker.value || undefined,
  }
  const path = 'items/'+encodeURIComponent(row.id)+'/'+op
  const stamp = path + JSON.stringify(body)
  if (stamp !== fingerprint) { fingerprint = stamp; requestKey = crypto.randomUUID() }
  busy.value = true
  try {
    const decisions: Record<string,string> = { ACCEPT:'通过当前版', RETURN:'退回', ESCALATE:'升级', REASSIGN:'改派', CANCEL:'取消' }
    const action = names(op) + (choice ? ' · ' + decisions[choice] : '')
    await ElMessageBox.confirm('确认对当前事项执行「'+action+'」？操作将留下记录。','确认操作')
    if (seq !== epoch || stamp !== fingerprint) return
    if (await waiting(path,{...body,requestKey})) return
    if (seq === epoch) { resetForm(); await load() }
  } catch(e) {
    if (typeof e !== 'string') ElMessage.error('操作未完成，请刷新核对版本和权限。已保留意见。')
  } finally { busy.value = false }
}
async function assist() {
  const i = detail.value, n = epoch
  if(!i || busy.value || !target.value || !summary.value.trim() || !expiresAt.value) return
  const data={ teamId:target.value, requirements:requirements.value.split(',').map(v=>v.trim()).filter(Boolean), summary:summary.value.trim(), expectedVersion:i.version, expiresAt:expiresAt.value.toISOString() }
  const mark=i.id+JSON.stringify(data)
  if(mark!==fingerprint) { fingerprint=mark; requestKey=crypto.randomUUID() }
  busy.value=true
  try {
    await ElMessageBox.confirm('接收团队将看到填写的摘要。请确认只含获准共享的最小证据，不包含原始日志或凭据。','确认申请协助')
    if(n!==epoch) return
    if (await waiting('items/'+encodeURIComponent(i.id)+'/assists',{...data,requestKey})) return
    if(n===epoch) { resetForm(); await load() }
  } catch(e) {
    if(typeof e!=='string') ElMessage.error('协助申请未完成，请核对版本、授权和到期时间')
  } finally { busy.value=false }
}
async function mark(n:Notice) {
  try {
    await write('inbox/'+encodeURIComponent(n.id)+'/read',{expectedVersion:n.version,requestKey:crypto.randomUUID()})
    await load()
  } catch { ElMessage.error('标记失败，请刷新') }
}
function filter() { page.value = 1; void load() }
let dormant = false
onDeactivated(() => { dormant = true; clear(); resetForm() })
onActivated(() => { if (dormant) { dormant=false; void load() } })
watch([()=>route.fullPath,()=>auth.userName,()=>auth.token],()=> {
  resetForm(); search.value=''; directoryPage.value=1; teamId.value = status.value = metric.value = ''; windowRange.value=[]; filter()
},{immediate:true})
</script>

<template>
  <section class="collab" v-loading="loading">
    <header><h2>协作工作台</h2><el-button @click="load">刷新</el-button></header>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" />
    <el-empty v-else-if="!cap.enabled && !loading" description="暂无协作权限或功能未启用" />
    <template v-if="cap.enabled">
      <nav><router-link v-for="[path,title] in tabs" :key="path" :class="{active:section===path}" :to="home+'/'+path">{{ title }}</router-link></nav>
      <CollaborationControls v-if="((section==='inbox' && cap.assistance) || ['governance','peers'].includes(section))" :section="section" :teams="teams" :operate="!!cap.operate" :cap="cap" @saved="load"/>
      <el-button v-if="moreTeams" :loading="fetchingTeams" @click="options(epoch,true)">加载其余授权团队</el-button>
      <CollaborationSetup v-if="!detail" :teams="teams" :cap="cap" :section="section" @saved="load"/>
      <template v-if="detail">
        <h3>{{ detail.objective }} <el-tag>{{ names(detail.kind) }}</el-tag>
          <el-tag v-if="detail.kind==='SPECIAL_INSPECTION' && detail.priority">派工优先级 {{ names(detail.priority) }}</el-tag>
        </h3>
        <section class="progress">
          <span>执行<strong>{{ names(detail.attemptState) }}</strong></span>
          <span>覆盖完整性<strong>{{ !selected?'尚未提交':selected.gaps.length?'缺少证据':'证据齐全' }}</strong></span>
          <span>报告复查<strong>{{ detail.reviewState==='ACCEPTED'?'已验收':names(detail.reviewState) }}</strong></span>
          <span>风险处置<strong>{{ openTickets.length?'工单跟进中':failed || selected?.snapshot.findingCount?'需核对处置':'未见风险提示' }}</strong></span>
          <span>未结工单<strong>{{openTickets.length || '无可见记录'}}</strong></span>
        </section>
        <el-alert v-if="failed" type="warning" :closable="false" title="有检查项失败。报告验收仅确认覆盖与证据，风险仍须跟进。"/>
        <p v-if="operation"><el-tag type="primary">当前操作　{{ names(operation) }}</el-tag>　请核对最新版本和处理意见</p>
        <TicketEvidenceForm v-if="cap.assistance && ['DEV_REVIEW','TEST_CHECK'].includes(detail.kind) && detail.attemptState==='QUEUED' && detail.allowedActions.includes('cancel') && auth.hasPermission('demand:ticket:view')" :item="detail" @saved="load"/>
        <el-form v-if="detail.remoteTasks && cap.operate && (detail.status==='ACTIVE' || detail.canReconcileRemote) && detail.reviewState!=='PENDING'" label-width="115px">
          <p v-if="detail.canReconcileRemote">已由你接管。请先核对原任务，取得远端回执后再裁决。</p>
          <el-form-item label="测试连接"><el-input v-if="!mapping" v-model="peer" placeholder="已启用的连接 ID"/><span v-else>{{ mapping.peer_id }} · {{ mapping.task_id || '未知，转人工核对' }}</span></el-form-item>
          <template v-if="['QUEUED','INPUT_REQUIRED'].includes(detail.attemptState)">
            <el-form-item label="合成材料"><el-input v-model="inputRef" placeholder="demo-7"/></el-form-item>
            <el-form-item label="已观察项"><el-input v-model="observed" placeholder="仅限必检键，以逗号分隔"/></el-form-item>
            <el-form-item><el-button :disabled="busy" @click="remoteAction(detail.attemptState==='QUEUED'?'remote-attempts':'input')">提交核对材料</el-button></el-form-item>
          </template>
          <el-form-item v-if="detail.attemptState==='UNKNOWN' && mapping && !mapping.task_id" label="候选任务号">
            <el-input v-model="candidate" placeholder="仅凭对端提供的任务号核对历史消息"/>
            <el-button :disabled="busy || !candidate.trim()" @click="remoteAction('recover')">核对未知发送</el-button>
          </el-form-item>
          <el-form-item v-if="mapping?.task_id && detail.attemptState!=='QUEUED'">
            <el-button :disabled="busy" @click="remoteAction('reconcile')">查询回执</el-button>
            <el-button :disabled="busy" @click="remoteAction('cancel')">请求对端取消</el-button>
          </el-form-item>
        </el-form>
        <p v-if="mapping">对端任务 {{ mapping.task_id || '待核对' }} · 订阅 {{ mapping.watch_status?names(mapping.watch_status):'无' }}<span v-if="nextRemoteCheck(mapping)"> · 下次核对 {{ time(mapping.next_at) }}</span></p>
        <el-button v-if="detail.canHold" :disabled="busy" @click="hold">{{ detail.holdEvidence?'解除冻结':'冻结证据' }}</el-button>
        <el-tag v-if="detail.holdEvidence" type="warning">证据冻结中</el-tag>
        <p v-for="ticket in detail.tickets" :key="ticket.id"><router-link :to="{ name:'demands-tickets',query:{ticketId:ticket.id} }">关联工单 {{ ticket.ticket_no }}</router-link> · {{ names(ticket.status) }}</p>
        <el-alert v-if="detail.expired" title="交付基线已变化，本版核查已失效" type="warning" />
        <router-link v-if="detail.parentId" :to="home+'/items/'+detail.parentId">上游事项</router-link>
        <p v-for="child in detail.children" :key="child.id"><router-link :to="home+'/items/'+child.id">协助事项 · {{ child.objective }} · {{ names(child.status) }}</router-link></p>
        <p>{{ scopeLine(detail.scope) }} · {{ time(detail.window.from) }} — {{ time(detail.window.to) }}</p>
        <p>执行人 {{ detail.assigneeAgentId }}　复查人 {{ detail.reviewerAgentId }}　首交截止 {{ time(detail.originalDueAt) }}</p>
        <p>必检项　{{ detail.requiredChecks.join('、') }}</p>
        <div class="versions">
          <article v-for="a in detail.artifacts" :key="a.id">
            <strong>V{{ a.version }}　{{ time(a.deliveredAt) }}</strong>
            <p v-for="(value,key) in a.snapshot.checks" :key="key">{{ key }}　<el-tag :type="value==='FAIL'?'danger':'info'">{{ names(value) }}</el-tag>　{{ difference(a.version,String(key),value) }}</p>
            <p>发现 {{ a.snapshot.findingCount }} 项 · 缺失证据 {{ a.gaps.join('、') || '无' }}</p>
            <p v-if="a.snapshot.ticketId"><router-link :to="{name:'demands-tickets',query:{ticketId:a.snapshot.ticketId}}">原工单 {{ a.snapshot.ticketId }}</router-link></p>
            <p v-if="a.snapshot.taskId">对端任务 {{ a.snapshot.taskId }}</p>
            <details><summary>查看版本校验信息</summary><small>SHA-256　{{ a.hash }}</small><p v-if="a.snapshot.baselineDigest">交付基线 {{ a.snapshot.baselineDigest }}</p></details>
            <p v-if="a.decision">{{ names(a.decision) }} · {{ a.reason }}</p>
          </article>
        </div>
        <p v-for="a in detail.attempts" :key="a.id">第 {{ a.sequenceNo }} 轮　{{ a.agentId }}　{{ names(a.status) }}　截止 {{ time(a.dueAt) }}</p>
        <el-form v-if="cap.assistance && cap.operate && assistTeams.length" label-width="95px">
          <el-form-item label="协助团队"><el-select v-model="target"><el-option v-for="t in assistTeams" :key="t.id" :label="t.name" :value="t.id"/></el-select></el-form-item>
          <el-form-item label="共享摘要"><el-input v-model="summary" maxlength="500" placeholder="仅填写经授权的脱敏摘要"/></el-form-item>
          <el-form-item label="验收范围"><el-input v-model="requirements" placeholder="研发仓库路径或测试用例键，逗号分隔，申请后冻结"/></el-form-item>
          <el-form-item label="到期"><el-date-picker v-model="expiresAt" type="datetime"/></el-form-item>
          <el-form-item><el-button :disabled="busy || !target || !summary.trim() || !expiresAt" @click="assist">申请协助</el-button></el-form-item>
        </el-form>
        <el-form v-if="detail.allowedActions.length && cap.operate" label-width="95px">
          <el-form-item label="操作"><el-radio-group v-model="operation"><el-radio-button v-for="op in detail.allowedActions" :key="op" :value="op">{{ names(op) }}</el-radio-button></el-radio-group></el-form-item>
          <el-form-item v-if="needsDecision" label="决定">
            <el-radio-group v-model="decision">
              <el-radio value="ACCEPT" :disabled="!choices.accept">通过当前版</el-radio>
              <el-radio value="RETURN" :disabled="!choices.return">退回</el-radio>
              <el-radio v-if="operation==='reviews'" value="ESCALATE">升级</el-radio>
              <template v-else><el-radio value="REASSIGN">改派</el-radio><el-radio value="CANCEL">取消</el-radio></template>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="原因"><el-input v-model="reason" type="textarea" maxlength="1000"/></el-form-item>
          <el-form-item v-if="needsDecision && decision==='RETURN'" label="缺失证据"><el-input v-model="missing" placeholder="多个检查项用英文逗号分隔"/></el-form-item>
          <el-form-item v-if="operation==='assignments'||(needsDecision && decision==='REASSIGN')" label="员工 ID"><el-input v-model="worker"/></el-form-item>
          <el-form-item v-if="operation==='assignments'||(needsDecision && ['RETURN','REASSIGN'].includes(decision))" label="新截止"><el-date-picker v-model="due" type="datetime"/></el-form-item>
          <el-form-item><el-button type="primary" :loading="busy" :disabled="!reason.trim() || !validDecision" @click="act">提交处理</el-button></el-form-item>
        </el-form>
      </template>
      <template v-else-if="section==='items'">
        <div class="filters">
          <el-select v-model="teamId" filterable :loading="fetchingTeams" clearable placeholder="全部授权团队" @change="filter"><el-option v-for="t in teams" :key="t.id" :value="t.id" :label="t.name"/></el-select>
          <el-select v-model="status" clearable placeholder="事项状态" @change="filter"><el-option v-for="s in ['ACTIVE','PLANNED','ESCALATED','ACCEPTED','CANCEL_PENDING','CANCELED']" :key="s" :value="s" :label="names(s)"/></el-select>
        </div>
        <div class="filters">
          <el-date-picker v-model="windowRange" type="datetimerange" start-placeholder="应交起点" end-placeholder="应交终点（不含）" @change="filter"/>
          <el-button v-if="metric" link type="primary" @click="focus(metric)">取消指标筛选</el-button>
        </div>
        <article v-if="overview">
          <strong>{{ teamId?teamName(teamId):'全部授权团队' }} · {{ clock(overview.from) }} 至 {{ clock(overview.to) }}</strong>
          <div class="progress">
            <button v-for="[key,title] in metrics" :key="key" :class="{picked:metric===key}" @click="focus(key)">
              {{title}}<strong>{{overview[key]}}</strong>
            </button>
          </div>
          <p v-if="overview.due">已到期，含 {{ overview.special }} 项专项任务。风险包括升级、检查失败或报告有发现的事项。</p>
          <p v-else-if="overview.plans">已启用巡检计划，本期零应交。</p>
          <p v-else>未启用巡检计划{{ items.length?'，下方为所选时段内的其他任务':'，可前往团队与计划绑定定时' }}。</p>
          <small>按首交截止统计，截至当前。点击指标查看对应事项，状态筛选仅作用于列表。</small>
        </article>
        <el-table :data="items" empty-text="当前范围无事项">
          <el-table-column label="事项" min-width="170"><template #default="{row}"><small>{{ names(row.kind) }}</small><br/><router-link :to="home+'/items/'+row.id">{{ row.objective }}</router-link></template></el-table-column>
          <el-table-column label="范围"><template #default="{row}">{{ scopeLine(row.scope) }}</template></el-table-column>
          <el-table-column prop="assigneeAgentId" label="执行人"/>
          <el-table-column label="执行" min-width="90"><template #default="{row}">{{ names(row.attemptState) }}</template></el-table-column>
          <el-table-column label="报告复查" min-width="92"><template #default="{row}">{{ names(row.reviewState) }}</template></el-table-column>
          <el-table-column label="截止时间" min-width="190"><template #default="{row}">{{ time(row.dueAt) }} <el-tag v-if="row.overdue || row.late" type="danger">{{ row.late?'迟交':'逾期' }}</el-tag></template></el-table-column>
          <el-table-column label="事项状态"><template #default="{row}">{{ names(row.status) }}</template></el-table-column>
          <el-table-column label="操作" width="106"><template #default="{row}">
            <el-button v-for="op in row.allowedActions" :key="op" link type="primary" :disabled="busy" @click="inlineAction(row,op)">{{ op==='takeover'?'接管':'转人工' }}</el-button>
          </template></el-table-column>
        </el-table>
      </template>
      <template v-else-if="section==='teams'">
        <el-empty v-if="!teams.length" description="没有可查看的协作团队，请核对团队与范围授权"/>
        <div v-if="teams.length" class="filters">
          <el-input v-model="search" clearable placeholder="按团队名称查找"/>
          <span>{{directory.length}} 个团队</span>
        </div>
        <el-empty v-if="teams.length && !directory.length" description="没有匹配团队"/>
        <article v-for="t in directory.slice((directoryPage-1)*20,directoryPage*20)" :key="t.id">
          <strong>{{ t.name }} · {{ names(t.kind) }} · {{ t.zoneId }} · {{ t.enabled?'已启用':'已暂停' }}</strong>
          <p>负责人 {{ t.leaderAgentId }}　有效至 {{ time(t.validUntil) }}</p>
          <p v-for="(g,index) in t.grants" :key="index">{{ g.subjectId }} · {{ scopeLine(g.scope) }} · {{ g.actions.map(names).join('、') }}</p>
          <p v-for="p in plans.filter(p=>p.teamId===t.id)" :key="p.id">{{ p.agentId }} · {{ p.zoneId }} · 计划游标 {{ time(p.nextTrigger) }} · {{ p.requiredChecks.join('、') }}
            <el-button v-if="p.enabled && t.myGrants.some(g=>g.actions.includes('MANAGE'))" :disabled="busy" @click="unbind(p)">解绑计划</el-button>
            <span v-if="!p.enabled">已解绑</span>
          </p>
        </article>
        <el-pagination v-if="directory.length>20" v-model:current-page="directoryPage" :total="directory.length" :page-size="20" layout="prev,pager,next"/>
      </template>
      <template v-else-if="section==='digests'">
        <el-empty v-if="!loading && !digests.length" description="暂无授权日报"/>
        <article v-for="d in digests" :key="d.id">
          <strong>{{ d.teamName || teamName(d.teamId) }} · 截至 {{ time(d.cutoffAt) }} · V{{ d.version }}</strong>
          <p>生成于 {{ d.generatedAt?time(d.generatedAt):'未记录' }}　缺报 {{ d.summary.missing.length }}　{{ comparison(d) }}</p>
          <p>应交 {{ d.summary.due }}　实交 {{ d.summary.delivered }}　报告验收 {{ d.summary.accepted }}　迟交 {{ d.summary.late }}</p>
          <p v-for="line in d.lines" :key="line.id">
            <el-tag v-if="line.carry" type="warning">跨日风险</el-tag>
            {{ scopeLine(line.scope) }}　
            <router-link :to="home+'/items/'+line.id">{{line.objective}}</router-link>　
            {{ !line.delivery?'缺报':line.delivery>line.deadline?'迟交':'按时交付' }}　{{line.accepted?'报告已通过':''}}
            <br/>责任人 {{line.riskOwner || '未记录'}}　<span v-if="!line.delivery">缺口 · 尚未提交</span>
            <template v-else>
              <el-tag v-if="line.failedChecks?.length" type="danger">检查失败 {{line.failedChecks.join('、')}}</el-tag>
              <span v-else>{{line.failedChecks?'无失败项':'历史检查结果未记录'}}</span>
              {{line.gaps?.length?'证据缺口 '+line.gaps.join('、'):line.gaps?'证据完整':''}}
              {{line.findingCount?'发现 '+line.findingCount+' 项':''}}
            </template>
          </p>
        </article>
      </template>
      <template v-else-if="section==='inbox'">
        <el-checkbox v-model="unread" @change="filter">仅未读</el-checkbox>
        <el-checkbox v-model="todo" @change="filter">仅待办理</el-checkbox>
        <article v-for="n in notices" :key="n.id">
          <router-link :to="home+'/items/'+n.itemId">{{ names(n.eventType) }}</router-link>
          {{ n.information?'通知':n.handledAt?'已办理':'待办理' }} · {{ n.readAt?'已读':'未读' }}
          <el-button v-if="!n.readAt" link @click="mark(n)">标为已读</el-button>
        </article>
      </template>
      <el-pagination v-if="total>20" v-model:current-page="page" :total="total" :page-size="20" layout="prev,pager,next" @current-change="load"/>
    </template>
  </section>
</template>
<style scoped>
.progress{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin:16px 0}
.progress>*{border:1px solid var(--el-border-color-lighter);background:var(--el-fill-color-light);border-radius:8px;text-align:left;color:var(--el-text-color-secondary);padding:12px;font:inherit}
.progress strong{display:block;font-size:17px;color:var(--el-text-color-primary);margin-top:6px}
.progress button{cursor:pointer}.progress button strong{font-size:24px}
.progress .picked,.progress button:hover{border-color:var(--el-color-primary);background:var(--el-color-primary-light-9)}
summary{cursor:pointer;color:var(--el-color-primary)}

.collab{padding:20px;background:var(--el-bg-color);min-height:340px;border-radius:10px}
header,nav,.filters{display:flex;gap:16px;align-items:center;margin-bottom:16px}
header{justify-content:space-between}h2{margin:0;font-size:20px}
a{color:var(--el-color-primary);text-decoration:none}
nav{border-bottom:1px solid var(--el-border-color);flex-wrap:wrap}nav a{color:var(--el-text-color-regular);padding:10px 0}
nav .active{color:var(--el-color-primary);border-bottom:2px solid currentColor}
.filters{max-width:460px}.versions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:12px}
article{border:1px solid var(--el-border-color);padding:16px;border-radius:8px;margin:8px 0;overflow-wrap:anywhere}
p,small{color:var(--el-text-color-regular)}.el-form{max-width:760px;margin-top:20px}.el-pagination{margin-top:12px}
</style>
