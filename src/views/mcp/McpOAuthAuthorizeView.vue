<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { fetchMcpOAuthAuthorizeContext, submitMcpOAuthAuthorizeDecision } from '@/api/mcp'
import type { McpOAuthAuthorizeContext } from '@/types/mcp'

const route = useRoute()
const loading = ref(true)
const submitting = ref(false)
const errorMessage = ref('')
const context = ref<McpOAuthAuthorizeContext | null>(null)

const clientId = computed(() => String(route.query.client_id || ''))
const redirectUri = computed(() => String(route.query.redirect_uri || ''))
const scope = computed(() => String(route.query.scope || 'mcp:read'))
const state = computed(() => (route.query.state ? String(route.query.state) : undefined))
const codeChallenge = computed(() => String(route.query.code_challenge || ''))
const codeChallengeMethod = computed(() => String(route.query.code_challenge_method || 'S256'))
const resource = computed(() => (route.query.resource ? String(route.query.resource) : undefined))

function extractErrorMessage(error: unknown, fallback: string): string {
  const responseMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
  if (responseMessage && responseMessage.trim()) {
    return responseMessage.trim()
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }
  return fallback
}

async function loadContext() {
  loading.value = true
  errorMessage.value = ''
  try {
    context.value = await fetchMcpOAuthAuthorizeContext({
      client_id: clientId.value,
      redirect_uri: redirectUri.value,
      scope: scope.value,
      state: state.value,
    })
  } catch (error) {
    errorMessage.value = extractErrorMessage(error, '加载 OAuth 授权上下文失败，请检查回调参数')
    console.error(error)
  } finally {
    loading.value = false
  }
}

async function decide(approved: boolean) {
  submitting.value = true
  try {
    const result = await submitMcpOAuthAuthorizeDecision({
      clientId: clientId.value,
      redirectUri: redirectUri.value,
      scope: scope.value,
      state: state.value,
      codeChallenge: codeChallenge.value,
      codeChallengeMethod: codeChallengeMethod.value,
      resource: resource.value,
      approved,
    })
    window.location.href = result.redirectUrl
  } catch (error) {
    ElMessage.error(extractErrorMessage(error, '提交授权决定失败'))
    console.error(error)
  } finally {
    submitting.value = false
  }
}

onMounted(loadContext)
</script>

<template>
  <div class="oauth-page">
    <el-card v-loading="loading" class="oauth-card">
      <div class="eyebrow">WORKHUB OAUTH 2.1</div>
      <h2>授权 AI 客户端访问企业能力</h2>

      <el-alert v-if="errorMessage" :title="errorMessage" type="error" :closable="false" show-icon />
      <template v-else-if="context">
        <p class="subtitle">
          客户端 <strong>{{ context.clientName }}</strong>（{{ context.clientTier === 'EXTERNAL_CLOUD_AI' ? '外部云端 AI' : '内网/本地客户端' }}）
          申请以你的 WorkHub 身份（<strong>{{ context.displayName || context.userName }}</strong>）接入统一 MCP 网关。
        </p>

        <el-alert
          v-if="!context.userAuthorizedForMcp"
          :title="context.unauthorizedReason || '当前账号暂未获授外部 MCP 权限'"
          type="warning"
          :closable="false"
          show-icon
          style="margin-bottom: 16px"
        />

        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="生效角色">
            <el-tag v-for="r in context.effectiveRoles" :key="r" size="small" style="margin-right: 6px">{{ r }}</el-tag>
            <span v-if="!context.effectiveRoles.length">无已开通 MCP 的角色</span>
          </el-descriptions-item>
          <el-descriptions-item label="授权能力分组">
            <el-tag v-for="g in context.effectiveCapabilityGroups" :key="g" type="success" size="small" style="margin-right: 6px">{{ g }}</el-tag>
            <span v-if="!context.effectiveCapabilityGroups.length">-</span>
          </el-descriptions-item>
          <el-descriptions-item label="生产环境只读">
            <el-tag :type="context.allowProdEnv ? 'warning' : 'info'" size="small">
              {{ context.allowProdEnv ? '允许（受风控与脱敏约束）' : '禁止' }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="安全护栏">
            默认关闭写操作 · 外部响应强制脱敏（{{ context.forceMaskExternal ? '开启' : '关闭' }}）· 高风险调用需独立人工二次确认
          </el-descriptions-item>
        </el-descriptions>

        <div class="actions">
          <el-button :loading="submitting" @click="decide(false)">拒绝</el-button>
          <el-button
            type="primary"
            :disabled="!context.userAuthorizedForMcp"
            :loading="submitting"
            @click="decide(true)"
          >
            同意授权并跳转回 AI
          </el-button>
        </div>
      </template>
    </el-card>
  </div>
</template>

<style scoped>
.oauth-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: linear-gradient(180deg, #ecfeff 0%, #eff6ff 100%);
}

.oauth-card {
  width: 100%;
  max-width: 560px;
  border-radius: 16px;
}

.eyebrow {
  display: inline-block;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.1);
  color: #0f766e;
  font-size: 12px;
  font-weight: 700;
}

h2 {
  margin: 12px 0 8px;
}

.subtitle {
  color: #475569;
  line-height: 1.6;
  margin: 0 0 16px;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 20px;
}
</style>
