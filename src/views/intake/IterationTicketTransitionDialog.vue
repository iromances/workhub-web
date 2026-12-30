<script setup lang="ts">
import TestingBetaLabel from './TestingBetaLabel.vue'
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { runIterationTicketSubmitTestReview, transitionIterationTicket } from '@/api/iteration-ticket'
import type {
  IterationTicket,
  IterationTicketAction,
  IterationTicketOptions,
} from '@/types/iteration-ticket'
import {
  buildTransitionPayload,
  createDefaultTransitionDraft,
  TICKET_ACTION_LABELS,
  validateTransitionDraft,
  type TransitionDraft,
} from './iterationTicket'

const props = defineProps<{
  modelValue: boolean
  ticket: IterationTicket | null
  action: IterationTicketAction | null
  options: IterationTicketOptions
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  updated: [ticket: IterationTicket]
}>()

const submitting = ref(false)
const reviewing = ref(false)
const draft = ref<TransitionDraft | null>(null)
const localTicket = ref<IterationTicket | null>(null)

watch(
  () => [props.modelValue, props.ticket?.id, props.ticket?.version, props.action] as const,
  ([open]) => {
    if (open && props.ticket && props.action) {
      localTicket.value = props.ticket
      draft.value = createDefaultTransitionDraft(props.ticket, props.action)
    }
  },
  { immediate: true },
)

const title = computed(() => {
  if (!props.action || !localTicket.value) return '阶段流转'
  return `${TICKET_ACTION_LABELS[props.action]} · ${localTicket.value.ticketNo}`
})

const testEnvironments = computed(() => {
  const bl = props.options.businessLines.find(b => b.code === localTicket.value?.businessLineCode)
  const envs = (bl?.environments || ['TEST', 'SIT', 'DEV']).filter(e => e !== 'PROD')
  return envs.length ? envs : ['TEST']
})

const matchingJenkinsBindings = computed(() =>
  props.options.jenkinsBindings.filter(b => b.businessLineCode === localTicket.value?.businessLineCode),
)

const isDangerAction = computed(() =>
  props.action === 'TEST_REJECT' || props.action === 'ACCEPT_REJECT' || props.action === 'CLOSE',
)

async function triggerReviewNow() {
  if (!localTicket.value) return
  reviewing.value = true
  try {
    const updated = await runIterationTicketSubmitTestReview(localTicket.value.id, localTicket.value.version)
    localTicket.value = updated
    emit('updated', updated)
    ElMessage.success(`AI 提测审核已完成：${updated.aiReviewStatus || '已返回'}`)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '提测 AI 审核失败')
  } finally {
    reviewing.value = false
  }
}

async function submit() {
  if (!localTicket.value || !draft.value) return
  const error = validateTransitionDraft(draft.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    const payload = buildTransitionPayload(localTicket.value.version, draft.value)
    const updated = await transitionIterationTicket(localTicket.value.id, payload)
    ElMessage.success(`已执行「${TICKET_ACTION_LABELS[draft.value.action]}」`)
    emit('updated', updated)
    emit('update:modelValue', false)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '流转失败')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :title="title"
    width="620px"
    destroy-on-close
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form v-if="draft && localTicket" label-width="110px" class="tx-form">
      <!-- ① 开始开发：默认手工，可选开启自动 AI 开发 -->
      <template v-if="draft.action === 'START_DEV'">
        <el-form-item label="研发负责人">
          <el-select v-model="draft.devOwner" filterable clearable placeholder="默认当前操作人" style="width: 100%">
            <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="`${u.displayName} (${u.userName})`" />
          </el-select>
        </el-form-item>
        <el-form-item label="涉及仓库">
          <el-input v-model="draft.repoName" placeholder="如 workhub-server / ol-saps" />
        </el-form-item>
        <el-form-item label="研发分支">
          <el-input v-model="draft.branchName" placeholder="如 fix/tk-12-elk-running（开启 AI 开发时留空自动生成）" />
        </el-form-item>
        <el-form-item label="自动 AI 开发">
          <div class="switch-block">
            <el-switch v-model="draft.autoAiDev" />
            <span class="hint">{{ draft.autoAiDev ? '将自动拉起数字员工开发会话；交付核验通过后自动推进至「开发完成」。' : '默认手工开发；稍后也可在工单详情里手动启动 AI 开发。' }}</span>
          </div>
        </el-form-item>
        <el-form-item v-if="draft.autoAiDev" label="执行数字员工">
          <el-select v-model="draft.devAgentId" filterable clearable placeholder="默认来源数字员工或系统配置" style="width: 100%">
            <el-option v-for="a in options.agents" :key="a.id" :value="a.id" :label="a.name" />
          </el-select>
        </el-form-item>
      </template>

      <!-- 标记开发完成 -->
      <template v-else-if="draft.action === 'MARK_DEV_COMPLETED'">
        <el-form-item label="研发分支"><el-input v-model="draft.branchName" /></el-form-item>
        <el-form-item label="Commit SHA"><el-input v-model="draft.commitSha" placeholder="可选，40 位提交哈希" /></el-form-item>
        <el-form-item label="MR / PR 链接"><el-input v-model="draft.mrUrl" placeholder="可选" /></el-form-item>
        <el-form-item label="开发说明"><el-input v-model="draft.devSummary" type="textarea" :rows="3" placeholder="简述改动与自测结果" /></el-form-item>
      </template>

      <!-- ② 提交测试：默认纯手工，三项自动开关全部默认关闭 -->
      <template v-else-if="draft.action === 'SUBMIT_TEST'">
        <el-form-item label="测试环境" required>
          <el-select v-model="draft.testEnvCode" style="width: 100%">
            <el-option v-for="e in testEnvironments" :key="e" :value="e" :label="e" />
          </el-select>
        </el-form-item>
        <el-form-item label="测试负责人" required>
          <el-select v-model="draft.testOwner" filterable placeholder="选择测试负责人" style="width: 100%">
            <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="`${u.displayName} (${u.userName})`" />
          </el-select>
        </el-form-item>
        <el-form-item label="研发分支">
          <el-input v-model="draft.branchName" placeholder="如 fix/tk-12" />
        </el-form-item>
        <el-form-item label="Commit SHA">
          <el-input v-model="draft.commitSha" placeholder="触发 Jenkins 构建时必填 40 位 SHA" />
        </el-form-item>
        <el-form-item label="MR 链接">
          <el-input v-model="draft.mrUrl" placeholder="可选" />
        </el-form-item>
        <el-form-item label="开发说明">
          <el-input v-model="draft.devSummary" type="textarea" :rows="2" placeholder="提测改动点与自测说明" />
        </el-form-item>

        <el-divider content-position="left">可选自动化（默认全关，纯手工提测）</el-divider>

        <el-form-item label-width="150px">
          <template #label><TestingBetaLabel>AI 提测审核</TestingBetaLabel></template>
          <div class="switch-block">
            <el-switch v-model="draft.autoAiReview" />
            <span class="hint">{{ draft.autoAiReview ? '提测前执行 AI 审核（可先点右侧按钮预览结果）。' : '跳过 AI 审核，手工提测。' }}</span>
            <el-button v-if="draft.autoAiReview" size="small" :loading="reviewing" @click="triggerReviewNow">先跑 AI 审核</el-button>
          </div>
          <div v-if="draft.autoAiReview && localTicket.aiReviewStatus" class="review-box">
            <el-tag :type="localTicket.aiReviewStatus === 'PASSED' ? 'success' : 'danger'" size="small">{{ localTicket.aiReviewStatus }}</el-tag>
            <span>{{ localTicket.aiReviewSummary }}</span>
            <el-checkbox v-if="localTicket.aiReviewStatus === 'FAILED'" v-model="draft.forceConfirm" style="margin-left: 8px">人工强制提测</el-checkbox>
          </div>
        </el-form-item>

        <el-form-item label="禅道测试单">
          <div class="switch-block">
            <el-switch v-model="draft.autoCreateZentao" />
            <span class="hint">{{ draft.autoCreateZentao ? '提测时自动在禅道创建测试单（需已填研发分支）。' : '不自动建禅道测试单。' }}</span>
          </div>
        </el-form-item>
        <el-form-item v-if="draft.autoCreateZentao" label="禅道需求/迭代URL">
          <el-input v-model="draft.zentaoUrl" placeholder="可选，留空按业务线默认映射" />
        </el-form-item>

        <el-form-item label-width="150px">
          <template #label><TestingBetaLabel>Jenkins 构建</TestingBetaLabel></template>
          <div class="switch-block">
            <el-switch v-model="draft.autoTriggerJenkins" />
            <span class="hint">{{ draft.autoTriggerJenkins ? '按已登记的测试 Job 触发构建（仅非生产环境）。' : '不自动触发 Jenkins 构建。' }}</span>
          </div>
        </el-form-item>
        <el-form-item v-if="draft.autoTriggerJenkins" label="测试构建任务">
          <el-select v-model="draft.jenkinsBindingId" placeholder="选择已配置的测试 Jenkins Job" style="width: 100%">
            <el-option v-for="b in matchingJenkinsBindings" :key="b.id" :value="b.id" :label="`${b.name} (${b.environmentCode} · ${b.jobName})`" />
          </el-select>
        </el-form-item>
      </template>

      <!-- ③ 测试通过 → 待验收：默认手工，可选开启 AI 验收核查 -->
      <template v-else-if="draft.action === 'TEST_PASS'">
        <el-form-item label="验收负责人">
          <el-select v-model="draft.acceptanceOwner" filterable clearable placeholder="选择验收负责人" style="width: 100%">
            <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="`${u.displayName} (${u.userName})`" />
          </el-select>
        </el-form-item>
        <el-form-item label="测试结论">
          <el-input v-model="draft.testSummary" type="textarea" :rows="3" placeholder="测试范围、回归用例与验证结论" />
        </el-form-item>
        <el-form-item label="AI 验收核查">
          <div class="switch-block">
            <el-switch v-model="draft.autoAiAcceptance" />
            <span class="hint">{{ draft.autoAiAcceptance ? '自动拉起数字员工在测试环境执行只读核查供验收参考（最终仍由人工确认）。' : '默认人工验收，不自动触发 AI 核查。' }}</span>
          </div>
        </el-form-item>
        <el-form-item v-if="draft.autoAiAcceptance" label="核查数字员工">
          <el-select v-model="draft.acceptanceAgentId" filterable clearable placeholder="默认来源数字员工" style="width: 100%">
            <el-option v-for="a in options.agents" :key="a.id" :value="a.id" :label="a.name" />
          </el-select>
        </el-form-item>
      </template>

      <!-- 验收通过 → 待上线 -->
      <template v-else-if="draft.action === 'ACCEPT_PASS'">
        <el-form-item label="上线负责人">
          <el-select v-model="draft.releaseOwner" filterable clearable placeholder="选择上线负责人" style="width: 100%">
            <el-option v-for="u in options.users" :key="u.userName" :value="u.userName" :label="`${u.displayName} (${u.userName})`" />
          </el-select>
        </el-form-item>
        <el-form-item label="验收结论">
          <el-input v-model="draft.acceptanceSummary" type="textarea" :rows="3" placeholder="业务或产品验收确认意见" />
        </el-form-item>
      </template>

      <!-- 验收打回 -->
      <template v-else-if="draft.action === 'ACCEPT_REJECT'">
        <el-form-item label="打回目标">
          <el-radio-group v-model="draft.targetStatus">
            <el-radio value="DEVELOPING">退回开发中</el-radio>
            <el-radio value="TESTING">退回测试中</el-radio>
          </el-radio-group>
        </el-form-item>
      </template>

      <!-- ④ 确认上线 → 已上线：默认手工，可选开启上线后 AI 生产复查 -->
      <template v-else-if="draft.action === 'RELEASE_DONE'">
        <el-form-item label="上线版本/单号">
          <el-input v-model="draft.releaseVersion" placeholder="如 v2026.12.14 / 发布单号" />
        </el-form-item>
        <el-form-item label="上线说明">
          <el-input v-model="draft.releaseSummary" type="textarea" :rows="3" placeholder="发布情况与线上观察说明" />
        </el-form-item>
        <el-form-item label="上线后 AI 复查">
          <div class="switch-block">
            <el-switch v-model="draft.autoPostReleaseCheck" />
            <span class="hint">{{ draft.autoPostReleaseCheck ? '上线确认后自动让数字员工只读复查生产日志/数据，确认原报错是否收敛。' : '默认手工观察，不自动拉起复查。' }}</span>
          </div>
        </el-form-item>
        <el-form-item v-if="draft.autoPostReleaseCheck" label="复查数字员工">
          <el-select v-model="draft.releaseCheckAgentId" filterable clearable placeholder="默认来源数字员工" style="width: 100%">
            <el-option v-for="a in options.agents" :key="a.id" :value="a.id" :label="a.name" />
          </el-select>
        </el-form-item>
      </template>

      <el-alert
        v-if="draft.action === 'ROLLBACK_STAGE'"
        type="info"
        :closable="false"
        show-icon
        title="回退上一阶段仅变更状态并写入日志，不会触发任何自动化动作。"
        style="margin-bottom: 14px"
      />

      <el-form-item v-if="draft.action === 'CLOSE' && localTicket.sourceType === 'AGENT_PATROL'" label="关联事件">
        <el-checkbox v-model="draft.resolveSignal">已解决关联的 ELK 异常，同时停止本轮事件</el-checkbox>
        <div class="hint">关闭重复单或终止跟进时请留空。任务和服务类事件由平台检查恢复情况。</div>
      </el-form-item>
      <el-form-item :label="['TEST_REJECT','ACCEPT_REJECT','ROLLBACK_STAGE','CLOSE'].includes(draft.action) ? '原因（必填）' : '备注'">
        <el-input
          v-model="draft.note"
          type="textarea"
          :rows="2"
          :placeholder="['TEST_REJECT','ACCEPT_REJECT','ROLLBACK_STAGE','CLOSE'].includes(draft.action) ? '请填写原因（写入流转日志）' : '可选补充说明'"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消</el-button>
      <el-button :type="isDangerAction ? 'danger' : 'primary'" :loading="submitting" @click="submit">确认执行</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.switch-block { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.hint { font-size: 12px; color: #64748b; line-height: 1.5; }
.review-box { margin-top: 8px; padding: 8px 10px; background: #f8fafc; border-radius: 6px; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; }
</style>
