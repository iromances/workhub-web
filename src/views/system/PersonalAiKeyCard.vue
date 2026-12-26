<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

import {
  deletePersonalAiKey,
  fetchPersonalAiKey,
  savePersonalAiKey,
  testPersonalAiKey,
  testSavedPublicKey,
  type PersonalAiKeyContext,
  type PersonalAiKeyEmployee,
  type PersonalAiKeySource,
  type PersonalAiKeyTestResult,
} from '@/api/personal-ai-key'
import { fetchSystemConfigs, updateSystemConfig } from '@/api/system-config'
import { useAuthStore } from '@/stores/auth'
import type { SysConfigItem } from '@/types/work-item'

/**
 * 「我的」页面里的「AI 配置」（REQ-d3447596）：登记、替换、删除、验证本人的个人 AI 密钥，并说明它影响名下哪些私有数字员工。
 * 输入框里的明文只在提交时使用：保存或离开页面即清空，页面上自始至终只显示掩码。
 * 管理员在这里直接填写公共 AI 密钥（系统配置里的 ai / publicApiKey），复用系统配置接口，系统配置页保持原样。
 */
const auth = useAuthStore()
const context = ref<PersonalAiKeyContext | null>(null)
const loading = ref(false)
const loadFailed = ref('')
const apiKey = ref('')
const testing = ref(false)
const saving = ref(false)
const testResult = ref<PersonalAiKeyTestResult | null>(null)
const publicKeyRow = ref<SysConfigItem | null>(null)
const publicKeyValue = ref('')
const savingPublic = ref(false)
const publicKeyTesting = ref(false)
const publicKeyTestResult = ref<PersonalAiKeyTestResult | null>(null)
/** 这次公共密钥验证验的是哪一把：输入框里的草稿，还是库里已保存的那把。 */
const publicKeyTestTarget = ref<'draft' | 'saved' | ''>('')

const busy = computed(() => loading.value || testing.value || saving.value)
const configured = computed(() => Boolean(context.value?.configured))
/** 载入完成、没有进行中的操作且输入框有内容时，才能验证或保存。 */
const writable = computed(() => context.value !== null && !busy.value && Boolean(apiKey.value.trim()))
const employees = computed(() => context.value?.privateEmployees ?? [])
/** 当前正在用这把密钥的员工。 */
const usingThisKey = computed(() => employees.value.filter(item => item.aiKeySource === 'OWNER'))
/** 这次操作会让密钥来源发生变化的员工：保存后是名下全部私有员工，替换或删除时是正在用它的员工。 */
const affected = computed(() => (configured.value ? usingThisKey.value : employees.value))
/** 公共 AI 密钥只有能改系统配置的管理员能在这里填写，与系统配置页的编辑权限一致。 */
const canManagePublic = computed(() => auth.hasAnyPermission(['system:config:update', 'system:config:manage']))
/** 公共密钥未填写时的说明：平台数字员工无法执行，服务器 ZCode 配置里的密钥不再兜底。 */
const publicKeyAlert = computed(() => {
  if (context.value?.publicKeyConfigured) return ''
  return canManagePublic.value
    ? '平台数字员工在 ZCode 通道使用它，未填写时平台数字员工无法执行（服务器 ZCode 配置里的密钥不再兜底）；私有数字员工不使用公共密钥。可在下方直接填写。'
    : '平台数字员工在 ZCode 通道使用它，未填写时平台数字员工无法执行（服务器 ZCode 配置里的密钥不再兜底）；私有数字员工不使用公共密钥。请联系管理员填写。'
})

const SOURCE_LABELS: Record<PersonalAiKeySource, string> = {
  PUBLIC: '公共 AI 密钥',
  OWNER: '个人 AI 密钥',
  HOST: '服务器 ZCode 配置密钥',
  PROVIDER: '接入配置密钥',
  NONE: '未登记个人密钥，无法执行',
}

function displayTime(value: string | null) {
  return value?.replace('T', ' ').slice(0, 19) || '—'
}

/** 员工名后面的说明：已停用，以及它当前用的是哪一路密钥；NONE 是私有员工没登记密钥、无法执行。 */
function employeeNote(item: PersonalAiKeyEmployee) {
  if (item.aiKeySource === 'NONE') return [item.enabled ? '' : '已停用', '未登记 AIServer Key，无法执行'].filter(Boolean).join('，')
  return [item.enabled ? '' : '已停用', item.aiKeySource === 'OWNER' ? '' : `当前用${SOURCE_LABELS[item.aiKeySource]}`]
    .filter(Boolean).join('，')
}

/** 验证结果的摘要：可用或未通过、上游状态码、模型与耗时；个人密钥与公共密钥共用同一个文案。 */
function summarize(result: PersonalAiKeyTestResult) {
  const status = result.statusCode == null ? '无法连接 AIServer' : `HTTP ${result.statusCode}`
  return `${result.ok ? '密钥可用' : '验证未通过'}（${status}，模型 ${result.model}，${result.durationMs} ms）`
}

const testSummary = computed(() => (testResult.value ? summarize(testResult.value) : ''))
const publicTestSummary = computed(() => (publicKeyTestResult.value
  ? `${publicKeyTestTarget.value === 'saved' ? '已保存的密钥：' : ''}${summarize(publicKeyTestResult.value)}`
  : ''))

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
    if (current === generation) {
      context.value = result
      void loadPublicKey(current)
    }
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
  publicKeyRow.value = null
  publicKeyValue.value = ''
  savingPublic.value = false
  publicKeyTestResult.value = null
  publicKeyTestTarget.value = ''
  clearInput()
}

/** 管理员的公共密钥填写区：取系统配置里的 ai / publicApiKey 行（迁移已预置）；取不到时保存前会提示。 */
async function loadPublicKey(current: number) {
  if (!canManagePublic.value) return
  try {
    const rows = await fetchSystemConfigs({ configGroup: 'ai' })
    if (current === generation) publicKeyRow.value = rows.find(item => item.configKey === 'publicApiKey') ?? null
  } catch {
    // 公共密钥区加载失败不挡个人密钥的使用，保存时会给出提示
  }
}

async function savePublicKey() {
  const row = publicKeyRow.value
  const key = publicKeyValue.value.trim()
  if (!row || busy.value || savingPublic.value || !key) return
  if (key.length > 512 || /[\s\u0000-\u001f]/.test(key)) {
    ElMessage.error('AIServer Key 须为 1 到 512 个字符且不含空白')
    return
  }
  try {
    await ElMessageBox.confirm('保存后平台数字员工在 ZCode 通道将使用这把密钥。', '保存公共 AI 密钥',
      { type: 'warning', confirmButtonText: '确定', cancelButtonText: '取消' })
  } catch { return }
  savingPublic.value = true
  try {
    await updateSystemConfig(row.id, {
      configGroup: 'ai',
      configKey: 'publicApiKey',
      configName: row.configName,
      valueType: 'SECRET',
      value: key,
      enabled: row.enabled,
      remark: row.remark || undefined,
    })
    publicKeyValue.value = ''
    publicKeyTestResult.value = null
    publicKeyTestTarget.value = ''
    await load()
    ElMessage.success('公共 AI 密钥已保存，下一轮起生效')
  } catch (cause) {
    ElMessage.error(errorMessage(cause, '保存公共 AI 密钥失败'))
  } finally {
    savingPublic.value = false
  }
}

/** 验证公共密钥：与个人密钥共用同一条「向 AIServer 发最小请求」的通道，不保存。输入框里有草稿就验草稿；
 *  没有草稿而已保存时直接验库里那把（2026-12-26 用户要求「配置好的回显下」），明文不用再带回页面。 */
async function runPublicKeyTest() {
  const key = publicKeyValue.value.trim()
  if (busy.value || publicKeyTesting.value || (!key && !context.value?.publicKeyConfigured)) return
  publicKeyTesting.value = true
  publicKeyTestResult.value = null
  publicKeyTestTarget.value = key ? 'draft' : 'saved'
  try {
    publicKeyTestResult.value = key ? await testPersonalAiKey(key) : await testSavedPublicKey()
  } catch (cause) {
    ElMessage.error(errorMessage(cause, '验证失败'))
  } finally {
    publicKeyTesting.value = false
  }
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
    await confirmLines('删除个人 AI 密钥', '删除后名下的私有数字员工将无法执行，直到重新登记')
  } catch { return }
  saving.value = true
  try {
    const result = await deletePersonalAiKey()
    clearInput()
    await load()
    ElMessage.success(result.affectedCount ? `已删除，${result.affectedCount} 个私有数字员工下一轮起无法执行，重新登记后恢复` : '已删除个人 AI 密钥')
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
      </div>
    </div>

    <el-alert v-if="loadFailed" type="error" :title="loadFailed" :closable="false" show-icon>
      <el-button link type="primary" @click="load">重试</el-button>
    </el-alert>
    <el-skeleton v-else-if="!context" animated :rows="4" />
    <template v-else>
      <el-alert
        v-if="!context.publicKeyConfigured"
        type="info"
        :closable="false"
        show-icon
        title="公共 AI 密钥尚未填写"
        :description="publicKeyAlert"
      />

      <dl v-if="configured" class="key-facts">
        <div><dt>密钥</dt><dd><code>{{ context.mask }}</code></dd></div>
        <div><dt>更新时间</dt><dd>{{ displayTime(context.updatedAt) }}</dd></div>
        <div><dt>最近使用</dt><dd>{{ displayTime(context.lastUsedAt) }}</dd></div>
      </dl>

      <el-form label-position="top" class="key-form" @submit.prevent="runTest">
        <el-form-item :label="configured ? '新密钥' : 'AIServer Key'">
          <el-input
            v-model="apiKey"
            type="password"
            show-password
            autocomplete="new-password"
            :maxlength="512"
            :disabled="busy"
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
        <ul v-if="employees.length">
          <li v-for="item in employees" :key="item.id">
            {{ item.name }}
            <span v-if="employeeNote(item)" class="muted">{{ employeeNote(item) }}</span>
          </li>
        </ul>
      </div>

      <!-- 管理员在这里直接填写公共 AI 密钥：写回系统配置的 ai / publicApiKey，系统配置页保持原样 -->
      <template v-if="canManagePublic">
        <el-divider class="public-divider" />
        <div class="public-key">
          <h4>公共 AI 密钥（管理员）</h4>
          <p v-if="context.publicKeyConfigured" class="public-key-saved">已保存：<code>{{ context.publicKeyMask }}</code></p>
          <el-form label-position="top" class="key-form" @submit.prevent="savePublicKey">
            <el-form-item label="AIServer Key">
              <el-input
                v-model="publicKeyValue"
                type="password"
                show-password
                autocomplete="new-password"
                :maxlength="512"
                :placeholder="context.publicKeyConfigured ? '输入新密钥可替换；留空时点「验证」验的是已保存的这把' : '粘贴公共密钥，保存后状态更新为已填写'"
              />
            </el-form-item>
            <div class="actions">
              <el-button :disabled="busy || !(publicKeyValue.trim() || context.publicKeyConfigured)" :loading="publicKeyTesting" @click="runPublicKeyTest">验证</el-button>
              <el-button type="primary" :loading="savingPublic" :disabled="busy || !publicKeyValue.trim()" @click="savePublicKey">保存公共密钥</el-button>
            </div>
          </el-form>
          <p v-if="publicKeyTestResult" class="test-result" :class="publicKeyTestResult.ok ? 'ok' : 'failed'" role="status">
            {{ publicTestSummary }}{{ !publicKeyTestResult.ok && publicKeyTestResult.statusCode != null ? `：${publicKeyTestResult.message}` : '' }}
          </p>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped>
.personal-ai-key { display: flex; flex-direction: column; gap: 16px; }
.card-header h3 { margin: 0; font-size: 16px; }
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
.employees ul { margin: 0; padding-left: 20px; }
.public-key h4 { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.public-key-saved { margin: 0 0 12px; font-size: 13px; color: var(--el-text-color-secondary); }
.employees li { line-height: 24px; }
.muted { margin: 0; color: var(--el-text-color-secondary); font-size: 13px; }
.employees .muted { margin-left: 8px; }
</style>
