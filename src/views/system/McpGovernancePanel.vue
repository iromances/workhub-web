<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'

import {
  createMcpRiskRule,
  deleteMcpRiskRule,
  fetchMcpCapabilities,
  fetchMcpGovernanceConfig,
  fetchMcpOAuthClients,
  fetchMcpOAuthSessions,
  fetchMcpRiskRules,
  revokeMcpOAuthSession,
  updateMcpGovernanceConfig,
  updateMcpOAuthClient,
  updateMcpRiskRule,
} from '@/api/mcp'
import { fetchSystemRoles } from '@/api/system'
import { useAuthStore } from '@/stores/auth'
import type {
  McpCapabilityGroupSummary,
  McpGovernanceConfig,
  McpOAuthClient,
  McpOAuthSession,
  McpRiskRule,
  McpRiskRuleSaveRequest,
} from '@/types/mcp'
import type { SysRole } from '@/types/system'

const router = useRouter()
const authStore = useAuthStore()

const loading = ref(false)
const savingConfig = ref(false)
const savingRule = ref(false)
const ruleDialogVisible = ref(false)
const editingRuleId = ref<number | null>(null)
const activeSessionsOnly = ref(true)

const config = ref<McpGovernanceConfig | null>(null)
const capabilities = ref<McpCapabilityGroupSummary[]>([])
const riskRules = ref<McpRiskRule[]>([])
const oauthClients = ref<McpOAuthClient[]>([])
const oauthSessions = ref<McpOAuthSession[]>([])
const roles = ref<SysRole[]>([])

const canManage = computed(() =>
  authStore.hasAnyPermission(['ops:mcp-governance:manage', 'ops:mcp-resource:manage']),
)

const externalReadToolOptions = computed(() =>
  capabilities.value
    .filter((g) => !g.internalAgentOnly)
    .flatMap((g) => g.tools.map((t) => ({
      value: t.toolName,
      label: `${t.toolName}（${g.displayName}${t.writeOperation ? ' · 写' : ''}）`,
    }))),
)

const configForm = reactive({
  externalMcpEnabled: false,
  externalWriteEnabled: false,
  patEnabled: false,
  identityProvider: 'WORKHUB_PASSWORD',
  approvalChannel: 'WORKHUB_WEB',
  publicBaseUrl: '',
  externalAllowedTools: [] as string[],
  cloudAiAllowedTools: [] as string[],
  forceMaskExternal: true,
  extraMaskPatterns: [] as string[],
  aiRiskReviewEnabled: false,
  aiRiskReviewTimeoutSeconds: 15,
  aiRiskReviewFallback: 'REQUIRE_APPROVAL',
  aiRiskReviewPolicy: '',
  approvalWaitSeconds: 30,
  approvalTtlSeconds: 300,
  approvalMode: 'SELF_CONFIRM',
  approverRoleCodes: ['SUPER_ADMIN'] as string[],
})

const ruleForm = reactive<McpRiskRuleSaveRequest>({
  ruleCode: '',
  ruleName: '',
  enabled: true,
  priority: 100,
  toolPattern: '*',
  environmentPattern: '*',
  clientTier: '*',
  argumentRegex: '',
  action: 'REQUIRE_APPROVAL',
  approvalMode: 'SELF_CONFIRM',
  reasonTemplate: '',
})

async function loadAll() {
  loading.value = true
  try {
    const [cfg, caps, rules, clients, sessions, roleList] = await Promise.all([
      fetchMcpGovernanceConfig(),
      fetchMcpCapabilities(),
      fetchMcpRiskRules(),
      fetchMcpOAuthClients(),
      fetchMcpOAuthSessions({ activeOnly: activeSessionsOnly.value }),
      fetchSystemRoles().catch(() => [] as SysRole[]),
    ])
    config.value = cfg
    capabilities.value = caps
    riskRules.value = rules
    oauthClients.value = clients
    oauthSessions.value = sessions
    roles.value = roleList
    syncForm(cfg)
  } catch (error) {
    ElMessage.error('加载 MCP 开放治理配置失败')
    console.error(error)
  } finally {
    loading.value = false
  }
}

function syncForm(cfg: McpGovernanceConfig) {
  configForm.externalMcpEnabled = cfg.externalMcpEnabled
  configForm.externalWriteEnabled = cfg.externalWriteEnabled
  configForm.patEnabled = cfg.patEnabled
  configForm.identityProvider = cfg.identityProvider
  configForm.approvalChannel = cfg.approvalChannel
  configForm.publicBaseUrl = cfg.publicBaseUrl || ''
  configForm.externalAllowedTools = [...(cfg.externalAllowedTools || [])]
  configForm.cloudAiAllowedTools = [...(cfg.cloudAiAllowedTools || [])]
  configForm.forceMaskExternal = cfg.forceMaskExternal
  configForm.extraMaskPatterns = [...(cfg.extraMaskPatterns || [])]
  configForm.aiRiskReviewEnabled = cfg.aiRiskReviewEnabled
  configForm.aiRiskReviewTimeoutSeconds = cfg.aiRiskReviewTimeoutSeconds
  configForm.aiRiskReviewFallback = cfg.aiRiskReviewFallback
  configForm.aiRiskReviewPolicy = cfg.aiRiskReviewPolicy || ''
  configForm.approvalWaitSeconds = cfg.approvalWaitSeconds
  configForm.approvalTtlSeconds = cfg.approvalTtlSeconds
  configForm.approvalMode = cfg.approvalMode
  configForm.approverRoleCodes = [...(cfg.approverRoleCodes || ['SUPER_ADMIN'])]
}

async function saveConfig() {
  savingConfig.value = true
  try {
    const updated = await updateMcpGovernanceConfig({
      externalMcpEnabled: configForm.externalMcpEnabled,
      externalWriteEnabled: configForm.externalWriteEnabled,
      patEnabled: configForm.patEnabled,
      identityProvider: configForm.identityProvider,
      approvalChannel: configForm.approvalChannel,
      publicBaseUrl: configForm.publicBaseUrl.trim(),
      externalAllowedTools: configForm.externalAllowedTools,
      cloudAiAllowedTools: configForm.cloudAiAllowedTools,
      forceMaskExternal: configForm.forceMaskExternal,
      extraMaskPatterns: configForm.extraMaskPatterns,
      aiRiskReviewEnabled: configForm.aiRiskReviewEnabled,
      aiRiskReviewTimeoutSeconds: configForm.aiRiskReviewTimeoutSeconds,
      aiRiskReviewFallback: configForm.aiRiskReviewFallback,
      aiRiskReviewPolicy: configForm.aiRiskReviewPolicy,
      approvalWaitSeconds: configForm.approvalWaitSeconds,
      approvalTtlSeconds: configForm.approvalTtlSeconds,
      approvalMode: configForm.approvalMode,
      approverRoleCodes: configForm.approverRoleCodes,
    })
    config.value = updated
    syncForm(updated)
    ElMessage.success('开放治理与风控配置已保存并立即生效')
  } catch (error) {
    ElMessage.error('保存治理配置失败')
    console.error(error)
  } finally {
    savingConfig.value = false
  }
}

function openCreateRule() {
  editingRuleId.value = null
  ruleForm.ruleCode = ''
  ruleForm.ruleName = ''
  ruleForm.enabled = true
  ruleForm.priority = 50
  ruleForm.toolPattern = 'run_readonly_query'
  ruleForm.environmentPattern = 'PROD'
  ruleForm.clientTier = '*'
  ruleForm.argumentRegex = ''
  ruleForm.action = 'REQUIRE_APPROVAL'
  ruleForm.approvalMode = 'SELF_CONFIRM'
  ruleForm.reasonTemplate = ''
  ruleDialogVisible.value = true
}

function openEditRule(row: McpRiskRule) {
  editingRuleId.value = row.id
  ruleForm.ruleCode = row.ruleCode
  ruleForm.ruleName = row.ruleName
  ruleForm.enabled = row.enabled
  ruleForm.priority = row.priority
  ruleForm.toolPattern = row.toolPattern
  ruleForm.environmentPattern = row.environmentPattern
  ruleForm.clientTier = row.clientTier
  ruleForm.argumentRegex = row.argumentRegex || ''
  ruleForm.action = row.action
  ruleForm.approvalMode = row.approvalMode || 'SELF_CONFIRM'
  ruleForm.reasonTemplate = row.reasonTemplate || ''
  ruleDialogVisible.value = true
}

async function submitRule() {
  if (!ruleForm.ruleName.trim() || !ruleForm.toolPattern.trim()) {
    ElMessage.warning('请填写规则名称与匹配工具/分组')
    return
  }
  savingRule.value = true
  try {
    if (editingRuleId.value == null) {
      await createMcpRiskRule({ ...ruleForm })
    } else {
      await updateMcpRiskRule(editingRuleId.value, { ...ruleForm })
    }
    ElMessage.success('风控规则已保存')
    ruleDialogVisible.value = false
    riskRules.value = await fetchMcpRiskRules()
  } catch (error) {
    ElMessage.error('保存风控规则失败')
    console.error(error)
  } finally {
    savingRule.value = false
  }
}

async function toggleRuleEnabled(row: McpRiskRule, enabled: boolean) {
  try {
    await updateMcpRiskRule(row.id, {
      ruleCode: row.ruleCode,
      ruleName: row.ruleName,
      enabled,
      priority: row.priority,
      toolPattern: row.toolPattern,
      environmentPattern: row.environmentPattern,
      clientTier: row.clientTier,
      argumentRegex: row.argumentRegex || undefined,
      action: row.action,
      approvalMode: row.approvalMode || undefined,
      reasonTemplate: row.reasonTemplate || undefined,
    })
    row.enabled = enabled
    ElMessage.success(enabled ? '规则已启用' : '规则已停用')
  } catch (error) {
    ElMessage.error('切换规则状态失败')
    console.error(error)
  }
}

async function removeRule(row: McpRiskRule) {
  try {
    await ElMessageBox.confirm(`确认删除风控规则「${row.ruleName}」？`, '删除确认', { type: 'warning' })
    await deleteMcpRiskRule(row.id)
    ElMessage.success('风控规则已删除')
    riskRules.value = await fetchMcpRiskRules()
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('删除风控规则失败')
      console.error(error)
    }
  }
}

async function updateClientTier(row: McpOAuthClient, tier: 'INTERNAL_CLIENT' | 'EXTERNAL_CLOUD_AI') {
  try {
    await updateMcpOAuthClient(row.id, { clientTier: tier })
    row.clientTier = tier
    ElMessage.success('客户端等级已更新')
  } catch (error) {
    ElMessage.error('更新客户端等级失败')
    console.error(error)
  }
}

async function toggleClientEnabled(row: McpOAuthClient, enabled: boolean) {
  try {
    await updateMcpOAuthClient(row.id, { enabled })
    row.enabled = enabled
    ElMessage.success(enabled ? '客户端已启用' : '客户端已停用')
  } catch (error) {
    ElMessage.error('更新客户端状态失败')
    console.error(error)
  }
}

async function reloadSessions() {
  oauthSessions.value = await fetchMcpOAuthSessions({ activeOnly: activeSessionsOnly.value })
}

async function revokeSession(row: McpOAuthSession) {
  try {
    await ElMessageBox.confirm(`确认立即吊销 ${row.userName} 在「${row.clientName}」的授权令牌？`, '吊销令牌', {
      type: 'warning',
    })
    await revokeMcpOAuthSession(row.id)
    ElMessage.success('令牌已吊销')
    await reloadSessions()
  } catch (error) {
    if (error !== 'cancel') {
      ElMessage.error('吊销令牌失败')
      console.error(error)
    }
  }
}

function actionLabel(action: string) {
  if (action === 'DENY') return '直接拒绝'
  if (action === 'REQUIRE_APPROVAL') return '需人工二次授权'
  return '放行'
}

function actionTagType(action: string) {
  if (action === 'DENY') return 'danger'
  if (action === 'REQUIRE_APPROVAL') return 'warning'
  return 'success'
}

function goAiConfig() {
  router.push('/system/ai-config')
}

function goRoles() {
  router.push('/system/roles')
}

onMounted(loadAll)
</script>

<template>
  <div v-loading="loading" class="governance-panel">
    <el-alert
      type="info"
      :closable="false"
      show-icon
      class="section-gap"
      title="角色级 MCP 能力授权请在「系统管理 → 角色管理」中按角色配置；本页负责全局开放总闸、外部 AI 放行与脱敏、硬性开关与 AI 风控规则及 OAuth 会话管控。"
    >
      <template #default>
        <el-button link type="primary" @click="goRoles">前往角色管理配置角色 MCP 权限</el-button>
      </template>
    </el-alert>

    <el-card shadow="never" class="section-gap">
      <template #header>
        <div class="card-header">
          <span>全局开关、认证源与放行脱敏配置</span>
          <el-button v-if="canManage" type="primary" :loading="savingConfig" @click="saveConfig">保存配置</el-button>
        </div>
      </template>

      <el-form label-position="top" :disabled="!canManage">
        <el-row :gutter="16">
          <el-col :xs="12" :sm="12" :md="6">
            <el-form-item label="外部 MCP 开放总开关">
              <el-switch v-model="configForm.externalMcpEnabled" active-text="开启" inactive-text="关闭" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :sm="12" :md="6">
            <el-form-item label="外部 AI 写操作硬开关">
              <el-switch v-model="configForm.externalWriteEnabled" active-text="允许" inactive-text="禁止" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :sm="12" :md="6">
            <el-form-item label="外部 AI 强制脱敏">
              <el-switch v-model="configForm.forceMaskExternal" active-text="开启" inactive-text="关闭" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :sm="12" :md="6">
            <el-form-item label="MCP 令牌(PAT)">
              <el-switch v-model="configForm.patEnabled" active-text="允许" inactive-text="关闭" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="16">
          <el-col :xs="24" :md="12">
            <el-form-item label="对外访问地址">
              <el-input
                v-model="configForm.publicBaseUrl"
                clearable
                placeholder="如 http://10.10.x.x:8080（将来换公网 https://mcp.公司域名 直接改这里）"
              />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :md="6">
            <el-form-item label="OAuth 登录身份源">
              <el-select v-model="configForm.identityProvider" style="width: 100%">
                <el-option label="WorkHub 账号密码（启用）" value="WORKHUB_PASSWORD" />
                <el-option label="企业微信扫码登录（预留平替）" value="WECOM_OAUTH" disabled />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :md="6">
            <el-form-item label="二次授权通知通道">
              <el-select v-model="configForm.approvalChannel" style="width: 100%">
                <el-option label="WorkHub 独立审批页（启用）" value="WORKHUB_WEB" />
                <el-option label="企业微信应用卡片（预留平替）" value="WECOM_CARD" disabled />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item label="外部 AI 放行工具清单">
          <el-select
            v-model="configForm.externalAllowedTools"
            multiple
            filterable
            clearable
            style="width: 100%"
            placeholder="留空表示默认放行各角色已获授的全部只读工具；选中后仅放行清单内工具"
          >
            <el-option v-for="opt in externalReadToolOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item label="云端 AI 严格放行清单">
          <el-select
            v-model="configForm.cloudAiAllowedTools"
            multiple
            filterable
            clearable
            style="width: 100%"
            placeholder="仅对 ChatGPT / Claude 等外部云端 AI 生效，留空则沿用上方放行清单"
          >
            <el-option v-for="opt in externalReadToolOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
        </el-form-item>

        <el-form-item label="额外自定义脱敏正则">
          <el-select
            v-model="configForm.extraMaskPatterns"
            multiple
            filterable
            allow-create
            default-first-option
            style="width: 100%"
            placeholder="已内置手机号/身份证/银行卡/邮箱/密码脱敏；可追加正则表达式"
          />
        </el-form-item>

        <el-divider content-position="left">AI 风险审查与人工二次授权参数</el-divider>

        <el-row :gutter="16">
          <el-col :xs="24" :md="10">
            <el-form-item label="启用 AI 风险审查">
              <div class="inline-row">
                <el-switch v-model="configForm.aiRiskReviewEnabled" active-text="开启" inactive-text="关闭" />
                <el-tag
                  size="small"
                  :type="config?.aiRiskReviewUseCaseConfigured ? 'success' : 'warning'"
                >
                  {{ config?.aiRiskReviewUseCaseConfigured ? 'mcp.risk.review 已绑定模型' : '未绑定模型' }}
                </el-tag>
                <el-button link type="primary" @click="goAiConfig">去配置</el-button>
              </div>
            </el-form-item>
          </el-col>
          <el-col :xs="12" :md="6">
            <el-form-item label="审查超时(秒)">
              <el-input-number v-model="configForm.aiRiskReviewTimeoutSeconds" :min="3" :max="60" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :md="8">
            <el-form-item label="AI 异常/超时降级">
              <el-select v-model="configForm.aiRiskReviewFallback" style="width: 100%">
                <el-option label="转人工二次授权（推荐）" value="REQUIRE_APPROVAL" />
                <el-option label="直接拒绝" value="DENY" />
                <el-option label="放行" value="ALLOW" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item label="AI 风控审查规则说明">
          <el-input
            v-model="configForm.aiRiskReviewPolicy"
            type="textarea"
            :rows="2"
            placeholder="自然语言描述重点拦截的风险情形，作为变量喂给独立审查模型 mcp.risk.review"
          />
        </el-form-item>

        <el-row :gutter="16">
          <el-col :xs="12" :md="6">
            <el-form-item label="短等待窗口(秒)">
              <el-input-number v-model="configForm.approvalWaitSeconds" :min="0" :max="60" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :md="6">
            <el-form-item label="审批有效期(秒)">
              <el-input-number v-model="configForm.approvalTtlSeconds" :min="30" :max="3600" :step="30" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :xs="12" :md="6">
            <el-form-item label="默认审批模式">
              <el-select v-model="configForm.approvalMode" style="width: 100%">
                <el-option label="发起人本人确认" value="SELF_CONFIRM" />
                <el-option label="指定审批角色确认" value="ROLE_APPROVER" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="12" :md="6">
            <el-form-item label="指定审批角色">
              <el-select v-model="configForm.approverRoleCodes" multiple filterable style="width: 100%">
                <el-option
                  v-for="role in roles"
                  :key="role.roleCode"
                  :label="`${role.roleName} (${role.roleCode})`"
                  :value="role.roleCode"
                />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
    </el-card>

    <el-card shadow="never" class="section-gap">
      <template #header>
        <div class="card-header">
          <span>硬性风控开关规则（按优先级从低到高匹配，优先于 AI 风险审查）</span>
          <el-button v-if="canManage" type="primary" size="small" @click="openCreateRule">新增规则</el-button>
        </div>
      </template>

      <el-table :data="riskRules" size="small">
        <el-table-column prop="priority" label="优先级" width="80" />
        <el-table-column prop="ruleName" label="规则名称" min-width="180" />
        <el-table-column prop="toolPattern" label="匹配工具/分组" width="170" />
        <el-table-column prop="environmentPattern" label="环境" width="80" />
        <el-table-column prop="clientTier" label="客户端等级" width="130" />
        <el-table-column prop="argumentRegex" label="参数正则" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.argumentRegex || '-' }}</template>
        </el-table-column>
        <el-table-column label="处置动作" width="130">
          <template #default="{ row }">
            <el-tag :type="actionTagType(row.action)">{{ actionLabel(row.action) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="80">
          <template #default="{ row }">
            <el-switch
              :model-value="row.enabled"
              :disabled="!canManage"
              @change="(val: boolean | string | number) => toggleRuleEnabled(row, Boolean(val))"
            />
          </template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEditRule(row)">编辑</el-button>
            <el-button link type="danger" @click="removeRule(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card shadow="never" class="section-gap">
      <template #header>
        <div class="card-header">
          <span>已登记 OAuth AI 客户端（预置 / 动态注册）</span>
        </div>
      </template>
      <el-table :data="oauthClients" size="small">
        <el-table-column prop="clientName" label="客户端" min-width="140" />
        <el-table-column prop="clientId" label="Client ID" min-width="180" show-overflow-tooltip />
        <el-table-column prop="registrationSource" label="来源" width="90" />
        <el-table-column label="客户端等级" width="180">
          <template #default="{ row }">
            <el-select
              :model-value="row.clientTier"
              size="small"
              :disabled="!canManage"
              @change="(val: 'INTERNAL_CLIENT' | 'EXTERNAL_CLOUD_AI') => updateClientTier(row, val)"
            >
              <el-option label="内网/本地客户端" value="INTERNAL_CLIENT" />
              <el-option label="外部云端 AI" value="EXTERNAL_CLOUD_AI" />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="80">
          <template #default="{ row }">
            <el-switch
              :model-value="row.enabled"
              :disabled="!canManage"
              @change="(val: boolean | string | number) => toggleClientEnabled(row, Boolean(val))"
            />
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card shadow="never">
      <template #header>
        <div class="card-header">
          <span>已签发 OAuth 会话（支持随时吊销）</span>
          <el-checkbox v-model="activeSessionsOnly" @change="reloadSessions">仅看有效</el-checkbox>
        </div>
      </template>
      <el-table :data="oauthSessions" size="small" max-height="320">
        <el-table-column prop="userName" label="员工" width="110" />
        <el-table-column prop="clientName" label="客户端" min-width="140" />
        <el-table-column prop="clientTier" label="等级" width="150" />
        <el-table-column prop="createdIp" label="来源 IP" width="130" />
        <el-table-column prop="lastUsedAt" label="最近使用" width="170">
          <template #default="{ row }">{{ row.lastUsedAt || row.createdAt }}</template>
        </el-table-column>
        <el-table-column label="状态" width="85">
          <template #default="{ row }">
            <el-tag :type="row.active ? 'success' : 'info'" size="small">{{ row.active ? '有效' : '失效' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" width="80">
          <template #default="{ row }">
            <el-button v-if="row.active" link type="danger" @click="revokeSession(row)">吊销</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="ruleDialogVisible" :title="editingRuleId ? '编辑风控规则' : '新增风控规则'" width="600px">
      <el-form label-position="top">
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="规则编码" required>
              <el-input v-model="ruleForm.ruleCode" :disabled="editingRuleId != null" placeholder="如 PROD_SQL_REVIEW" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="规则名称" required>
              <el-input v-model="ruleForm.ruleName" placeholder="如 生产查库二次确认" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :span="8">
            <el-form-item label="优先级(小优先)">
              <el-input-number v-model="ruleForm.priority" :min="1" :max="999" style="width: 100%" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="匹配工具或能力分组" required>
              <el-input v-model="ruleForm.toolPattern" placeholder="* / run_readonly_query / DATABASE_READ" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="环境匹配">
              <el-select v-model="ruleForm.environmentPattern" style="width: 100%">
                <el-option label="全部环境 (*)" value="*" />
                <el-option label="仅生产 (PROD)" value="PROD" />
                <el-option label="仅测试 (TEST)" value="TEST" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :span="8">
            <el-form-item label="客户端等级">
              <el-select v-model="ruleForm.clientTier" style="width: 100%">
                <el-option label="全部 (*)" value="*" />
                <el-option label="内网/本地" value="INTERNAL_CLIENT" />
                <el-option label="外部云端 AI" value="EXTERNAL_CLOUD_AI" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="处置动作">
              <el-select v-model="ruleForm.action" style="width: 100%">
                <el-option label="需人工二次授权" value="REQUIRE_APPROVAL" />
                <el-option label="直接拒绝" value="DENY" />
                <el-option label="放行" value="ALLOW" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="审批模式覆盖">
              <el-select v-model="ruleForm.approvalMode" clearable style="width: 100%" placeholder="沿用全局">
                <el-option label="发起人本人确认" value="SELF_CONFIRM" />
                <el-option label="指定审批角色确认" value="ROLE_APPROVER" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="参数匹配正则（可选，留空匹配所有参数）">
          <el-input v-model="ruleForm.argumentRegex" placeholder="如 (?i)limit\s+[5-9]\d{2}" />
        </el-form-item>
        <el-form-item label="拦截/审批原因说明">
          <el-input v-model="ruleForm.reasonTemplate" type="textarea" :rows="2" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ruleDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingRule" @click="submitRule">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.section-gap {
  margin-bottom: 16px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
}

.inline-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
