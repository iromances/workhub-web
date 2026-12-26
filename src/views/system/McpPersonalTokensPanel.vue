<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'

import { createMyMcpPersonalToken, fetchMyMcpPersonalTokens, revokeMyMcpPersonalToken } from '@/api/mcp'
import { useAuthStore } from '@/stores/auth'
import type { McpPersonalToken, McpPersonalTokenContext, McpPersonalTokenCreateResponse } from '@/types/mcp'

import { buildMcpInstallInstruction } from './mcpInstallInstruction'
import { creationBlockedReason, preferredClientTier } from './mcpPersonalToken'
import { copyTextToClipboard } from './userManagement'

const props = defineProps<{ context: McpPersonalTokenContext }>()
const emit = defineEmits<{ refresh: [] }>()
const auth = useAuthStore()

const label = ref('')
const expireDays = ref<number | undefined>(30)
// 没有客户端授权时也能创建（2026-12-26 用户结论）：等级选项回落到内部客户端，使用等授权后再提示
const tierOptions = computed(() => (props.context.clientTiers.length ? props.context.clientTiers : ['INTERNAL_CLIENT']))
const clientTier = ref(preferredClientTier(tierOptions.value))
const tokens = ref<McpPersonalToken[]>([])
const created = ref<McpPersonalTokenCreateResponse | null>(null)
const instructionText = ref<HTMLElement>()
const pendingRevoke = ref<McpPersonalToken | null>(null)
const loading = ref(false)
const creating = ref(false)
const revoking = ref(false)
const listError = ref(false)
const busy = computed(() => loading.value || creating.value || revoking.value)
const blockedReason = computed(() => creationBlockedReason(props.context))
// 本次页面停留期间创建的令牌明文：只放内存，离开页面或切换账号即清空。关闭创建提示后，列表里仍用它拼安装指令。
const createdTokens = new Map<number, string>()
const createdInstruction = computed(() => (
  created.value ? buildMcpInstallInstruction(props.context.mcpEndpoint, created.value.token) : ''
))

watch(() => props.context.clientTiers, (tiers) => {
  if (!tierOptions.value.includes(clientTier.value)) clientTier.value = preferredClientTier(tierOptions.value)
})

function tierName(tier: string) {
  if (tier === 'INTERNAL_CLIENT') return '内网/本地'
  if (tier === 'EXTERNAL_CLOUD_AI') return '外部云端 AI'
  return tier
}

function displayTime(value: string | null) {
  return value?.replace('T', ' ').slice(0, 19) || '—'
}

function errorMessage(error: unknown, fallback: string) {
  const response = (error as { response?: { data?: { message?: string } } })?.response
  return response?.data?.message || (error instanceof Error && !response ? error.message : '') || fallback
}

// 路由被 KeepAlive 缓存。离开或切换账号后，旧请求即使刚好完成也不能再填入明文。
let generation = 0
let active = false

function clearPanel() {
  generation++
  created.value = null
  createdTokens.clear()
  pendingRevoke.value = null
  tokens.value = []
  label.value = ''
  expireDays.value = 30
  clientTier.value = preferredClientTier(tierOptions.value)
  loading.value = creating.value = revoking.value = listError.value = false
}

function activate() {
  if (active) return
  active = true
  void loadList()
}

function deactivate() {
  active = false
  clearPanel()
}

onMounted(activate)
onActivated(activate)
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
watch([() => auth.token, () => auth.userName], clearPanel, { flush: 'sync' })

async function loadList() {
  if (busy.value || !active) return
  const current = generation
  loading.value = true
  listError.value = false
  try {
    const rows = await fetchMyMcpPersonalTokens()
    if (current === generation) tokens.value = rows
  } catch {
    if (current === generation) listError.value = true
  } finally {
    if (current === generation) loading.value = false
  }
}

function refresh() {
  emit('refresh')
  void loadList()
}

async function createToken() {
  if (busy.value || !active || blockedReason.value || created.value) return
  if (!tierOptions.value.includes(clientTier.value)) return
  const days = expireDays.value
  if (days == null || !Number.isInteger(days) || days < 1 || days > 365) {
    ElMessage.warning('有效期应为 1 到 365 天的整数')
    return
  }

  const current = generation
  creating.value = true
  try {
    const result = await createMyMcpPersonalToken({
      label: label.value.trim() || '我的 MCP 客户端',
      expireDays: days,
      clientTier: clientTier.value,
    })
    if (current !== generation) return
    created.value = result
    createdTokens.set(result.meta.id, result.token)
    tokens.value.unshift(result.meta)
    label.value = ''
  } catch (error) {
    if (current === generation) ElMessage.error(errorMessage(error, '创建失败，请先刷新列表核对结果'))
    return
  } finally {
    if (current === generation) creating.value = false
  }
  refresh()
}

async function revokeToken() {
  const row = pendingRevoke.value
  if (busy.value || !active || !row?.active) return
  const current = generation
  revoking.value = true
  try {
    await revokeMyMcpPersonalToken(row.id)
    if (current !== generation) return
    if (created.value?.meta.id === row.id) created.value = null
    createdTokens.delete(row.id)
    row.active = false
    pendingRevoke.value = null
    ElMessage.success('MCP 令牌已吊销')
  } catch (error) {
    if (current === generation) ElMessage.error(errorMessage(error, '吊销失败，请刷新列表核对结果'))
    return
  } finally {
    if (current === generation) revoking.value = false
  }
  refresh()
}

/** 复制一段文本。传了 element 时，失败就展开它所在的折叠块并选中原文，供用户手动复制。 */
async function copyText(text: string, success: string, element?: HTMLElement) {
  if (!text) return
  const current = generation
  try {
    await copyTextToClipboard(text)
    if (current === generation) ElMessage.success(success)
  } catch {
    if (current !== generation) return
    // Clipboard API 和 execCommand 都不可用（例如页面没有焦点）
    if (element?.isConnected) {
      element.closest('details')?.setAttribute('open', '')
      window.getSelection()?.selectAllChildren(element)
      ElMessage.info('浏览器限制自动复制，请按 Ctrl+C 或 ⌘C 复制选中内容')
    } else {
      ElMessage.info('浏览器限制自动复制，请点击页面后再试一次')
    }
  }
}

function copyRowInstruction(row: McpPersonalToken) {
  // 以前创建的令牌明文已不可见，安装指令里放占位符，由用户换成自己保存的令牌。
  const token = createdTokens.get(row.id) || null
  void copyText(
    buildMcpInstallInstruction(props.context.mcpEndpoint, token),
    token ? 'MCP 安装指令已复制' : '安装指令已复制，请把其中的占位符换成你保存的这枚令牌',
  )
}
</script>

<template>
  <div class="personal-tokens">
    <el-alert v-if="blockedReason" type="info" show-icon :closable="false" :title="blockedReason" />
    <el-alert
      v-else-if="!context.clientTiers.length"
      type="info"
      show-icon
      :closable="false"
      title="当前账号还没有 MCP 客户端授权：令牌可以创建，但在管理员配置角色策略授权之前无法调用工具。"
    />
    <el-form v-else inline :disabled="busy || !!created" @submit.prevent="createToken">
      <el-form-item label="用途">
        <el-input v-model="label" maxlength="120" placeholder="例如 ZCode 测试" clearable />
      </el-form-item>
      <el-form-item label="客户端等级">
        <el-select v-model="clientTier" style="width: 150px">
          <el-option v-for="tier in tierOptions" :key="tier" :label="tierName(tier)" :value="tier" />
        </el-select>
      </el-form-item>
      <el-form-item label="有效期（天）">
        <el-input-number v-model="expireDays" :min="1" :max="365" :step="1" style="width: 124px" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" native-type="submit" :loading="creating">生成 MCP 令牌</el-button>
      </el-form-item>
    </el-form>

    <section v-if="created" class="secret" role="status">
      <strong>
        MCP 令牌已创建。点「复制 MCP 安装指令」，把复制到的内容直接发给你电脑上的 AI（例如 ZCode），它会自动帮你配置好
        WorkHub MCP。关闭后不再显示令牌，离开页面后无法再次获取，请先复制。
      </strong>
      <div class="line">
        <span class="secret-label">MCP 地址</span>
        <code>{{ context.mcpEndpoint }}</code>
      </div>
      <div class="line">
        <span class="secret-label">MCP 令牌</span>
        <code>{{ created.token }}</code>
      </div>
      <details class="instruction">
        <summary>查看安装指令内容</summary>
        <pre ref="instructionText">{{ createdInstruction }}</pre>
      </details>
      <div class="line">
        <el-button
          size="small"
          type="primary"
          @click="copyText(createdInstruction, 'MCP 安装指令已复制', instructionText)"
        >
          复制 MCP 安装指令
        </el-button>
        <el-button size="small" @click="created = null">关闭</el-button>
      </div>
    </section>

    <div class="line">
      <strong>我的 MCP 令牌</strong>
      <el-button link type="primary" :disabled="busy" @click="refresh">刷新</el-button>
    </div>
    <el-alert v-if="listError" type="warning" show-icon :closable="false">
      <template #title>
        {{ created ? '令牌已创建，无需再次生成。' : '' }}列表刷新失败，当前记录可能不完整。
        <el-button link type="primary" :disabled="busy" @click="loadList">重新加载列表</el-button>
      </template>
    </el-alert>
    <el-table v-loading="loading" :data="tokens" row-key="id" :empty-text="listError ? '暂时无法获取记录' : '暂无 MCP 令牌'">
      <el-table-column prop="label" label="用途" min-width="140" show-overflow-tooltip />
      <el-table-column prop="tokenPrefix" label="令牌前缀" width="158" />
      <el-table-column label="客户端等级" width="116">
        <template #default="{ row }">{{ tierName(row.clientTier) }}</template>
      </el-table-column>
      <el-table-column label="最近使用时间" width="174">
        <template #default="{ row }">{{ row.lastUsedAt ? displayTime(row.lastUsedAt) : '从未使用' }}</template>
      </el-table-column>
      <el-table-column label="过期时间" width="174">
        <template #default="{ row }">{{ displayTime(row.expiresAt) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="88">
        <template #default="{ row }">
          <el-tag :type="row.active ? 'success' : 'info'" size="small">
            {{ row.revokedAt ? '已吊销' : row.active ? '有效' : '已失效' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="176" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" :disabled="busy || !row.active" @click="copyRowInstruction(row)">复制安装指令</el-button>
          <el-button v-if="row.active" link type="danger" :disabled="busy" @click="pendingRevoke = row">吊销</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog
      v-if="pendingRevoke"
      :model-value="true"
      title="吊销 MCP 令牌"
      width="420px"
      :show-close="!revoking"
      :close-on-click-modal="false"
      :close-on-press-escape="!revoking"
      @close="pendingRevoke = null"
    >
      吊销「{{ pendingRevoke.label }}」（{{ pendingRevoke.tokenPrefix }}）后，使用此令牌的客户端将无法继续连接。确认吊销吗？
      <template #footer>
        <el-button :disabled="revoking" @click="pendingRevoke = null">取消</el-button>
        <el-button type="danger" :loading="revoking" @click="revokeToken">确认吊销</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.personal-tokens {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  font-size: 14px;
}

.el-form {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
}

.el-form-item {
  margin: 0;
}

.line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.line .el-button {
  margin: 0;
}

.secret {
  display: grid;
  gap: 10px;
  border-radius: 6px;
  padding: 14px;
  background: var(--el-color-warning-light-9);
  color: var(--el-text-color-primary);
}

code {
  overflow-wrap: anywhere;
  user-select: all;
}

.secret-label {
  min-width: 72px;
  color: var(--el-text-color-secondary);
}

.instruction summary {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  cursor: pointer;
}

.instruction pre {
  margin: 10px 0 0;
  padding: 12px 16px;
  max-height: 320px;
  overflow: auto;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
