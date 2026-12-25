<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

import {
  deletePersonalAiKey,
  fetchPersonalAiKey,
  savePersonalAiKey,
  testPersonalAiKey,
  type PersonalAiKeyContext,
  type PersonalAiKeyEmployee,
  type PersonalAiKeySource,
  type PersonalAiKeyTestResult,
} from '@/api/personal-ai-key'
import { useAuthStore } from '@/stores/auth'

/**
 * 「我的」页面里的「AI 配置」（REQ-d3447596）：登记、替换、删除、验证本人的个人 AI 密钥，并说明它影响名下哪些私有数字员工。
 * 输入框里的明文只在提交时使用：保存或离开页面即清空，页面上自始至终只显示掩码。
 */
const auth = useAuthStore()
const context = ref<PersonalAiKeyContext | null>(null)
const loading = ref(false)
const loadFailed = ref('')
const apiKey = ref('')
const testing = ref(false)
const saving = ref(false)
const testResult = ref<PersonalAiKeyTestResult | null>(null)

const busy = computed(() => loading.value || testing.value || saving.value)
const configured = computed(() => Boolean(context.value?.configured))
/** 开关关闭时登记、替换与验证不可用；删除仍然可用，用来清掉已登记的密钥。 */
const writable = computed(() => Boolean(context.value?.featureEnabled) && !busy.value && Boolean(apiKey.value.trim()))
const employees = computed(() => context.value?.privateEmployees ?? [])
/** 当前正在用这把密钥的员工；功能开关关闭时名下的私有员工都回落到别的密钥，这里为空。 */
const usingThisKey = computed(() => employees.value.filter(item => item.aiKeySource === 'OWNER'))
/** 这次操作会让密钥来源发生变化的员工：保存后是名下全部私有员工，替换或删除时是正在用它的员工。 */
const affected = computed(() => (configured.value ? usingThisKey.value : employees.value))

const SOURCE_LABELS: Record<PersonalAiKeySource, string> = {
  PUBLIC: '公共 AI 密钥',
  OWNER: '个人 AI 密钥',
  HOST: '服务器 ZCode 配置密钥',
  PROVIDER: '接入配置密钥',
}

function displayTime(value: string | null) {
  return value?.replace('T', ' ').slice(0, 19) || '—'
}

/** 员工名后面的说明：已停用，以及它当前用的是哪一路密钥。 */
function employeeNote(item: PersonalAiKeyEmployee) {
  return [item.enabled ? '' : '已停用', item.aiKeySource === 'OWNER' ? '' : `当前用${SOURCE_LABELS[item.aiKeySource]}`]
    .filter(Boolean).join('，')
}

/** 验证结果的摘要：可用或未通过、上游状态码、模型与耗时。 */
const testSummary = computed(() => {
  const result = testResult.value
  if (!result) return ''
  const status = result.statusCode == null ? '无法连接 AIServer' : `HTTP ${result.statusCode}`
  return `${result.ok ? '密钥可用' : '验证未通过'}（${status}，模型 ${result.model}，${result.durationMs} ms）`
})

function errorMessage(cause: unknown, fallback: string) {
  const response = (cause as { response?: { data?: { message?: string } } })?.response
  return response?.data?.message || (cause instanceof Error ? cause.message : '') || fallback
}

// 路由被 KeepAlive 缓存。离开或切换账号后，旧请求即使刚好完成也不能把数据填回来，输入框里的明文也随即清空。
let generation = 0

function clearInput() {
  apiKey.value = ''
  testResult.value = null
}

async function load() {
  const current = generation
  loading.value = true
  loadFailed.value = ''
  try {
    const result = await fetchPersonalAiKey()
    if (current === generation) context.value = result
  } catch (cause) {
    if (current === generation) loadFailed.value = errorMessage(cause, '加载个人 AI 密钥失败')
  } finally {
    if (current === generation) loading.value = false
  }
}

function reset() {
  generation++
  context.value = null
  loadFailed.value = ''
  testing.value = saving.value = loading.value = false
  clearInput()
}

async function runTest() {
  const key = apiKey.value.trim()
  if (busy.value || !key) return
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await testPersonalAiKey(key)
  } catch (cause) {
    ElMessage.error(errorMessage(cause, '验证失败'))
  } finally {
    testing.value = false
  }
}

function confirmLines(title: string, action: string) {
  return ElMessageBox.confirm(
    !employees.value.length
      ? '你名下没有私有员工，这把密钥暂不会被使用。'
      : affected.value.length
        ? `${action}的私有数字员工：${affected.value.map(item => item.name).join('、')}。`
        : '名下的私有数字员工当前都没有使用这把密钥。',
    title,
    { type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消' },
  )
}

async function save() {
  const key = apiKey.value.trim()
  if (busy.value || !key) return
  try {
    await confirmLines(configured.value ? '替换个人 AI 密钥' : '保存个人 AI 密钥', '保存后将使用这把密钥')
  } catch { return }
  saving.value = true
  try {
    context.value = await savePersonalAiKey(key)
    clearInput()
    ElMessage.success('个人 AI 密钥已保存，下一轮起生效')
  } catch (cause) {
    ElMessage.error(errorMessage(cause, '保存失败'))
  } finally {
    saving.value = false
  }
}

async function remove() {
  if (busy.value || !configured.value) return
  try {
    await confirmLines('删除个人 AI 密钥', '删除后将改回公共密钥')
  } catch { return }
  saving.value = true
  try {
    const result = await deletePersonalAiKey()
    clearInput()
    await load()
    ElMessage.success(result.fallbackCount ? `已删除，${result.fallbackCount} 个私有数字员工下一轮起改回公共密钥` : '已删除个人 AI 密钥')
  } catch (cause) {
    ElMessage.error(errorMessage(cause, '删除失败'))
  } finally {
    saving.value = false
  }
}

onMounted(load)
onActivated(load)
onDeactivated(reset)
onBeforeUnmount(reset)
watch([() => auth.token, () => auth.userName], reset, { flush: 'sync' })
</script>

<template>
  <section class="personal-ai-key" aria-labelledby="personal-ai-key-title">
    <div class="card-header">
      <div>
        <h3 id="personal-ai-key-title">AI 配置</h3>
        <p class="subtitle">个人 AI 密钥只用于你名下的私有数字员工；平台数字员工始终使用公共 AI 密钥。</p>
      </div>
    </div>

    <el-alert v-if="loadFailed" type="error" :title="loadFailed" :closable="false" show-icon>
      <el-button link type="primary" @click="load">重试</el-button>
    </el-alert>
    <el-skeleton v-else-if="!context" animated :rows="4" />
    <template v-else>
      <el-alert
        v-if="!context.featureEnabled"
        type="info"
        :closable="false"
        show-icon
        title="个人 AI 密钥功能未启用（AI_KEY_FEATURE_DISABLED）"
        description="启用后，已登记的密钥才会被私有数字员工使用；现在可以删除，登记与验证暂不可用。"
      />
      <el-alert
        v-else-if="!context.publicKeyConfigured"
        type="info"
        :closable="false"
        show-icon
        title="公共 AI 密钥尚未填写"
        description="没有登记个人密钥的私有数字员工，在 ZCode 通道使用服务器 ZCode 配置里的密钥。"
      />

      <dl v-if="configured" class="key-facts">
        <div><dt>密钥</dt><dd><code>{{ context.mask }}</code></dd></div>
        <div><dt>更新时间</dt><dd>{{ displayTime(context.updatedAt) }}</dd></div>
        <div><dt>最近使用</dt><dd>{{ displayTime(context.lastUsedAt) }}</dd></div>
      </dl>

      <el-form label-position="top" class="key-form" @submit.prevent="runTest">
        <el-form-item :label="configured ? '新密钥' : 'API Key'">
          <el-input
            v-model="apiKey"
            type="password"
            show-password
            autocomplete="new-password"
            :maxlength="512"
            :disabled="busy || !context?.featureEnabled"
            :placeholder="configured ? '验证或替换时输入新的密钥' : '粘贴密钥，保存后只显示末 4 位'"
          />
        </el-form-item>
        <div class="actions">
          <el-button :disabled="!writable" :loading="testing" @click="runTest">验证</el-button>
          <el-button v-if="!configured" type="primary" :disabled="!writable" :loading="saving" @click="save">保存</el-button>
          <template v-else>
            <el-button type="primary" :disabled="!writable" :loading="saving" @click="save">替换</el-button>
            <el-button type="danger" plain :disabled="busy" @click="remove">删除</el-button>
          </template>
        </div>
      </el-form>

      <p v-if="testResult" class="test-result" :class="testResult.ok ? 'ok' : 'failed'" role="status">
        {{ testSummary }}{{ !testResult.ok && testResult.statusCode != null ? `：${testResult.message}` : '' }}
      </p>

      <div class="employees">
        <h4>{{ configured ? '正在使用这把密钥的私有数字员工' : '保存后将使用这把密钥的私有数字员工' }}</h4>
        <ul v-if="employees.length">
          <li v-for="item in employees" :key="item.id">
            {{ item.name }}
            <span v-if="employeeNote(item)" class="muted">{{ employeeNote(item) }}</span>
          </li>
        </ul>
        <p v-else class="muted">你名下没有私有员工，这把密钥暂不会被使用。</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.personal-ai-key { display: flex; flex-direction: column; gap: 16px; }
.card-header h3 { margin: 0; font-size: 16px; }
.card-header .subtitle { margin: 4px 0 0; color: var(--el-text-color-secondary); font-size: 13px; }
.key-facts { display: flex; flex-wrap: wrap; gap: 8px 32px; margin: 0; }
.key-facts div { display: flex; gap: 8px; }
.key-facts dt { color: var(--el-text-color-secondary); }
.key-facts dd { margin: 0; }
.key-form :deep(.el-form-item) { margin-bottom: 12px; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.actions .el-button + .el-button { margin-left: 0; }
.test-result { margin: 0; font-size: 13px; }
.test-result.ok { color: var(--el-color-success-dark-2); }
.test-result.failed { color: var(--el-color-danger-dark-2); }
.employees h4 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.employees ul { margin: 0; padding-left: 20px; }
.employees li { line-height: 24px; }
.muted { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; }
.employees .muted { margin-left: 8px; }
</style>
