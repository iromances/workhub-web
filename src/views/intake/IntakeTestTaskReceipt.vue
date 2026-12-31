<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { fetchTestTaskReceipt, reconcileTestTask } from '@/api/test-deployment'
import type { TestTaskReceipt } from '@/types/test-deployment'
import { deploymentError } from './testDeploymentTarget'

const props = defineProps<{ intakeId: number; refreshKey?: number; canResolve?: boolean; detail?: boolean }>()
const emit = defineEmits<{ change: [value: TestTaskReceipt | null] }>()
const receipt = ref<TestTaskReceipt | null>(null)
const busy = ref(false)
const error = ref('')
const resolution = ref<'found' | 'absent' | ''>('')
const taskNo = ref('')
const note = ref('')
const valid = computed(() => note.value.trim() && (resolution.value === 'absent'
  || (resolution.value === 'found' && /^[1-9]\d{0,17}$/.test(taskNo.value.trim()))))
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined

function apply(value: TestTaskReceipt | null) {
  if (receipt.value?.attemptId !== value?.attemptId || !value?.canReconcile) {
    resolution.value = ''
    taskNo.value = ''
    note.value = ''
  }
  receipt.value = value
  emit('change', value)
}

async function reload() {
  const version = ++generation
  clearTimeout(timer)
  error.value = ''
  try {
    const response = await fetchTestTaskReceipt(props.intakeId)
    if (version !== generation) return
    apply(response)
    if (response?.state === 'SENDING' && !response.canReconcile) timer = setTimeout(reload, 5000)
  } catch (e) {
    if (generation === version) error.value = deploymentError(e, '读取禅道回执失败')
  }
}

async function reconcile() {
  if (!props.canResolve || !valid.value || !receipt.value?.attemptId || busy.value) return
  const version = generation
  const id = props.intakeId
  const absent = resolution.value === 'absent'
  const payload = { attemptId: receipt.value.attemptId, taskNo: absent ? undefined : taskNo.value.trim(),
    confirmedAbsent: absent, note: note.value.trim() }
  busy.value = true
  try {
    await ElMessageBox.confirm(absent
      ? '请确认已在禅道核实没有生成测试单。下次开启提单并确认提测时将可重新建单。'
      : `后续提测将复用已核实的禅道测试单 #${payload.taskNo}。`, '登记禅道核实结果',
    { type: 'warning', confirmButtonText: '确认登记', cancelButtonText: '取消' })
    if (version !== generation || !props.canResolve) return
    const result = await reconcileTestTask(id, payload)
    if (version !== generation) return
    apply(result)
    ElMessage.success('已登记核实结果')
  } catch (e) {
    if (version === generation && e !== 'cancel' && e !== 'close') error.value = deploymentError(e, '登记核实结果失败')
  } finally {
    busy.value = false
  }
}

watch(() => [props.intakeId, props.refreshKey], reload, { immediate: true })
onBeforeUnmount(() => { generation++; clearTimeout(timer) })
</script>

<template>
  <div v-if="error || receipt" class="receipt">
    <div v-if="error" class="warning">{{ error }} <el-button link type="primary" @click="reload">刷新</el-button></div>
    <template v-if="receipt">
      <div v-if="receipt.state === 'SUCCESS'" class="known">
        <el-link v-if="receipt.taskUrl" :href="receipt.taskUrl" target="_blank" rel="noopener" type="primary">
          禅道测试单 #{{ receipt.taskNo }}
        </el-link>
        <strong v-else>禅道测试单 #{{ receipt.taskNo }}</strong>
        <span>{{ detail ? '已关联回执' : '将复用该测试单，关闭提单也会保留原单号。' }}</span>
      </div>
      <div v-else-if="receipt.state === 'RETRY'">上次未创建测试单，可在确认提测时重新建单。</div>
      <div v-else class="pending">
        <div class="warning">
          {{ receipt.canReconcile ? '禅道建单结果待核实。请先核对原单，系统不会自动重发。' : '禅道正在处理建单请求，请等待回执，勿重复提交。' }}
          <el-button link type="primary" :disabled="busy" @click="reload">刷新回执</el-button>
        </div>
        <template v-if="receipt.canReconcile && canResolve">
          <el-radio-group v-model="resolution" :disabled="busy">
            <el-radio value="found">已找到原单</el-radio>
            <el-radio value="absent">确认未创建</el-radio>
          </el-radio-group>
          <el-input v-if="resolution === 'found'" v-model="taskNo" placeholder="已核实的禅道测试单编号" maxlength="18" />
          <el-input v-if="resolution" v-model="note" placeholder="填写核实依据，如核对的版本和时间" maxlength="1000" />
          <el-button v-if="resolution" type="primary" plain :disabled="!valid" :loading="busy" @click="reconcile">登记核实结果</el-button>
        </template>
      </div>
    </template>
  </div>
</template>

<style scoped>
.receipt { width: 100%; margin: 6px 0; font-size: 13px; line-height: 1.6; color: var(--el-text-color-regular); }
.known { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pending { display: grid; gap: 8px; justify-items: start; padding: 12px; background: var(--el-color-warning-light-9); border-radius: 6px; }
.warning { color: var(--el-color-warning-dark-2); }
</style>
