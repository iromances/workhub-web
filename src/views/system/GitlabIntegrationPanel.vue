<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onDeactivated, onMounted, onUnmounted, ref } from 'vue'

import { fetchIntegrationSystemConfig, saveIntegrationSystemConfig } from '@/api/integration'
import type { IntegrationGitlabConfig } from '@/types/integration'
import { gitlabForm, gitlabRequest, needsGitlabToken, validateGitlabRequest } from './gitlabSettings'

const props = defineProps<{ systemId: number; canUpdate: boolean; probing: boolean }>()
const emit = defineEmits<{ saved: []; probe: [] }>()
const saved = ref<IntegrationGitlabConfig>()
const form = ref<ReturnType<typeof gitlabForm>>()
const loading = ref(false)
const saving = ref(false)
const failure = ref('')
const request = computed(() => form.value && gitlabRequest(form.value))
const tokenRequired = computed(() => !saved.value || !request.value || needsGitlabToken(saved.value, request.value))
const dirty = computed(() => saved.value && request.value &&
  JSON.stringify(request.value) !== JSON.stringify(gitlabRequest(gitlabForm(saved.value))))
let mounted = true

function setSaved(config?: IntegrationGitlabConfig | null) {
  if (!config) throw new Error('服务端没有返回 GitLab 配置，请核对服务版本')
  saved.value = config
  form.value = gitlabForm(config)
}

function errorText(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
  return message || (error instanceof Error ? error.message : fallback)
}

async function load() {
  loading.value = true
  failure.value = ''
  try {
    const result = await fetchIntegrationSystemConfig(props.systemId)
    if (mounted) setSaved(result.gitlab)
  } catch (error) {
    failure.value = errorText(error, '加载 GitLab 配置失败')
  } finally {
    loading.value = false
  }
}

async function save() {
  if (!props.canUpdate || !saved.value || !request.value || saving.value) return
  const input = request.value
  const warning = validateGitlabRequest(saved.value, input)
  if (warning) {
    ElMessage.warning(warning)
    return
  }
  if (saved.value.accessTokenConfigured && (tokenRequired.value || input.accessToken ||
      input.productionBranch !== saved.value.productionBranch)) {
    try {
      await ElMessageBox.confirm('保存后，新发起的代码读取将使用更新后的 GitLab 连接和生产分支。确认保存吗？',
        '更新 GitLab 配置', { confirmButtonText: '确认保存', cancelButtonText: '取消', type: 'warning' })
    } catch {
      return
    }
  }
  if (!mounted || !props.canUpdate || request.value !== input) return
  saving.value = true
  failure.value = ''
  try {
    const result = await saveIntegrationSystemConfig(props.systemId, { gitlab: input })
    if (!mounted) return
    setSaved(result.gitlab)
    ElMessage.success('GitLab 配置已保存')
    emit('saved')
  } catch (error) {
    // 请求对象中包含令牌，禁止记录整个异常或把令牌写入提示。
    const message = errorText(error, '保存 GitLab 配置失败')
    failure.value = input.accessToken && message.includes(input.accessToken) ? '保存 GitLab 配置失败，请核对连接信息' : message
  } finally {
    if (form.value) form.value.accessToken = ''
    saving.value = false
  }
}

onMounted(load)
onDeactivated(() => { if (form.value) form.value.accessToken = '' })
onUnmounted(() => { mounted = false })
</script>

<template>
  <section class="gitlab" aria-label="GitLab 连接与仓库策略">
    <h4>连接与生产分支</h4>
    <el-skeleton v-if="loading" :rows="3" animated />
    <el-alert v-if="failure" type="error" :closable="false" :title="failure" show-icon>
      <el-button v-if="!saved" link type="primary" @click="load">重试</el-button>
    </el-alert>
    <template v-if="saved && form">
      <el-form label-position="top" size="small" :disabled="!canUpdate || saving" @submit.prevent="save">
        <div class="fields">
          <el-form-item label="GitLab 服务地址" required>
            <el-input v-model="form.webApiUrl" placeholder="https://git.example.com" />
          </el-form-item>
          <el-form-item label="SSH 主机">
            <el-input v-model="form.sshHost" placeholder="选填，如 git@git.example.com" />
          </el-form-item>
          <el-form-item label="访问令牌" :required="canUpdate && tokenRequired">
            <el-input
              v-if="canUpdate" v-model="form.accessToken" type="password" autocomplete="new-password"
              :placeholder="tokenRequired ? '首次配置或更换地址时必填' : '已配置，留空保留现有令牌'"
            />
            <el-tag v-else :type="saved.accessTokenConfigured ? 'success' : 'info'">
              {{ saved.accessTokenConfigured ? '已配置' : '未配置' }}
            </el-tag>
          </el-form-item>
          <el-form-item label="生产默认分支" required>
            <el-input v-model="form.productionBranch" maxlength="200" placeholder="例如 master" />
          </el-form-item>
        </div>
      </el-form>
      <div v-if="canUpdate" class="actions">
        <el-button type="primary" size="small" :loading="saving" :disabled="!dirty || probing" @click="save">保存 GitLab 配置</el-button>
        <el-button size="small" :loading="probing" :disabled="saving || !!dirty || !saved.accessTokenConfigured" @click="emit('probe')">测试连接</el-button>
        <span v-if="dirty">保存后可测试新配置</span>
      </div>
      <h4>仓库与读取规则</h4>
      <el-descriptions :column="1" size="small" border label-width="112px">
        <el-descriptions-item label="仓库根目录"><code>{{ saved.repositoriesRoot }}</code></el-descriptions-item>
        <el-descriptions-item label="项目组来源">{{ saved.projectGroupSource }}</el-descriptions-item>
        <el-descriptions-item label="业务线覆盖">{{ saved.businessLineOverrides.join('、') || '无' }}</el-descriptions-item>
        <el-descriptions-item label="交付授权">{{ saved.deliverySource }}</el-descriptions-item>
        <el-descriptions-item label="测试分支">{{ saved.testBranchRule }}</el-descriptions-item>
        <el-descriptions-item label="版本核验">{{ saved.revisionRule }}</el-descriptions-item>
        <el-descriptions-item label="并发读写">{{ saved.sharingRule }}{{ saved.isolationRule }}</el-descriptions-item>
        <el-descriptions-item label="读取失败">{{ saved.failureRule }}</el-descriptions-item>
      </el-descriptions>
    </template>
  </section>
</template>

<style scoped>
.gitlab h4 {
  margin: 18px 0 10px;
  font-size: 14px;
  font-weight: 600;
}

.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr));
  gap: 0 16px;
}

.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.actions .el-button + .el-button {
  margin-left: 0;
}

.gitlab code {
  overflow-wrap: anywhere;
}
</style>
