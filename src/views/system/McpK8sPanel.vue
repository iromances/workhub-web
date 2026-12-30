<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref, watch } from 'vue'

import {
  createMcpK8sCluster,
  createMcpK8sTarget,
  deleteMcpK8sCluster,
  deleteMcpK8sTarget,
  fetchMcpK8sClusters,
  fetchMcpK8sTargets,
  testMcpK8sClusterConnection,
  testMcpK8sTargetConnection,
  updateMcpK8sCluster,
  updateMcpK8sTarget,
} from '@/api/mcp'
import { fetchProjectGroups } from '@/api/project'
import { businessLineLabel as lineLabel } from '@/constants/businessLine'
import { useAuthStore } from '@/stores/auth'
import type {
  McpK8sCluster,
  McpK8sClusterSaveRequest,
  McpK8sProfile,
  McpK8sTarget,
  McpK8sTargetSaveRequest,
} from '@/types/mcp'
import type { ProjectGroup } from '@/types/work-item'
import { DEFAULT_K8S_PROFILE, clusterFormError, parseWorkloads, sharedEnvironments, targetFormError, targetKeyPreview } from './mcpKubernetes'

/**
 * REQ-78c9b901：K8s 只读诊断的集群与目标。集群保存 API 入口与只读令牌（令牌只写不读），
 * 目标把一个命名空间里登记的工作负载绑定到业务线和环境，供 get_k8s_workload_status、list_k8s_events、read_k8s_pod_logs 使用。
 */
const authStore = useAuthStore()
const canCreate = computed(() => authStore.hasAnyPermission(['ops:mcp-resource:create', 'ops:mcp-resource:manage']))
const canUpdate = computed(() => authStore.hasAnyPermission(['ops:mcp-resource:update', 'ops:mcp-resource:manage']))
const canDelete = computed(() => authStore.hasAnyPermission(['ops:mcp-resource:delete', 'ops:mcp-resource:manage']))

const loading = ref(false)
const submitting = ref(false)
/** 前端先于后端发布时接口还不存在：说明原因并收起表单，不弹一串报错。 */
const unavailable = ref(false)
const clusters = ref<McpK8sCluster[]>([])
const targets = ref<McpK8sTarget[]>([])
const businessLines = ref<ProjectGroup[]>([])
const filters = reactive({ businessLineCode: '', environmentCode: '', enabledOnly: false })

const enabledClusters = computed(() => clusters.value.filter((item) => item.enabled))
const filterEnvironmentOptions = computed(() => Array.from(new Set(
  targets.value.flatMap((item) => [item.environmentCode]),
)).map((code) => ({ label: code, value: code })))

const lineName = (code: string) => businessLines.value.find((item) => item.businessLineCode === code)?.businessLineName
const lineLabels = (codes: string[]) => (codes || []).map((code) => lineLabel(code, lineName(code)))
const clusterName = (id: number) => clusters.value.find((item) => item.id === id)?.name || `#${id}`

async function loadBusinessLines() {
  try {
    businessLines.value = await fetchProjectGroups()
  } catch (error) {
    ElMessage.error('加载业务线失败')
    console.error(error)
  }
}

async function load() {
  loading.value = true
  try {
    clusters.value = await fetchMcpK8sClusters()
    targets.value = await fetchMcpK8sTargets({
      businessLineCode: filters.businessLineCode || undefined,
      environmentCode: filters.environmentCode || undefined,
      enabledOnly: filters.enabledOnly,
    })
  } catch (error) {
    if ((error as { response?: { status?: number } })?.response?.status === 404) {
      unavailable.value = true
    } else {
      ElMessage.error('加载 K8s 目标失败')
    }
    console.error(error)
  } finally {
    loading.value = false
  }
}

function messageOf(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message
    || (error instanceof Error ? error.message : '')
  return message || fallback
}

// ================= 集群 =================

const clusterDrawerVisible = ref(false)
const editingClusterId = ref<number | null>(null)
const editingClusterCaConfigured = ref(false)
const clusterTesting = ref(false)
const clusterTestResult = ref<{ status: 'testing' | 'success' | 'error'; message: string } | null>(null)
const clusterForm = reactive<McpK8sClusterSaveRequest>({
  name: '',
  apiBaseUrl: '',
  caCertPem: '',
  token: '',
  enabled: true,
  remark: '',
})

function openClusterCreate() {
  editingClusterId.value = null
  editingClusterCaConfigured.value = false
  clusterForm.name = ''
  clusterForm.apiBaseUrl = ''
  clusterForm.caCertPem = ''
  clusterForm.clearCaCert = false
  clusterForm.token = ''
  clusterForm.enabled = true
  clusterForm.remark = ''
  clusterTestResult.value = null
  clusterDrawerVisible.value = true
}

function openClusterEdit(row: McpK8sCluster) {
  editingClusterId.value = row.id
  editingClusterCaConfigured.value = row.caCertConfigured
  clusterForm.name = row.name
  clusterForm.apiBaseUrl = row.apiBaseUrl
  clusterForm.caCertPem = ''
  clusterForm.clearCaCert = false
  clusterForm.token = ''
  clusterForm.enabled = row.enabled
  clusterForm.remark = row.remark || ''
  clusterTestResult.value = null
  clusterDrawerVisible.value = true
}

const clusterInput = computed(() => ({
  name: clusterForm.name,
  apiBaseUrl: clusterForm.apiBaseUrl,
  token: clusterForm.token || '',
  caCertPem: clusterForm.caCertPem || '',
  editing: editingClusterId.value !== null,
}))

async function testCluster() {
  const error = clusterFormError(clusterInput.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  clusterTesting.value = true
  clusterTestResult.value = { status: 'testing', message: '正在读取集群版本…' }
  try {
    const result = await testMcpK8sClusterConnection({
      id: editingClusterId.value ?? undefined,
      apiBaseUrl: clusterForm.apiBaseUrl.trim(),
      caCertPem: clusterForm.caCertPem?.trim() || undefined,
      token: clusterForm.token?.trim() || undefined,
    })
    clusterTestResult.value = {
      status: result.success ? 'success' : 'error',
      message: [result.message, ...result.observations].filter(Boolean).join('；'),
    }
  } catch (error) {
    clusterTestResult.value = { status: 'error', message: messageOf(error, '连接测试失败') }
  } finally {
    clusterTesting.value = false
  }
}

async function submitCluster() {
  const error = clusterFormError(clusterInput.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    const request: McpK8sClusterSaveRequest = {
      name: clusterForm.name.trim(),
      apiBaseUrl: clusterForm.apiBaseUrl.trim(),
      caCertPem: clusterForm.caCertPem?.trim() || undefined,
      clearCaCert: editingClusterId.value !== null && !clusterForm.caCertPem?.trim() && !!clusterForm.clearCaCert,
      token: clusterForm.token?.trim() || undefined,
      enabled: clusterForm.enabled,
      remark: clusterForm.remark?.trim() || undefined,
    }
    if (editingClusterId.value === null) {
      await createMcpK8sCluster(request)
    } else {
      await updateMcpK8sCluster(editingClusterId.value, request)
    }
    ElMessage.success('K8s 集群已保存')
    clusterDrawerVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(messageOf(error, '保存 K8s 集群失败'))
  } finally {
    submitting.value = false
  }
}

async function removeCluster(row: McpK8sCluster) {
  try {
    await ElMessageBox.confirm(
      `删除集群「${row.name}」？仍有目标引用时不能删除。`,
      '删除 K8s 集群',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteMcpK8sCluster(row.id)
    ElMessage.success('K8s 集群已删除')
    await load()
  } catch (error) {
    ElMessage.error(messageOf(error, '删除 K8s 集群失败'))
  }
}

// ================= 目标 =================

const targetDrawerVisible = ref(false)
const editingTargetId = ref<number | null>(null)
/** 诊断 profile 之外的其他 profile 不在页面上编辑，保存时原样带回。 */
let untouchedProfiles: McpK8sProfile[] = []
const targetForm = reactive({
  targetKey: '',
  clusterId: null as number | null,
  name: '',
  businessLineCodes: [] as string[],
  environmentCode: '',
  namespace: '',
  workloadsText: '',
  maxLines: DEFAULT_K8S_PROFILE.maxLines as number,
  timeoutSeconds: DEFAULT_K8S_PROFILE.timeoutSeconds as number,
  maxBytes: DEFAULT_K8S_PROFILE.maxBytes as number,
  maxEvents: DEFAULT_K8S_PROFILE.maxEvents as number,
  enabled: true,
  remark: '',
})
const targetTesting = ref<Record<number, { status: 'testing' | 'success' | 'error'; message: string }>>({})

const selectedLines = computed(() => targetForm.businessLineCodes
  .map((code) => businessLines.value.find((item) => item.businessLineCode === code))
  .filter((item): item is ProjectGroup => !!item))
const formEnvironmentOptions = computed(() => sharedEnvironments(selectedLines.value).map((code) => ({ label: code, value: code })))
watch(formEnvironmentOptions, (options) => {
  if (!options.some((item) => item.value === targetForm.environmentCode)) {
    targetForm.environmentCode = options[0]?.value || ''
  }
})
const keyPreview = computed(() => (
  targetForm.businessLineCodes[0] && targetForm.environmentCode && targetForm.namespace.trim() && !targetForm.targetKey.trim()
    ? targetKeyPreview(targetForm.businessLineCodes[0], targetForm.environmentCode, targetForm.namespace)
    : ''
))

function openTargetCreate() {
  editingTargetId.value = null
  untouchedProfiles = []
  targetForm.targetKey = ''
  targetForm.clusterId = enabledClusters.value[0]?.id ?? null
  targetForm.name = ''
  targetForm.businessLineCodes = []
  targetForm.environmentCode = ''
  targetForm.namespace = ''
  targetForm.workloadsText = ''
  targetForm.maxLines = DEFAULT_K8S_PROFILE.maxLines
  targetForm.timeoutSeconds = DEFAULT_K8S_PROFILE.timeoutSeconds
  targetForm.maxBytes = DEFAULT_K8S_PROFILE.maxBytes
  targetForm.maxEvents = DEFAULT_K8S_PROFILE.maxEvents
  targetForm.enabled = true
  targetForm.remark = ''
  targetDrawerVisible.value = true
}

function openTargetEdit(row: McpK8sTarget) {
  editingTargetId.value = row.id
  untouchedProfiles = (row.profiles || []).filter((item) => item.key !== DEFAULT_K8S_PROFILE.key)
  const profile = (row.profiles || []).find((item) => item.key === DEFAULT_K8S_PROFILE.key)
  targetForm.targetKey = row.targetKey
  targetForm.clusterId = row.clusterId
  targetForm.name = row.name || ''
  targetForm.businessLineCodes = [...(row.businessLineCodes || [])]
  targetForm.environmentCode = row.environmentCode
  targetForm.namespace = row.namespace
  targetForm.workloadsText = (row.workloads || []).join('\n')
  targetForm.maxLines = profile?.maxLines || DEFAULT_K8S_PROFILE.maxLines
  targetForm.timeoutSeconds = profile?.timeoutSeconds || DEFAULT_K8S_PROFILE.timeoutSeconds
  targetForm.maxBytes = profile?.maxBytes || DEFAULT_K8S_PROFILE.maxBytes
  targetForm.maxEvents = profile?.maxEvents || DEFAULT_K8S_PROFILE.maxEvents
  targetForm.enabled = row.enabled
  targetForm.remark = row.remark || ''
  targetDrawerVisible.value = true
}

const targetInput = computed(() => ({
  clusterId: targetForm.clusterId,
  businessLineCodes: targetForm.businessLineCodes,
  environmentCode: targetForm.environmentCode,
  namespace: targetForm.namespace,
  workloadsText: targetForm.workloadsText,
}))

async function testTarget(row: McpK8sTarget) {
  targetTesting.value = { ...targetTesting.value, [row.id]: { status: 'testing', message: '正在核对命名空间与工作负载…' } }
  try {
    const result = await testMcpK8sTargetConnection({ targetId: row.id })
    targetTesting.value = {
      ...targetTesting.value,
      [row.id]: {
        status: result.success ? 'success' : 'error',
        message: [result.message, ...result.observations].filter(Boolean).join('；'),
      },
    }
  } catch (error) {
    targetTesting.value = { ...targetTesting.value, [row.id]: { status: 'error', message: messageOf(error, '连接测试失败') } }
  }
}

async function submitTarget() {
  const error = targetFormError(targetInput.value)
  if (error) {
    ElMessage.warning(error)
    return
  }
  submitting.value = true
  try {
    const request: McpK8sTargetSaveRequest = {
      targetKey: targetForm.targetKey.trim() || undefined,
      clusterId: targetForm.clusterId!,
      name: targetForm.name.trim() || undefined,
      businessLineCodes: targetForm.businessLineCodes,
      environmentCode: targetForm.environmentCode,
      namespace: targetForm.namespace.trim(),
      workloads: parseWorkloads(targetForm.workloadsText),
      profiles: [
        {
          key: DEFAULT_K8S_PROFILE.key,
          maxLines: targetForm.maxLines,
          timeoutSeconds: targetForm.timeoutSeconds,
          maxBytes: targetForm.maxBytes,
          maxEvents: targetForm.maxEvents,
        },
        ...untouchedProfiles,
      ],
      enabled: targetForm.enabled,
      remark: targetForm.remark?.trim() || undefined,
    }
    if (editingTargetId.value === null) {
      await createMcpK8sTarget(request)
    } else {
      await updateMcpK8sTarget(editingTargetId.value, request)
    }
    ElMessage.success('K8s 目标已保存')
    targetDrawerVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(messageOf(error, '保存 K8s 目标失败'))
  } finally {
    submitting.value = false
  }
}

async function removeTarget(row: McpK8sTarget) {
  try {
    await ElMessageBox.confirm(
      `删除目标「${row.targetKey}」？删除后 MCP 调用方不能再读取这个命名空间里的工作负载。`,
      '删除 K8s 目标',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await deleteMcpK8sTarget(row.id)
    ElMessage.success('K8s 目标已删除')
    await load()
  } catch (error) {
    ElMessage.error(messageOf(error, '删除 K8s 目标失败'))
  }
}

onMounted(() => {
  void loadBusinessLines()
  void load()
})
</script>

<template>
  <div v-loading="loading" class="k8s-panel">
    <el-alert
      v-if="unavailable"
      type="info"
      :closable="false"
      show-icon
      title="当前服务端版本尚未提供 K8s 只读诊断接口"
      description="前端已更新，后端尚未发布包含该功能的版本。发布后端后刷新本页即可登记集群与目标。"
    />
    <template v-else>
    <el-alert
      class="k8s-intro"
      type="info"
      :closable="false"
      show-icon
      title="K8s 只读诊断"
      description="测试环境的容器化应用日志不进 ELK。这里登记集群（只读令牌）和命名空间里允许读取的工作负载，AI 通过 get_k8s_workload_status、list_k8s_events、read_k8s_pod_logs 查看状态、事件与 Pod 日志。只读，不执行任何操作；令牌保存后不再显示。"
    />

    <el-form inline class="k8s-filters" @submit.prevent="load">
      <el-form-item label="业务线">
        <el-select v-model="filters.businessLineCode" placeholder="全部业务线" clearable filterable class="k8s-filter">
          <el-option
            v-for="line in businessLines"
            :key="line.id"
            :label="lineLabel(line.businessLineCode, line.businessLineName)"
            :value="line.businessLineCode"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="环境">
        <el-select v-model="filters.environmentCode" placeholder="全部环境" clearable class="k8s-filter">
          <el-option v-for="item in filterEnvironmentOptions" :key="item.value" :label="item.label" :value="item.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="仅启用">
        <el-switch v-model="filters.enabledOnly" />
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
        <el-button v-if="canCreate" type="primary" @click="openClusterCreate">新增集群</el-button>
        <el-button v-if="canCreate" type="primary" plain :disabled="!enabledClusters.length" @click="openTargetCreate">新增目标</el-button>
      </el-form-item>
    </el-form>

    <h4 class="k8s-section">目标</h4>
    <el-table :data="targets" empty-text="还没有登记 K8s 目标">
      <el-table-column prop="targetKey" label="目标 key" min-width="220" show-overflow-tooltip />
      <el-table-column label="名称" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">{{ row.name || row.targetKey }}</template>
      </el-table-column>
      <el-table-column label="业务线" min-width="200">
        <template #default="{ row }">
          <el-tooltip :content="lineLabels(row.businessLineCodes).join('、')" placement="top">
            <div class="compact-tags">
              <el-tag size="small" type="info" disable-transitions>{{ lineLabels(row.businessLineCodes)[0] }}</el-tag>
              <span v-if="row.businessLineCodes.length > 1" class="compact-tags__more">+{{ row.businessLineCodes.length - 1 }}</span>
            </div>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column prop="environmentCode" label="环境" width="90" />
      <el-table-column prop="namespace" label="命名空间" min-width="110" />
      <el-table-column label="工作负载" min-width="220" show-overflow-tooltip>
        <template #default="{ row }">{{ (row.workloads || []).join('、') }}</template>
      </el-table-column>
      <el-table-column label="集群" min-width="140" show-overflow-tooltip>
        <template #default="{ row }">{{ clusterName(row.clusterId) }}</template>
      </el-table-column>
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="210">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" :loading="targetTesting[row.id]?.status === 'testing'" @click="testTarget(row)">测试连接</el-button>
          <el-button v-if="canUpdate" link type="primary" @click="openTargetEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" @click="removeTarget(row)">删除</el-button>
        </template>
      </el-table-column>
      <el-table-column label="最近测试" min-width="260" show-overflow-tooltip>
        <template #default="{ row }">
          <span v-if="targetTesting[row.id]" :class="`k8s-test k8s-test--${targetTesting[row.id].status}`">{{ targetTesting[row.id].message }}</span>
        </template>
      </el-table-column>
    </el-table>

    <h4 class="k8s-section">集群</h4>
    <el-table :data="clusters" empty-text="还没有登记 K8s 集群">
      <el-table-column prop="name" label="名称" min-width="160" show-overflow-tooltip />
      <el-table-column prop="apiBaseUrl" label="K8s API 地址" min-width="260" show-overflow-tooltip />
      <el-table-column label="CA 证书" width="100">
        <template #default="{ row }">
          <el-tag :type="row.caCertConfigured ? 'success' : 'warning'">{{ row.caCertConfigured ? '已固定' : '不校验' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="只读令牌" width="100">
        <template #default="{ row }">
          <el-tag :type="row.tokenConfigured ? 'success' : 'danger'">{{ row.tokenConfigured ? '已配置' : '未配置' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="targetCount" label="目标数" width="90" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '启用' : '停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="remark" label="备注" min-width="160" show-overflow-tooltip />
      <el-table-column label="操作" width="130">
        <template #default="{ row }">
          <el-button v-if="canUpdate" link type="primary" @click="openClusterEdit(row)">编辑</el-button>
          <el-button v-if="canDelete" link type="danger" @click="removeCluster(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <el-drawer v-model="clusterDrawerVisible" :title="editingClusterId === null ? '新增 K8s 集群' : '编辑 K8s 集群'" size="560px">
      <el-form label-position="top" class="drawer-form" @submit.prevent="submitCluster">
        <el-form-item label="名称" required>
          <el-input v-model="clusterForm.name" maxlength="128" placeholder="例如：测试 K8s 集群" />
        </el-form-item>
        <el-form-item label="K8s API 地址" required>
          <el-input v-model="clusterForm.apiBaseUrl" placeholder="https://rancher.example.com:30443/k8s/clusters/集群ID" />
          <div class="form-tip">必须是 HTTPS 基础地址，不带查询串和片段；诊断只向这个地址发 GET 请求。</div>
        </el-form-item>
        <el-form-item label="CA 证书（PEM）">
          <el-input
            v-model="clusterForm.caCertPem"
            type="textarea"
            :rows="5"
            :placeholder="editingClusterCaConfigured ? '已配置；留空保持不变，粘贴新证书即替换' : '自签证书时粘贴集群 CA；留空则用运行环境的默认信任库'"
          />
        </el-form-item>
        <el-form-item v-if="editingClusterId !== null && editingClusterCaConfigured && !clusterForm.caCertPem?.trim()" label="清除 CA 证书">
          <el-switch v-model="clusterForm.clearCaCert" active-text="改为不校验服务端证书" />
        </el-form-item>
        <el-form-item label="只读访问令牌" :required="editingClusterId === null">
          <el-input
            v-model="clusterForm.token"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="editingClusterId === null ? '' : '已保存；留空保持不变'"
          />
          <div class="form-tip">令牌加密保存，保存后不再显示。只授予 Cluster/User 的 get、list 权限即可，不需要 exec、port-forward 或任何写权限。</div>
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="clusterForm.enabled" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="clusterForm.remark" maxlength="255" />
        </el-form-item>
        <el-alert
          v-if="clusterTestResult"
          class="k8s-test-alert"
          :type="clusterTestResult.status === 'success' ? 'success' : clusterTestResult.status === 'testing' ? 'info' : 'error'"
          :title="clusterTestResult.message"
          :closable="false"
          show-icon
        />
        <div class="drawer-actions">
          <el-button v-if="editingClusterId !== null || canCreate" :loading="clusterTesting" @click="testCluster">测试连接</el-button>
          <el-button @click="clusterDrawerVisible = false">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="submitCluster">保存</el-button>
        </div>
      </el-form>
    </el-drawer>

    <el-drawer v-model="targetDrawerVisible" :title="editingTargetId === null ? '新增 K8s 目标' : '编辑 K8s 目标'" size="620px">
      <el-form label-position="top" class="drawer-form" @submit.prevent="submitTarget">
        <el-row :gutter="12">
          <el-col :span="12">
            <el-form-item label="集群" required>
              <el-select v-model="targetForm.clusterId" :disabled="editingTargetId !== null" style="width: 100%">
                <el-option v-for="item in enabledClusters" :key="item.id" :label="item.name" :value="item.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="启用">
              <el-switch v-model="targetForm.enabled" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="业务线" required>
          <el-select v-model="targetForm.businessLineCodes" multiple filterable style="width: 100%" placeholder="可选择多个业务线">
            <el-option
              v-for="line in businessLines"
              :key="line.id"
              :label="lineLabel(line.businessLineCode, line.businessLineName)"
              :value="line.businessLineCode"
            />
          </el-select>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :span="10">
            <el-form-item label="环境" required>
              <el-select v-model="targetForm.environmentCode" style="width: 100%" placeholder="请先选择业务线">
                <el-option v-for="item in formEnvironmentOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
              <div class="form-tip">取所选业务线共同支持的环境。</div>
            </el-form-item>
          </el-col>
          <el-col :span="14">
            <el-form-item label="命名空间" required>
              <el-input v-model="targetForm.namespace" placeholder="例如：test-ol" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item label="允许读取的工作负载" required>
          <el-input
            v-model="targetForm.workloadsText"
            type="textarea"
            :rows="5"
            placeholder="每行一个 Deployment 名称，例如：ol-gateway"
          />
          <div class="form-tip">只登记需要诊断的 Deployment，不支持通配。AI 只能读取这里列出的工作负载及其 Pod。</div>
        </el-form-item>
        <el-form-item label="读取限额（diagnostic profile）">
          <el-row :gutter="8" class="k8s-limits">
            <el-col :span="6"><el-input-number v-model="targetForm.maxLines" :min="1" :max="1000" controls-position="right" /><div class="form-tip">日志行数</div></el-col>
            <el-col :span="6"><el-input-number v-model="targetForm.timeoutSeconds" :min="1" :max="30" controls-position="right" /><div class="form-tip">超时秒数</div></el-col>
            <el-col :span="6"><el-input-number v-model="targetForm.maxBytes" :min="1024" :max="262144" :step="1024" controls-position="right" /><div class="form-tip">日志字节上限</div></el-col>
            <el-col :span="6"><el-input-number v-model="targetForm.maxEvents" :min="1" :max="100" controls-position="right" /><div class="form-tip">事件条数上限</div></el-col>
          </el-row>
        </el-form-item>
        <el-form-item label="目标 key">
          <el-input v-model="targetForm.targetKey" :placeholder="keyPreview ? `留空自动生成：${keyPreview}` : '留空自动生成'" />
          <div class="form-tip">小写字母、数字、中划线；各工具用这个 key 指定目标，不能与数据库、服务器目标重名。</div>
        </el-form-item>
        <el-form-item label="名称">
          <el-input v-model="targetForm.name" maxlength="128" placeholder="留空按业务线、环境、命名空间自动生成" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="targetForm.remark" maxlength="255" />
        </el-form-item>
        <div class="drawer-actions">
          <el-button @click="targetDrawerVisible = false">取消</el-button>
          <el-button type="primary" :loading="submitting" @click="submitTarget">保存</el-button>
        </div>
      </el-form>
    </el-drawer>
    </template>
  </div>
</template>

<style scoped>
.k8s-panel {
  min-height: 120px;
}
.drawer-form {
  padding-right: 8px;
}
.form-tip {
  width: 100%;
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.5;
}
.drawer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
.k8s-intro {
  margin-bottom: 12px;
}
.k8s-filters {
  margin-bottom: 4px;
}
.k8s-filter {
  width: 200px;
}
.k8s-section {
  margin: 16px 0 8px;
  font-size: 14px;
}
.k8s-limits :deep(.el-input-number) {
  width: 100%;
}
.k8s-test-alert {
  margin-bottom: 12px;
}
.k8s-test {
  font-size: 13px;
}
.k8s-test--success {
  color: var(--el-color-success);
}
.k8s-test--error {
  color: var(--el-color-danger);
}
.k8s-test--testing {
  color: var(--el-text-color-secondary);
}
.compact-tags {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  gap: 4px;
}
.compact-tags :deep(.el-tag__content) {
  display: inline-block;
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
