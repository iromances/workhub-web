<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Ref } from 'vue'
import { fetchAgent } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition } from '@/types/agent'
import { errorText } from './agentPresentation'
import './agentChat.css'

/**
 * 数字员工工位外壳：读取员工并提供给子页，按子页选外框。
 * 对话子页自带整屏外框（会话列表 + 对话区，一张白色圆角卡片），这里直接透传；记忆、配置子页用浅色页面外框。
 * 工位里没有子导航：记忆、配置从数字员工列表页进入。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = ref<AgentDefinition | null>(null)
const loading = ref(false)
const loadError = ref('')
const agentId = computed(() => String(route.params.agentId || ''))
const isChat = computed(() => route.name === 'agent-conversations')
const pageTitle = computed(() => (route.name === 'agent-memory' ? '记忆' : '配置'))
const canViewTasks = computed(() => auth.hasPermission('agent:task:view'))
const canManage = computed(() => auth.hasPermission('agent:manage'))
const isOwner = computed(() => !!agent.value && agent.value.ownerName === auth.userName)
/** 配置与记忆的写权限：员工归属人或持 agent:manage（design §3 可见性口径）。 */
const canEdit = computed(() => canManage.value || isOwner.value)
let epoch = 0

provide<Ref<AgentDefinition | null>>('workspaceAgent', agent)
provide<Ref<boolean>>('workspaceCanEdit', canEdit)
provide<Ref<boolean>>('workspaceIsOwner', isOwner)

async function loadAgent() {
  if (!agentId.value) return
  const current = ++epoch
  loading.value = true
  loadError.value = ''
  try {
    const result = await fetchAgent(agentId.value)
    if (current === epoch) agent.value = result
  } catch (cause) {
    if (current === epoch) {
      agent.value = null
      loadError.value = errorText(cause)
    }
  } finally {
    if (current === epoch) loading.value = false
  }
}
watch(agentId, loadAgent, { immediate: true })

/** 无任务查看权限的账号不落在对话页，转到配置页。 */
watch(() => route.name, name => {
  if (name === 'agent-conversations' && !canViewTasks.value) {
    void router.replace({ name: 'agent-settings', params: { agentId: agentId.value } })
  }
}, { immediate: true })
</script>

<template>
  <!-- 对话页：外框由 AgentChatView 自己画（一张白色圆角卡片，和其他页面一致）；员工读取中或失败时先用同样的卡片占位 -->
  <template v-if="isChat">
    <router-view v-if="agent" :key="agentId" />
    <div v-else class="agent-chat page-card agent-chat--state">
      <template v-if="loadError">
        <p class="state-title">员工可能已被删除或无权访问。</p>
        <p class="state-text">{{ loadError }}</p>
        <button type="button" class="state-button" @click="router.push('/agents')">返回数字员工列表</button>
      </template>
      <p v-else class="state-text">正在读取员工信息…</p>
    </div>
  </template>
  <section v-else class="agent-workspace">
    <section class="page-card workspace-card" v-loading="loading">
      <div class="page-header workspace-header">
        <div>
          <h2>数字员工 › {{ agent?.configuration.name ?? agentId }} › {{ pageTitle }}</h2>
          <p class="description">
            <template v-if="agent">归属人 {{ agent.ownerName }}</template>
            <template v-else-if="!loadError">正在读取员工信息…</template>
          </p>
        </div>
        <el-button v-if="agent" @click="router.push('/agents')">返回列表</el-button>
      </div>
      <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon class="feedback">
        员工可能已被删除或无权访问。
        <el-button link type="primary" @click="router.push('/agents')">返回数字员工列表</el-button>
      </el-alert>
      <main v-else-if="agent" class="workspace-content">
        <router-view :key="agentId" />
      </main>
    </section>
  </section>
</template>

<style scoped>
.agent-workspace { display: grid; gap: 20px; }
.workspace-card { padding: 22px; }
.workspace-header { align-items: center; gap: 12px; }
h2 { margin: 0; }
.description { color: #6b7280; margin: 8px 0 0; font-size: 13px; }
.feedback { margin: 14px 0; }
.workspace-content { min-width: 0; }
.agent-chat--state { display: grid; align-content: center; justify-items: center; gap: 10px; text-align: center; }
.state-title { margin: 0; color: var(--chat-text-strong); font-size: 16px; }
.state-text { margin: 0; max-width: 640px; padding: 0 24px; color: var(--chat-text-2); font-size: 13px; }
.state-button { margin-top: 8px; padding: 7px 14px; border: 1px solid var(--chat-line); border-radius: 8px; background: var(--chat-hover); color: var(--chat-text); cursor: pointer; font: inherit; }
.state-button:hover { border-color: var(--chat-active-line); color: var(--chat-accent); }
@media (max-width: 800px) {
  .workspace-card { padding: 14px; }
}
</style>
