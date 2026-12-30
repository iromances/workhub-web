<script setup lang="ts">
import { saveAttachment } from './saveAttachment'
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { fetchWecomApprovalFile } from '@/api/intake'
import type { WecomApprovalPreview } from '@/types/wecom-approval'

const props = defineProps<{
  preview: WecomApprovalPreview
  files: { fileName: string; note?: string }[]
  disabled?: boolean
}>()

type ApprovalFile = Awaited<ReturnType<typeof fetchWecomApprovalFile>>
const pending = ref<{ position: number; action: 'preview' | 'download' }>()
const opened = shallowRef<(ApprovalFile & { url: string }) | null>(null)
let reader: AbortController | undefined

function closeFile() {
  if (opened.value?.url) URL.revokeObjectURL(opened.value.url)
  opened.value = null
}

function cancel() {
  reader?.abort()
  reader = undefined
  pending.value = undefined
  closeFile()
}

async function read(position: number, action: 'preview' | 'download') {
  if (props.disabled || reader || props.files[position - 1]?.note) return
  const { summary, fingerprint } = props.preview
  const current = new AbortController()
  reader = current
  pending.value = { position, action }
  try {
    const file = await fetchWecomApprovalFile({ approvalCode: summary.approvalCode, fingerprint, position }, current.signal)
    if (current !== reader) return
    if (action === 'download') {
      saveAttachment(file.blob, file.fileName)
    } else {
      closeFile()
      opened.value = { ...file, url: file.kind === 'other' ? '' : URL.createObjectURL(file.blob) }
    }
  } catch (error) {
    if (current === reader) ElMessage.error(error instanceof Error ? error.message : '附件读取失败，请重新预览')
  } finally {
    if (current === reader) {
      reader = undefined
      pending.value = undefined
    }
  }
}

watch(() => props.preview, cancel, { flush: 'sync' })
onBeforeUnmount(cancel)
</script>

<template>
  <div v-for="(file, index) in files" :key="index" class="attachment-row">
    <span>{{ file.fileName }}</span>
    <div v-if="file.note" class="attachment-note">{{ file.note }}</div>
    <template v-else>
      <el-button link type="primary" :disabled="disabled || !!pending"
                 :loading="pending?.position === index + 1 && pending.action === 'preview'"
                 @click="read(index + 1, 'preview')">预览</el-button>
      <el-button link type="primary" :disabled="disabled || !!pending"
                 :loading="pending?.position === index + 1 && pending.action === 'download'"
                 @click="read(index + 1, 'download')">下载</el-button>
    </template>
  </div>
  <el-dialog v-if="opened" :model-value="true" :title="opened.fileName" append-to-body
             width="min(920px, 92vw)" top="6vh" @close="closeFile">
    <img v-if="opened.kind === 'image'" class="preview-image" :src="opened.url" :alt="opened.fileName" />
    <iframe v-else-if="opened.kind === 'pdf'" class="preview-pdf" :src="opened.url" :title="opened.fileName" />
    <el-empty v-else description="该文件格式暂不支持在线预览，请下载后查看" :image-size="80" />
    <template #footer>
      <el-button @click="closeFile">关闭</el-button>
      <el-button type="primary" @click="saveAttachment(opened.blob, opened.fileName)">下载原件</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.attachment-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding-bottom: 4px; }
.attachment-row > span { overflow-wrap: anywhere; min-width: 0; }
.attachment-row .el-button { margin: 0; }
.attachment-note { width: 100%; color: var(--el-text-color-regular); font-size: 12px; }
.preview-image { display: block; margin: auto; max-width: 100%; max-height: 66vh; object-fit: contain; }
.preview-pdf { display: block; width: 100%; height: 66vh; border: 0; }
</style>
