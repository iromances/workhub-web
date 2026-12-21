<script setup lang="ts">
import { computed, inject, ref, watch, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { Capability, Grant, Team, Scope } from '@/types/agentCollaboration'
import type { AgentOptions } from '@/types/agent'
import { stopImpact, writeCollaboration as write } from '@/api/agentCollaboration'
import { scopeText } from './agentOrganization'

const props = defineProps<{ teams:Team[]; cap:Capability; section:string }>()
const emit = defineEmits<{ saved:[] }>()
// 范围里的业务线写「名称（编码）」：对照由协作工作台提供，没有时范围仍是「编码/环境」。
const lineScopes = inject<Ref<AgentOptions['scopes']>>('agentLineScopes', ref<AgentOptions['scopes']>([]))
const scopeLine=(scope:Scope)=>scopeText(scope.businessLineCode,scope.environmentCode,lineScopes.value)
const mode = ref(''), teamId = ref(''), worker = ref(''), line = ref(''), env = ref('')
const from = ref<Date>(), to = ref<Date>(), deadline = ref<Date>(), until = ref<Date>()
const name = ref(''), kind = ref('INSPECTION'), lead = ref(''), takeover = ref('')
const objective = ref(''), checks = ref(''), zone = ref('Asia/Shanghai'), schedule = ref(1), minutes = ref(60)
const grants = ref<Grant[]>([])
const edit = ref<Team>()
const autoReview = ref(false)
const remote = ref(false)
const priority = ref<'HIGH' | 'NORMAL' | 'LOW'>('NORMAL')
const busy = ref(false)
const team = computed(()=>props.teams.find(t=>t.id===teamId.value))
const scope = computed<Scope>(()=>({businessLineCode:line.value.trim(),environmentCode:env.value.trim()}))
const action = computed(()=> mode.value==='plans'?'MANAGE':mode.value==='items'?'ASSIGN':'DIGEST')
const authorized = computed(()=>props.teams.filter(t=>t.enabled && t.myGrants.some(g=>g.actions.includes(action.value))))
const ranges = computed(()=>team.value?.myGrants.filter(g=>g.actions.includes(action.value)) || [])
const titles:Record<string,string> = {teams:'团队授权',items:'专项派工',plans:'绑定原定时',digests:'重算日报'}
let key='', signature=''
function add() {
  grants.value.push({subjectType:'AGENT',subjectId:'',scope:{businessLineCode:'',environmentCode:''},actions:[]})
}
function open(tab:string, existing?:Team) {
  key = signature = ''
  edit.value = existing
  autoReview.value = existing?.autoReview ?? false
  mode.value = tab
  remote.value = false
  priority.value = 'NORMAL'
  name.value = existing?.name || ''
  kind.value = existing?.kind || 'INSPECTION'
  lead.value = existing?.leaderAgentId || ''
  takeover.value = existing?.takeoverUser || ''
  until.value = existing ? new Date(existing.validUntil) : undefined
  grants.value = JSON.parse(JSON.stringify(existing?.grants || []))
  from.value = to.value = deadline.value = undefined
  teamId.value = line.value = env.value = worker.value = objective.value = checks.value = ''
}
watch(teamId,()=>{ line.value = env.value = worker.value = '' })
async function submit(enable:boolean) {
  const path = mode.value
  if (!path || busy.value) return
  const requiredChecks = checks.value.split(',').map(s=>s.trim()).filter(Boolean)
  const data = path==='teams' ? {
     reason:objective.value.trim()||undefined,name:name.value,kind:kind.value,enabled:enable,autoReview:autoReview.value,
    leaderAgentId:lead.value,takeoverUser:takeover.value,validUntil:until.value?.toISOString(),
    expectedVersion:edit.value?.version,grants:grants.value,parentId:edit.value?.parentId,
  } : path==='digests' ? {teamId:teamId.value,cutoffAt:to.value?.toISOString(),reason:objective.value}
    : path==='plans' ? {
      teamId:teamId.value,scope:scope.value,agentId:worker.value,initialFrom:from.value?.toISOString(),
      scheduleVersion:schedule.value,zoneId:zone.value,deadlineMinutes:minutes.value,enabled:enable,requiredChecks,
    } : {
      teamId:teamId.value,scope:scope.value,kind:remote.value?'REMOTE_CHECK':'SPECIAL_INSPECTION',assigneeAgentId:worker.value,
      priority:remote.value?'NORMAL':priority.value,
      reviewerAgentId:team.value?.leaderAgentId,objective:objective.value,requiredChecks,dueAt:deadline.value?.toISOString(),
      window:{from:from.value?.toISOString(),to:to.value?.toISOString()},
    }
  const mark=JSON.stringify(data)
  if (signature!==mark) { key=crypto.randomUUID(); signature=mark }
  busy.value=true
  try {
    const impact=!enable && edit.value?await stopImpact(path+"/"+edit.value.id,edit.value.version):undefined
    await ElMessageBox.confirm((path==='teams'||path==='plans')?(enable?'确认启用当前范围？请先核对成员、窗口和授权。':(impact?.text || '确认保存为停用状态？')):'确认'+titles[path]+'？','确认操作')
    const receipt=await write(path+(edit.value?'/'+edit.value.id:''),{...data,requestKey:key},edit.value?'put':'post',impact?.key)
    if(receipt.approvalId) await ElMessageBox.alert('已冻结变更，须由其他治理审批人确认。编号 '+receipt.approvalId,'待审批')
    mode.value=''
    emit('saved')
  } catch(e) {
    if(typeof e!=='string') ElMessage.error('提交失败，请核对授权、版本、必填字段及时间范围')
  } finally { busy.value=false }
}
</script>

<template>
  <div v-if="cap.operate" class="commands">
    <el-button v-if="section==='teams' && cap.manage" @click="open('teams')">新建团队</el-button>
    <el-dropdown v-if="section==='teams' && cap.manage && teams.length" @command="(t:Team)=>open('teams',t)">
      <el-button>维护授权</el-button>
      <template #dropdown><el-dropdown-menu><el-dropdown-item v-for="t in teams" :key="t.id" :command="t">{{ t.name }}</el-dropdown-item></el-dropdown-menu></template>
    </el-dropdown>
    <el-button v-if="section==='teams' && teams.some(t=>t.myGrants.some(g=>g.actions.includes('MANAGE')))" @click="open('plans')">绑定原定时</el-button>
    <el-button v-if="section==='items' && teams.some(t=>t.myGrants.some(g=>g.actions.includes('ASSIGN')))" type="primary" @click="open('items')">专项派工</el-button>
    <el-button v-if="section==='digests' && teams.some(t=>t.myGrants.some(g=>g.actions.includes('DIGEST')))" @click="open('digests')">重算日报</el-button>
  </div>
  <el-dialog :model-value="!!mode" :title="titles[mode]" width="min(780px,94vw)" @close="mode=''">
    <el-form label-width="110px">
      <template v-if="mode==='teams'">
        <el-form-item label="团队"><el-input v-model="name" placeholder="团队名称"/></el-form-item>
        <el-form-item label="职责"><el-radio-group v-model="kind" :disabled="!!edit"><el-radio value="INSPECTION">巡检</el-radio><el-radio value="DEVELOPMENT">研发</el-radio><el-radio value="TEST">测试</el-radio></el-radio-group></el-form-item>
        <el-form-item label="负责人"><el-input v-model="lead" placeholder="数字员工 ID"/></el-form-item>
        <el-form-item label="自动复查"><el-switch v-model="autoReview"/><span>需为负责人同时授权查看和复查，失败转人工</span></el-form-item>
        <el-form-item label="接管人"><el-input v-model="takeover" placeholder="用户名"/></el-form-item>
        <el-form-item v-if="edit" label="变更理由"><el-input v-model="objective" maxlength="500" placeholder="说明成员或授权调整的原因"/></el-form-item>
        <el-form-item label="有效至"><el-date-picker v-model="until" type="datetime"/></el-form-item>
        <p>每条授权只适用于一个业务线与环境组合。空范围不授予任何权限。</p>
        <div v-for="(g,n) in grants" :key="n" class="grant">
          <el-select v-model="g.subjectType"><el-option label="员工" value="AGENT"/><el-option label="用户" value="USER"/></el-select>
          <el-input v-model="g.subjectId" placeholder="主体 ID"/>
          <el-input v-model="g.scope.businessLineCode" placeholder="业务线"/>
          <el-input v-model="g.scope.environmentCode" placeholder="环境"/>
          <el-select v-model="g.actions" multiple collapse-tags placeholder="操作">
            <el-option v-for="a in ['VIEW','ASSIGN','WORK','REVIEW','ASSIST','MANAGE','DIGEST','TAKEOVER','AUDIT','EXPORT','SAMPLE','APPROVE','GOVERN','REMOTE']" :key="a" :value="a"/>
          </el-select>
          <el-button link type="danger" @click="grants.splice(n,1)">移除</el-button>
        </div>
        <el-button @click="add">添加授权</el-button>
      </template>
      <template v-else>
        <el-form-item label="团队"><el-select v-model="teamId"><el-option v-for="t in authorized" :key="t.id" :label="t.name" :value="t.id"/></el-select></el-form-item>
        <template v-if="mode!=='digests'">
          <el-form-item label="授权范围"><el-radio-group :model-value="line+'/'+env">
            <el-radio v-for="(g,n) in ranges" :key="n" :value="g.scope.businessLineCode+'/'+g.scope.environmentCode" @change="line=g.scope.businessLineCode;env=g.scope.environmentCode">{{ scopeLine(g.scope) }}</el-radio>
          </el-radio-group></el-form-item>
          <el-form-item label="受派员工"><el-input v-model="worker" placeholder="员工 ID"/></el-form-item>
          <el-form-item v-if="mode==='items' && cap.a2a" label="独立测试对端"><el-switch v-model="remote"/>仅校验合成材料，需另行发送</el-form-item>
          <el-form-item label="必检项"><el-input v-model="checks" placeholder="检查项键，以英文逗号分隔"/></el-form-item>
          <el-form-item label="窗口开始"><el-date-picker v-model="from" type="datetime"/></el-form-item>
        </template>
        <template v-if="mode==='plans'">
          <el-form-item label="原定时版本"><el-input-number v-model="schedule" :min="0"/></el-form-item>
          <el-form-item label="时区"><el-input v-model="zone"/></el-form-item>
          <el-form-item label="截止偏移分钟"><el-input-number v-model="minutes" :min="1" :max="10080"/></el-form-item>
        </template>
        <template v-else>
          <el-form-item :label="mode==='digests'?'统计截至':'窗口结束'"><el-date-picker v-model="to" type="datetime"/></el-form-item>
          <el-form-item v-if="mode==='items'" label="首交截止"><el-date-picker v-model="deadline" type="datetime"/></el-form-item>
          <el-form-item v-if="mode==='items' && !remote" label="派工优先级">
            <el-radio-group v-model="priority">
              <el-radio-button value="HIGH">高</el-radio-button>
              <el-radio-button value="NORMAL">普通</el-radio-button>
              <el-radio-button value="LOW">低</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <el-form-item :label="mode==='digests'?'重算原因':'巡检目标'"><el-input v-model="objective" type="textarea"/></el-form-item>
        </template>
      </template>
    </el-form>
    <template #footer>
      <el-button v-if="mode==='teams'||mode==='plans'" :disabled="busy" @click="submit(false)">保存并停用</el-button>
      <el-button type="primary" :loading="busy" @click="submit(true)">{{ mode==='teams'||mode==='plans'?'保存并启用':'确认提交' }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.commands{display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap}
.grant{display:grid;grid-template-columns:90px repeat(3,1fr) 140px 42px;gap:5px;margin-bottom:6px}
@media(max-width:700px){.grant{grid-template-columns:1fr 1fr}}
</style>
