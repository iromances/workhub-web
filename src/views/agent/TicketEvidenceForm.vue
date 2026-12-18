<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { Detail } from '@/types/agentCollaboration'
import { writeCollaboration } from '@/api/agentCollaboration'

const props=defineProps<{item:Detail}>()
const emit=defineEmits<{saved:[]}>()
const ticketId=ref(''),runId=ref(''),baseline=ref(''),release=ref('')
const busy=ref(false)
const repos=ref<{repository:string;branch:string;sha:string;mr:string}[]>([])
watch(()=>props.item, i=>{
  ticketId.value=runId.value=baseline.value=release.value=''
  repos.value=i.requiredChecks.map(repository=>({repository,branch:'',sha:'',mr:''}))
},{immediate:true})
let stamp='', key=''
async function bind() {
  if (busy.value) return
  const i=props.item, dev=i.kind==='DEV_REVIEW'
  const body={ticketId:ticketId.value.trim(),runId:runId.value.trim(),expectedVersion:i.version,
    expectedRepositories:dev?Object.fromEntries(repos.value.map(r=>[r.repository,{...r,verified:true}])):undefined,
    requiredCases:dev?undefined:i.requiredChecks,baselineDigest:baseline.value.trim()||undefined,
    releaseVersion:release.value.trim()||undefined}
  const mark=i.id+JSON.stringify(body)
  if(mark!==stamp) { stamp=mark; key=crypto.randomUUID() }
  busy.value=true
  try {
    await ElMessageBox.confirm('只关联原工单已有的成功轮次。服务端将重新核对声明、范围和版本。','核对工单交付')
    if (props.item!==i || mark!==stamp) return
    await writeCollaboration('items/'+i.id+'/ticket-evidence',{...body,requestKey:key})
    emit('saved')
  } catch(e) {
    if(typeof e!=='string') ElMessage.error('关联未完成，请检查正式报告、工单版本及冻结范围')
  } finally {busy.value=false}
}
</script>
<template>
  <el-form label-width="110px">
    <h3>关联原工单交付</h3>
    <el-form-item label="工单 ID"><el-input v-model="ticketId" placeholder="原工单数字 ID"/></el-form-item>
    <el-form-item label="成功轮次"><el-input v-model="runId" placeholder="工单会话轮次 ID"/></el-form-item>
    <template v-if="item.kind==='DEV_REVIEW'">
      <el-form-item v-for="r in repos" :key="r.repository" :label="r.repository">
        <el-input v-model="r.branch" placeholder="分支"/>
        <el-input v-model="r.sha" placeholder="40 位提交 SHA"/>
        <el-input v-model="r.mr" placeholder="合并请求引用"/>
      </el-form-item>
    </template>
    <template v-else>
      <el-form-item label="基线摘要"><el-input v-model="baseline" placeholder="已验收研发成果的 64 位摘要"/></el-form-item>
      <el-form-item label="上线版本"><el-input v-model="release" placeholder="上线后复查时必填"/></el-form-item>
    </template>
    <el-form-item><el-button :disabled="busy || !ticketId || !runId" @click="bind">关联并核验</el-button></el-form-item>
  </el-form>
</template>
