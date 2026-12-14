<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChatSquare, Close, Delete, Loading, Plus, Search } from '@element-plus/icons-vue'
import type { AgentConversation } from '@/types/agent'
import { conversationSourceLabel, groupConversations, relativeTime } from './agentConversation'

/**
 * 对话页左侧会话列表的主体：新建会话、搜索、分组与条目、分页（REQ-a94537c5 按参考图复刻）。
 * 顶部员工信息与底部账号由 AgentChatView 画；删除由父级二次确认。
 */
const props = defineProps<{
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
const groups = computed(() => groupConversations(props.conversations))
const searchOpen = ref(false)
/** 收起搜索时清掉关键字，列表回到未筛选状态。 */
function toggleSearch() {
  if (searchOpen.value && props.keyword) emit('search', '')
  searchOpen.value = !searchOpen.value
}
function onSearchInput(event: Event) {
  emit('search', (event.target as HTMLInputElement).value)
}
function onItemKeydown(event: KeyboardEvent, conversation: AgentConversation) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  emit('select', conversation)
}
</script>

<template>
  <div class="conversation-list">
    <div class="new-chat-row">
      <button type="button" class="new-chat" @click="emit('create')">
        <el-icon><Plus /></el-icon><span>新建会话</span>
      </button>
    </div>
    <div class="list-head">
      <span class="list-title">会话列表</span>
      <button type="button" class="chat-icon-btn" :class="{ 'is-on': searchOpen }" title="搜索会话" aria-label="搜索会话" @click="toggleSearch">
        <el-icon><Search /></el-icon>
      </button>
    </div>
    <div v-if="searchOpen" class="list-search">
      <input :value="keyword" type="text" placeholder="搜索会话标题" aria-label="搜索会话" @input="onSearchInput">
      <button v-if="keyword" type="button" class="chat-icon-btn" title="清空" aria-label="清空搜索" @click="emit('search', '')"><el-icon><Close /></el-icon></button>
    </div>
    <div class="list-body">
      <p v-if="loading" class="list-hint">正在读取会话…</p>
      <template v-for="group in groups" :key="group.key">
        <div class="group-label">{{ group.label }}</div>
        <div
          v-for="conversation in group.items" :key="conversation.id" class="conversation-item"
          :class="{ 'is-active': conversation.id === activeId }" role="button" tabindex="0"
          :aria-current="conversation.id === activeId ? 'true' : undefined" :title="conversation.title || '未命名会话'"
          @click="emit('select', conversation)" @keydown="onItemKeydown($event, conversation)"
        >
          <el-icon class="item-icon" :class="{ 'chat-spin': conversation.running }">
            <Loading v-if="conversation.running" />
            <ChatSquare v-else />
          </el-icon>
          <span class="item-title">{{ conversation.title || '未命名会话' }}</span>
          <span v-if="conversation.source && conversation.source !== 'USER'" class="chat-source-badge">{{ conversationSourceLabel(conversation.source) }}</span>
          <span class="item-foot">
            <time>{{ relativeTime(conversation.updatedAt) }}</time>
            <button type="button" class="item-remove" title="删除会话" aria-label="删除会话" @click.stop="emit('remove', conversation)">
              <el-icon><Delete /></el-icon>
            </button>
          </span>
        </div>
      </template>
      <p v-if="!loading && !conversations.length" class="list-hint">{{ keyword ? '没有匹配的会话' : '暂无会话' }}</p>
    </div>
    <div v-if="total > (pageSize ?? 20)" class="list-pagination">
      <el-pagination size="small" layout="prev, pager, next" :total="total" :page-size="pageSize ?? 20" :current-page="page" @current-change="emit('page-change', $event)" />
    </div>
  </div>
</template>

<style scoped>
.conversation-list { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.new-chat-row { flex: none; padding-bottom: 8px; border-bottom: 1px solid var(--chat-line); }
.new-chat { display: flex; align-items: center; gap: 10px; margin: 10px 10px 0; padding: 9px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--chat-accent); cursor: pointer; font: inherit; font-size: 14px; text-align: left; }
.new-chat:hover, .new-chat:focus-visible { background: var(--chat-hover); outline: none; }
.new-chat .el-icon { font-size: 16px; color: var(--chat-accent); }
.list-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 10px 4px 20px; }
.list-title { font-size: 12px; color: var(--chat-text-2); }
.list-search { display: flex; align-items: center; gap: 2px; margin: 6px 10px; padding: 0 2px 0 10px; border: 1px solid var(--chat-line); border-radius: 8px; background: #fff; }
.list-search:focus-within { border-color: var(--chat-active-line); }
.list-search input { flex: 1; min-width: 0; height: 30px; border: 0; outline: 0; background: transparent; color: var(--chat-text); font: inherit; font-size: 13px; }
.list-search input::placeholder { color: var(--chat-text-3); }
.list-body { flex: 1; min-height: 0; padding-bottom: 8px; overflow-y: auto; }
.list-hint { margin: 0; padding: 8px 14px 8px 37px; font-size: 13px; color: var(--chat-text-3); }
.group-label { padding: 10px 14px 4px 20px; font-size: 12px; color: var(--chat-text-3); }
.conversation-item { display: flex; align-items: center; gap: 8px; margin: 1px 8px; padding: 7px 8px 7px 10px; border-radius: 8px; cursor: pointer; outline: none; }
.conversation-item:hover, .conversation-item:focus-visible { background: var(--chat-hover); }
.conversation-item.is-active { background: var(--chat-active); box-shadow: inset 3px 0 var(--chat-active-line); }
.item-icon { flex: none; font-size: 15px; color: var(--chat-text-3); }
.item-icon.chat-spin { color: var(--chat-accent); }
.item-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--chat-text); }
.conversation-item.is-active .item-title { color: var(--chat-text-strong); }
.item-foot { position: relative; flex: none; display: flex; align-items: center; justify-content: flex-end; min-width: 34px; font-size: 12px; color: var(--chat-text-3); }
.item-foot time { transition: opacity 0.12s; }
/* 悬停或选中时，时间让位给删除（参考图的做法） */
.conversation-item:hover time, .conversation-item.is-active time, .conversation-item:focus-within time { opacity: 0; }
.item-remove { position: absolute; right: 0; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--chat-text-2); cursor: pointer; font-size: 14px; opacity: 0; pointer-events: none; }
.item-remove:hover { background: rgba(196, 86, 86, 0.12); color: var(--chat-danger); }
.conversation-item:hover .item-remove, .conversation-item.is-active .item-remove, .conversation-item:focus-within .item-remove { opacity: 1; pointer-events: auto; }
.list-pagination { display: flex; justify-content: center; padding: 8px 8px 4px; border-top: 1px solid var(--chat-line); }
</style>
