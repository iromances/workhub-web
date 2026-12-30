<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import type { TestCaseResponse, TestOptionsResponse, TestReviewDetail, TestReviewSummary } from '@/types/test'
import {
  closeTestReview,
  commentTestReview,
  concludeTestReview,
  createTestReview,
  fetchTestReview,
  fetchTestReviews,
} from '@/api/test'
import { CASE_STATUS_LABELS, CONCLUSION_LABELS, REVIEW_STATUS_LABELS, testErrorText } from './caseLibrary'

/**
 * 用例库的「评审」页签（REQ-e28a2785）：发起评审、评审人逐条给结论、提意见、结束评审。
 * 发起时从「用例」页签当前列表里勾用例，所以先在左边选好节点再来。
 */
const props = defineProps<{ options: TestOptionsResponse; cases: TestCaseResponse[] }>()
const emit = defineEmits<{ openCase: [item: { id: number }]; changed: [] }>()

const authStore = useAuthStore()
const canReview = computed(() => authStore.hasPermission('test:case:review'))

const loading = ref(false)
const reviews = ref<TestReviewSummary[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(10)
const keyword = ref('')
const status = ref('')

// 发起评审
const createVisible = ref(false)
const creating = ref(false)
const createForm = ref<{ title: string; caseIds: number[]; reviewers: string[] }>({ title: '', caseIds: [], reviewers: [] })
const creatableCases = computed(() => props.cases.filter((item) => item.status !== 'DEPRECATED' && item.status !== 'IN_REVIEW'))

// 评审详情
const detailVisible = ref(false)
const detail = ref<TestReviewDetail | null>(null)
const detailLoading = ref(false)
const myConclusion = ref<Record<number, { conclusion: 'PASS' | 'REJECT'; comment: string }>>({})
const commentCaseId = ref<number | null>(null)
const commentText = ref('')

async function loadReviews() {
  loading.value = true
  try {
    const response = await fetchTestReviews({ keyword: keyword.value || undefined, status: status.value || undefined, page: page.value, pageSize: pageSize.value })
    reviews.value = response.items
    total.value = response.total
  } catch (error) {
    ElMessage.error(testErrorText(error, '加载评审失败'))
  } finally {
    loading.value = false
  }
}

function reload() {
  page.value = 1
  void loadReviews()
}

onMounted(loadReviews)
watch(status, loadReviews)

function openCreate() {
  createForm.value = { title: '', caseIds: [], reviewers: [] }
  createVisible.value = true
}

async function submitCreate() {
  if (!createForm.value.title.trim()) {
    ElMessage.warning('请填写评审标题')
    return
  }
  if (!createForm.value.caseIds.length) {
    ElMessage.warning('请勾选要评审的用例')
    return
  }
  if (!createForm.value.reviewers.length) {
    ElMessage.warning('请选择评审人')
    return
  }
  creating.value = true
  try {
    await createTestReview(createForm.value)
    ElMessage.success(`已发起评审，${createForm.value.caseIds.length} 条用例进入「评审中」`)
    createVisible.value = false
    emit('changed')
    await loadReviews()
  } catch (error) {
    ElMessage.error(testErrorText(error, '发起评审失败'))
  } finally {
    creating.value = false
  }
}

async function openDetail(row: TestReviewSummary) {
  detailVisible.value = true
  detailLoading.value = true
  detail.value = null
  try {
    await loadDetail(row.id)
  } catch (error) {
    ElMessage.error(testErrorText(error, '读评审失败'))
  } finally {
    detailLoading.value = false
  }
}

/** 重读详情，并把当前用户自己的结论填进可编辑框。 */
async function loadDetail(reviewId: number) {
  const result = await fetchTestReview(reviewId)
  detail.value = result
  const mine: Record<number, { conclusion: 'PASS' | 'REJECT'; comment: string }> = {}
  for (const item of result.cases) {
    const own = item.conclusions.find((conclusion) => conclusion.reviewerUserName === authStore.userName)
    if (own) {
      mine[item.caseId] = { conclusion: own.conclusion === 'REJECT' ? 'REJECT' : 'PASS', comment: own.comment ?? '' }
    }
  }
  myConclusion.value = mine
}

const iAmReviewer = computed(() => !!detail.value && detail.value.review.reviewers.includes(authStore.userName))
const iCanClose = computed(
  () => !!detail.value && detail.value.review.status === 'OPEN' && (iAmReviewer.value || detail.value.review.createdBy === authStore.userName),
)

async function submitConclusion(caseId: number) {
  if (!detail.value) return
  const mine = myConclusion.value[caseId] ?? { conclusion: 'PASS', comment: '' }
  if (mine.conclusion === 'REJECT' && !mine.comment.trim()) {
    ElMessage.warning('说「有问题」时请写一下问题在哪')
    return
  }
  try {
    await concludeTestReview(detail.value.review.id, caseId, mine.conclusion, mine.comment)
    ElMessage.success('结论已提交')
    await loadDetail(detail.value.review.id)
    await loadReviews()
  } catch (error) {
    ElMessage.error(testErrorText(error, '提交结论失败'))
  }
}

async function submitComment() {
  if (!detail.value) return
  if (!commentText.value.trim()) {
    ElMessage.warning('请写意见内容')
    return
  }
  try {
    await commentTestReview(detail.value.review.id, commentCaseId.value, commentText.value.trim())
    commentText.value = ''
    await loadDetail(detail.value.review.id)
  } catch (error) {
    ElMessage.error(testErrorText(error, '提意见失败'))
  }
}

async function closeReview() {
  if (!detail.value) return
  const pending = detail.value.cases.filter((item) => item.conclusions.some((conclusion) => conclusion.conclusion === 'PENDING')).length
  try {
    await ElMessageBox.confirm(
      `结束这场评审？${pending ? `还有 ${pending} 条用例没给完结论，没给结论的按「通过」处理。` : ''}有人说「有问题」的用例会退回草稿，其余转「已评审」。`,
      '结束评审',
      { type: 'warning' },
    )
  } catch {
    return
  }
  try {
    detail.value = await closeTestReview(detail.value.review.id)
    ElMessage.success('评审已结束')
    await loadReviews()
    emit('changed')
  } catch (error) {
    ElMessage.error(testErrorText(error, '结束评审失败'))
  }
}

defineExpose({ reload: loadReviews })
</script>

<template>
  <div class="review-panel">
    <div class="toolbar">
      <el-input v-model="keyword" size="small" clearable placeholder="搜评审标题" style="width: 200px" @keyup.enter="loadReviews" @clear="loadReviews" />
      <el-select v-model="status" size="small" clearable placeholder="状态" style="width: 110px">
        <el-option v-for="(label, value) in REVIEW_STATUS_LABELS" :key="value" :label="label" :value="value" />
      </el-select>
      <el-button size="small" @click="loadReviews">查询</el-button>
      <span class="spacer" />
      <el-button type="primary" size="small" :disabled="!canReview" @click="openCreate">发起评审</el-button>
    </div>
    <p class="muted">发起评审时，从「用例」页签当前列表里勾选用例（先在左边选好节点）。</p>

    <el-table v-loading="loading" :data="reviews" border size="small">
      <el-table-column prop="reviewNo" label="编号" width="150" />
      <el-table-column prop="title" label="标题" min-width="180" show-overflow-tooltip />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="row.status === 'CLOSED' ? 'info' : 'success'" size="small" disable-transitions>{{ REVIEW_STATUS_LABELS[row.status] ?? row.status }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="评审人" min-width="140" show-overflow-tooltip>
        <template #default="{ row }">{{ row.reviewers.map((name: string) => props.options.users.find((user) => user.userName === name)?.displayName || name).join('、') }}</template>
      </el-table-column>
      <el-table-column label="进度" width="110">
        <template #default="{ row }">{{ row.concludedCount }} / {{ row.caseCount }} 条已评完</template>
      </el-table-column>
      <el-table-column prop="createdBy" label="发起人" width="100" show-overflow-tooltip />
      <el-table-column label="操作" width="90" fixed="right">
        <template #default="{ row }">
          <el-button link size="small" type="primary" @click="openDetail(row)">详情</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-bar">
      <el-pagination v-model:current-page="page" v-model:page-size="pageSize" :total="total" :page-sizes="[10, 20, 50]" layout="total, sizes, prev, pager, next" @current-change="loadReviews" @size-change="reload" />
    </div>

    <el-dialog v-model="createVisible" title="发起用例评审" width="860px" destroy-on-close>
      <el-form label-width="90px">
        <el-form-item label="标题">
          <el-input v-model="createForm.title" maxlength="200" placeholder="例如：对账单优化 第一轮用例评审" />
        </el-form-item>
        <el-form-item label="评审人">
          <el-select v-model="createForm.reviewers" multiple filterable placeholder="一到十位，逐条给结论" style="width: 100%">
            <el-option v-for="user in options.users" :key="user.userName" :label="user.displayName || user.userName" :value="user.userName" />
          </el-select>
        </el-form-item>
        <el-form-item label="用例">
          <el-table :data="creatableCases" size="small" border max-height="360" @selection-change="(rows: TestCaseResponse[]) => (createForm.caseIds = rows.map((row) => row.id))">
            <el-table-column type="selection" width="44" />
            <el-table-column prop="caseNo" label="编号" width="150" />
            <el-table-column prop="title" label="标题" />
            <el-table-column label="状态" width="90">
              <template #default="{ row }">{{ CASE_STATUS_LABELS[row.status] ?? row.status }}</template>
            </el-table-column>
          </el-table>
          <span class="muted">已勾 {{ createForm.caseIds.length }} 条</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="submitCreate">发起</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="detailVisible" title="评审详情" width="960px" destroy-on-close>
      <div v-loading="detailLoading" class="detail">
        <template v-if="detail">
          <div class="detail-head">
            <div>
              <strong>{{ detail.review.reviewNo }} {{ detail.review.title }}</strong>
              <el-tag class="gap" :type="detail.review.status === 'CLOSED' ? 'info' : 'success'" size="small">{{ REVIEW_STATUS_LABELS[detail.review.status] ?? detail.review.status }}</el-tag>
              <span class="muted gap">评审人：{{ detail.review.reviewers.map((name) => options.users.find((user) => user.userName === name)?.displayName || name).join('、') }}</span>
            </div>
            <el-button v-if="canReview && iCanClose" type="danger" plain @click="closeReview">结束评审</el-button>
          </div>

          <el-table :data="detail.cases" size="small" border>
            <el-table-column label="用例" min-width="220">
              <template #default="{ row }">
                <el-link type="primary" @click="emit('openCase', { id: row.caseId })">{{ row.caseNo }}</el-link>
                <span class="gap">{{ row.caseTitle }}</span>
              </template>
            </el-table-column>
            <el-table-column label="各位的结论" min-width="220">
              <template #default="{ row }">
                <el-tag v-for="conclusion in row.conclusions" :key="conclusion.reviewerUserName" class="gap" size="small" disable-transitions
                  :type="conclusion.conclusion === 'PASS' ? 'success' : conclusion.conclusion === 'REJECT' ? 'danger' : 'info'">
                  {{ options.users.find((user) => user.userName === conclusion.reviewerUserName)?.displayName || conclusion.reviewerUserName }}：{{ CONCLUSION_LABELS[conclusion.conclusion] ?? conclusion.conclusion }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="我的结论" width="300">
              <template #default="{ row }">
                <template v-if="iAmReviewer && detail.review.status === 'OPEN' && myConclusion[row.caseId]">
                  <div class="mine">
                    <el-radio-group v-model="myConclusion[row.caseId]!.conclusion" size="small">
                      <el-radio-button value="PASS">通过</el-radio-button>
                      <el-radio-button value="REJECT">有问题</el-radio-button>
                    </el-radio-group>
                    <el-input v-model="myConclusion[row.caseId]!.comment" size="small" :placeholder="myConclusion[row.caseId]!.conclusion === 'REJECT' ? '问题在哪（必填）' : '意见（可不填）'" @keyup.enter="submitConclusion(row.caseId)" />
                    <el-button size="small" type="primary" plain @click="submitConclusion(row.caseId)">提交</el-button>
                  </div>
                </template>
                <span v-else class="muted">{{ iAmReviewer ? '评审已结束' : '你不是这场评审的评审人' }}</span>
              </template>
            </el-table-column>
          </el-table>

          <h4>意见</h4>
          <ul class="comments">
            <li v-for="comment in detail.comments" :key="comment.id">
              <span class="muted">{{ options.users.find((user) => user.userName === comment.authorUserName)?.displayName || comment.authorUserName }}
                <template v-if="comment.caseId"> 对 {{ detail.cases.find((item) => item.caseId === comment.caseId)?.caseNo ?? `#${comment.caseId}` }}</template>：</span>
              {{ comment.content }}
            </li>
            <li v-if="!detail.comments.length" class="muted">还没有意见</li>
          </ul>
          <div v-if="canReview && detail.review.status === 'OPEN'" class="comment-form">
            <el-select v-model="commentCaseId" size="small" clearable placeholder="对整场评审" style="width: 200px">
              <el-option v-for="item in detail.cases" :key="item.caseId" :label="item.caseNo ?? `#${item.caseId}`" :value="item.caseId" />
            </el-select>
            <el-input v-model="commentText" size="small" placeholder="写意见" @keyup.enter="submitComment" />
            <el-button size="small" @click="submitComment">提意见</el-button>
          </div>
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<style scoped>
.review-panel { display: grid; gap: 10px; align-content: start; }
.toolbar { display: flex; gap: 10px; align-items: center; }
.spacer { flex: 1; }
.muted { color: #94a3b8; font-size: 12px; }
.gap { margin-left: 8px; }
.pagination-bar { display: flex; justify-content: flex-end; }
.detail-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
.mine { display: flex; gap: 6px; align-items: center; }
.detail h4 { margin: 16px 0 6px; font-size: 14px; color: #0f172a; }
.comments { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.8; }
.comment-form { display: flex; gap: 8px; margin-top: 8px; }
</style>
