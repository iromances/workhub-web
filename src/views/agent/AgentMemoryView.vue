<script setup lang="ts">
import { computed, inject, onActivated, onMounted, reactive, ref, type Ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { createAgentMemoryEntry, deleteAgentMemoryEntry, fetchAgentConversations, fetchAgentMemory, updateAgentMemoryEntry } from '@/api/agent'
import { useAuthStore } from '@/stores/auth'
import type { AgentDefinition, AgentMemoryEntry } from '@/types/agent'
import { errorText, localTime } from './agentPresentation'

/** 记忆子页：员工平台级记忆条目的查看、新增、修改、删除；各通道（ZCode 原生/Codex MCP/API 注入）共用同一目录。 */
const route = useRoute()
const auth = useAuthStore()
const agent = inject<Ref<AgentDefinition | null>>('workspaceAgent', ref(null))
const isOwner = inject<Ref<boolean>>('workspaceIsOwner', ref(false))
const canManage = computed(() => auth.hasPermission('agent:manage'))
const canWrite = computed(() => canManage.value || isOwner.value)
const agentId = computed(() => String(route.params.agentId || ''))

const entries = ref<AgentMemoryEntry[]>([])
const loading = ref(false)
const error = ref('')
const busy = ref(false)
/** 该员工有进行中的对话轮次时写操作置灰（与后端 409 双保险）。 */
const chatRunning = ref(false)
const editorOpen = ref(false)
const editorError = ref('')
const form = reactive({ name: '', description: '', type: '', content: '' })
const editingEntry = ref<AgentMemoryEntry | null>(null)
const namePattern = /^[A-Za-z0-9_-]+$/
/** 与后端一致：类型只能包含字母、数字、下划线、冒号和中划线。 */
const typePattern = /^[A-Za-z0-9_:-]+$/

async function load(quiet = false) {
  if (!agentId.value) return
  if (!quiet) loading.value = true
  error.value = ''
  try {
    const [memory, conversations] = await Promise.all([
      fetchAgentMemory(agentId.value),
      fetchAgentConversations(agentId.value, { page: 1, pageSize: 50 }).then(page => ({ items: page.items, error: '' }), (cause: unknown) => ({ items: [] as { running: boolean }[], error: errorText(cause) })),
    ])
    entries.value = memory
    chatRunning.value = conversations.items.some(item => item.running)
  } catch (cause) { error.value = errorText(cause) }
  finally { loading.value = false }
}
function openCreate() {
  editingEntry.value = null
  form.name = ''
  form.description = ''
  form.type = ''
  form.content = ''
  editorError.value = ''
  editorOpen.value = true
}
function openEdit(entry: AgentMemoryEntry) {
  editingEntry.value = entry
  form.name = entry.name
  form.description = entry.description
  form.type = entry.type
  form.content = entry.content
  editorError.value = ''
  editorOpen.value = true
}
async function save() {
  if (!form.name.trim() || !namePattern.test(form.name.trim())) { editorError.value = '名称仅限字母、数字、下划线和中划线'; return }
  if (form.type.trim() && !typePattern.test(form.type.trim())) { editorError.value = '记忆类型只能包含字母、数字、下划线、冒号和中划线'; return }
  if (!form.content.trim()) { editorError.value = '请填写记忆正文'; return }
  busy.value = true
  editorError.value = ''
  try {
    const request = { name: form.name.trim(), description: form.description.trim(), type: form.type.trim(), content: form.content }
    if (editingEntry.value) {
      await updateAgentMemoryEntry(agentId.value, editingEntry.value.name, request)
      ElMessage.success('记忆条目已更新')
    } else {
      await createAgentMemoryEntry(agentId.value, request)
      ElMessage.success('记忆条目已新增')
    }
    editorOpen.value = false
    await load(true)
  } catch (cause) {
    editorError.value = errorText(cause)
    // 保存被拒可能是并发冲突（进行中轮次），同步刷新占用状态
    void refreshRunning()
  } finally { busy.value = false }
}
async function remove(entry: AgentMemoryEntry) {
  try {
    await ElMessageBox.confirm(`删除记忆条目 ${entry.name}？员工后续会话将不再引用该条目。`, '删除记忆', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
  } catch { return }
  busy.value = true
  try {
    await deleteAgentMemoryEntry(agentId.value, entry.name)
    ElMessage.success('记忆条目已删除')
    await load(true)
  } catch (cause) { ElMessage.error(errorText(cause)) }
  finally { busy.value = false }
}
async function refreshRunning() {
  try {
    const page = await fetchAgentConversations(agentId.value, { page: 1, pageSize: 50 })
    chatRunning.value = page.items.some(item => item.running)
  } catch { /* 状态刷新失败不影响主流程 */ }
}
onMounted(() => void load())
onActivated(() => void load(true))
</script>

<template>
  <div class="agent-memory">
    <div class="memory-toolbar">
      <p class="memory-intro">记忆是员工的平台级资产：对话各通道共用同一目录，员工会在会话中自动引用；此处改动即时生效。</p>
      <el-button v-if="canWrite" type="primary" :disabled="chatRunning" @click="openCreate">新增记忆</el-button>
    </div>
    <el-alert v-if="error" :title="`记忆读取失败：${error}`" type="error" :closable="false" show-icon class="feedback" />
    <el-alert v-if="canWrite && chatRunning" title="该员工有进行中的对话轮次，结束后才能修改记忆，避免与员工写入互相覆盖。" type="warning" :closable="false" show-icon class="feedback" />
    <el-alert v-if="!canWrite" title="仅员工归属人或管理员可修改记忆，当前为只读。" type="info" :closable="false" show-icon class="feedback" />
    <div v-loading="loading" class="memory-list">
      <section v-for="entry in entries" :key="entry.name" class="memory-item">
        <header class="item-head">
          <strong class="item-name">{{ entry.name }}</strong>
          <el-tag v-if="entry.type" size="small" effect="plain">{{ entry.type }}</el-tag>
          <span class="item-meta">{{ entry.sizeBytes != null ? `${Math.max(1, Math.round(entry.sizeBytes / 1024))} KB` : '' }}{{ entry.updatedAt ? ` · 更新于 ${localTime(entry.updatedAt)}` : '' }}</span>
          <span class="item-actions">
            <el-button v-if="canWrite" link type="primary" size="small" :disabled="chatRunning || busy" @click="openEdit(entry)">编辑</el-button>
            <el-button v-if="canWrite" link type="danger" size="small" :disabled="chatRunning || busy" @click="remove(entry)">删除</el-button>
          </span>
        </header>
        <p v-if="entry.description" class="item-description">{{ entry.description }}</p>
        <details class="item-body"><summary>查看正文</summary><pre>{{ entry.content }}</pre></details>
      </section>
      <el-empty v-if="!loading && !entries.length" description="还没有记忆条目" :image-size="72">
        <p class="empty-hint">员工会在对话中自行沉淀长期有效的结论与偏好；也可以在此手动新增，供后续会话引用。</p>
      </el-empty>
    </div>
    <el-dialog v-model="editorOpen" :title="editingEntry ? `编辑记忆 · ${editingEntry.name}` : '新增记忆'" width="min(720px, 94vw)">
      <el-alert v-if="editorError" :title="editorError" type="error" :closable="false" show-icon class="feedback" />
      <el-form label-width="90px" :disabled="busy" @submit.prevent="save">
        <el-form-item label="名称" required>
          <el-input v-model="form.name" :disabled="!!editingEntry" maxlength="100" placeholder="仅限字母、数字、下划线和中划线；保存后不可改名" />
        </el-form-item>
        <el-form-item label="描述"><el-input v-model="form.description" maxlength="500" placeholder="一句话说明该条记忆的用途，会出现在索引中" /></el-form-item>
        <el-form-item label="类型"><el-input v-model="form.type" maxlength="64" placeholder="例如：preference、fact、workflow；可留空" /></el-form-item>
        <el-form-item label="正文" required>
          <el-input v-model="form.content" type="textarea" :autosize="{ minRows: 8, maxRows: 20 }" maxlength="262144" show-word-limit placeholder="Markdown 正文；单条上限 256 KiB" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button :disabled="busy" @click="editorOpen = false">取消</el-button>
        <el-button type="primary" :loading="busy" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.agent-memory { display: grid; gap: 14px; }
.memory-toolbar { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
.memory-intro { margin: 0; color: #6b7280; font-size: 13px; max-width: 640px; }
.memory-list { display: grid; gap: 12px; min-height: 120px; }
.memory-item { border: 1px solid #e4eaee; border-radius: 10px; padding: 12px 16px; background: #fff; }
.item-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.item-name { font-size: 14px; overflow-wrap: anywhere; }
.item-meta { color: #93a3ad; font-size: 11px; }
.item-actions { margin-left: auto; display: flex; gap: 2px; }
.item-actions .el-button { margin: 0; padding: 0; height: auto; }
.item-description { margin: 8px 0 0; color: #637582; font-size: 12px; }
.item-body summary { color: #2b6b57; font-size: 12px; cursor: pointer; margin-top: 8px; }
.item-body pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 320px; overflow: auto; background: #f6f8fa; border-radius: 6px; padding: 12px; font-size: 12px; line-height: 1.65; }
.empty-hint { color: #93a3ad; font-size: 12px; margin: 0 0 8px; }
.feedback { margin: 0; }
</style>
