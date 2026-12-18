<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PortalPager from './PortalPager.vue'
import { usePortalPage } from './usePortalPage'
import { writeCollaboration as write } from '@/api/agentCollaboration'
import type { Team } from '@/types/agentCollaboration'

const kinds:Record<string,string>={ZONE:'组织时区',QUOTA:'额度调整',GRANTS:'授权范围',USAGE:'用量核销'}
const states:Record<string,string>={PENDING:'待审批',APPLIED:'已执行',REJECTED:'已驳回'}
function describe(r:Change) {
  const x=JSON.parse(r.body)
  if(r.kind==='ZONE') return x.zoneId
  if(r.kind==='QUOTA') return x.period+' · '+(x.pool==='NORMAL'?'常规':'保障')+' · '+x.runs+' 次 / '+x.seconds+' 秒'
  if(r.kind==='USAGE') return x.started?'已启动，实耗 '+x.seconds+' 秒':'未启动，释放预留'
  return '负责人 '+person(x.leaderAgentId)+' · 接管人 '+person(x.takeoverUser)+' · '+(x.grants||[]).length+' 项授权'
}
function person(s?:string) {return !s?'尚未审批':s.length>30?'成员 '+s.slice(0,8):s}
interface Change { canDecide?:boolean;currentVersion?:boolean;expires_at?:string; before_summary?:string;decided_by?:string; id:string; applicant:string; kind:string; body:string; status:string; version:number; digest:string; decision_reason?:string }
const props=defineProps<{ teams:Team[] }>()
const selected=ref('')
const available=computed(()=>props.teams.filter(t=>t.myGrants.some(g=>g.actions.includes('GOVERN'))))
const team=computed(()=>available.value.find(t=>t.id===selected.value))
const changes=usePortalPage<Change>(()=>team.value?{path:'changes',params:{teamId:team.value.id}}:undefined)
const rows=changes.rows, busy=ref(false)
const kind=ref('ZONE'), reason=ref(''), zoneId=ref(''), pool=ref('NORMAL'), period=ref('')
const runs=ref(0), seconds=ref(0), receipt=ref(''), attemptId=ref(''), started=ref(true)
let fingerprint='', key=''
watch(team,()=>{
  zoneId.value=team.value?.zoneId || ''
  reason.value=period.value=attemptId.value=receipt.value=''
  seconds.value=runs.value=0
  started.value=true
})
async function send(row?:Change,approve=false) {
  if(!team.value || busy.value || !reason.value.trim()) return
  const body=row?{expectedVersion:row.version,approve,digest:row.digest,reason:reason.value}:
    {teamId:selected.value,expectedVersion:team.value.version,kind:kind.value,reason:reason.value,
      ...(kind.value==='ZONE'?{zoneId:zoneId.value}:kind.value==='QUOTA'?{period:period.value,pool:pool.value,runs:runs.value,seconds:seconds.value}:
      {attemptId:attemptId.value,receipt:receipt.value,started:started.value,seconds:seconds.value})}
  const path=row?'changes/'+row.id+'/decisions':'changes'
  const mark=path+JSON.stringify(body)
  if(fingerprint!==mark){fingerprint=mark;key=crypto.randomUUID()}
  busy.value=true
  try {
    await ElMessageBox.confirm(row?(approve?'批准并按冻结内容执行？':'驳回本次申请？'):'提交给其他治理审批人复核？','治理变更')
    await write(path,{...body,requestKey:key})
    reason.value=key=fingerprint=''
    await changes.fetchPage()
  } catch(e) { if(typeof e!=='string') ElMessage.error('操作失败，请核对版本、权限及回执') }
  finally { busy.value=false }
}
</script>
<template>
  <section class="changes" v-if="available.length">
    <h3>组织变更与核销</h3>
    <el-select v-model="selected" placeholder="选择治理团队" filterable :disabled="busy">
      <el-option v-for="t in available" :key="t.id" :label="t.name" :value="t.id"/>
    </el-select>
    <el-form v-if="team" label-width="96px" :disabled="busy">
      <el-form-item label="变更类型"><el-radio-group v-model="kind">
        <el-radio value="ZONE">组织时区</el-radio><el-radio value="QUOTA">调整额度</el-radio><el-radio value="USAGE">核销用量</el-radio>
      </el-radio-group></el-form-item>
      <el-form-item v-if="kind==='ZONE'" label="时区"><el-input v-model="zoneId" placeholder="IANA 时区"/></el-form-item>
      <template v-if="kind==='QUOTA'">
        <el-form-item label="自然月"><el-date-picker type="month" value-format="YYYY-MM" v-model="period"/></el-form-item>
        <el-form-item label="额度池"><el-radio-group v-model="pool"><el-radio value="NORMAL">常规</el-radio><el-radio value="GUARANTEED">保障</el-radio></el-radio-group></el-form-item>
        <el-form-item label="次数上限"><el-input-number v-model="runs" :precision="0" :min="0"/></el-form-item>
      </template>
      <template v-if="kind==='USAGE'">
        <el-form-item label="执行编号"><el-input v-model="attemptId"/></el-form-item>
        <el-form-item label="回执编号"><el-input v-model="receipt" maxlength="128" placeholder="仅填写核验编号，不含正文或密钥"/></el-form-item>
        <el-form-item label="实际启动"><el-switch v-model="started"/></el-form-item>
      </template>
      <el-form-item v-if="kind!=='ZONE'" :label="kind==='USAGE'?'实际秒数':'秒数上限'"><el-input-number v-model="seconds" :min="0" :precision="0"/></el-form-item>
      <el-form-item label="理由"><el-input v-model="reason" placeholder="申请或审批理由" maxlength="500"/></el-form-item>
      <el-button :disabled="!reason.trim()" @click="send()">提交治理申请</el-button>
      <article v-for="r in rows" :key="r.id">
        <b>{{ kinds[r.kind] }}　<el-tag>{{ states[r.status] || '待核对' }}</el-tag></b>
        <p>申请人 {{ person(r.applicant) }}　团队 {{ team.name }}</p>
        <p>{{ r.before_summary || '未记录原值' }} → <strong>{{ describe(r) }}</strong></p>
        <p>申请理由　{{ JSON.parse(r.body).reason || '历史申请未附理由' }}</p>
        <p v-if="r.expires_at">审批截止　{{ new Date(r.expires_at).toLocaleString('zh-CN',{hour12:false}) }} {{r.status==='PENDING' && !r.currentVersion?'已失效':''}}</p>
        <p>审批人　{{ person(r.decided_by) }}　{{ r.decision_reason }}</p>
        <details><summary>核对冻结信息</summary><small>摘要 {{r.digest}}</small>
          <p v-for="(g,i) in JSON.parse(r.body).grants || []" :key="i">{{person(g.subjectId)}} · {{g.scope.businessLineCode}} / {{g.scope.environmentCode}} · {{g.actions.join('、')}}</p>
        </details>
        <template v-if="r.status==='PENDING' && r.canDecide">
          <el-button :disabled="!reason.trim()" @click="send(r,true)">批准并执行</el-button>
          <el-button :disabled="!reason.trim()" @click="send(r,false)">驳回申请</el-button>
        </template>
      </article>
      <PortalPager :list="changes" label="治理变更"/>
    </el-form>
  </section>
</template>
<style scoped>
.changes{max-width:820px}.changes article{padding:14px;border:1px solid var(--el-border-color);border-radius:8px;line-height:1.6;overflow-wrap:anywhere}.changes summary{cursor:pointer;color:var(--el-color-primary)}.el-form,article{margin-top:18px}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--el-fill-color-light);padding:12px}
</style>
