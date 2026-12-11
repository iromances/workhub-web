<script setup lang="ts">
import type { AgentConversation } from '@/types/agent'
import { conversationSourceLabel } from './agentConversation'
import { localTime } from './agentPresentation'

/** 对话页左侧会话列表：最近活动倒序，支持搜索、新建与删除（删除由父级二次确认）。 */
defineProps<{
  conversations: AgentConversation[]
  activeId: string
  loading: boolean
  keyword: string
  page: number
  total: number
  pageSize?: number
}>()
const emit = defineEmits<{
  search: [keyword: string]
  select: [conversation: AgentConversation]
  create: []
  remove: [conversation: AgentConversation]
  'page-change': [page: number]
}>()
function summaryOf(conversation: AgentConversation): string {
  const text = (conversation.lastSummary || '').replace(/\s+/g, ' ').trim()
  return text ? (text.length > 60 ? `${text.slice(0, 60)}…` : text) : '暂无消息'
}
</script>

<template>
  <aside class="conversation-list" aria-label="会话列表">
    <div class="list-toolbar">
      <el-input :model-value="keyword" size="small" clearable placeholder="搜索会话" @update:model-value="emit('search', $event || '')" @keyup.enter="emit('search', keyword)" />
      <el-button size="small" type="primary" @click="emit('create')">新建会话</el-button>
    </div>
    <div class="list-body" v-loading="loading">
      <button
        v-for="conversation in conversations" :key="conversation.id" type="button"
        class="conversation-item" :class="{ 'is-active': conversation.id === activeId }"
        :aria-current="conversation.id === activeId ? 'true' : undefined"
        @click="emit('select', conversation)"
      >
        <span class="item-top">
          <strong class="item-title">{{ conversation.title || '未命名会话' }}</strong>
          <span v-if="conversation.source && conversation.source !== 'USER'" class="source-badge">{{ conversationSourceLabel(conversation.source) }}</span>
          <span v-if="conversation.running" class="running-badge">回复中</span>
        </span>
        <span class="item-summary">{{ summaryOf(conversation) }}</span>
        <span class="item-foot">
          <time>{{ localTime(conversation.updatedAt) }}</time>
          <el-button link size="small" type="danger" @click.stop="emit('remove', conversation)">删除</el-button>
        </span>
      </button>
      <el-empty v-if="!loading && !conversations.length" description="暂无会话" :image-size="48" />
    </div>
    <div v-if="total > (pageSize ?? 20)" class="list-pagination">
      <el-pagination size="small" layout="prev, pager, next" :total="total" :page-size="pageSize ?? 20" :current-page="page" @current-change="emit('page-change', $event)" />
    </div>
  </aside>
</template>

<style scoped>
.conversation-list { display: flex; flex-direction: column; min-width: 0; min-height: 320px; background: #f6f8f9; border: 1px solid #e5ebef; border-radius: 12px; padding: 12px; gap: 10px; }
.list-toolbar { display: flex; gap: 8px; }
.list-body { display: grid; gap: 8px; align-content: start; min-height: 120px; }
.conversation-item { display: flex; flex-direction: column; gap: 6px; box-sizing: border-box; width: 100%; min-width: 0; overflow: hidden; font: inherit; text-align: left; padding: 10px 12px; border: 1px solid #e4eaee; border-radius: 8px; background: #fff; cursor: pointer; color: #344b5a; }
.conversation-item:hover { border-color: #90bbae; }
.conversation-item.is-active { background: #edf6f2; border-color: #438c75; box-shadow: inset 3px 0 #438c75; }
.conversation-item:focus-visible { outline: 2px solid #267c65; outline-offset: 2px; }
.item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.item-title { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.running-badge { flex: none; font-size: 11px; color: #2b6b57; background: #dff0e9; border-radius: 8px; padding: 1px 8px; }
.source-badge { flex: none; font-size: 11px; color: #5b6b8c; background: #e9edf6; border-radius: 8px; padding: 1px 8px; }
.item-summary { font-size: 12px; color: #637582; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-foot { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #637582; }
.item-foot .el-button { margin: 0; padding: 0; height: auto; }
.list-pagination { display: flex; justify-content: center; }
</style>
