<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'

import { createMyMcpPersonalToken, fetchMyMcpPersonalTokens, revokeMyMcpPersonalToken } from '@/api/mcp'
import { useAuthStore } from '@/stores/auth'
import type { McpPersonalToken, McpPersonalTokenContext, McpPersonalTokenCreateResponse } from '@/types/mcp'

import { creationBlockedReason, preferredClientTier, zcodePersonalTokenTemplate } from './mcpPersonalToken'

const props = defineProps<{ context: McpPersonalTokenContext }>()
const emit = defineEmits<{ refresh: [] }>()
const auth = useAuthStore()

const label = ref('')
const expireDays = ref<number | undefined>(30)
const clientTier = ref(preferredClientTier(props.context.clientTiers))
const tokens = ref<McpPersonalToken[]>([])
const created = ref<McpPersonalTokenCreateResponse | null>(null)
const tokenText = ref<HTMLElement>()
const templateText = ref<HTMLElement>()
const pendingRevoke = ref<McpPersonalToken | null>(null)
const loading = ref(false)
const creating = ref(false)
const revoking = ref(false)
const listError = ref(false)
const busy = computed(() => loading.value || creating.value || revoking.value)
const blockedReason = computed(() => creationBlockedReason(props.context))
const template = computed(() => zcodePersonalTokenTemplate(props.context.mcpEndpoint))

watch(() => props.context.clientTiers, (tiers) => {
  if (!tiers.includes(clientTier.value)) clientTier.value = preferredClientTier(tiers)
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
  pendingRevoke.value = null
  tokens.value = []
  label.value = ''
  expireDays.value = 30
  clientTier.value = preferredClientTier(props.context.clientTiers)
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
  if (!props.context.clientTiers.includes(clientTier.value)) return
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
    row.active = false
    pendingRevoke.value = null
    ElMessage.success('个人令牌已吊销')
  } catch (error) {
    if (current === generation) ElMessage.error(errorMessage(error, '吊销失败，请刷新列表核对结果'))
    return
  } finally {
    if (current === generation) revoking.value = false
  }
  refresh()
}

async function copy(element: HTMLElement | undefined, success: string) {
  if (!element?.textContent) return
  const current = generation
  try {
    await navigator.clipboard.writeText(element.textContent)
    if (current === generation) ElMessage.success(success)
  } catch {
    if (current !== generation || !element.isConnected) return
    // 内网 HTTP 页面可能无法访问剪贴板，直接选中原文供用户手动复制。
    window.getSelection()?.selectAllChildren(element)
    ElMessage.info('浏览器限制自动复制，请按 Ctrl+C 或 ⌘C 复制选中内容')
  }
}
</script>

<template>
  <div class="personal-tokens">
    <el-alert v-if="blockedReason" type="info" show-icon :closable="false" :title="blockedReason" />
    <el-form v-else inline :disabled="busy || !!created" @submit.prevent="createToken">
      <el-form-item label="用途">
        <el-input v-model="label" maxlength="120" placeholder="例如 ZCode 测试" clearable />
      </el-form-item>
      <el-form-item label="客户端等级">
        <el-select v-model="clientTier" style="width: 150px">
          <el-option v-for="tier in context.clientTiers" :key="tier" :label="tierName(tier)" :value="tier" />
        </el-select>
      </el-form-item>
      <el-form-item label="有效期（天）">
        <el-input-number v-model="expireDays" :min="1" :max="365" :step="1" style="width: 124px" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" native-type="submit" :loading="creating">生成个人令牌</el-button>
      </el-form-item>
    </el-form>

    <section v-if="created" class="secret" role="status">
      <strong>令牌已创建，请立即复制并妥善保存。关闭或离开页面后将无法再次查看。</strong>
      <div class="line">
        <code ref="tokenText">{{ created.token }}</code>
        <el-button size="small" type="primary" @click="copy(tokenText, '个人令牌已复制')">复制令牌</el-button>
        <el-button size="small" @click="created = null">关闭</el-button>
      </div>
    </section>

    <div class="line">
      <strong>我的令牌</strong>
      <el-button link type="primary" :disabled="busy" @click="refresh">刷新</el-button>
    </div>
    <el-alert v-if="listError" type="warning" show-icon :closable="false">
      <template #title>
        {{ created ? '令牌已创建，无需再次生成。' : '' }}列表刷新失败，当前记录可能不完整。
        <el-button link type="primary" :disabled="busy" @click="loadList">重新加载列表</el-button>
      </template>
    </el-alert>
    <el-table v-loading="loading" :data="tokens" row-key="id" :empty-text="listError ? '暂时无法获取记录' : '暂无个人访问令牌'">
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
      <el-table-column label="操作" width="72" fixed="right">
        <template #default="{ row }">
          <el-button v-if="row.active" link type="danger" :disabled="busy" @click="pendingRevoke = row">吊销</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="line">
      <strong>ZCode 配置模板</strong>
      <el-button link type="primary" @click="copy(templateText, '配置模板已复制')">复制模板</el-button>
    </div>
    <p>在 ZCode 的「设置 → MCP 服务器 → 新建 → JSON」中选择用户作用域，粘贴模板，将 <code>&lt;个人令牌&gt;</code> 替换为自己的令牌后保存。请勿提交到项目仓库。</p>
    <el-alert v-if="context.mcpEndpoint.startsWith('http://')" type="warning" :closable="false" show-icon
      title="当前地址使用 HTTP，传输中的令牌未加密。建议联系管理员配置 HTTPS。" />
    <pre ref="templateText">{{ template }}</pre>

    <el-dialog
      v-if="pendingRevoke"
      :model-value="true"
      title="吊销个人令牌"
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

p, pre {
  margin: 0;
  line-height: 1.55;
}

p {
  color: var(--el-text-color-regular);
}

pre {
  padding: 12px 16px;
  overflow: auto;
  border-radius: 6px;
  font-size: 13px;
  background: var(--el-fill-color-light);
}
</style>
