<script setup lang="ts">
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onMounted, reactive, ref } from 'vue'

import {
  disableIntakeFlow,
  fetchIntakeFlowApproverOptions,
  fetchIntakeFlowConfigs,
  saveIntakeFlowNodes,
  saveIntakeStageHandlers,
} from '@/api/intake-flow'
import type { IntakeFlowConfig, IntakeFlowTypeCode } from '@/types/intake-flow'
import type { IntakeUserRef } from '@/types/intake-request'

import {
  APPROVE_MODE_LABELS,
  APPROVER_SOURCE_LABELS,
  INTAKE_FLOW_TYPE_CODES,
  INTAKE_FLOW_TYPE_LABELS,
  STAGE_HANDLER_ROLE_OPTIONS,
  approverDisplayName,
  approverLabel,
  buildApproverNameLookup,
  buildNodeInputs,
  buildStageHandlers,
  createNodeForm,
  editableNodesFromFlow,
  flowStateDetail,
  flowStateLabel,
  isFlowTypeCode,
  mergeFlowConfig,
  moveNode,
  removeNode,
  requestErrorMessage,
  resolveFlowState,
  savedVersionText,
  splitConfigsByType,
  stageHandlerRows,
  staleApproverOptions,
  upsertNode,
  validateAddingNode,
  validateNodeChain,
  validateNodeForm,
  validateStageHandlers,
  withApproverSource,
  type EditableFlowNode,
  type FlowStateKind,
  type NodeForm,
  type StageHandlerRow,
} from './intakeFlowConfig'

const FLOW_STATE_TAG_TYPES: Record<FlowStateKind, 'success' | 'info' | 'warning'> = {
  ENABLED: 'success',
  DISABLED: 'info',
  UNCONFIGURED: 'warning',
}

const DISABLED_NOTICE = '停用后该类型不能提交新的需求单，审批中的不受影响'

const activeTab = ref<IntakeFlowTypeCode>('DEVELOPMENT')
const loading = ref(false)
const loadError = ref('')
const configs = ref<IntakeFlowConfig[]>([])
const configByType = computed(() => splitConfigsByType(configs.value))

const savingNodes = ref(false)
const disabling = ref(false)
const savingHandlers = ref(false)
/** 有请求在途时禁用其余按钮，免得返回的配置覆盖刚做的修改。 */
const busy = computed(() => savingNodes.value || disabling.value || savingHandlers.value)

/** 两个页签各有一份编辑中的节点链和阶段处理人，切换页签不丢没保存的修改。 */
const chainDrafts = reactive<Record<IntakeFlowTypeCode, EditableFlowNode[]>>({ DEVELOPMENT: [], OPERATIONS: [] })
const handlerDrafts = reactive<Record<IntakeFlowTypeCode, StageHandlerRow[]>>({ DEVELOPMENT: [], OPERATIONS: [] })
/** 刚在页面上停用过、接口又不再返回流程的类型，凭它显示「已停用」。 */
const disabledInSession = reactive<Record<IntakeFlowTypeCode, boolean>>({ DEVELOPMENT: false, OPERATIONS: false })

const approverOptions = ref<IntakeUserRef[]>([])
const optionsLoading = ref(false)
const approverNames = computed(() => buildApproverNameLookup(configs.value, approverOptions.value))

const nodeDialogVisible = ref(false)
const dialogType = ref<IntakeFlowTypeCode>('DEVELOPMENT')
const editingIndex = ref<number | null>(null)
const nodeForm = reactive<NodeForm>(createNodeForm())
const dialogChain = computed(() => chainDrafts[dialogType.value])
/** 链里其余节点已经有取开发负责人的，这个节点就不能再选。 */
const devOwnerTaken = computed(() => dialogChain.value.some((node, index) => index !== editingIndex.value && node.approverSource === 'DEV_OWNER'))
/** 已选但不在候选里的账号（保存后才停用的）补成选项，选中的标签才能显示成姓名。 */
const nodeApproverOptions = computed(() => [
  ...approverOptions.value,
  ...staleApproverOptions(nodeForm.approvers, approverOptions.value, approverNames.value),
])

function flowStateOf(code: IntakeFlowTypeCode) {
  return resolveFlowState(configByType.value[code], disabledInSession[code])
}

function approverNamesOf(code: IntakeFlowTypeCode, index: number): string {
  const node = chainDrafts[code][index]
  if (node.approverSource === 'DEV_OWNER') {
    return '提单时填写的开发负责人'
  }
  return node.approvers.map(userName => approverDisplayName(userName, approverNames.value)).join('、') || '-'
}

/**
 * 把接口返回的某一类型的配置写回页面：替换列表里同类型的那一项，并按需要重建节点链、阶段处理人。
 * 只重建这一次操作涉及的那部分，另一部分没保存的修改不丢。
 */
function adoptConfig(config: IntakeFlowConfig | null | undefined, parts: { chain?: boolean; handlers?: boolean; disabled?: boolean }) {
  if (!config || !isFlowTypeCode(config.requirementTypeCode)) {
    return
  }
  const code = config.requirementTypeCode
  configs.value = mergeFlowConfig(configs.value, config)
  if (parts.chain) {
    chainDrafts[code] = editableNodesFromFlow(config.flow)
  }
  if (parts.disabled) {
    disabledInSession[code] = !config.flow
  } else if (parts.chain) {
    disabledInSession[code] = false
  }
  if (parts.handlers) {
    handlerDrafts[code] = stageHandlerRows(config)
  }
}

function resetDrafts() {
  configs.value = []
  for (const code of INTAKE_FLOW_TYPE_CODES) {
    chainDrafts[code] = []
    handlerDrafts[code] = []
    disabledInSession[code] = false
  }
}

async function loadConfigs() {
  loading.value = true
  loadError.value = ''
  try {
    const list = await fetchIntakeFlowConfigs()
    if (!Array.isArray(list)) {
      throw new Error('审批流配置的返回格式不正确')
    }
    resetDrafts()
    const byType = splitConfigsByType(list)
    for (const code of INTAKE_FLOW_TYPE_CODES) {
      adoptConfig(byType[code], { chain: true, handlers: true })
    }
  } catch (error) {
    loadError.value = requestErrorMessage(error, '加载审批流配置失败')
  } finally {
    loading.value = false
  }
}

async function loadApproverOptions() {
  optionsLoading.value = true
  try {
    const list = await fetchIntakeFlowApproverOptions()
    approverOptions.value = Array.isArray(list) ? list : []
  } catch (error) {
    ElMessage.error(requestErrorMessage(error, '加载审批人候选失败'))
  } finally {
    optionsLoading.value = false
  }
}

async function openNodeDialog(code: IntakeFlowTypeCode, index: number | null) {
  dialogType.value = code
  editingIndex.value = index
  const existing = index === null ? null : dialogChain.value[index]
  Object.assign(nodeForm, existing ? { ...existing, approvers: [...existing.approvers] } : createNodeForm())
  nodeDialogVisible.value = true
  // 候选上一次没加载到时再试一次，否则固定成员选不了审批人
  if (!approverOptions.value.length && !optionsLoading.value) {
    await loadApproverOptions()
  }
}

function handleCreate(code: IntakeFlowTypeCode) {
  const message = validateAddingNode(chainDrafts[code])
  if (message) {
    ElMessage.warning(message)
    return
  }
  void openNodeDialog(code, null)
}

function handleEdit(code: IntakeFlowTypeCode, index: number) {
  void openNodeDialog(code, index)
}

function handleSourceChange() {
  Object.assign(nodeForm, withApproverSource(nodeForm, nodeForm.approverSource))
}

function confirmNodeForm() {
  const message = validateNodeForm(nodeForm, dialogChain.value, editingIndex.value)
  if (message) {
    ElMessage.warning(message)
    return
  }
  chainDrafts[dialogType.value] = upsertNode(dialogChain.value, nodeForm, editingIndex.value)
  nodeDialogVisible.value = false
}

function handleMove(code: IntakeFlowTypeCode, index: number, direction: -1 | 1) {
  chainDrafts[code] = moveNode(chainDrafts[code], index, direction)
}

function handleRemove(code: IntakeFlowTypeCode, index: number) {
  chainDrafts[code] = removeNode(chainDrafts[code], index)
}

async function handleSaveChain(code: IntakeFlowTypeCode) {
  const nodes = chainDrafts[code]
  const message = validateNodeChain(nodes)
  if (message) {
    ElMessage.warning(message)
    return
  }
  savingNodes.value = true
  try {
    const config = await saveIntakeFlowNodes(code, buildNodeInputs(nodes))
    adoptConfig(config, { chain: true })
    ElMessage.success(savedVersionText(config))
  } catch (error) {
    ElMessage.error(requestErrorMessage(error, '保存节点链失败'))
  } finally {
    savingNodes.value = false
  }
}

async function handleDisable(code: IntakeFlowTypeCode) {
  if (flowStateOf(code).kind !== 'ENABLED') {
    return
  }
  try {
    await ElMessageBox.confirm(
      `确定停用「${INTAKE_FLOW_TYPE_LABELS[code]}」的审批流？${DISABLED_NOTICE}。`,
      '停用审批流',
      { type: 'warning', confirmButtonText: '停用', cancelButtonText: '取消', confirmButtonClass: 'el-button--danger' },
    )
  } catch {
    return
  }
  disabling.value = true
  try {
    const config = await disableIntakeFlow(code)
    adoptConfig(config, { chain: true, disabled: true })
    ElMessage.success(`已停用「${INTAKE_FLOW_TYPE_LABELS[code]}」的审批流`)
  } catch (error) {
    ElMessage.error(requestErrorMessage(error, '停用流程失败'))
  } finally {
    disabling.value = false
  }
}

async function handleSaveHandlers(code: IntakeFlowTypeCode) {
  const rows = handlerDrafts[code]
  if (!rows.length) {
    return
  }
  const message = validateStageHandlers(rows)
  if (message) {
    ElMessage.warning(message)
    return
  }
  savingHandlers.value = true
  try {
    const config = await saveIntakeStageHandlers(code, buildStageHandlers(rows))
    adoptConfig(config, { handlers: true })
    ElMessage.success('阶段处理人已保存')
  } catch (error) {
    ElMessage.error(requestErrorMessage(error, '保存阶段处理人失败'))
  } finally {
    savingHandlers.value = false
  }
}

onMounted(() => {
  void loadConfigs()
  void loadApproverOptions()
})
</script>

<template>
  <div v-loading="loading" class="page-card intake-flow-page">
    <div v-if="loadError" class="load-error">
      <el-alert type="error" show-icon :closable="false" :title="loadError" />
      <el-button @click="loadConfigs">重新加载</el-button>
    </div>

    <el-tabs v-else v-model="activeTab">
      <el-tab-pane v-for="code in INTAKE_FLOW_TYPE_CODES" :key="code" :label="INTAKE_FLOW_TYPE_LABELS[code]" :name="code">
        <div class="flow-status">
          <el-tag :type="FLOW_STATE_TAG_TYPES[flowStateOf(code).kind]">{{ flowStateLabel(flowStateOf(code).kind) }}</el-tag>
          <span v-if="flowStateDetail(flowStateOf(code))" class="flow-status__text">{{ flowStateDetail(flowStateOf(code)) }}</span>
        </div>
        <el-alert
          v-if="flowStateOf(code).kind === 'DISABLED'"
          class="flow-alert"
          type="warning"
          show-icon
          :closable="false"
          :title="DISABLED_NOTICE"
        />
        <el-alert
          v-else-if="flowStateOf(code).kind === 'UNCONFIGURED'"
          class="flow-alert"
          type="info"
          show-icon
          :closable="false"
          title="该类型当前没有启用的审批流程（没有配置过，或已被停用），暂不能提交需求单；新增节点并点「保存节点链」后启用。"
        />

        <section class="flow-section">
          <div class="section-head">
            <div class="section-title">立项审批节点链</div>
            <div class="section-desc">提单后按从上到下的顺序逐个节点审批，全部通过后需求单通过并自动收录。或签：任一审批人同意即通过；会签：全部审批人同意才通过。任一审批人驳回，这一轮即驳回。</div>
          </div>
          <el-table :data="chainDrafts[code]" border empty-text="还没有节点，点下方「新增节点」开始配置">
            <el-table-column label="序号" width="72" align="center">
              <template #default="{ $index }">{{ $index + 1 }}</template>
            </el-table-column>
            <el-table-column label="节点名" min-width="180" show-overflow-tooltip>
              <template #default="{ $index }">{{ chainDrafts[code][$index].name }}</template>
            </el-table-column>
            <el-table-column label="审批方式" width="100" align="center">
              <template #default="{ $index }">{{ APPROVE_MODE_LABELS[chainDrafts[code][$index].approveMode] }}</template>
            </el-table-column>
            <el-table-column label="审批人来源" width="190">
              <template #default="{ $index }">{{ APPROVER_SOURCE_LABELS[chainDrafts[code][$index].approverSource] }}</template>
            </el-table-column>
            <el-table-column label="审批人" min-width="240" show-overflow-tooltip>
              <template #default="{ $index }">{{ approverNamesOf(code, $index) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="220" fixed="right">
              <template #default="{ $index }">
                <el-button link type="primary" :disabled="busy || $index === 0" @click="handleMove(code, $index, -1)">上移</el-button>
                <el-button link type="primary" :disabled="busy || $index === chainDrafts[code].length - 1" @click="handleMove(code, $index, 1)">下移</el-button>
                <el-button link type="primary" :disabled="busy" @click="handleEdit(code, $index)">编辑</el-button>
                <el-button link type="danger" :disabled="busy" @click="handleRemove(code, $index)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="section-foot">
            <div class="section-actions">
              <el-button :disabled="busy" @click="handleCreate(code)">新增节点</el-button>
              <el-button type="primary" :loading="savingNodes" :disabled="disabling || savingHandlers" @click="handleSaveChain(code)">保存节点链</el-button>
              <el-button
                type="danger"
                plain
                :loading="disabling"
                :disabled="savingNodes || savingHandlers || flowStateOf(code).kind !== 'ENABLED'"
                @click="handleDisable(code)"
              >停用流程</el-button>
            </div>
            <span class="section-hint">新增、编辑、调序、删除只改在页面上，点「保存节点链」后生效，每次保存产生一个新版本。整条链最多 20 个节点，取「这张单的开发负责人」的节点最多一个。</span>
          </div>
        </section>

        <section class="flow-section">
          <div class="section-head">
            <div class="section-title">阶段处理人</div>
            <div class="section-desc">立项通过后，研发流程里每个阶段动作由这里选定的角色推进。</div>
          </div>
          <el-table :data="handlerDrafts[code]" border empty-text="该类型没有阶段动作">
            <el-table-column label="阶段动作" min-width="260">
              <template #default="{ row }">
                <div class="main-text">{{ row.actionName }}</div>
                <div class="sub-text">{{ row.actionCode }}</div>
              </template>
            </el-table-column>
            <el-table-column label="处理人角色" min-width="280">
              <template #default="{ row }">
                <el-select v-model="row.handlerRole" :disabled="busy" style="width: 100%">
                  <el-option v-for="role in STAGE_HANDLER_ROLE_OPTIONS" :key="role.value" :label="role.label" :value="role.value" />
                </el-select>
              </template>
            </el-table-column>
          </el-table>
          <div class="section-foot">
            <div class="section-actions">
              <el-button
                type="primary"
                :loading="savingHandlers"
                :disabled="savingNodes || disabling || !handlerDrafts[code].length"
                @click="handleSaveHandlers(code)"
              >保存阶段处理人</el-button>
            </div>
            <span class="section-hint">每一行都要选处理人角色才能保存，修改后点「保存阶段处理人」生效。</span>
          </div>
        </section>
      </el-tab-pane>
    </el-tabs>
  </div>

  <el-dialog v-model="nodeDialogVisible" :title="editingIndex === null ? '新增节点' : '编辑节点'" width="640px">
    <el-form label-position="top" @submit.prevent="confirmNodeForm">
      <el-form-item label="节点名" required>
        <el-input v-model="nodeForm.name" placeholder="例如：业务负责人确认" />
      </el-form-item>
      <el-form-item label="审批人来源" required>
        <el-radio-group v-model="nodeForm.approverSource" @change="handleSourceChange">
          <el-radio value="FIXED">固定成员</el-radio>
          <el-radio value="DEV_OWNER" :disabled="devOwnerTaken">这张单的开发负责人</el-radio>
        </el-radio-group>
        <div v-if="devOwnerTaken" class="form-hint">链里已经有一个节点取这张单的开发负责人，只能有一个。</div>
      </el-form-item>
      <el-form-item v-if="nodeForm.approverSource === 'FIXED'" label="审批人" required>
        <el-select
          v-model="nodeForm.approvers"
          multiple
          filterable
          collapse-tags
          collapse-tags-tooltip
          :max-collapse-tags="8"
          :loading="optionsLoading"
          no-data-text="暂无候选账号"
          placeholder="请选择审批人，可按姓名搜索"
          style="width: 100%"
        >
          <el-option v-for="option in nodeApproverOptions" :key="option.userName" :label="approverLabel(option)" :value="option.userName">
            <span>{{ approverLabel(option) }}</span>
            <span v-if="option.displayName" class="option-account">{{ option.userName }}</span>
          </el-option>
        </el-select>
        <div class="form-hint">候选是全部启用的账号，最多 50 人。</div>
      </el-form-item>
      <el-form-item v-else label="审批人">
        <div class="form-static">审批人就是提单时填写的开发负责人，不用在这里选。</div>
      </el-form-item>
      <el-form-item label="审批方式" required>
        <el-radio-group v-model="nodeForm.approveMode" :disabled="nodeForm.approverSource === 'DEV_OWNER'">
          <el-radio value="OR">或签</el-radio>
          <el-radio value="AND">会签</el-radio>
        </el-radio-group>
        <div v-if="nodeForm.approverSource === 'DEV_OWNER'" class="form-hint">审批人取这张单的开发负责人时，审批方式固定为或签。</div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="nodeDialogVisible = false">取消</el-button>
      <el-button type="primary" @click="confirmNodeForm">确定</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.intake-flow-page {
  padding: 16px 24px 24px;
}

.load-error {
  display: flex;
  align-items: center;
  gap: 16px;
}

.load-error :deep(.el-alert) {
  flex: 1;
}

.flow-status {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.flow-status__text {
  color: #111827;
  font-weight: 600;
  line-height: 20px;
}

.flow-alert {
  margin-bottom: 16px;
}

.flow-section {
  margin-top: 24px;
}

/* 上面的状态行和提示条自带下边距，这里定成 16px，合并后有没有提示条间距都一样 */
.flow-section:first-of-type {
  margin-top: 16px;
}

.section-head {
  margin-bottom: 12px;
}

.section-title {
  color: #111827;
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
}

.section-desc {
  color: #8492a6;
  font-size: 12px;
  line-height: 18px;
}

.section-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding-top: 14px;
}

.section-actions {
  flex: 0 0 auto;
}

.section-hint {
  color: #8492a6;
  font-size: 12px;
  line-height: 18px;
  text-align: right;
}

.main-text {
  color: #111827;
  font-weight: 600;
  line-height: 20px;
}

.sub-text {
  color: #8492a6;
  font-size: 12px;
  line-height: 18px;
}

.form-hint {
  width: 100%;
  margin-top: 6px;
  color: #8492a6;
  font-size: 12px;
  line-height: 18px;
}

.form-static {
  color: #606266;
  line-height: 32px;
}

.option-account {
  float: right;
  margin-left: 16px;
  color: #8492a6;
  font-size: 12px;
}
</style>
