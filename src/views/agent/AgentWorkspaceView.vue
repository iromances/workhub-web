<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Ref } from 'vue'
import { fetchAgent } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition } from '@/types/agent'
import { errorText } from './agentPresentation'

/** 数字员工工作台外壳：左侧子导航（对话/历史/记忆/配置）+ 员工信息头，子页经嵌套路由渲染。 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const agent = ref<AgentDefinition | null>(null)
const loading = ref(false)
const loadError = ref('')
const agentId = computed(() => String(route.params.agentId || ''))
const canViewTasks = computed(() => auth.hasPermission('agent:task:view'))
const canManage = computed(() => auth.hasPermission('agent:manage'))
const isOwner = computed(() => !!agent.value && agent.value.ownerName === auth.userName)
/** 配置与记忆的写权限：员工归属人或持 agent:manage（design §3 可见性口径）。 */
const canEdit = computed(() => canManage.value || isOwner.value)
let epoch = 0

provide<Ref<AgentDefinition | null>>('workspaceAgent', agent)
provide<Ref<boolean>>('workspaceCanEdit', canEdit)
provide<Ref<boolean>>('workspaceIsOwner', isOwner)

const tabs = computed(() => [
  { name: 'agent-conversations', label: '对话', visible: canViewTasks.value },
  { name: 'agent-history', label: '历史', visible: canViewTasks.value },
  { name: 'agent-memory', label: '记忆', visible: canViewTasks.value },
  { name: 'agent-settings', label: '配置', visible: true },
].filter(tab => tab.visible))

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

/** 无任务查看权限的账号不落在对话页，转到第一个可用子页。 */
watch(() => route.name, name => {
  if (name === 'agent-conversations' && !canViewTasks.value) {
    const first = tabs.value[0]
    if (first) void router.replace({ name: first.name, params: { agentId: agentId.value } })
  }
}, { immediate: true })
</script>

<template>
  <div class="agent-workspace">
    <section class="page-card workspace-card" v-loading="loading">
      <div class="page-header workspace-header">
        <div>
          <h2>数字员工 › {{ agent?.configuration.name ?? agentId }}</h2>
          <p class="description">
            <template v-if="agent">{{ agent.configuration.position }} · 归属人 {{ agent.ownerName }}</template>
            <template v-else-if="!loadError">正在读取员工信息…</template>
          </p>
        </div>
        <div v-if="agent" class="header-tags">
          <el-tag :type="agent.enabled ? 'success' : 'info'">{{ agent.enabled ? '已启用' : '已停用' }}</el-tag>
          <el-button @click="router.push('/agents')">返回列表</el-button>
        </div>
      </div>
      <el-alert v-if="loadError" :title="loadError" type="error" :closable="false" show-icon class="feedback">
        员工可能已被删除或无权访问。
        <el-button link type="primary" @click="router.push('/agents')">返回数字员工列表</el-button>
      </el-alert>
      <div v-else class="workspace-body">
        <nav class="workspace-nav" aria-label="员工工作台子导航">
          <router-link
            v-for="tab in tabs" :key="tab.name" class="nav-item"
            :to="{ name: tab.name, params: { agentId } }"
          >{{ tab.label }}</router-link>
        </nav>
        <main class="workspace-content" v-if="agent">
          <router-view :key="agentId" />
        </main>
      </div>
    </section>
  </div>
</template>

<style scoped>
.agent-workspace { display: grid; gap: 20px; }
.workspace-card { padding: 22px; }
.workspace-header { align-items: center; gap: 12px; }
h2 { margin: 0; }
.header-tags { display: flex; align-items: center; gap: 10px; }
.description { color: #6b7280; margin: 8px 0 0; font-size: 13px; }
.feedback { margin: 14px 0; }
.workspace-body { display: grid; grid-template-columns: 128px minmax(0, 1fr); gap: 22px; border-top: 1px solid #e4eaee; padding-top: 20px; }
.workspace-nav { display: flex; flex-direction: column; gap: 6px; align-items: stretch; }
.nav-item { padding: 9px 14px; border-radius: 8px; color: #314b59; text-decoration: none; font-size: 14px; border: 1px solid transparent; }
.nav-item:hover { background: #f2f7f4; }
.nav-item.router-link-active { background: #edf6f2; border-color: #438c75; color: #2b6b57; font-weight: 600; box-shadow: inset 3px 0 #438c75; }
.workspace-content { min-width: 0; }
@media (max-width: 800px) {
  .workspace-body { grid-template-columns: minmax(0, 1fr); }
  .workspace-nav { flex-direction: row; flex-wrap: wrap; }
  .workspace-card { padding: 14px; }
}
</style>
