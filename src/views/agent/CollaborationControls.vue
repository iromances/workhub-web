<script setup lang="ts">
import OrganizationChanges from './OrganizationChanges.vue'
import { ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PortalPager from './PortalPager.vue'
import { usePortalPage } from './usePortalPage'
import { readCollaboration as readOne, writeCollaboration as write } from '@/api/agentCollaboration'
import type { Team } from '@/types/agentCollaboration'
import http from '@/api/http'

interface Peer { differences?:{label:string;before:string;after:string;changed:boolean}[]; inspections?:{checkedAt:string;accepted:boolean;cardVersion:string}[]; id:string; teamId:string; alias:string; version:number; enabled:boolean; cardHash?:string; tenant:string; failures:number; reviewRequired:boolean; canRestore:boolean; endpointChanged:boolean; pendingCard?:string; protocolVersion:string }
const titles:Record<string,string>={
  SUCCEEDED:'执行成功',FAILED:'执行失败',FINISH:'完成执行',CREATED:'已创建',DELIVERED:'已交付',WAITING:'待处理',DISPATCH:'派发',START:'开始执行',QUEUED:'已排队',CREATE_TEAM:'新建团队',UPDATE_TEAM:'变更团队',CREATE_ITEM:'派发事项',DIGEST:'生成日报',MANUAL:'转人工',TERMINAL_CONFLICT:'终态冲突',EXPORT:'导出',ASSIST_REQUEST:'申请协助',REVIEWED:'已复查',PEER_PAUSED:'暂停连接',FIVE_FAILURES:'连续失败五次',ZONE:'组织时区',READY:'已就绪',APPLIED:'已执行',CHANGE:'治理申请',CANCELED:'已取消',
  MISSED:'漏检',WRONG_RETURN:'错误退回',EFFECTIVE:'有效补查',INSUFFICIENT:'证据不足',ACCEPTED:'通过',RETURNED:'退回',REVIEWS:'报告复查',REVIEW:'复查',NORMAL:'常规',GUARANTEED:'保障',RESERVE:'预留',SETTLE:'结算',RELEASE:'释放',ACTIVE:'办理中',OK:'完成',ASSIGN:'事项指派',ASSIST:'跨团队协助',REMOTE:'远端委派',REMOTE_SEND:'远端发送',PENDING:'待审批',APPROVED:'已批准',REJECTED:'已驳回',CONSUMED:'已执行',EXPIRED:'已过期',APPROVE:'批准',REJECT:'驳回'}
const person=(x:string)=>x.length>30?'成员 '+x.slice(0,8):x
interface Approval { canDecide?:boolean;beforeText?:string;afterText?:string;reason?:string;currentVersion?:number; team:string;steps?:{actor:string;reason:string;decision:string;step_no:number}[]; id:string; version:number; levels:number; applicant:string; status:string; frozenHash:string; action:string; expiresAt:string }
interface Quality { due:number; onTime:number; percent:number|null; median:number|null; p95:number|null; backlog:number[] }
interface Sample { id:string; artifactId:string; itemId:string; version:number; stratum:string; decision:string|null }
interface Impact {team_id:string;batch_id:string;stratum:string;chosen:number;candidates:number;reviewed:number;missed:number;effective:number;wrong_return:number;insufficient:number}
const columns:Record<string,string>={id:'记录号',trace_id:'追踪号',item_id:'事项号',action_code:'操作',version:'版本',outcome:'结果',created_at:'记录时间',attempt_id:'执行号',period_key:'周期',entry_type:'类型',pool:'额度池',seconds:'秒数',amount:'金额',currency:'币种',price_version:'价格版本'}
function cell(k:string,v:unknown) {
  if(v==null) return k==='amount'?'未计价':'—'
  const x=String(v)
  if(k==='created_at') return new Date(x).toLocaleString('zh-CN',{hour12:false})
  return (k==='id'||k.endsWith('_id'))?x.slice(0,8):titles[x] || x
}
interface Assist { requirements?:string[]; id:string; version:number; teamId:string; summary:string; expiresAt:string }
const props = defineProps<{section:string;teams:Team[];operate:boolean}>()
const emit = defineEmits<{ saved:[] }>()
const quality = ref<Quality>()
const teamId = ref(''), alias = ref(''), message = ref(''), report = ref('audit')
const busy = ref(false)
const sampleMonth=ref('')
const sampleTeam=()=>props.teams.find(t=>t.id===teamId.value && t.myGrants.some(g=>g.actions.includes('SAMPLE') && g.actions.includes('GOVERN')))
interface Policy { team_id:string; line_code:string; env_code:string; action_code:string; version:number; levels:number; valid_until:string }
interface Quota { measured:number; period_key:string; pool:string; max_runs:number; used_runs:number; reserved_runs:number; max_seconds:number; used_seconds:number; reserved_seconds:number; priced:number }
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
const rowsList=usePortalPage<Record<string,unknown>>(()=>props.section==='governance' ? {path:report.value} : undefined)
const rows=rowsList.rows
const quotasList=usePortalPage<Quota>(()=>props.section==='governance' && teamId.value ? {path:'quotas',params:{teamId:teamId.value}} : undefined)
const quotas=quotasList.rows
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
    const kind=report.value
    await ElMessageBox.confirm('导出当前有权查看的全部记录，下载将记入审计。','确认导出')
    const res=await http.get('/agent-collaboration/'+kind,{params:{format:'csv'},responseType:'blob'})
    if(!String(res.headers['content-type']).includes('text/csv')) throw new Error()
    const link=document.createElement('a')
    link.href=URL.createObjectURL(res.data)
    link.download=kind+'.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  } catch(e) { if(typeof e!=='string') ElMessage.error('下载失败，请核对导出权限') }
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
    </article>
    <PortalPager :list="peersList" label="测试连接"/>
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
        {{ teams.find(t=>t.id===p.team_id)?.name }} · {{ p.line_code }} / {{ p.env_code }} · {{ titles[p.action_code] || p.action_code }}
        · V{{ p.version }} · {{ p.levels===-1?'禁止':'L'+p.levels }} · 截止 {{ p.valid_until }} UTC
      </article>
    <PortalPager :list="policiesList" label="审批策略"/>
      <h3>发布审批策略</h3>
      <p>委派与改派至少一级，外发至少两级。禁止执行可选择 -1。首次发布的原版本填 0。</p>
      <div class="bar">
        <el-select v-model="teamId" placeholder="选择团队" @change="grantIndex=undefined"><el-option v-for="t in teams" :key="t.id" :value="t.id" :label="t.name"/></el-select>
        <el-select v-model="grantIndex" placeholder="授权范围"><el-option v-for="(g,n) in grants()" :key="n" :value="n" :label="g.scope.businessLineCode+' / '+g.scope.environmentCode"/></el-select>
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
    <h3>团队额度</h3>
    <p v-if="!quotas.length && !quotasList.loading.value && !quotasList.error.value">{{ teamId?'暂无可见额度':'请先选择团队' }}</p>
    <article v-for="q in quotas" :key="q.period_key+q.pool">
      <b>{{ q.period_key }} · {{ q.pool==='GUARANTEED'?'保障额度':'常规额度' }}</b>
      <p>次数　已用 {{ q.used_runs }} · 预留 {{ q.reserved_runs }} · 可用 {{ q.max_runs-q.used_runs-q.reserved_runs }}</p>
      <p>秒数　已用 {{ q.used_seconds }} · 预留 {{ q.reserved_seconds }} · 可用 {{ q.max_seconds-q.used_seconds-q.reserved_seconds }}</p>
      <p>运行时长计量覆盖率　{{ q.measured }} / {{ q.used_runs+q.reserved_runs }}　{{ q.used_runs+q.reserved_runs?(100*q.measured/(q.used_runs+q.reserved_runs)).toFixed(1)+'%':'无数据' }}</p>
      <p>已结算执行的计价覆盖率　{{ q.priced }} / {{ q.used_runs }}　{{ q.used_runs?(100*q.priced/q.used_runs).toFixed(1)+'%':'无数据' }}
        <el-tag v-if="q.used_runs>q.priced" type="warning">{{q.used_runs-q.priced}} 次无有效价格或可信用量，未计价</el-tag></p>
      <p>未结额度　{{q.reserved_runs}} 次 · {{q.reserved_seconds}} 秒</p>
    </article>
    <PortalPager :list="quotasList" label="团队额度"/>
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
      <el-radio-group v-model="report"><el-radio-button value="audit">审计</el-radio-button><el-radio-button value="usage">用量</el-radio-button></el-radio-group>
      <el-button v-if="canExport()" @click="download">导出 CSV</el-button>
    </div>
    <el-table :data="rows" empty-text="暂无数据">
      <el-table-column v-for="key in Object.keys(rows[0]||{})" :key="key" :label="columns[key] || key" min-width="120">
        <template #default="{row}">{{cell(key,row[key])}}</template>
      </el-table-column>
    </el-table>
    <PortalPager :list="rowsList" label="授权记录"/>
  </template>
</template>
<style scoped>
.bar{display:flex;gap:12px;max-width:660px;margin:12px 0}
article{overflow-wrap:anywhere;border:1px solid var(--el-border-color);padding:16px;border-radius:8px;margin:8px 0}
</style>

<style scoped>
.diff{width:100%;text-align:left;border-collapse:collapse;margin:12px 0}.diff th,.diff td{padding:7px;border-bottom:1px solid var(--el-border-color-lighter)}
</style>
