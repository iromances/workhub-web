import { createRouter, createWebHistory, RouterView } from 'vue-router'

import { directoryLandingPath } from '@/layouts/menuTree'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/auth/LoginView.vue'),
      meta: { public: true, title: '登录' },
    },
    {
      // 企微扫码确认后跳回的页面，回调地址要配成 <WorkHub 域名>/login/wecom
      path: '/login/wecom',
      name: 'wecom-login-callback',
      component: () => import('@/views/auth/WecomLoginCallbackView.vue'),
      meta: { public: true, title: '企业微信登录' },
    },
    {
      path: '/oauth/authorize',
      name: 'mcp-oauth-authorize',
      component: () => import('@/views/mcp/McpOAuthAuthorizeView.vue'),
      meta: { title: 'MCP 授权登录' },
    },
    {
      path: '/mcp/approvals/:approvalNo',
      name: 'mcp-approval-detail',
      component: () => import('@/views/mcp/McpApprovalDetailView.vue'),
      meta: { title: 'MCP 二次授权确认' },
    },
    {
      path: '/',
      component: () => import('@/layouts/AppLayout.vue'),
      redirect: '/dashboard',
      // 登录后的页面都挂在这条布局路由下；界面风格（src/uiStyle.ts）据此决定给不给 <html> 带上风格属性
      meta: { shell: true },
      children: [
        {
          path: 'dashboard',
          name: 'dashboard',
          component: () => import('@/views/dashboard/DashboardView.vue'),
          alias: ['/workspace'],
          meta: { title: '工作台', activeMenu: '/dashboard', permission: 'dashboard:view' },
        },
        {
          path: 'agents',
          name: 'agent-workbench',
          component: () => import('@/views/agent/AgentWorkbenchView.vue'),
          meta: { title: '数字员工', activeMenu: '/agents', permission: 'agent:view' },
        },
        {
          path: 'agents/collaboration/:section(items|teams|inbox|digests|peers|governance)?/:id?',
          name: 'agent-collaboration',
          component: () => import('@/views/agent/CollaborationView.vue'),
          meta: { title: '协作工作台', activeMenu: '/agents', permission: 'agent:view' },
        },
        {
          // REQ-16c4487d 组织关系：与数字员工并列的独立菜单（Agent团队目录下）；带 ?agentId= 进入时选中该员工
          path: 'agents/organization',
          name: 'agent-organization',
          component: () => import('@/views/agent/AgentOrganizationView.vue'),
          meta: { title: '组织关系', activeMenu: '/agents/organization', permission: 'agent:org:view' },
        },
        // 运维下五个巡检页面保留 /agents/ 地址，兼容历史通知和收藏。
        // 写在 agents/:agentId 之前，否则会被它当成员工 ID。
        {
          path: 'agents/oncall',
          name: 'agent-oncall',
          component: () => import('@/views/agent/AgentOncallView.vue'),
          meta: { title: '值班与责任表', activeMenu: '/agents/oncall', permission: 'agent:oncall:view' },
        },
        {
          path: 'agents/notify-policy',
          name: 'agent-notify-policy',
          component: () => import('@/views/agent/AgentNotifyPolicyView.vue'),
          meta: { title: '通报策略', activeMenu: '/agents/notify-policy', permission: 'agent:notify-policy:view' },
        },
        {
          path: 'agents/signal-incidents',
          name: 'agent-signal-incidents',
          component: () => import('@/views/agent/AgentSignalIncidentView.vue'),
          meta: { title: '信号事件', activeMenu: '/agents/signal-incidents', permission: 'agent:signal-incident:view' },
        },
        {
          path: 'agents/signal-config',
          name: 'agent-signal-config',
          component: () => import('@/views/agent/AgentSignalConfigView.vue'),
          meta: { title: '信号配置', activeMenu: '/agents/signal-config', permission: 'agent:signal-config:view' },
        },
        // REQ-8537152e v1.16：巡检中心是「运维」下的独立菜单，三个级别的当前问题数与历史趋势，点卡片下钻到工单中心。
        {
          path: 'agents/patrol-center',
          name: 'agent-patrol-center',
          component: () => import('@/views/intake/PatrolDashboardView.vue'),
          meta: { title: '巡检中心', activeMenu: '/agents/patrol-center', permission: 'agent:patrol-center:view' },
        },
        // REQ-f28567e3：Agent 接入管理（全部绑定、平台用户与 WorkHub 账号的对应、试点期手工绑定），「Agent团队」下的独立菜单；
        // 菜单节点由后端迁移写入，这里只加路由。同样写在 agents/:agentId 之前。
        {
          path: 'agents/integration',
          name: 'agent-integration',
          component: () => import('@/views/agent/AgentIntegrationAdminView.vue'),
          meta: { title: 'Agent 接入管理', activeMenu: '/agents/integration', permission: 'agent:integration:manage' },
        },
        {
          path: 'agents/:agentId',
          component: () => import('@/views/agent/AgentWorkspaceView.vue'),
          redirect: to => ({ path: `/agents/${to.params.agentId}/conversations` }),
          children: [
            {
              path: 'conversations/:conversationId?',
              name: 'agent-conversations',
              component: () => import('@/views/agent/AgentChatView.vue'),
              meta: { title: '数字员工 · 对话', activeMenu: '/agents', permission: 'agent:view' },
            },
            {
              path: 'memory',
              name: 'agent-memory',
              component: () => import('@/views/agent/AgentMemoryView.vue'),
              meta: { title: '数字员工 · 记忆', activeMenu: '/agents', permission: 'agent:view' },
            },
            {
              path: 'settings',
              name: 'agent-settings',
              component: () => import('@/views/agent/AgentSettingsView.vue'),
              meta: { title: '数字员工 · 配置', activeMenu: '/agents', permission: 'agent:view' },
            },
          ],
        },
        {
          path: 'agent-issues',
          redirect: '/demands/tickets',
        },
        {
          // REQ-e28a2785：技能中心。公开技能和私人技能，AI 场景和数字员工引用技能
          path: 'skills',
          name: 'skills',
          component: () => import('@/views/skill/SkillCenterView.vue'),
          meta: { title: '技能中心', activeMenu: '/skills', permission: 'skill:view' },
        },
        {
          path: 'projects',
          redirect: '/projects/list',
        },
        {
          path: 'projects/list',
          name: 'project-list',
          component: () => import('@/views/project/ProjectListView.vue'),
          meta: { title: '项目列表', activeMenu: '/projects/list', permission: 'project:project:view' },
        },
        {
          path: 'projects/business-lines',
          name: 'project-business-lines',
          component: () => import('@/views/project/ProjectListView.vue'),
          meta: { title: '业务线', activeMenu: '/projects/business-lines', permission: 'project:business-line:view' },
        },
        {
          path: 'projects/systems',
          name: 'project-systems',
          component: () => import('@/views/project/ProjectListView.vue'),
          meta: { title: '中台系统管理', activeMenu: '/projects/systems', permission: 'project:system:view' },
        },
        {
          path: 'projects/developers',
          name: 'project-developers',
          component: () => import('@/views/project/DeveloperResourceView.vue'),
          meta: { title: '团队', activeMenu: '/projects/developers', permission: 'project:developer:view' },
        },
        {
          path: 'payment-config',
          name: 'payment-config',
          component: () => import('@/views/payment/PaymentConfigView.vue'),
          meta: { title: '支付配置', activeMenu: '/payment-config', permission: 'payment:config:view' },
        },
        {
          path: 'system-config',
          name: 'system-config',
          component: () => import('@/views/system/SystemConfigView.vue'),
          meta: { title: '系统配置', activeMenu: '/system-config', permission: 'system:config:view' },
        },
        {
          // REQ-d3447596：「我的」与「系统配置」平级，放个人 AI 密钥与 MCP 个人访问令牌；所有登录用户都有，系统配置只有管理员有。
          path: 'personal',
          name: 'personal',
          component: () => import('@/views/system/PersonalView.vue'),
          meta: { title: '我的', activeMenu: '/personal', permission: 'system:personal-config:view' },
        },
        {
          path: 'system/ai-config',
          name: 'system-ai-config',
          component: () => import('@/views/system/AiConfigView.vue'),
          meta: { title: 'AI配置', activeMenu: '/system/ai-config', permission: 'system:ai-config:view' },
        },
        {
          path: 'system/users',
          name: 'system-users',
          component: () => import('@/views/system/UserManagementView.vue'),
          meta: { title: '账号管理', activeMenu: '/system/users', permission: 'system:user:view' },
        },
        {
          path: 'system/roles',
          name: 'system-roles',
          component: () => import('@/views/system/RoleManagementView.vue'),
          meta: { title: '角色管理', activeMenu: '/system/roles', permission: 'system:role:view' },
        },
        {
          path: 'system/permissions',
          name: 'system-permissions',
          component: () => import('@/views/system/PermissionManagementView.vue'),
          meta: { title: '权限管理', activeMenu: '/system/permissions', permission: 'system:permission:view' },
        },
        {
          path: 'system/audits',
          name: 'system-audits',
          component: () => import('@/views/system/AuditLogView.vue'),
          meta: { title: '权限审计', activeMenu: '/system/audits', permission: 'system:audit:view' },
        },
        {
          path: 'system/integrations',
          name: 'system-integrations',
          component: () => import('@/views/system/IntegrationView.vue'),
          meta: { title: '系统集成', activeMenu: '/system/integrations', permission: 'system:integration:view' },
        },
        {
          path: 'system/jobs',
          name: 'system-jobs',
          component: () => import('@/views/system/JobManagementView.vue'),
          meta: { title: 'Job 管理', activeMenu: '/system/jobs', permission: 'ops:job:view' },
        },
        {
          path: 'system/mcp-resources',
          name: 'system-mcp-resources',
          component: () => import('@/views/system/McpView.vue'),
          meta: { title: 'MCP', activeMenu: '/system/mcp-resources' },
        },
        {
          path: 'system/function-call',
          name: 'system-function-call',
          component: () => import('@/views/system/FunctionCallView.vue'),
          meta: { title: 'Function Call', activeMenu: '/system/function-call', permission: 'ops:function-call:view' },
        },
        {
          // REQ-d4ba7da5：立项审批的节点链与阶段处理人，按需求类型配置
          path: 'system/intake-flow',
          name: 'system-intake-flow',
          component: () => import('@/views/system/IntakeFlowConfigView.vue'),
          meta: { title: '需求审批流配置', activeMenu: '/system/intake-flow', permission: 'intake:flow:manage' },
        },
        {
          path: 'ops',
          component: RouterView,
          meta: { directory: 'ops:view' },
        },
        {
          path: 'ops/monitors',
          name: 'ops-monitors',
          component: () => import('@/views/ops/OpsMonitorView.vue'),
          meta: { title: '服务监测', activeMenu: '/ops/monitors', permission: 'ops:monitor:view' },
        },
        {
          path: 'ops/jobs',
          redirect: '/system/jobs',
        },
        {
          path: 'ops/function-call',
          redirect: '/system/function-call',
        },
        {
          path: 'ops/accounting',
          name: 'ops-accounting',
          component: () => import('@/views/ops/AccountingMonitorView.vue'),
          meta: { title: '业务监测', activeMenu: '/ops/accounting', permission: 'ops:accounting:view' },
        },
        {
          path: 'ops/system-alerts',
          name: 'ops-system-alerts',
          component: () => import('@/views/ops/SystemAlertView.vue'),
          meta: { title: '系统预警', activeMenu: '/ops/system-alerts', permission: 'ops:system-alert:view' },
        },
        {
          path: 'ops/mcp-resources',
          redirect: '/system/mcp-resources',
        },
        {
          path: 'mcp-resources',
          redirect: '/system/mcp-resources',
        },
        {
          path: 'demands',
          component: RouterView,
          meta: { directory: 'intake:view' },
        },
        {
          path: 'demands/list',
          alias: ['/intake'],
          name: 'demands-list',
          component: () => import('@/views/intake/IntakeListView.vue'),
          meta: { title: '需求清单', activeMenu: '/demands/list', permission: 'intake:record:view' },
        },
        {
          path: 'demands/board',
          name: 'demands-board',
          component: () => import('@/views/intake/IntakeBoardView.vue'),
          meta: { title: '需求看板', activeMenu: '/demands/board', permission: 'intake:board:view' },
        },
        {
          // REQ-d4ba7da5：提出人看自己提的需求单与研发进度
          path: 'demands/my-requests',
          name: 'demands-my-requests',
          component: () => import('@/views/intake/IntakeRequestListView.vue'),
          meta: { title: '我的需求单', activeMenu: '/demands/my-requests', permission: 'intake:request:view' },
        },
        {
          // REQ-d4ba7da5：立项审批里当前轮到我的节点，以及我处理过的
          path: 'demands/pending-approvals',
          name: 'demands-pending-approvals',
          component: () => import('@/views/intake/IntakeApprovalListView.vue'),
          meta: { title: '待我审批', activeMenu: '/demands/pending-approvals', permission: 'intake:approval:view' },
        },
        {
          path: 'demands/tickets',
          name: 'demands-tickets',
          component: () => import('@/views/intake/IterationTicketListView.vue'),
          meta: { title: '工单中心', activeMenu: '/demands/tickets', permission: 'demand:ticket:view' },
        },
        {
          // REQ-e28a2785：用例库，挂在「需求管理」目录下（左边业务线 → 系统 → 模块树，右边用例）
          path: 'demands/cases',
          name: 'demands-cases',
          component: () => import('@/views/test/TestCaseLibraryView.vue'),
          meta: { title: '用例库', activeMenu: '/demands/cases', permission: 'test:case:view' },
        },
        {
          // REQ-e28a2785：测试轮次详情，从需求「测试」页签的轮次列表进入
          path: 'demands/test-rounds/:id',
          name: 'demands-test-round',
          component: () => import('@/views/test/TestRoundView.vue'),
          meta: { title: '测试轮次', activeMenu: '/demands/list', permission: 'test:round:view' },
        },
        {
          // REQ-8537152e v1.16：巡检中心原来的地址（入口曾在工单中心页头），现在跳到 /agents/patrol-center
          path: 'demands/tickets/dashboard',
          redirect: '/agents/patrol-center',
        },
        {
          path: 'work-items',
          name: 'work-items',
          component: () => import('@/views/work-item/WorkItemListView.vue'),
          meta: { title: '工作项', activeMenu: '/work-items', permission: 'work-item:view' },
        },
        {
          path: '403',
          name: 'forbidden',
          component: () => import('@/views/system/ForbiddenView.vue'),
          meta: { title: '无权限', activeMenu: '/403' },
        },
      ],
    },
  ],
})

router.beforeEach(async (to) => {
  const authStore = useAuthStore()
  if (to.meta.public) {
    return true
  }
  if (!authStore.isAuthenticated) {
    if (to.fullPath && to.fullPath !== '/' && to.fullPath !== '/dashboard') {
      return { path: '/login', query: { redirect: to.fullPath } }
    }
    return '/login'
  }
  if (!authStore.profileLoaded) {
    await authStore.loadProfile()
  }
  if (typeof to.meta.directory === 'string') {
    const routes = router.getRoutes()
    const path = directoryLandingPath(authStore.menus, to.meta.directory, (candidate) =>
      routes.some((route) => route.path === candidate && !route.meta.directory && !route.redirect
        && authStore.hasPermission(route.meta.permission as string | undefined)),
    )
    return path === '/403' ? path : { path, query: to.query, hash: to.hash, replace: true }
  }
  if (to.name === 'system-mcp-resources') {
    const mcp = authStore.mcp
    if (mcp.canViewResources) return true
    await mcp.refresh()
    // REQ-d3447596：个人访问令牌只在「我的」里配置。没有资源查看权限的账号进 MCP 页时带到「我的」，
    // 状态不可用时也在那里重试，绝不以资源管理页兜底。
    return { path: '/personal' }
  }
  const permission = to.meta.permission as string | undefined
  if (!authStore.hasPermission(permission)) {
    return '/403'
  }
  return true
})

export default router
