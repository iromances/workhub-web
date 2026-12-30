import { nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { fetchIntakeRequests } from '@/api/intake-request'
import type { IntakeRequestAllowedAction, IntakeRequestScope, IntakeRequestSummary } from '@/types/intake-request'
import { intakeRequestErrorText, intakeRequestQueryId, withoutIntakeRequestQuery } from './intakeRequests'

/** 详情弹窗对外暴露的 open()：取详情；带上入口动作时，详情允许就直接做。 */
type DetailOpener = {
  open: (id: number, intent?: IntakeRequestAllowedAction) => Promise<unknown>
}

const SCOPES: IntakeRequestScope[] = ['mine', 'pending', 'handled']

/**
 * 「我的需求单」「待我审批」两个页面共用的列表逻辑：加载与分页、?requestId= 深链接、
 * 关详情后清掉地址栏里的参数、列表入口转给详情弹窗。页面只管模板。
 *
 * @param routeName 本页的路由名。页面被 KeepAlive 缓存，用它判断地址栏现在是不是本页。
 * @param initialScope 进页面时先查哪个范围。
 */
export function useIntakeRequestList(routeName: string, initialScope: IntakeRequestScope) {
  const route = useRoute()
  const router = useRouter()

  const loading = ref(false)
  const rows = ref<IntakeRequestSummary[]>([])
  const total = ref(0)
  const page = ref(1)
  const pageSize = ref(10)
  const scope = ref<IntakeRequestScope>(initialScope)
  /** 只有「我提的」能按状态筛。 */
  const status = ref('')
  const detailVisible = ref(false)
  const detailRef = ref<DetailOpener | null>(null)

  let listRequest = 0
  async function loadList() {
    const id = ++listRequest
    loading.value = true
    try {
      const res = await fetchIntakeRequests({
        scope: scope.value,
        status: scope.value === 'mine' && status.value ? status.value : undefined,
        page: page.value,
        pageSize: pageSize.value,
      })
      if (id !== listRequest) return
      // 处理完最后一页唯一的一行后，页码退回到还有数据的最后一页
      const lastPage = Math.max(1, Math.ceil(res.total / pageSize.value))
      if (!res.items.length && page.value > lastPage) {
        page.value = lastPage
        void loadList()
        return
      }
      rows.value = res.items || []
      total.value = res.total || 0
    } catch (err) {
      if (id !== listRequest) return
      rows.value = []
      total.value = 0
      ElMessage.error(intakeRequestErrorText(err, '加载需求单列表失败'))
    } finally {
      if (id === listRequest) loading.value = false
    }
  }

  function refresh() {
    void loadList()
  }

  /** 重置、切换范围、新建或更换每页条数时回到第 1 页。 */
  function reload() {
    page.value = 1
    void loadList()
  }

  /** 切换范围（「待我审批」「我已处理的」两个页签）。 */
  function changeScope(next: string | number) {
    if (!SCOPES.includes(next as IntakeRequestScope) || next === scope.value) return
    scope.value = next as IntakeRequestScope
    rows.value = []
    total.value = 0
    reload()
  }

  function openDetail(id: number) {
    void detailRef.value?.open(id)
  }

  /** 列表行的操作入口：先取详情，能不能做以详情的 allowedActions 为准。 */
  function runAction(id: number, action: IntakeRequestAllowedAction) {
    void detailRef.value?.open(id, action)
  }

  let detailRequest = 0

  /** 地址栏带 requestId（从站内信点进来）时直接打开那张需求单；打不开就去掉这个参数，免得每次进页面都报一次错。 */
  async function openFromRoute() {
    const id = intakeRequestQueryId(route.query.requestId)
    if (!id) return
    // 首次进入时详情弹窗还没挂上，等这一轮渲染结束
    await nextTick()
    if (intakeRequestQueryId(route.query.requestId) !== id) return
    const token = ++detailRequest
    const opened = await detailRef.value?.open(id)
    if (token !== detailRequest) return
    if (!opened) await clearRouteRequestId()
  }

  async function clearRouteRequestId() {
    const query = withoutIntakeRequestQuery(route.query)
    if (!query) return
    await router.replace({ query })
  }

  // 详情关掉后去掉地址栏里的 requestId，刷新页面不会再弹出来
  let leaving = false
  watch(detailVisible, async (visible) => {
    if (visible || leaving) return
    await clearRouteRequestId()
  })

  // 页面被 KeepAlive 缓存：第一次挂载、从别的页面切回来、停在本页时地址栏变了，都按地址栏重新加载
  watch(() => (route.name === routeName ? route.fullPath : null), (path) => {
    if (!path) return
    void loadList()
    void openFromRoute()
  }, { immediate: true })

  /** 从详情去别的页面（打开需求）：先关详情再跳。关详情会清地址栏的 requestId，这里跳转在先，清参数的不用插队。 */
  async function navigateAway(path: string) {
    leaving = true
    detailVisible.value = false
    try {
      await router.push(path)
    } catch (error) {
      console.error(error)
    } finally {
      leaving = false
    }
  }

  return {
    loading,
    rows,
    total,
    page,
    pageSize,
    scope,
    status,
    detailVisible,
    detailRef,
    loadList,
    refresh,
    reload,
    changeScope,
    openDetail,
    runAction,
    navigateAway,
  }
}
