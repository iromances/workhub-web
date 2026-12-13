<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import {
  createMyMcpPersonalToken,
  fetchMcpPluginBundle,
  fetchMyMcpPersonalTokens,
  revokeMyMcpPersonalToken,
} from '@/api/mcp'
import type { McpPersonalToken, McpPluginBundle } from '@/types/mcp'

const loading = ref(false)
const bundle = ref<McpPluginBundle | null>(null)
const activeMarketFile = ref('marketplace.json')

const patLoading = ref(false)
const patCreating = ref(false)
const personalTokens = ref<McpPersonalToken[]>([])
const newPatPlaintext = ref<string | null>(null)
const patForm = reactive({
  label: '',
  expireDays: 30,
  clientTier: 'INTERNAL_CLIENT',
})

const marketFileKeys = computed(() => Object.keys(bundle.value?.marketplaceFiles || {}))
const activeMarketContent = computed(() => bundle.value?.marketplaceFiles?.[activeMarketFile.value] || '')

async function loadBundle() {
  loading.value = true
  try {
    bundle.value = await fetchMcpPluginBundle()
    if (bundle.value.patEnabled) {
      await loadPersonalTokens()
    }
  } catch (error) {
    ElMessage.error('加载 AI 一键接入与插件包失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

async function loadPersonalTokens() {
  patLoading.value = true
  try {
    personalTokens.value = await fetchMyMcpPersonalTokens()
  } catch (error) {
    console.error(error)
  } finally {
    patLoading.value = false
  }
}

async function createPat() {
  patCreating.value = true
  newPatPlaintext.value = null
  try {
    const created = await createMyMcpPersonalToken({
      label: patForm.label.trim() || '我的 MCP 客户端',
      expireDays: patForm.expireDays,
      clientTier: patForm.clientTier,
    })
    newPatPlaintext.value = created.token
    patForm.label = ''
    ElMessage.success('个人令牌已创建，请立即复制保存（仅显示一次）')
    await loadPersonalTokens()
  } catch (error) {
    ElMessage.error('创建个人令牌失败（请确认已开启 PAT 开关且所属角色已获授 MCP 权限）')
    console.error(error)
  } finally {
    patCreating.value = false
  }
}

async function revokePat(row: McpPersonalToken) {
  try {
    await ElMessageBox.confirm(`确认吊销个人令牌「${row.label}」？`, '吊销令牌', { type: 'warning' })
    await revokeMyMcpPersonalToken(row.id)
    ElMessage.success('令牌已吊销')
    await loadPersonalTokens()
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('吊销令牌失败')
      console.error(error)
    }
  }
}

async function copyText(text: string, successTip: string) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(successTip)
  } catch {
    ElMessage.warning('浏览器限制自动复制，请手动选择复制')
  }
}

function openDeepLink(url: string) {
  window.location.href = url
}

onMounted(loadBundle)
</script>

<template>
  <div v-loading="loading" class="plugin-access-panel">
    <template v-if="bundle">
      <el-alert
        :type="bundle.externalMcpEnabled ? 'success' : 'warning'"
        :closable="false"
        show-icon
        class="section-gap"
        :title="bundle.externalMcpEnabled
          ? '外部 MCP 开放总开关已开启：各 AI 客户端按 OAuth 2.1 免密钥接入，按角色自动裁剪权限'
          : '外部 MCP 开放总开关当前处于关闭状态：你可先预览插件壳，待开放时在「开放治理与风控」页签开启'"
      />

      <el-alert
        :type="bundle.httpsEndpoint ? 'info' : 'warning'"
        :closable="false"
        show-icon
        class="section-gap"
        :title="bundle.networkNotice"
      />

      <el-descriptions :column="2" border size="small" class="section-gap">
        <el-descriptions-item label="统一远程 MCP 地址" :span="2">
          <code class="mono">{{ bundle.mcpEndpoint }}</code>
          <el-button link type="primary" style="margin-left: 8px" @click="copyText(bundle.mcpEndpoint, 'MCP 地址已复制')">
            复制
          </el-button>
        </el-descriptions-item>
        <el-descriptions-item label="OAuth 资源发现地址">
          <code class="mono">{{ bundle.protectedResourceMetadataUrl }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="OAuth 授权服务元数据">
          <code class="mono">{{ bundle.authorizationServerMetadataUrl }}</code>
        </el-descriptions-item>
        <el-descriptions-item label="外部写操作开关">
          <el-tag :type="bundle.externalWriteEnabled ? 'danger' : 'success'" size="small">
            {{ bundle.externalWriteEnabled ? '已允许' : '已关闭（仅只读）' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="外部 AI 强制脱敏">
          <el-tag :type="bundle.forceMaskExternal ? 'success' : 'warning'" size="small">
            {{ bundle.forceMaskExternal ? '已开启' : '未开启' }}
          </el-tag>
        </el-descriptions-item>
      </el-descriptions>

      <el-card shadow="never" class="section-gap">
        <template #header>
          <div class="card-title">一键免密钥安装（OAuth 2.1 自动登录 · 安装一次随服务端热更新）</div>
        </template>

        <div class="quick-actions">
          <el-button type="primary" @click="openDeepLink(bundle.cursorDeeplink)">Cursor 一键安装</el-button>
          <el-button type="primary" plain @click="openDeepLink(bundle.vscodeDeeplink)">VS Code 一键安装</el-button>
          <el-button @click="copyText(bundle.claudeCodeCommand, 'Claude Code 命令已复制')">复制 Claude Code 命令</el-button>
          <el-button @click="copyText(bundle.codexCommand, 'Codex 命令已复制')">复制 Codex 命令</el-button>
          <el-button @click="copyText(bundle.mcpEndpoint, 'ChatGPT / Claude 接入地址已复制')">复制 ChatGPT / Claude 地址</el-button>
        </div>

        <el-descriptions :column="1" border size="small" style="margin-top: 14px">
          <el-descriptions-item label="Claude Code（免填密钥）">
            <code class="mono">{{ bundle.claudeCodeCommand }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="Codex CLI（免填密钥）">
            <code class="mono">{{ bundle.codexCommand }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="ChatGPT / Claude（PC & 手机）">
            填写远程 MCP 地址 <code class="mono">{{ bundle.mcpEndpoint }}</code>，认证方式选 OAuth（无需手动填 Client ID 或密钥）；服务端升级能力后全员自动同步。
          </el-descriptions-item>
        </el-descriptions>
      </el-card>

      <el-card shadow="never" class="section-gap">
        <template #header>
          <div class="card-header">
            <span>ZCode / Claude Code / Codex 私有插件市场壳（不含密钥，装一次永久自动随服务端更新）</span>
            <el-button link type="primary" @click="copyText(activeMarketContent, `${activeMarketFile} 已复制`)">
              复制当前文件
            </el-button>
          </div>
        </template>

        <el-radio-group v-model="activeMarketFile" size="small" class="section-gap">
          <el-radio-button v-for="fileKey in marketFileKeys" :key="fileKey" :label="fileKey">
            {{ fileKey }}
          </el-radio-button>
        </el-radio-group>
        <pre class="code-box">{{ activeMarketContent }}</pre>
        <div class="hint">
          仓库已内置完整目录 <code>plugins/workhub-mcp-marketplace/</code>，将以上 <code>.mcp.json</code> 替换为实际地址后推送公司 Git，员工在插件市场添加一次即可一键安装。
        </div>
      </el-card>

      <el-card v-if="bundle.patEnabled" shadow="never" class="section-gap">
        <template #header>
          <div class="card-title">个人访问令牌（PAT 兜底 · 仅用于不支持 OAuth 的脚本或旧版 CLI）</div>
        </template>

        <el-form inline>
          <el-form-item label="用途标签">
            <el-input v-model="patForm.label" placeholder="如：本地调试脚本" />
          </el-form-item>
          <el-form-item label="有效期(天)">
            <el-input-number v-model="patForm.expireDays" :min="1" :max="365" />
          </el-form-item>
          <el-form-item label="客户端等级">
            <el-select v-model="patForm.clientTier" style="width: 150px">
              <el-option label="内网/本地" value="INTERNAL_CLIENT" />
              <el-option label="外部云端 AI" value="EXTERNAL_CLOUD_AI" />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="patCreating" @click="createPat">生成个人令牌</el-button>
          </el-form-item>
        </el-form>

        <el-alert
          v-if="newPatPlaintext"
          type="warning"
          :closable="false"
          class="section-gap"
          title="请立即保存你的个人令牌，关闭或刷新后无法再次查看明文："
        >
          <template #default>
            <code class="mono">{{ newPatPlaintext }}</code>
            <el-button link type="primary" style="margin-left: 8px" @click="copyText(newPatPlaintext, '个人令牌已复制')">
              复制令牌
            </el-button>
          </template>
        </el-alert>

        <el-table v-loading="patLoading" :data="personalTokens" size="small">
          <el-table-column prop="label" label="用途" min-width="140" />
          <el-table-column prop="tokenPrefix" label="前缀" width="150" />
          <el-table-column prop="clientTier" label="等级" width="140" />
          <el-table-column prop="expiresAt" label="过期时间" width="160" />
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '有效' : '失效' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ row }">
              <el-button v-if="row.active" link type="danger" @click="revokePat(row)">吊销</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>
  </div>
</template>

<style scoped>
.section-gap {
  margin-bottom: 14px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: 600;
}

.card-title {
  font-weight: 600;
}

.quick-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}

.code-box {
  margin: 0;
  padding: 12px;
  border-radius: 8px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 12px;
  max-height: 260px;
  overflow: auto;
}

.hint {
  margin-top: 8px;
  font-size: 12px;
  color: #64748b;
}
</style>
