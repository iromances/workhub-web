# WorkHub 前端架构说明

## 数字员工协作（REQ-2307ca22）

在数字员工列表进入静态路由 `/agents/collaboration`。看板、事项详情、团队、收件箱、独立对端与治理页复用现有布局。通过 `src/api/agentCollaboration.ts` 访问后端 `/api/agent-collaboration`，前端不保存对端密钥、不直连外部服务。权限与动作以接口为准，正文按当前范围重新获取。切换团队、页面或权限丢弃迟到结果，查询失败与空数据分别展示。

每次业务意图使用一个 requestKey，修改携带 expectedVersion。重试保留原请求键，版本冲突保留输入并要求复核。拒绝、退回、重派、撤权、连接变更及审批必须展示影响与版本，人工明确确认。执行、成果验收和整改状态分别呈现。

专项优先级默认为普通，页面提供高、普通、低三档。收件箱区分通知、已读和办理结果。用户只能访问本人收件箱，不从页面指定代理员工。A2A 升级后按服务端 `canReconcileRemote` 展示原任务核对入口，确认终态后由接管人裁决。工单侧统一通过 `ticketCollaborationLabel` 区分研发交付、测试核查和上线后核查，缺少阶段时仅对明确的巡检来源显示巡检。

接管裁决须明确选择动作。远端无当前轮次成果时禁用通过和退回，已办结或转人工的订阅不再显示下次核对时间。验收打回后，测试通过、验收通过的意见框从空白开始，原打回原因由流转日志保留。首次办理的已存草稿仍可回填。

## 数字员工回复与报告渲染（2026-12-11 收口）

对话回复、会话导出与正式报告共用一套安全渲染：`agentReportPresentation.ts` 的 `renderAgentReport` 只把受控的 Markdown 子集转成标记，原始 HTML 作为文本，链接限制为 HTTP/HTTPS/页内锚点；`buildAgentReportDocument` 导出单条回复或整个会话的 HTML，只有标题、元信息与正文。模型经 `submit_report` 提交的结构化正式报告由 `structuredAgentReport.ts` 转义渲染，页内 `AgentReportCard` 与下载的 HTML 同源。`agentReport.css` 同时用于页面及 HTML 导出。

页面只呈现模型给出的原文与结构化结果：不从正文推断摘要、“关键指标”或健康状态，不以执行完成替代健康/验收。旧的固定报告页与摘要、指标摘录已随任务模式删除，规格见后端 REQ-c051a911。

## 1. 技术栈

- Vue 3
- TypeScript
- Vite
- Vue Router
- Pinia
- Element Plus
- Axios
- UnoCSS 或 Tailwind 二选一

当前建议：

- 第一阶段优先 `Element Plus + UnoCSS`。
- 原因是后台表单、表格、抽屉、对话框、树筛选、日期区间等场景占比高，Element Plus 更省建设成本。

## 2. 设计目标

1. 面向后台业务，强调密度、筛选、效率和可追踪性。
2. 页面状态简单清晰，避免把业务规则写散在组件里。
3. 所有状态流转必须通过明确的交互入口完成。
4. 所有外部来源数据都先进入待整理视图，再由用户确认。

## 3. 页面地图

第一阶段页面：

- 登录页
- 首页工作台
- 项目列表页
- 项目详情页
- 迭代管理页
- 版本管理页
- 工作项列表页
- 工作项看板页
- 工作项详情页
- 待整理箱列表页
- 待整理箱详情页
- 支付配置管理页
- AI 配置页
- 业务监测页
- 系统预警页（`/ops/system-alerts`）与运维下的巡检页面分别授权，见「2026-12-27 巡检菜单与部门查看权限」。
- 巡检中心（`/agents/patrol-center`，`agent:patrol-center:view`）是「运维」目录下的独立菜单。2026-12-21 起由工单中心页头的「问题驾驶舱」入口移来并改名，旧地址 `/demands/tickets/dashboard` 跳到这里，见下文「巡检中心（REQ-8537152e v1.16）」。
- 系统管理 → MCP（`/system/mcp-resources`）。拥有资源查看权限的用户进入原管理页，个人访问令牌有单独页签。仅获 MCP 工具授权或有本人令牌记录的用户，进入后只挂载个人访问令牌面板。无工作台权限时，默认登录走 MCP 入口校验，保留站内指定回跳。
- 系统管理 → 权限管理（`/system/permissions`）。角色与权限点的授权矩阵，以及菜单、按钮的维护，见下文「角色与权限管理」。
- 系统用户页

### GitLab 连接与仓库策略

「系统管理 → 系统集成 → GitLab → 详情」是 GitLab 全局连接和生产分支的维护入口。通用系统配置保留四个受管键的只读记录，有查看权限时可通过 `/system/integrations?systemCode=GITLAB` 打开详情。业务线覆盖与数字员工交付授权沿用各自配置来源。

`GitlabIntegrationPanel.vue` 使用已有 `/api/system/integrations/{id}/config` 的 `gitlab` 段。查看需要 `system:integration:view`，保存和测试已保存的连接需要 `system:integration:update`。令牌只在本次输入时存在，切换页面或提交后清空。首次保存和换址需要填写令牌，同地址留空保留原凭据。服务端只返回令牌是否已配置。

生产分支初始值为 `master`。测试分支来源、每次调用核对远端提交、同版本共享只读内容、写入隔离和失败停止等规则按服务端返回值展示。前端不推算部署版本，不提供跳过版本核验的开关。规格见后端 REQ-d15c76c3。

### 角色与权限管理

侧边栏不再使用前端写死的菜单表，由后端随登录态（`POST /api/auth/login`、`GET /api/auth/me` 的 `menus`）下发当前账号可用的目录与菜单。`src/layouts/menuTree.ts` 的 `buildSidebarMenus` 只做三件事：丢掉前端没有对应路由的菜单、去掉处理后没有子项的目录、在账号只有 MCP 个人令牌自助资格而菜单树里没有 MCP 时补一个入口。能否进入页面仍以路由 `meta.permission` 为准，菜单只决定入口是否出现。新增页面时在「系统管理 → 权限管理 → 菜单与按钮」里登记菜单（路由填前端路由路径）并授予角色，前端只加带 `meta.permission` 的路由。

「系统管理 → 权限管理」是角色授权的唯一入口，分两个页签：

- 「菜单权限」：行是全部权限点（目录、菜单、按钮按树的顺序平铺），列是全部角色。勾选即保存，没有「保存」按钮：前端先按与服务端一致的规则更新显示（勾上补齐上级，取消清掉下级），再以接口返回的授权为准，失败时恢复原状并提示。同一角色的请求返回前整列不可点。列头的「批量」提供全选、仅查看权限、从其他角色复制、清空，执行前列出影响数量或差异并要求确认。超级管理员一列固定全选且不可修改。只有查看权限（`system:permission:view`）的账号看到只读矩阵，没有「批量」；修改授权需要 `system:role:assign-permission` 或 `system:role:manage`。地址带 `?role=<id>` 进入时清除角色筛选并高亮该角色一列。
- 「菜单与按钮」：需要 `system:permission:manage`。维护目录、菜单、按钮的名称、上级、路由、排序、启用和是否进侧边栏，可以新增自定义权限点、调整同级顺序、停用和删除。按钮只挂在菜单下，菜单的上级只能是目录。内置项由迁移脚本写入，不能删除、不能改编码；「权限管理」「角色管理」及其上级不能停用或删除；有下级或仍有角色授权的权限点要先清理才能删除。停用目录或菜单等于停用它的全部下级：接口权限从下一次请求起生效，保存后前端会重新拉取登录态来更新侧边栏。

「系统管理 → 角色管理」只维护角色本身和「MCP 授权」，行内的「权限」跳到 `/system/permissions?role=<id>`。这个按钮要求操作人同时能进入权限管理页（`system:permission:view`）和配置授权（`system:role:assign-permission` 或 `system:role:manage`），所以给角色勾「配置权限」时要一起勾上「权限管理」菜单。普通授权与「MCP 授权」分别保存，个人令牌入口无需勾选 MCP 资源管理菜单。数据口径、接口和迁移规则以 `../workhub-server` 的 REQ-7d8d38e3 为准；矩阵、批量与表单校验的纯函数在同目录的 `permissionManagement.ts`，菜单组装在 `src/layouts/menuTree.ts`，单测见 `tests/permission-management.test.mjs` 与 `tests/menu-tree.test.mjs`。

### MCP 个人访问令牌

菜单和路由共用当前会话的 `mcp.canEnter`。自助资格由登录态接口 `GET /api/mcp/personal-tokens/context` 返回的有效客户端等级或历史令牌决定，不赋予资源查看权限。状态读取失败时提供重试，退出账号丢弃本次会话的结果。仅自助访问不会加载资源、审计、共享 Token、插件或治理数据。

PAT 列表仅含本人摘要。新建还需开启外部 MCP 和 PAT，服务端在提交时复核可用客户端等级。已有关停前记录的用户仍可吊销自己的令牌。创建响应的明文只留在面板内存中，关闭或切页即清除。页面不提供客户端配置模板和接入地址，接入写法见后端仓库 `docs/研发规范/mcp-server.md`。

## 4. 建议目录结构

```text
src/
  api/
  assets/
  components/
  composables/
  constants/
  layouts/
  router/
  stores/
  types/
  utils/
  views/
    auth/
    dashboard/
    project/
    sprint/
    release/
    work-item/
    intake/
    system/
```

## 5. 前端状态分层

全局状态：

- 当前登录用户
- token 和登录态
- 字典与通用枚举
- 全局筛选上下文

页面状态：

- 查询条件
- 分页
- 当前 tab
- 抽屉显隐
- 表单草稿

约束：

- 不把表单临时状态塞进全局 store。
- 不把复杂业务规则散落在组件模板中。
- API 请求参数和响应类型统一定义在 `types` 与 `api` 层。

## 6. 交互原则

1. 工作项详情页是核心工作面板，不把关键动作分散到多个页面。
2. 状态流转使用固定动作区，不允许自由修改状态字段后直接保存。
3. 待整理箱要同时展示原始内容、AI 建议、人工确认结果。
4. 高风险操作必须二次确认，例如拒绝、挂起、关闭、恢复暂停需求、删除附件。
5. 主布局导航切换应保留已访问页面的本地查询条件、分页、当前结果和抽屉状态，避免用户在跨菜单核对时丢失上下文。
6. 需求暂停必须通过显式入口录入暂停原因和暂停日期；恢复入口只能调用后端恢复到暂停前状态，页面需能在详情修改历史中查询暂停和恢复记录。
7. AI 接入配置的连通测试使用当前弹窗表单，不要求先保存；入口位于弹窗左下角，执行中、成功和失败结果常驻在按钮旁。API 与 CLI 页签独立保存本次弹窗内的反馈，列表不提供连通测试入口。
8. 列表的「查询」和关键词回车都按当前筛选、页码与每页条数重新加载。同一列表合并重复的「刷新」入口。结果减少导致当前页超出范围时，由分页器回到最后一个有效页。重置、切换数据对象、改变每页条数沿用原有行为。独立的详情刷新、状态同步等操作保留。

## 7. API 契约原则

1. 列表接口统一返回分页结构。
2. 枚举值传 code，页面展示用 label。
3. 状态变更、指派、转版本、转迭代等动作优先单独接口，不混在通用保存接口里。
4. 所有上传、下载、预览统一封装。

## 8. 质量要求

1. 路由按业务域划分，禁止按页面零散堆积。
2. 复杂表单使用 schema 或显式字段配置，不写超长模板。
3. 对筛选、看板、详情页建立基础组件复用层。
4. 前端页面开发前先对照 `project-charter.md` 检查是否超范围。

## 需求录入与企微审批

需求清单的「需求录入」弹框全屏，默认进入「企微审批」。`WecomApprovalPicker` 用一条带标签的筛选条查询：收录状态（默认未收录，可切到「已收录」「全部」）、审批模板、申请时间和审批人，时间默认近 7 天，「刷新」与「立即同步」同排。点击列表中的单据在右侧预览正文。翻页沿用首屏时间范围并保留勾选，已收录单据只读。重新查询、切换筛选、关闭弹框或离开页面时清空勾选和预览，迟到的响应不能恢复选择。

两个来源共用手选的研发负责人、业务线、研发规范和开发数字员工。手工录入仍走原上传接口。企微模式调用 `/api/intake/wecom-approvals` 下的 `search`、`preview` 和 `import` 三个 POST 接口。批量勾选时可逐单指定负责人和业务线，留空的字段继承默认值。点击「收录」后先检查整批归属，再逐单提交审批编号、预览指纹和手选项。成功单移出勾选，失败单保留归属，重新核对后可以重试。后端负责权限、重新核对原单、下载附件及去重。审批内容以纯文本展示，应用密钥与素材标识不进入浏览器。

企微素材接口明确返回 `830002` 时，审批预览和收录后的需求详情通过可选字段 `attachmentNotices` 展示文件名、未下载的原因和查看原单的指引。每项按从 1 开始的 `position` 区分同名文件。预览的 `attachments` 含全部文件名，详情的 `attachments` 仅含真实附件。说明项只显示文本，不提供文件操作，也不参与收录请求。其他下载错误仍由后端按原规则处理。

## 需求过程信息编辑

需求列表操作菜单通过“删除”上方的“编辑”入口打开“编辑过程信息”弹窗；详情顶部不展示该编辑按钮和独立预估工时汇总表，独立保存日期、实际及预估工时。开发/测试预估由用户输入，总预估由后端合计；人工修正后的需求预估独立于研发任务评估，不因保存任务被覆盖。保存失败保留表单，过期快照提示重新打开。沿用需求元信息编辑权限，修改留痕，不改变生命周期。

需求详情的基本信息页不再展示“关联研发任务”标题、表格及空态，原关联数据与任务评估能力保留。


## Codex 接入配置模型目录

AI 接入弹框中的 CLI 通道从后端 `/manage/system/ai-provider/codex-models` 读取运行环境的 Codex 模型及推理强度；打开弹框、启用 CLI、结束编辑命令或工作目录时加载，提供刷新及失败重试。模型改变时联动强度，查询本身不覆盖历史值。Codex 编码原样选择、保存及传给 CLI，历史全大写强度单独兼容。缺失的历史值提示“当前不可选”；原样修改其他字段可保存，新配置及改变环境或组合后必须先成功加载并选择有效组合。API 通道继续使用原字典。

## 布局与业务监测详情

核对批次列表按后端返回的 `triggerType` 展示来源。数字员工新建的批次显示“数字员工”（`AGENT`），复用已有批次时保留原来源。前端不根据关联轮次或请求标识推断来源。

主布局高度固定为视口高度，`html`、`body` 与 `#app` 使用完整高度，为页面内部滚动提供稳定的容器边界。

业务监测详情默认查询失败的 XXL-JOB 日志。打开详情时，以该监测项上次采集日期为结束日期，查询包含该日在内的七天；采集日期缺失或无法解析时使用最近七天。手工重置筛选时同样默认查询最近七天的失败日志，日期与日志状态仍可由用户调整。


## 数字员工（对话式，REQ-c051a911 收口）

2026-11-06 起菜单、路由标题与页面标题显示“数字员工”；页内 Agent 实体称谓与代码标识（`/agents`、`agent:view`、`src/views/agent/` 等）保持不变。

2026-12-11 起数字员工只有对话一种形态（对话 / 记忆 / 配置）：运行即对话轮次，必属于一个会话和一条消息；旧的“员工 → 任务 → 运行 → 固定报告”任务模式连同「历史」子页、任务成果与执行设置面板、候选变更、发布计划、复查与对账面板一并删除。本节只描述现行形态，后文带日期的条目是历史记录。

- 列表页 `/agents`（agent:view）：配置多个数字员工、选择已有 AI；行内「进入 / 记忆 / 配置 / 停用 / 删除」（记忆需要 `agent:task:view`），头部「工单中心」入口。删除须已停用、无启用中的定时、无未结束的轮次。2026-12-19 起（REQ-16c4487d）菜单挂在「Agent团队」目录下，与「组织关系」并列。
- 工作台 `/agents/:agentId/{conversations|memory|settings}`（会话子路由带 `:conversationId?`，默认重定向对话页）。`AgentWorkspaceView` 是外壳：读取员工并 provide 员工与归属人状态，按子页选外框——对话页直接透传（自带整屏外框），记忆、配置用浅色页面外框。工位里没有子导航：记忆、配置从列表页行内进入，两个子页占满宽度，页头只有「返回列表」。
- 对话页使用一张占满主区的白色卡片。左侧 `AgentConversationList` 展示员工、会话分组、搜索、新建和删除。消息区和列表各自滚动，容器窄于 700 像素时列表改用抽屉。右侧 `AgentChatView` 和 `AgentChatMessages` 管理标题、来源、导出、删除、消息和贴底输入框。用户可复制和编辑后重发，回复中再次按 Enter 发送会排队，每条排队消息可单独取消。定时、需求开发、问题修复等系统会话仍标明来源，沿用原展示方式。
- 具备操作权限的 CLI 会话可在输入框选择模型与推理强度。`GET /api/agents/{id}/model-options` 按需拉取选项，`PUT /api/agents/{id}/conversations/{cid}/model` 保存选择并对后续消息生效。API 接入和只读用户保留只读信息。
- 普通会话的执行过程（REQ-bd4d2671）位于同一条员工消息正文上方。`AgentChatProcess` 按步骤首次出现的顺序交错展示公开摘要、工具、耗时和结果。同名并行各占一行，只有能核实的调用才计次。运行中默认展开，成功后收起，异常和未确认回执保留警示。手动展开、收起优先，长链保留进行中、异常、已打开详情和最近五项。上翻后用「有新进展」返回底部。纯问答结束后不保留空列表。过程以纯文本展示，复制与导出只取正文。
- `agentTurnStream.ts` 用带认证头的 fetch 订阅 `GET /api/agents/{id}/conversations/{cid}/stream`，传 `processVersion=2`、`runId` 与已应用的 `after`。`snapshot` 确认版本和归属，`step` 记录步骤，`phase` 为临时提示，`delta` 更新正文快照，`heartbeat` 续期，`done` 触发补齐与详情校准。首帧超过 10 秒或 v2 静默超过 19 秒时每 3 秒补查并退避重连。旧首帧回退到原有活动协议。拒绝授权时关闭订阅并清空会话，切换、重发或接续时丢弃旧回调。
- 对话页的配色集中在 `agentChat.css` 的变量上（浅色、青绿主色，与 WorkHub 其他页面一致；首版是深色，2026-12-12 按用户意见改回），只挂在 `.agent-chat` 上；回复正文沿用 `agentReport.css`，与下载的 HTML 报告相同。
- 正式报告：模型在对话里调用 `submit_report` 后，后端在员工消息上给出 `reportAvailable`；前端只对这些轮次调用 `GET /api/agents/{agentId}/runs/{runId}/report`，由 `AgentReportCard` 以 `structuredAgentReport.ts` 的转义渲染展示并提供 HTML 下载。回复正文与报告卡片的 `.agent-report` 样式由 `AgentChatMessages` 引入 `agentReport.css`，不依赖其他页面。
- 历史消息的 `process` 只提供次数、耗时、异常和监测标记。展开时用 `GET /api/agents/{id}/conversations/{cid}/process` 按 `runId`、`after`、`through` 分页。`agentProcess.ts` 校验消息与轮次，在本轮按 `stepId` 合并递增版本。历史旧版活动和正式监测批次沿用 `AgentChatActivityPanel`，按需取 `GET /api/agents/{agentId}/runs/{runId}`。新版过程只消费专用接口，正式监测保留 `AgentMonitorResults` 入口。停止仍取最新版本并调用 `POST /api/agents/{agentId}/runs/{runId}/cancel`，等待服务端确认后才显示停止。
- 配置页 `AgentSettingsView` + `AgentConfigForm`（创建抽屉 `AgentConfigDialog` 共用同一表单，REQ-33693caf）：名称、岗位（可选，选项是岗位字典 `AgentOptions.positions`）、业务线（可选，留空表示不限；一条业务线在一个环境里算一项，对应 `configuration.scopes` 里的一项）、描述、模型、推理强度。模型按名称去重，选中后联动可用强度，服务端匹配可用接入。创建和配置共用模型目录，与对话中临时选择模型的接口分开。数字员工列表仅显示「Agent」「岗位」「状态」「操作」四列，未设置岗位时显示「—」。「定时」区块只展示并支持暂停/恢复（`GET/PUT /api/agents/{agentId}/schedule`，以定时版本做乐观锁）；周期与定时指令由数字员工在对话里经 `update_schedule` 设置。组织关系（REQ-2f35ccc2）自 2026-12-19 起移到独立页面 `/agents/organization`（REQ-16c4487d），配置页只保留「维护组织关系」入口并带上该员工。
- 工单中心 `/agent-issues`：勾选同一数字员工的工单「发起修复」（`POST /api/agent-issues/fix`）会新开修复会话并排队一轮，工单上的「修复对话」跳回该会话；审核与测试确认是人工流程，平台只记录结论。
- 提测页「AI 分支开发」区块由任务标识改为「查看对话」链接（`agentConversationId`）。
- 类型与 API 分别位于 `src/types/agent.ts`、`src/api/agent.ts`；页面放在 `src/views/agent/`。表单及选择状态留在页面，不新增全局 store。写入携带版本；重发/重试沿用请求标识。
- 页面只呈现后端事实：`CANCELLING` 表示正在停止，`WAITING_RESOURCE` 表示执行器失联、外部结果待确认，不能把已请求停止显示为已停止。页面离开或被 KeepAlive 停用时停止轮询与流，恢复时重新读取；异步请求绑定当前会话，旧响应不能覆盖新选择。时间字段来自 UTC，显示为浏览器本地时间。

### 2026-11-04 ZCode CLI 接入补充

AI 接入配置区分 Codex 与 GLM ZCode 的 CLI 协议。ZCode 使用已有程序、可选 Node 运行时、既有 Provider 定义和认证配置，模型/推理档位按 ZCode 实际配置填写；不会套用 Codex 模型目录或触发软件安装。Agent 工作台原生任务统一使用获授权的 WorkHub 工具，连接测试仅作最小模型请求。旧本地研发分析场景暂不提供 ZCode 选项；测试环境的 Jenkins 独立构建测试与人工发布审核分别呈现，本次不执行生产构建测试。


### Agent 缺陷关联历史

问题详情使用后端 `bugContext` 汇总提醒所有最新关联的原文变化，独立分页接口 `/api/autonomy/cases/{id}/bugs` 返回关联历史。`AgentCaseBugsPanel.vue` 显示原文快照、AI依据、最新/历史关联、原文当前性、证据引用及环境限制；需要 `work-item:view`。请求失败清空原关联内容，关闭详情、切换问题/Agent及KeepAlive停用后丢弃旧响应。前端不从当前页推算全量变化，不把AI关联显示为修复确认。

权限补充：缺陷查看权限撤销时，无关联问题切回 AI 分析；含缺陷关联的问题清除全部详情，并拒绝无权限时到达的详情结果，与后端详情权限契约一致。

构建类型检查显式使用 `tsconfig.app.json` 和 `tsconfig.node.json`；根 tsconfig 只有项目引用，不能仅以裸 `vue-tsc --noEmit` 退出成功作为应用类型验证。标准 build 已包含两项检查；本阶段使用 `--mode test` 构建，未触发生产构建。

### 运行未知结果人工核对（T-04，实施契约）

运行详情接入独立 reconciliation 预览/提交接口，仅人具备 Agent 管理与任务操作权限时可提交。逐项展示 API、CLI 与在途工具的原调用及回执；核实全部未知调用后选择重新规划、等待补充或结束。保留核对依据，不能将人工结论当作平台实测或发布成功；仍存活的本机 CLI 不允许解除占用。提交固定版本、材料摘要和幂等键，二次确认后发送，结果未知可重试原请求；切换运行、权限撤销、停用或关闭核对区时拒绝迟到响应。具体实现和验证结果以本需求 Tasks 为准。

本阶段已实现 `AgentRunReconciliationPanel.vue`、类型/API及运行详情入口，类型检查与test构建通过；本机样本验证逐项证据门禁、原请求重试、失败清理、权限/上下文切换和KeepAlive。实际回执与人工结论分开；真实业务联调仍待完成，Jenkins保持暂缓。

### Agent 逐项产物验收

运行详情增加只读产物验收页签，调用 GET /api/agent-tasks/{taskId}/runs/{runId}/acceptance。按分派要求显示每类产物的当前核验结果、缺项原因和证据引用；只呈现服务端判断，不从报告文字或产物类型推断成功。复查不改变历史运行状态。请求失败、切换运行/权限和 KeepAlive 停用清空旧内容；复查证据详情仍在候选变更及交付记录中。代码交付完成不等于测试、发布审核或业务问题解决。

本阶段已实现逐项产物验收页签及接口，显式app/node类型检查和test构建通过。本地真实组件样本验证代码/实测区分、错误清理、权限撤销、切换运行及KeepAlive恢复；无真实业务请求。当前可验收报告与代码交付，完整实测、目标发布及业务观察仍待完成，Jenkins继续暂缓。

### 发布审核包含业务复查标准（2026-11-04，T-06）

用户确认复查监测项、通过条件和观察时长由 Agent 提出，随发布方案一起由人审核。发布详情展示冻结的 verificationPlan：目标范围、WorkHub监测工具/具体对象、通过条件、观察/采样/新鲜度与样本要求、历史数据处置和失败处理。缺标准的旧计划保留历史但不能批准；标准改动须新计划、新审核，前端不编辑冻结材料或从文字推断验证成功。批准提示明确包含标准，后端整份材料摘要绑定审核。实际复查执行与结果仍待后续接入，Jenkins继续暂缓。

本阶段已接通冻结标准展示、缺项禁用批准、批准提示和权限/候选/KeepAlive响应隔离。全应用与Vite配置类型检查、test构建和本机样本页面验证通过；样本批准只写本地内存，实际业务复查和Jenkins联调继续待完成。


### 业务复查结果与采样历史（2026-11-04，T-06）

发布计划详情新增只读复查结果，分别呈现Agent结论、记录结论时的平台约束和当前核验；已通过历史结论不等于当前数据仍新鲜，也不代表问题已关闭。获批标准保持冻结，不添加人工改写结论的动作。

复用后端verification接口，新增按检查项和固定上界游标分页的采样历史、样本限定的原始Observation读取。展示完整判断理由、历史数据处置、查询/数据时间与单次证据约束；当前有效窗口以服务端汇总为准。原始证据只作文本展示。所有读取仍需任务/代码、Agent/候选及相关监测来源权限。

候选、计划、检查项、用户或权限改变时清空相应旧结果，KeepAlive停用/卸载使所有在途响应失效，恢复后重读。失败与未开始、空历史分开显示。仅进行本机样本验证、显式应用/配置类型检查和test模式构建，不安装依赖或连接真实Jenkins。

本阶段已接通结果、稳定分页采样历史和样本限定原始证据。完整理由、历史结论与当前约束分开呈现；翻页失败重试保留目标页码。全应用/配置类型检查和test构建通过，本机真实组件样本已核对分页、原文、历史通过但当前过期、读取失败、权限撤销及KeepAlive迟到响应。没有真实后端或Jenkins调用；原问题关闭/复发和最终任务验收继续实施。


### 问题关闭记录与复发（2026-11-04）

巡检问题增加只读关闭历史，显示Agent理由、处理/证据版本、恢复观察窗口和关联复查/发布凭据。历史记录不能替代当前问题状态，复发保留原凭据；页面不提供手工绕过证据关闭或修改正式缺陷的动作。复查结果同时显示该次关闭记录和问题目前是否仍关闭。权限、问题或页面状态变化清空历史并拒绝迟到响应。

用户已确认，发布/效果验收任务由分派人明确选择完成目标环境；具体任务表单与验收接入仍待下一阶段，不从授权范围推导目标。


本轮关闭历史与复查状态呈现已完成：test构建及本机真实组件核验通过，覆盖分页/理由/错配/撤权与迟到响应。后端146项针对性测试通过，新关闭凭据迁移仅H2验证。任务完成目标环境已确认，表单与验收绑定继续实施；真实测试回执及Jenkins联调未完成，不视为全链路可用。


### 完成目标契约实施（2026-11-04）

任务规格新增completionTargets，按业务线/环境成对保存，属于原任务scopes且仅允许TEST/PROD。包含DEPLOYMENT或VERIFICATION时必须显式提供非空、无重复目标；普通报告/代码/独立实测任务不要求发布目标，也不能夹带无作用的目标。分派界面不默认选择任何完成目标；缩小范围或移除相关产物会清理失效选择。目标随任务与每轮运行规格冻结，并参与请求幂等摘要。

旧规格缺字段读取为空，不从授权范围推断；旧发布/复查任务再次启动须重新分派明确目标，已有运行的验收明确阻止缺目标，不改写历史规格或历史完成状态。当前阶段逐目标呈现未完成原因；实际发布/效果凭据到最终验收的联通继续实施，不能用目标字段或模型声称替代真实证据。无SQL迁移、外部调用或配置修改。


完成目标选择及任务/运行展示已通过test构建与本机真实组件核验；后端98项通过、1项真实ZCode未配置跳过。目标分项目前明确显示未满足，实际发布/复查凭据到最终验收继续接入，不代表全链路已完成。临时本机服务和依赖链接已清理，无真实环境操作。


### ZCode 模型目录（2026-11-05）

AI接入配置的ZCode通道通过后端zcode-models读取目录，复用Codex模型下拉、刷新及档位联动。模型值保持完整Provider/Model，命令、Node或Provider配置路径改变使旧目录失效。失败保留原配置并提示，改变组合需有效目录。后端每次读取最新配置。29项表单检查及test构建通过，本地已登录页面核验先行通两个模型、low/high/max、切换保留low与刷新成功；测试选择取消未保存。


### 2026-11-19 数字员工与业务监测贯通 v4

任务表单默认读取已有核验结果；具有执行权限时可明确选取任务范围内的场景与可选日期，周期任务提示每轮都会执行。AgentRunPanel 根据正式 BUSINESS_MONITOR_SUBMITTED 事件提供批次入口；AccountingMonitorView 支持 runId 深链，规则目录展示内置规则及 SQL 编码。AccountingSqlEvidence 分页展示关联 SQL、参数、模板哈希、状态与耗时，并列出来源数字员工运行；旧批次不按时间推定关联。规格及验收由 workhub-server 的 REQ-d227e09d v4 统一维护，后端负责权限、租约、幂等和执行，前端不自行执行 SQL。


### 2026-11-20 研发评估失败堆栈

最新评估状态及轮次详情支持展开 errorStack 纯文本；保留换行、可选择复制并限制显示高度。数据由后端脱敏、限长并经原评估读取权限返回，前端不以 HTML 解释堆栈。历史字段为空时明确未保存。统一规格见 workhub-server REQ-3ad3a708 v3.1。


## 2026-11-22 数字员工固定结构报告（实现完成，待部署验收）

新增 types/agentReport.ts 契约及 structuredAgentReport.ts 安全模板；AgentRunPanel 按运行读取 GET /api/agents/{agentId}/runs/{runId}/report，available=false 时读取旧报告。固定结论、范围、检查、发现、验证、行动及证据章节；页面与 HTML 导出使用相同渲染，正文完整保留。请求按运行/版本变化刷新，过期响应丢弃，卸载后不回写；请求失败明确显示，不导出不完整摘要冒充报告。

18 项报告测试、TypeScript 检查及 Vite 构建通过。浏览器工具连接超时，真实页面与窄屏验收尚未完成。发布顺序为后端五表迁移和兼容接口先行，再发布前端；未执行运行库迁移或部署。规格与验证归档于后端 REQ-72ecd9bc-ba95-4d1e-b927-253f019e0235。


### 2026-11-22 结构化报告可读性 v1.2
AgentWorkbenchView 将既有 options.scopes 传入 AgentRunPanel，页面与下载使用相同业务线名称上下文。structuredAgentReport 区分报告明确全量/显式时间/真实缺失，正文叙述分条并保护引用、代码、嵌套括号及时间小数；状态采用文字和彩色标签，保留原判定与计数。内部 Symbol 标记的安全单元格承载格式化 HTML，模型字符串始终转义。23 项前端测试与构建通过，真实智能柜最新报告完成桌面、390×844 窄屏弹层及 HTML 下载核验。既有工作台主导航窄屏占宽问题不属于本次报告范围。后端统一生成提示已修改但未部署；历史报告不改写。规格/证据沿用后端 REQ-72ecd9bc-ba95-4d1e-b927-253f019e0235 v1.2。


## 2026-11-29 数字员工工作台与对话四子页（REQ-5e0a9e11）

路由从单一 `/agents` 扩展为 `/agents`（列表）+ `/agents/:agentId/{conversations|history|memory|settings}`（会话子路由带 `:conversationId?`，默认重定向对话页）。新增组件：`AgentWorkspaceView`（外壳：员工信息头+左侧子导航，provide 员工与归属人状态）、`AgentChatView`/`AgentConversationList`/`AgentChatMessages`/`AgentChatActivityPanel`（对话页：SSE fetch 流解析 snapshot/delta/activity/done/error+心跳注释，10 秒无事件看门狗降级 3 秒轮询且终态即停，停止/重发/单条与会话 HTML 导出复用 buildAgentReportDocument，TASK 轮次回执卡片跳历史，HTML 交付物经无脚本 sandbox iframe 预览）、`AgentHistoryView`（原任务成果弹框迁入+任务/对话来源标记）、`AgentMemoryView`、`AgentSettingsView`+`AgentConfigForm`/`AgentTaskSettingsForm`（两个弹窗表单抽为内嵌区块）。`AgentWorkbenchView` 移除任务成果弹框，操作列改「进入/配置/停用/删除」，创建按钮对 `agent:view` 开放。API/类型：会话 CRUD、发送/重发、记忆 CRUD、交付物下载与预览取数、`subscribeAgentConversationStream`（EventSource 不能带 Authorization 头故自实现）。员工可见性后端口径为归属人+`agent:manage`，列表不需额外过滤。`npm run build` 多次全绿；页面走查待后端部署联调。规格归档于后端仓库 REQ-5e0a9e11（design §2 页面结构、§3 前端契约）。

## 2026-12-11 数字员工对话化收口：删除任务模式（REQ-c051a911）

旧任务模式（员工 → 任务 → 运行 → 固定报告）连同表和数据一起删除，数字员工只保留对话形态（对话 / 记忆 / 配置）。前端删除：「历史」子页与 `agent-history` 路由、`AgentRunPanel` 及其子面板（结果报告、产物验收、候选变更、发布计划、复查结果、工单面板、人工对账）、`AgentTaskDialog` / `AgentTaskSettingsForm`、`api/agentChange.ts` / `agentRelease.ts` / `autonomy.ts` 及对应类型；固定报告页 `AgentReportView` 与摘要、“关键指标”摘录（`agentReportOverview`、`renderReportOverview`、`selectReportRun`、`monitorOverview`）一并删除，回复与会话的 HTML 导出只含标题、元信息与正文。对话页去掉“任务报告回执”与跳历史：本轮提交过正式报告时（消息 `reportAvailable`）在回复下方显示 `AgentReportCard`（结构化报告 + HTML 下载），中断消息的“查看运行详情”改为页内展开过程明细，停止与过程明细改用 `/api/agents/{agentId}/runs/{runId}` 与 `.../cancel`；会话列表与标题标出来源（定时 / 需求开发 / 问题修复）。配置页去掉「执行设置」，新增「预警机器人」地址与「定时」区块（`GET/PUT /api/agents/{agentId}/schedule`，暂停/恢复）。列表页头部加「工单中心」入口；工单中心支持勾选发起修复与跳转修复对话。提测页 AI 分支开发区块改「查看对话」。`tests/agent-conversation.test.mjs` 同步契约（来源、报告标记），`tests/agent-report.test.mjs` 去掉摘要、指标与历史选择用例，`npm run build` 与 `node --test tests/*.test.mjs` 通过；页面走查待后端部署联调。

## 2026-12-11 数字员工进入即对话与会话页复刻（REQ-a94537c5）

点员工进来直接是这名员工的对话框：工位外壳去掉左侧「对话 / 记忆 / 配置」子导航；记忆、配置改从列表页行内进入（新增「记忆」），两个子页保持浅色页面，页头只留「返回列表」。对话页按用户给的 ZCode Web 会话界面截图复刻排版，配色与 WorkHub 其他页面一致（白色圆角卡片、青绿主色；首版做成深色并铺满主区，2026-12-12 按用户意见改回浅色卡片）：左栏是员工名与状态、新建会话、搜索、分组的会话列表（「对话」「系统会话」，条目带相对时间，悬停或选中时时间让位给删除），可收起；右栏是标题栏（会话标题、来源、更多菜单里的导出与删除、收起列表）、消息流（使用者消息右对齐浅青绿气泡并带复制与编辑后重发，员工消息左对齐无气泡，过程明细是带边框的摘要行，回复中显示「正在组织回复 / 工作中 m 分 s 秒」与「处理中」小胶囊）、贴底的大圆角输入框（高度随内容增长）。2026-12-12（v1.2）按用户确认补充四项：去掉左下角与页头重复的账号行；CLI 接入的员工在输入框右下角支持按会话选择模型与推理强度（`GET /api/agents/{id}/model-options` + `PUT /api/agents/{id}/conversations/{cid}/model`，API 接入保持只读）；回复中允许继续发消息进入排队（排队消息显示状态与单独取消，当前轮结束后自动接续下一轮）；使用者消息新增「编辑后重发」图标（回填输入框作为新消息发送，不改写历史）。截图里仍未做的控件：附件「+」、模式切换、按项目分组、「思考」行、总步数。配色集中在 `agentChat.css` 的变量上，只挂在 `.agent-chat` 上，`agentReport.css` 与下载的 HTML 报告不变。纯函数（`agentConversation.ts`）与单元测试（`tests/agent-conversation.test.mjs`）覆盖分组、相对时间、模型/推理档位与排队消息识别。规格归档于后端仓库 REQ-a94537c5。

协作测试连接只用受信别名。列表分别展示绑定租户、已核验摘要、待复核摘要及失败状态。卡片变化和异常停用后，核验人与恢复人分离，由服务端按最新版本校验。

## 2026-12-18 数字员工组织关系（REQ-2f35ccc2）

2026-12-19 起，「组织关系」区块移到独立菜单页面，配置页只留入口，见下文「2026-12-19 Agent团队菜单与组织关系独立页面」；本节保留当时的记录，其中接口、类型、纯逻辑与校验口径仍然有效。

组织关系说明员工之间的责任分工（例如巡检负责人负责几条业务线的巡检员工），由管理员或员工归属人在配置页维护，不进入鉴权链路。前端只负责收集与展示，关系的权限、成环与层级、数量上限等校验都在服务端。

- 配置页 `AgentSettingsView` 新增「组织关系」区块：「下属」列表（对方名称、停用标签、有效范围、职责说明、解除）与添加表单（选择员工 → 可选业务线 → 职责说明，最多 200 字）；「上级」列表只展示和解除，上级关系在上级员工的配置页里添加；「近期组织任务」列出最近 10 条发出或收到的任务（方向、对方、标题、范围、状态、逾期、结果摘要），标题可跳到对应会话。
- 接口：`GET /api/agents/{agentId}/organization`、`POST /api/agents/{agentId}/subordinates`、`DELETE /api/agents/{agentId}/organization/{relationId}`；类型在 `src/types/agent.ts`（`AgentRelationView`、`AgentOrgTaskView`、`AgentOrganization`），调用在 `src/api/agent.ts`，`fetchAgents` 增加可选的每页条数（默认仍是 20，选人时取 100）。
- 纯逻辑放在 `agentOrganization.ts`（业务线选项由所选员工的授权范围推出、候选下属排除自己、范围文案、任务文案），测试在 `tests/agent-organization.test.mjs`。
- 会话来源新增 `ORG_TASK`（上级派发）与 `ORG_REPORT`（下属汇报），在会话列表里带标签并归入「系统会话」；首条消息由平台写入，之后同样可以追问。汇报会话只读，其中不能再派发或汇报。
- 读取失败时显示服务端返回的原因，不显示成「没有关系」；非归属人且无 `agent:manage` 时整块只读。

## 2026-12-19 Agent团队菜单与组织关系独立页面（REQ-16c4487d）

侧边栏新增目录「Agent团队」（`agent-team:view`），位置在「工作台」与「需求管理」之间。数字员工（`agent:view`，`/agents`）从顶层菜单挂到这个目录下，页面、路由和它下面的按钮权限都不变；组织关系（REQ-2f35ccc2）从员工配置页移出来，成为与数字员工并列的第二个菜单「组织关系」（`agent:org:view`，`/agents/organization`）。目录与菜单由后端迁移 `V20261219_200000__agent_team_menu.sql` 写入，前端只加带 `meta.permission` 的路由，不维护第二份菜单；迁移给已拥有 `agent:view` 的角色补上两个新编码，之后可以在权限管理里分别授权。

- 组织关系页 `AgentOrganizationView.vue`：页头是标题、说明、员工下拉（取前 100 名可见员工，后端已按归属人加 `agent:manage` 过滤）和刷新；下面是该员工的「下属」（列表与添加表单）、「上级」、「近期组织任务」，模板与处理函数从配置页原样迁入。地址带 `?agentId=` 且该员工在列表里时选中它，否则选列表第一个，选中结果用 `router.replace` 写回地址；员工详情在可见列表就绪后才读取，地址里的员工无效时不对它发请求；切换员工时丢弃上一名员工迟到的响应，刷新同一员工时不清空当前显示和正在填写的表单；`KeepAlive` 重新激活时重读列表与当前员工的关系。
- 配置页 `AgentSettingsView` 删除组织关系区块，原位置留入口区块：持 `agent:org:view` 时显示「维护组织关系」，跳到组织关系页并带上该员工；员工读取完成前入口不出现。
- 权限：`agent:org:view` 只决定菜单是否出现和页面能否进入（路由守卫）。关系数据能否读取、添加、解除仍由服务端按员工判定（归属人或 `agent:manage`）；非归属人且无 `agent:manage` 时页面只显示只读提示，不发起组织关系读取。业务线选项读取失败不影响查看关系，只提示添加下属时暂只能选不限业务线。
- 纯逻辑：`agentOrganization.ts` 的 `initialOrganizationAgent`（进入页面时选哪名员工），测试在 `tests/agent-organization.test.mjs`；菜单树的夹具与期望同步到新结构（`tests/menu-tree.test.mjs`）。

## 2026-12-19 数字员工巡检团队问题发现与通报闭环 · 阶段 1（REQ-8537152e）

目标：数字员工巡检各业务线，发现问题后第一时间通报给人，并由人处理到关闭。阶段 1 做四件事：巡检通报按值班表与通报策略发到人；工单有时限、能确认、超时自动升级；驾驶舱看三个级别的当前问题数与历史趋势；值班表与通报策略可维护。后端业务开关 `workhub.patrol.notify-routing.enabled` 与 `workhub.patrol.ticket-sla.enabled` 默认关闭，关闭时各链路与现状一致。页面只做配置与展示；收件人路由、静默期去重、级别上升重报、恢复通知、到期与升级的判定全部在服务端。

- 系统预警页新增两个页签，内容各自成面板（`src/views/ops/patrol/`），权限沿用系统预警，不新增权限码：读用 `ops:system-alert:view`，增、改、删分别用 `ops:system-alert:create` / `update` / `delete`（有 `manage` 的都可以）。
  - 「值班与责任表」`OncallRosterPanel`：按业务线（可按环境，空表示全部环境）配置主值班、备值班、开发负责人、业务负责人；列表可按业务线筛选，行内启用/停用、编辑、删除（v1.3 时编辑只能改是否启用与备注，v1.8 起六项都能改）。
  - 「通报策略」`NotifyPolicyPanel`：按业务线、环境、级别配置通报渠道（站内信、企微机器人）、响应与解决时限（分钟，留空表示不检查）、静默期（小时，留空用服务端默认值）；三项范围是唯一键（v1.3 时编辑不能改这三项，v1.8 起可以改）。
  - 两个面板的下拉（启用的业务线及其环境、平台活跃用户、默认静默小时数）来自 `GET /api/ops/oncall-roster/options`，不依赖工单或项目模块的权限。
- 问题驾驶舱 `PatrolDashboardView`（2026-12-21 起改名巡检中心、移到「Agent团队」下，见下文「巡检中心（REQ-8537152e v1.16）」）：三张级别卡片（当前未关闭的工单数，副数字是响应超时、解决超时）加合计卡，点击卡片带当前筛选与级别下钻到工单中心；筛选（业务线、环境、来源、是否把已上线算作未关闭）同时作用于卡片与趋势。趋势近 30 天或 90 天，可切「每日新增 / 每日关闭 / 日末未关闭」，按级别画三条折线。项目没有图表库，也没有引入：折线用页面内 SVG 直接画，坐标计算在 `patrolDashboard.ts`，鼠标悬停显示当天的三个值。
- 工单中心原「问题驾驶舱」自 v1.16 起独立为巡检中心。通过看板进入工单时保留链接中的业务线、级别、来源、未关闭和已上线范围。详见[运维工单与信号趋势](#运维工单与信号趋势)。
- 工单详情抽屉：操作栏新增「确认工单」（未关闭且未确认过才显示，需要 `demand:ticket:operate`）；新增「时限与升级」区块，显示时限状态（待确认、已确认、已超过响应时限、已超过解决时限、已关闭）、响应与解决的到期时间及剩余时间、确认人与时间、升级记录、关闭时间。轨迹里新增「确认工单」「超时升级」两种动作。
- 接口：类型在 `src/types/patrol.ts` 与 `src/types/iteration-ticket.ts`（`IterationTicket.sla`），调用在 `src/api/patrol.ts` 与 `src/api/iteration-ticket.ts`（`acknowledgeIterationTicket`）：`/api/ops/oncall-roster`、`/api/ops/notify-policy`、`/api/iteration-tickets/dashboard/overview`、`/api/iteration-tickets/dashboard/trend`、`POST /api/iteration-tickets/{id}/acknowledge`（带 `expectedVersion`）。
- 纯逻辑：`src/views/ops/patrol/patrolConfig.ts`（环境与级别归一化、时限与静默期文案、两份表单的校验与默认级别）、`src/views/intake/ticketSla.ts`（时限状态、升级文案、剩余时间、能否确认）、`src/views/intake/patrolDashboard.ts`（趋势序列、纵轴上限与刻度、折线路径与坐标、下钻参数）。测试在 `tests/patrol-config.test.mjs`、`tests/ticket-sla.test.mjs`、`tests/patrol-dashboard.test.mjs`，共 21 项。
- 验证：`npm run build`（TypeScript 检查与 Vite 构建）通过；`node --test tests/*.test.mjs` 在 Node 22.22.0 下 155 项全部通过，在默认的 Node 18.20.8 下仍是原先那 8 个直接引用 `.ts` 的文件无法加载，与本次无关。页面交互（两个面板的增改删、驾驶舱的筛选与悬停、抽屉里的确认）尚未在运行环境里验证。发布顺序为后端（含迁移）先行，再发布前端。

## 2026-12-19 数字员工巡检团队问题发现与通报闭环 · 阶段 2 到 4（REQ-8537152e）

目标：阶段 2 把平台归并出的事件、批次和信号配置搬到页面上；阶段 3 加应检清单与巡检负责人的对账；阶段 4 在工单详情里显示复查，并提供「沉淀为应检项」的入口。页面只做配置与展示：归并、攒批、会话位、缺项计算、对账、复查触发都在服务端，页面不改判定。权限沿用系统预警与工单的权限码，没有新增。

- 系统预警页再增两个页签（`src/views/ops/patrol/`）：
  - 「信号事件」`SignalIncidentPanel`：内含事件、批次、任务、对账、应检清单、指纹字典、归并特例七个子页签。事件按业务线、环境、状态、原因、关键字筛选，详情显示代表性日志、原始信号行和同指纹在其他业务线的出现，可标噪声、可提交合并或拆分的反馈。列表「事件」列的主行是能说明问题的那句话：消息模板（MyBatis 的包装头只留最里层异常的说明，后面的定位段落不进标题），没有模板时依次取代表日志的第一行、异常类、logger；副行是服务、监测类型与异常类的简名，完整模板在详情里（REQ-8537152e v1.13）；批次列出巡检员工、值班会话、状态与结果；任务列出触发方式（定时、信号核实、即时派发）、应检与缺项、截止时间、轮次与报告、例外回报；对账选定负责人后按业务线列出应检项、已交报告、缺项、失败或超时、未结束的事件与工单，紧急程度分正常、需关注、需要处理；应检清单按业务线与环境维护，工单回流来的提议显示为「待确认」，确认后才启用；指纹字典可改归类（未知、噪声、已知问题）与处置说明；归并特例按 logger 或异常类追加替换规则或固定模板。
  - 「信号配置」`SignalConfigPanel`：「业务线配置」维护是否启用、巡检员工、直通通报、硬信号类型和分流、分发用的全部参数，留空取全局默认值（页面顶部列出），保存后下一轮归并扫描生效；「信号源」登记来源编码、形态（日志类、状态类）、采集方式与频率；平台已有采集器的来源（`ELK`、`ELK_SLOW_SQL`、`XXL_JOB`）不能删除、只能停用，其中「慢 SQL」（`ELK_SLOW_SQL`）默认停用，慢 SQL 只留在系统预警、不参与巡检，要参与就在这里编辑并启用（REQ-8537152e v1.9）。
  - 巡检各页顶部不放开篇说明（REQ-8537152e v1.10）：「值班与责任表」「通报策略」「信号事件」（含嵌入的「对账」「应检清单」）「信号配置」原先各有一段讲平台怎么归并、派发与回退的说明，「信号源」工具栏还有一句讲停用意味着什么，都已去掉。要讲的规则放在对应字段的提示或弹窗里（例如选「全部业务线」时字段下方提示它与业务线自己配置的先后），页面不再成段解释机制。数字员工「记忆」子页（`AgentMemoryView`）顶部同一类的一句说明按需求发起人的指示一并去掉，「新增记忆」按钮仍在右侧。其余页面标题下的一句话副标题（`.page-desc`，工作项、项目、工作台、支付配置、系统配置、集成、开发资源七个页面）与项目页「中台系统」区块顶部同一种写法的一句（`.section-desc`）随后按需求发起人的指示一并去掉（REQ-8537152e v1.12）：页面标题由顶部导航栏显示，卡片里不再重复一句话说明。页头只剩操作按钮时加 `.page-header-end`（项目页区块是 `.section-header-end`）靠右，没有对应权限的人不渲染空页头；页头只有副标题的三个页面整个页头去掉，工作台保留枢纽风格下的页标题。全局 `.page-desc` 与枢纽风格里只作用于它的三条规则已删除。带操作指引的提示条（如系统配置页顶部关于 GitLab 只读、ELK 配置约定的两条）和表单里的填写提示不动。
- 数字员工会话的来源文案新增「信号核实」「工单复查」（`src/views/agent/agentConversation.ts`，类型在 `src/types/agent.ts`）。工单复查是平台发起的核查，不算工单流转的交接阶段。
- 工单详情抽屉新增「复查」区块：带签名的巡检工单显示复查情况（已起几轮、通过几轮）、恢复时间，以及每一轮的触发点、状态、结论与会话链接。「发起复查」需要 `demand:ticket:operate`，只在工单处于待上线或已上线、这个触发点还没起过、或上一回没有可用的巡检员工没起来时可用。「沉淀为应检项」把已上线或已关闭的巡检工单的签名起草成一条应检项提议（需要 `ops:system-alert:create`），到「信号事件 → 应检清单」里确认后生效。
- 接口：类型在 `src/types/signal.ts` 与 `src/types/iteration-ticket.ts`（`TicketRecheck`、`TicketRecheckView`），调用在 `src/api/signal.ts` 与 `src/api/iteration-ticket.ts`：`/api/ops/signal-incidents`（含 `/{id}/dismiss`、`/{id}/feedback`、`/batches`、`/tasks`、`/fingerprints`、`/merge-rules`、`/transitions`）、`/api/ops/signal-config`、`/api/ops/signal-sources`、`/api/ops/patrol-checks`（含 `/{id}/confirm`）、`/api/ops/patrol-tasks/superiors`、`/api/ops/patrol-tasks/reconcile`、`/api/iteration-tickets/{id}/rechecks`、`/api/iteration-tickets/{id}/propose-check`。
- 纯逻辑：`signalConfig.ts`（状态、原因、采集方式的文案与 UTC 时间格式、事件与批次的一行摘要、信号配置表单的校验）、`patrolCheck.ts`（任务状态与缺项原因文案、应检清单表单校验与互转、超时判定、对账的紧急程度与摘要）、`src/views/intake/ticketRecheck.ts`（复查状态文案、复查情况一句话、能否再发起、能否沉淀为应检项）。测试在 `tests/signal-config.test.mjs`、`tests/agent-conversation.test.mjs`（新增 1 项）、`tests/patrol-check.test.mjs`、`tests/ticket-recheck.test.mjs`，三个阶段共新增 25 项，全量 180 项。
- 联调实测（2026-12-19，功能分支的联调实例，接开发库）：登录后系统预警页的八个页签都能用真实数据渲染；「值班与责任表」的停用与启用、「信号配置」的编辑与保存（保存后生效参数立即变化，审计记下旧值与新值）在页面上操作通过；「信号事件」的事件、批次、任务、对账四个子页签显示了联调产生的真实批次与任务。之后又实测了工单中心的搜索与详情抽屉（「时限与升级」区块、带超时升级的流转记录）、问题驾驶舱的卡片、30 天与 90 天切换、每日新增切换与点卡片下钻、站内信对话框里的三类通知、任务子页签的「例外回报」列（后端修正后，没有回报过的任务显示「—」）、应检清单的列表与确认回流提议。应检清单的新增与编辑表单、指纹字典改归类、归并特例的增改、工单详情抽屉里的「发起复查」「沉淀为应检项」按钮尚未在页面上逐项操作。

## 2026-12-19 巡检团队的全局配置与独立菜单（REQ-8537152e v1.4）

值班与责任表、通报策略、信号事件、信号配置从系统预警页的页签移到「Agent团队」目录下，各是一个独立菜单；四项配置都支持「全部业务线」，应检清单与信号配置还支持「全部环境」，某条业务线自己配了就优先用它的。面板原样复用，页面只多一层外壳；回退顺序、全局范围的展开与校验都在服务端，没有新增依赖。

- 菜单与路由：后端迁移 `V20261219_210000__patrol_agent_team_menus.sql` 写入四个菜单（`agent:oncall:view` `/agents/oncall`、`agent:notify-policy:view` `/agents/notify-policy`、`agent:signal-incident:view` `/agents/signal-incidents`、`agent:signal-config:view` `/agents/signal-config`），并给现在拥有 `ops:system-alert:view` 的角色补上四个编码；前端加四条带 `meta.permission` 的路由，写在 `agents/:agentId` 之前。后端先发布、前端还没发布的窗口期里这四个菜单没有对应路由，侧边栏不显示、目录随之去掉。
- 页面：`AgentOncallView.vue`、`AgentNotifyPolicyView.vue`、`AgentSignalIncidentView.vue`、`AgentSignalConfigView.vue`，分别渲染 `views/ops/patrol/` 下的 `OncallRosterPanel`、`NotifyPolicyPanel`、`SignalIncidentPanel`、`SignalConfigPanel`。`SystemAlertView` 删除这四个页签，剩最近系统异常事件、慢 SQL、关注业务线、过滤规则；工单详情抽屉里「沉淀为应检项」的指引改指「Agent团队 → 信号事件 → 应检清单」。v1.3 没有任何页面深链到这四个页签，搬走不断链。
- 权限：菜单权限码决定菜单与页面入口（路由守卫），对应资源的读接口在系统预警的权限之外另接受它；增、改、删仍用 `ops:system-alert:create` / `update` / `delete`（有 `manage` 的都可以）。只拥有系统预警查看权限的角色（如 DEV）迁移后「Agent团队」目录下只有这四个菜单，数字员工与组织关系照旧不显示。
- 表单与列表：业务线下拉第一项是「全部业务线」（值 `*`），其后是启用的业务线；环境下拉第一项是「全部环境」（值空串），v1.4 时选了全部业务线只有全部环境，旁边一句话说明它对哪些范围生效。列表与删除确认里 `*` 显示为「全部业务线」、空串显示为「全部环境」；筛选下拉的占位改为「不限业务线」，另有一项「全部业务线」只看对全部业务线生效的记录。环境下拉加了 `:empty-values="[null, undefined]"`，留空时显示「全部环境」而不是占位符（v1.3 的值班表与通报策略表单里留空显示的是「请选择」）。
- 信号配置列表的「生效参数」：具体到业务线加环境的那一行显示沿四档范围合并后的值（留空的取自更宽的配置行），带通配的行只显示自己设置的值与系统默认值。
- 纯逻辑：`patrolConfig.ts` 新增 `ALL_BUSINESS_LINES`、`businessLineLabel`、`scopeLabel`、`businessLineChoices`、`environmentChoices`，三份表单校验接受全局范围、重复提示按范围措辞；`signalConfig.ts`、`patrolCheck.ts` 从 `patrolConfig` 取常量与文案。`SignalConfigPanel` 的员工授权提示与服务端一致：全部业务线不按某一条业务线校验，全部环境只要求员工服务这条业务线，不限授权范围的员工不误报。
- 测试：新增 `tests/load-ts-module.mjs`（纯逻辑模块连同相对导入的依赖一起转译拼接后加载，替代原来按具体导入语句拼接的写法）与 `tests/agent-patrol-pages.test.mjs`（路由与页面的静态结构）；`tests/patrol-config.test.mjs`、`tests/signal-config.test.mjs`、`tests/patrol-check.test.mjs` 覆盖全局范围，`tests/menu-tree.test.mjs` 的夹具与期望同步到新结构。全量 `node --test` 在 Node 22.22.0 下 186 项通过，TypeScript 检查与 Vite 构建通过。

## 2026-12-20 巡检配置可以改范围，全部业务线可以再限定环境（REQ-8537152e v1.8）

需求发起人在页面上发现「全部业务线」选不了环境、值班人编辑时字段是灰的，要求通报策略一并检查、巡检这一块类似的问题都查一遍，并指示页面放开编辑、校验保留（改错了有校验拦着）。校验口径、接口与证据见后端仓库 REQ-8537152e 的 Design §12，这里只记前端。

- 全部业务线可以再限定环境：选「全部业务线」时，环境下拉是「全部环境」加各启用业务线支持环境的并集，可以再选一个环境。纯函数 `scopeEnvironments`（`patrolConfig.ts`）给出某个范围能选的环境，四个面板的表单与应检清单的筛选都用它。
- 编辑放开范围字段：值班表的业务线、环境、角色、人员，通报策略的业务线、环境、级别，信号配置与应检清单的业务线、环境（应检清单还有编号）在编辑时都能改，保存发出的请求带整行。值班表的 `updateOncallRoster` 入参由「是否启用、备注」两项改为与新增相同的 `OncallRosterPayload`，列表里的启用/停用也带整行。
- 下拉的三处细节（纯函数都在 `patrolConfig.ts`）：编辑时业务线下拉带上这条记录原来所在的、后来停用的业务线（`businessLineFormChoices`），别的停用业务线不给选；环境候选里始终带着这条记录原来的环境，业务线停用或主数据改过环境时改掉了还能选回去；换业务线后新范围仍支持原环境就保留、不支持才退回「全部环境」（`environmentAfterLineChange`），四个面板口径统一（原来信号配置与应检清单是换业务线就重置环境）。
- 表单校验与服务端同一口径：业务线或环境没改就不要求业务线仍启用，通报策略、信号配置、应检清单在业务线后来停用后照常能改内容。值班表的表单增加唯一键的重复校验（原来只有服务端校验）；通报策略编辑时改环境不再自动换级别，只在新增时带出还没配的级别。
- 操作失败的提示：四个面板统一走 `failureMessage`，服务端校验不通过（400）时显示响应体里的原因；原来取的是请求库的错误文案（`Request failed with status code 400`）。信号事件、对账两个面板还是原来的写法，没有改。
- 测试：`tests/patrol-config.test.mjs`、`tests/patrol-check.test.mjs`、`tests/signal-config.test.mjs` 新增 4 项、改写 2 项，全量 `node --test` 在 Node 22.24.0 下 198 项通过，TypeScript 检查与 Vite 构建通过。页面实测用一个临时测试页把四个面板挂起来、接口在页面内模拟，在内置浏览器里逐项操作通过（新增「全部业务线 / PROD」的值班人、编辑停用业务线上的记录、重复被表单拦住、服务端拒绝的原因能显示、换业务线保留环境等），测完已删除测试页；没有连真实后端联调。发布时前端要随后端一起发：旧页面在值班表上启用/停用的请求不带整行，新后端会按参数校验拒绝，刷新后恢复。

## 2026-12-20 登录后页面枢纽风格与经典风格切换（REQ-447e8c6a）

登录后的页面有「枢纽」「经典」两套皮肤，顶栏右侧切换，默认枢纽。经典就是仓库原来的样式，一条没改；枢纽的每条规则都以 `html[data-style='hub']` 开头，`<html>` 没有这个属性时全部不命中。规格见后端 REQ-447e8c6a，设计稿在后端仓库 `原型/WorkHub登录后页面-设计稿.html`。

- 开关在哪：`<html>` 上的 `data-style` 属性，值是 `hub` 或 `classic`；偏好存在浏览器本地 `localStorage` 的 `workhub_ui_style`，没有存过、存的不是这两个值之一、或读不到存储时按枢纽。只有登录后的页面（布局路由及其子路由，布局路由带 `meta: { shell: true }`）带这个属性；登录页、企微回调页、MCP 授权页不带，外观与改动前一致。
- 怎么接的：`src/uiStyle.ts` 是纯逻辑（读写偏好、写属性、判断是不是外壳路由、监听跨页签的 `storage` 事件），`src/stores/uiStyle.ts` 是 Pinia 里的当前风格（`style`、`isHub`、`setStyle`），`src/main.ts` 在路由每次切换后同步属性。`index.html` 里有一段不打包的内联脚本，排在应用脚本之前，按同一个存储键和同一份独立页面正则（`STANDALONE_PATH_PATTERN`）先把属性写好，刷新时不会先出一种风格再变成另一种。
- 样式在哪：`src/styles/hub/`。入口 `index.css` 按固定顺序引入 `base`（令牌、Element Plus 变量、两个页面共用的枢纽专有组件）→ `shell`（侧栏、顶栏、切换控件）→ `overlays`（抽屉、弹窗、消息提示）→ `dashboard` → `intake-list`。`main.ts` 先引 Element Plus 的样式，再引 `assets/main.css`，最后引枢纽样式。
- 写枢纽样式的约定：
  - 枢纽的规则一律写在 `src/styles/hub/`，每条以 `html[data-style='hub']` 开头（`tests/ui-style.test.mjs` 逐条核对），不要在各组件的 scoped 样式里写风格分支，也不要改 `assets/main.css` 里经典的全局样式。
  - 颜色、圆角、时长用 `base.css` 里的 `--wh-*` 令牌，不写新的色值。要覆盖 Element Plus 时优先改它的变量（整包引入，变量默认声明在 `:root`）；变量不够用再写选择器，Element Plus 写死了颜色的地方（例如下拉框聚焦态）只能用选择器盖。
  - 加了前缀后，同名选择器的特异性比 scoped 样式高；Element Plus 里特异性很高的规则（例如纵向菜单项的左内边距）要 `!important` 才能盖住，用到时写清原因。
  - 只在枢纽下才出现的元素（页标题、错误面板、无结果提示、指标卡的比例线、线框铃铛）在模板里用 `v-if="uiStyle.isHub"` 渲染，样式按「枢纽专有组件」写在 `base.css`。
  - 两种风格都要的元素不要改结构：经典下多出的属性一律不生效（例如 `v-show` 为真时不输出 style，`element-loading-text` 传 `undefined` 时不出属性），这样经典才能和改动前逐像素一致。
- 随风格变化的行为：枢纽下，工作台和需求清单加载失败时用页内错误面板加「重试」，不弹消息提示；需求清单筛选没有结果时给出「清空筛选」；个人信息、修改密码弹窗把校验结果写在出错的字段下面并把焦点移过去。经典下这些都是原来的消息提示。切换风格不刷新页面，筛选条件、页码、滚动位置和已打开的页签都保留；其它页签通过 `storage` 事件跟着变。
- 新增登录后的页面：不用为皮肤做任何事，页面自动得到枢纽的基础皮肤（Element Plus 的按钮、输入框、下拉、表格、分页、弹窗、消息提示，以及页面底色和 `.page-card`）。要按设计稿细调某个页面，在 `src/styles/hub/` 里加一个文件、规则限定在页面根节点的类名之下，加进 `index.css` 的引入列表，并同步更新测试里的文件列表与顺序。
- 新增独立页面（不套外壳的页面，例如新的授权页）要同步改两处并保持一致：`index.html` 内联脚本里的路径正则，和 `src/uiStyle.ts` 的 `STANDALONE_PATH_PATTERN`。`tests/ui-style.test.mjs` 核对内联脚本用的存储键、属性名和正则来源与 `uiStyle.ts` 一致。
- 范围：枢纽下只有外壳、工作台、需求清单的列表部分按设计稿细调；其余页面只换基础皮肤，页面自己写的样式不改；需求清单的详情抽屉与各弹窗只跟随 Element Plus 的基础皮肤。
- 测试：`tests/ui-style.test.mjs` 8 项，覆盖偏好的归一、读写、属性应用、独立页面判断、接入点一致性和「枢纽样式逐条挂在 `html[data-style='hub']` 之下」。全量 `node --test tests/*.test.mjs` 在 Node 22.22.0 下 194 项通过（Node 18.20.8 下新增的这个文件单独可以跑）；`npm run build` 的 TypeScript 检查 0 错误。

## 2026-12-21 业务线展示统一为名称（编码）（REQ-a4dda753）

需求发起人提出页面、报告、巡检里涉及业务线的地方只写编码看不懂，要求统一成「业务线名称（业务线编码）」。规格、证据与后端的对应改动见后端仓库 REQ-a4dda753，这里只记前端的约定。

- 写法只有一个来源：`src/constants/businessLine.ts` 的 `businessLineLabel(code, name)`。有名称时是「名称（编码）」（全角括号、中间没有空格，例如「保费分期（BL000001）」）；名称为空、名称与编码相同、或对照里没有这个编码时只写编码；`*` 写「全部业务线」。常量 `ALL_BUSINESS_LINES`、`ALL_BUSINESS_LINES_LABEL` 也在这里。`src/views/ops/patrol/patrolConfig.ts` 原样再导出这三个名字，四个巡检面板不用改。
- 这个函数只管写法、不取名称。名称来自接口（通知、MCP 二次授权、函数调用审计的响应带 `businessLineName`；工作台进度报告的需求带 `businessLineCode`）或本页已经加载的选项（`fetchProjectGroups`、`fetchAgentOptions` 等）。不要为了显示另起接口取名称，也不要在组件里自己再拼一遍「名称（编码）」。
- 范围文字（业务线加环境）用 `src/views/agent/agentOrganization.ts` 的 `scopeText(code, env, lines)`，名称对照由调用方传入，取不到时是「编码/环境」。全站只有这一种写法（业务线与环境之间是不带空格的「/」），与后端工位指引的范围文字一致，不要再加改分隔的参数。
- 只改给人看的文字。表单项、下拉与单选的值、路由参数 `businessLineCode`、请求参数、去重用的键仍然是编码（`scopeKey`、`scopesFromKeys` 不变）；选项文字是「名称（编码）」加原有的后半段（GitLab 组、项目数、环境）。
- 下拉里如果用了自定义插槽，插槽里的文字要一起改，只改 `label` 的话展开后看不到变化。
- 列宽：写「名称（编码）」的列不要用固定的 `width`，用 `min-width` 留出余地（支付绑定表的「业务」列最小 190，MCP 二次授权表的「业务线 / 环境」列最小 240），否则文字会被截断或折成两行。
- 测试：`tests/business-line.test.mjs` 核对写法表、再导出与范围文字，与后端 `BusinessLineLabelsTest` 是同一组用例，改写法时两边一起改。`agentOrganization.ts`、`iterationTicket.ts`、`patrolConfig.ts` 在运行时依赖 `constants/businessLine`，加载它们的测试要用能跟随相对导入的 `tests/load-ts-module.mjs`。
- 关系不限业务线、但对方自己的授权范围有限时，写「不限业务线：范围」，不要用括号把范围包起来（范围里已经有一层括号）。名称与编码分两行显示的几处（服务监测与账务监测的列表）保留原版式。

## 2026-12-21 巡检中心（REQ-8537152e v1.16）

问题驾驶舱从工单中心页头的入口移到「Agent团队」下，成为独立菜单并改名「巡检中心」。页面内容、统计口径、接口路径与下钻都不变；规格见后端仓库 REQ-8537152e 的 Proposal §16 与 Design §20。

- 位置与权限：菜单「巡检中心」由后端迁移写入（权限码 `agent:patrol-center:view`，路由 `/agents/patrol-center`，排在「信号配置」之后），现在能看工单中心的角色由迁移自动补上这个菜单。两个查询接口（`/api/iteration-tickets/dashboard/overview`、`/trend`）有工单中心的查看权限或新菜单权限都能读。
- 页面：仍是 `src/views/intake/PatrolDashboardView.vue`，路由 `/agents/patrol-center`（`agent-patrol-center`，写在 `agents/:agentId` 之前），标题改为「巡检中心」，去掉页头的「返回工单中心」（不再是工单中心的子页）。规格原定把文件移到 `views/agent/AgentPatrolCenterView.vue`，实施时主检出里另一项未提交的工作（REQ-a4dda753）刚改过这个文件，挪走会让它后续按原路径的修改落空，所以留在原处，等那项工作提交后再移。纯逻辑 `src/views/intake/patrolDashboard.ts` 不动：`severityTone` 被通报策略面板共用，`drillQuery` 是下钻到工单中心的参数。
- 工单中心：页头的「问题驾驶舱」按钮去掉，接收下钻参数的逻辑不变；点「巡检中心」的级别卡片仍然带着筛选与级别进工单中心。
- 旧地址：`/demands/tickets/dashboard` 重定向到 `/agents/patrol-center`。
- 侧边栏：菜单由后端下发，前端没有对应路由的菜单不显示、目录不留空（`menuTree.ts`），所以后端先发布、前端未发布时这个菜单不出现，驾驶舱照旧从工单中心页头进入。
- 测试：`tests/agent-patrol-pages.test.mjs` 新增 1 项（路由位置、组件与权限码、旧地址重定向、两处入口去掉、页面标题），`tests/menu-tree.test.mjs` 的迁移后菜单树加上「巡检中心」并新增 1 项（只有巡检中心时目录照常，没有路由时不显示也不留空目录），`tests/patrol-dashboard.test.mjs` 没改。全量 `node --test tests/*.test.mjs` 在 Node 22.24.0 下 206 项通过，`vue-tsc --noEmit -p tsconfig.app.json`、`tsc --noEmit -p tsconfig.node.json` 与 `vite build` 通过。
- 发布顺序：后端先行（迁移建菜单、接口接受新权限），再发布前端，两边一起发也可以。前端先发而后端未发时，新路由要的权限点还不存在，所有账号进「巡检中心」都落到无权限页，旧地址跳过去也一样，而工单中心页头的入口已经去掉，这期间没有人能进这个页面。开发服务的前端读主检出，后端重启、迁移执行之前也是这样。
- 没有在页面上实测：菜单要等后端重启、迁移在开发库执行之后才出现。

## 2026-12-22 数字员工配置简化为通用员工（REQ-33693caf）

创建与配置数字员工共用表单，包含名称、岗位（可选）、业务线（可选）、描述、模型和推理强度。规格见后端仓库 REQ-33693caf 的 Proposal、Design、Tasks（v2.3）。数字员工与巡检是两个体系，预警级别、预警方式、预警机器人、并行轮次已从数字员工上删除，巡检的通报由巡检的通报策略决定。

- 模型和推理强度联动。表单打开时通过 `GET /api/agents/configuration-models` 读取模型目录，编辑时附带 `agentId`，手动刷新传 `forceRefresh=true`。服务端按模型名合并可用档位，表单只展示模型名。新建不预选模型，切换模型时选取其默认档位，默认档位不可用时取首个可用值，无档位时显示“默认”并禁用强度下拉。
- 目录只展示当前员工的最新请求结果。部分失败、没有可用模型或历史设置不可用时提示，刷新不会覆盖用户已选的值。已选组合在刷新后不可用时提示重新选择。
- 业务线：多选、可搜索、可清空，选项由 `businessLineScopeOptions(options.scopes)` 展开——启用业务线的每个环境一项，值是「业务线编码/环境」，显示「名称（编码） / 环境」。表单用 `agentPresentation.ts` 的 `scopeKey`、`scopesFromKeys` 在下拉值与 `configuration.scopes` 之间换算，数据结构不变。留空提交 `[]`，后端口径是不限。员工原有的业务线已不在选项里（业务线停用）时保留并原样回传，下拉里显示编码。创建表单、配置页和组织关系页统一使用「业务线」这一名称。
- 保存请求体沿用 `{ expectedVersion, configuration }`。新建或主动修改模型或强度时，`providerConfigId` 传 null，`model` 传模型展示名，`reasoningLevel` 传所选档位或无档位时的 null。后端按组合匹配，优先原可用接入，否则选满足条件的最小接入 ID。编辑未改模型设置时原样提交这三个字段，保留旧员工的完整模型标识或继承行为。
- 岗位：下拉可搜索、可清空，选项是 `AgentOptions.positions`（后端从岗位字典 `agentPosition` 返回，旧版后端不返回时按空数组处理），提交到 `configuration.position`。岗位不在字典里（已停用或删除）时显示编码并原样回传。列表的「岗位」列用 `positionLabel(code, positions)` 翻成名称，未设置显示「—」。
- 测试见 `tests/agent-model-choice.test.mjs`，覆盖联动、刷新后的可用性校验、保存时的原值保留与自动匹配、岗位、业务线和列表列名。
- 先发布提供模型目录、自动匹配及推理强度支持的后端，再发布前端。
- v2.0 的页面实测只起了前端开发服务，接口在页面内替换成固定数据，保存请求只核对了请求体、没有发出（本机没有启动后端：它连的是和生产共用的运行库）。岗位字典的实际选项、保存后的落库结果、工位指引里的岗位说明段和迁移结果要等后端重启、迁移执行之后再核对。

## 2026-12-23 巡检分级与处置（REQ-8537152e v1.17 A 批）

巡检中心沿用原菜单。业务线和环境来自只读的 `GET /api/iteration-tickets/dashboard/options`，只需巡检中心或工单查看权限。级别及合计卡片下钻、信号的工单链接仍需 `demand:ticket:view`。工单选项中的人员和构建绑定只由工单中心加载。

- 概览与清单共用业务线、环境和来源条件。下钻再带级别、`openOnly=true` 和 `includeReleased`。默认排除已关闭与已上线。清单可逐项去掉标签，切换状态只限制当前页结果，重置和浏览器返回都以地址栏为准。旧链接未传 `openOnly` 时列出全部状态。
- 工单详情展示首次发现时间和依据、初始与历史最高级别。没有可信首见时间的旧数据注明估算。归属明确的巡检单禁止直接调低级别。待上线复查通过不显示原环境恢复。
- 信号事件支持多选状态，默认勾选除已处理外的五项状态，清空后查全部。列表只显示业务线，详情保留环境、复现次数和派发原因。新增或复现后再次出现进入活跃。活跃、激增、回落按当前阶段分别筛选。停止后保留前序记录与复现次数，不再等待派发。核实结论与工单同列，派发单列。处置列在处理前展示巡检进度，处理后展示最终处置方式。已标噪声是处置方式，只涉及同一业务线、环境和指纹。
- ELK 由有更新权限的用户填写说明并确认已解决，或由关联工单确认解决、上线复查通过后停止。调度任务、采集和服务状态按恢复证据停止。巡检工单优先指派给核实的代码提交人，已有指派保持不变。

## 2026-12-23 巡检分级与处置（REQ-8537152e v1.17 B、C 批开发）

- 通报策略的 P0 至 P3 仅作级别标签。列表、新增或编辑表单中的选中项与下拉选项均不在悬浮或聚焦时展示通用策略。信号和工单的级别提示仅说明本条记录，完整规则由用户点击「分级标准」查阅。
- 信号事件和工单中心共用 `SeverityBadge.vue`，展示当前级别生效时的规则编号和命中事实。处置列表按事件或工单过滤时及详情返回 `severityBasis`，工单按页调用 `GET /ops/patrol-assessments/ticket-severities?ticketIds=…`，每次最多 100 个。已有工单摘要可解释旧版来源，不从日志推测规则。信号优先本轮确认级别，缺失时仅显示有权查看且业务线、环境、指纹一致的直接关联工单级别，带“工单”标识。
- 巡检中心保留原菜单。具备处置明细权限的用户可切换“待处理”和“工单统计”。前者以处置为单位，后者以工单为单位，服务端按业务线、环境与身份限制数据。工单列表下钻带上范围、性质、处置状态、超时、级别、已上线选项和统计时刻。
- 信号、工单和队列复用处置抽屉。只显示服务端返回的允许动作，操作携带处置版本及独立请求号。审批、终止、复查和恢复等写操作须明确确认。后端再次校验权限与证据。旧工单继续使用原接口。
- 试算只调用只读接口。前端不计算等级和行动时限，报告原建议与当次决定分别展示。策略范围、角色、日历、渠道缺项以服务端为准。

### v1.17 实现与权限边界

`src/views/ops/patrol/PatrolQueue.vue` 加载待办、时限与运行指标。列表、信号详情和工单详情共用 `PatrolAssessmentDrawer.vue`。证据状态、原建议、临时预警、已核实等级分别展示。信号页按当前页事件 ID 批量关联，处置入口独立于事件详情。投递区分通知类型、渠道、目标、尝试次数和回执。

`PatrolPreviewDialog.vue` 支持直接试算及按轮次回放。`PatrolRiskForm.vue` 同时用于补证。`PatrolActionDialog.vue` 只提交当前动作的允许字段，成功后刷新。发生请求冲突时提示重新核对版本。`src/types/patrol-assessment.ts` 对应后端 `/api/ops/patrol-assessments`。处置操作受服务端登录主体、角色、范围、原环境复查和版本校验约束。

迁移期保留 v2 和旧工单入口。新建 P3 工单按返回的可用环境限制。关停自动动作期间保留已接管记录和历史级别，禁止把 P3 改写为 P2。

## 2026-12-24 需求单新建与工作流（REQ-d4ba7da5）

需求管理下新增「我的需求单」（`/demands/my-requests`，`intake:request:view`）和「待我审批」（`/demands/pending-approvals`，`intake:approval:view`），系统管理下新增「需求审批流配置」（`/system/intake-flow`，`intake:flow:manage`）。菜单由后端下发。类型与接口在 `src/types/intake-request.ts`、`src/types/intake-flow.ts`、`src/api/intake-request.ts`、`src/api/intake-flow.ts`。

- 需求清单的录入弹窗（`IntakeListView.vue`）去掉「手工录入」，改为「新建需求单」「企微审批」两个页签，新建表单是 `IntakeRequestCreatePanel.vue`。没有需求录入权限的账号只看得到企微审批，且只列自己是审批人的单（服务端返回 `restricted`）。「我的需求单」页头也有「新建需求单」入口：只有提出人角色、进不了需求清单的账号从这里提单。
- 两个列表页共用 `IntakeRequestTable.vue` 与 `IntakeRequestListState.ts`；详情、审批、重新提交是 `IntakeRequestDetailDialog.vue`、`IntakeRequestDecisionDialog.vue`、`IntakeRequestResubmitDialog.vue`。列表行的按钮只是入口，点开后以详情返回的 `allowedActions` 为准，详情里的按钮严格按 `allowedActions`。
- 需求单相关时间用 `intakeRequests.ts` 的 `formatRequestTime`，按需求域的本地时间原样显示。数字员工域的 `localTime` 把值当成 UTC 再换算，会多出 8 小时，这里不能用。
- 需求清单的阶段按钮按接口返回的 `stageActions`（`intakeStageActions.ts`）亮或灰，悬停写明当前由谁处理；回退、暂停、关闭按各自的处理人（`actionHandlers`）提示。后端不带 `stageActions` 时退回原行为。
- 站内信带 `targetPath` 时整条可点（`AppLayout.vue`），跳转并标已读。带 `?requestId=` 进入「我的需求单」「待我审批」会直接打开详情，关闭后清掉参数。
- 测试：`tests/intake-request.test.mjs` 19 项、`tests/intake-request-time.test.mjs` 3 项、`tests/intake-request-form.test.mjs` 9 项、`tests/intake-flow.test.mjs` 14 项、`tests/intake-stage-actions.test.mjs` 6 项。全量 `node --test tests/*.test.mjs` 300 项通过，`vue-tsc --noEmit -p tsconfig.app.json`、`tsc --noEmit -p tsconfig.node.json` 与 `vite build` 通过。
- 页面实测（2026-12-24，开发库，cairui 账号）：菜单、我的需求单的列表、详情、新建、撤回，待我审批与我已处理的，审批弹窗（驳回意见必填），站内信跳转，需求清单的录入弹窗与置灰的阶段按钮都走通了。没有在页面上验证：审批流配置页（要管理员）、只有提出人角色的账号、研发负责人视角的阶段按钮。
- 先发布后端（迁移建菜单与权限、新接口），再发布前端。前端先发而后端未发时，新路由要的权限点还不存在，所有账号进这两个菜单都会落到无权限页，录入弹窗里的「新建需求单」页签提交会失败。

## 2026-12-25 页面卡片内边距补齐（全站排查）

`.page-card` 只画边框、圆角和底色，不留内边距，各页在自己的根类里补。巡检团队的四个外壳页（值班与责任表、通报策略、信号事件、信号配置）搬出系统预警时只有一层 `page-card`，系统预警、Function Call、Job 管理三个页面的根类也一直没有内边距，页签、筛选和表格贴着卡片左上角的边线。按登录后的全部路由量过一遍，同类的一共 7 个页面，统一补 24px，与设计稿的卡片（`.card { padding: 24px }`）和其余页面一致：补完后页签文字与筛选标签距卡片边线 24px，表格首列文字 36px，和「登录日志」这类页签在顶部的页面相同。

- 外壳页：`AgentOncallView.vue`、`AgentNotifyPolicyView.vue`、`AgentSignalIncidentView.vue`、`AgentSignalConfigView.vue` 的根节点改为 `class="page-card page-card--padded"`。这个类定义在 `src/assets/main.css`，给只多一层外壳、没有自己根类样式的页面用，枢纽风格不改它的内边距。
- 有根类样式的页面照旧在根类里写：`.system-alert-page`、`.function-call-page`、`.job-admin-page` 加 `padding: 24px`。
- 新增页面时，卡片里直接放页签、筛选或表格的，在根类里写 `padding`，或者加 `.page-card--padded`；自己画外框的页面（对话页 `.agent-chat`、需求看板、登录面板）不受影响。`tests/page-card-inset.test.mjs` 核对这 7 个页面。
- 验证（2026-12-25，本地开发服务器接只返回空数据的桩接口，枢纽与经典两种风格）：46 个外壳路由逐个量卡片内边距与首行内容的位置，这 7 个页面修复前内容距卡片左边 1px、修复后 25px（24px 内边距加 1px 边框），其余带卡片的页面 23–25px；页签、标题、筛选标签相对最近一层带边框或底色的容器都没有贴边的（权限管理里带边框的权限矩阵不算，它的单元格自带内边距）。1280px 宽度下 7 个页面没有横向溢出。没有用真实数据验证表格有行时的样子。

## 2026-12-27 巡检菜单与部门查看权限（REQ-a146f2e2）

「运维」按顺序容纳服务监测、业务监测、系统预警、值班与责任表、通报策略、信号事件、信号配置、巡检中心和工单中心。值班与责任表至巡检中心沿用原有 `/agents/` 路径和查看权限码。工单中心保留 `/demands/tickets`。旧通知、收藏和工单中心原驾驶舱的跳转保持有效。

研发巡检查看角色可见 Agent团队的数字员工、组织关系，以及运维下的五个巡检页面和工单中心。上级目录本身不授予子页。此角色不含监测预警、配置编辑或工单处理权限。账号已有角色继续按并集生效。

`/ops` 和 `/demands` 在登录资料加载后，从后端菜单里选择本端存在且有权限的首个子页，保留查询参数和锚点，无可用页面转 403。直接进入任意叶子地址仍按该页权限校验。

「账号管理」先从现有分页接口显示账号与本地企微镜像。对已绑定、启用且没有镜像的当前页账号，异步访问 `GET /api/system/users/wecom-profiles?ids=...`，只传 WorkHub 账号主键。服务端再次核对账号和关联，返回可确认在职的成员资料。前端按企微成员 ID 合并部门、职位与在职状态。切页、解绑、已有镜像或企微不可用时保留已有账号信息，只有绑定关系时显示“已关联”。该接口沿用账号查看权限，不授予全量同步权限，不向通讯录写入。

登录资料的 `mustChangePassword` 为真时，进入工作台打开已有改密弹窗。用户可以关闭提醒，接口鉴权和日常改密规则保持不变。数字员工沿用现有 `agent:view` 的本人名下 Agent 创建能力，管理其他归属人的 Agent 仍需 `agent:manage`。

## 2026-12-27 同指纹事件与发生历史（REQ-fb02c8d5）

运维的信号事件按同一业务线、环境、指纹展示。后端在计数和分页之前选择当前轮次，再用当前阶段筛选。列表以 `summary.eventId` 标识事件，展示累计次数和本轮峰值。详情列出本轮信号、最早出现时间和累计轮数，点击历史记录可看对应的日志、处置和工单。权限不足时不展示工单入口。并入记录只能查看，不属于处置筛选项。

详情和写操作仍使用轮次 `id`。旧链接保持原轮次，`summary.latestIncidentId` 提供返回入口。详情自带前 20 条此前记录，后续使用同权限的 `GET /api/ops/signal-incidents/{id}/history?page=N`。较早后端缺少摘要时沿用原有单轮显示。

### 生产巡检分级标准 R1.2（2026-12-28）

通报策略、信号事件和工单中心共用 `ProductionSeverityGuide.vue`，按级别、规则编号或关键词检索 39 条生产规则并查看非任务风险矩阵。标准见 `workhub-server/docs/研发规范/生产巡检分级判定规则.md`，规则文案在 `productionSeverity.ts`。运行 `node --test tests/production-severity.test.mjs` 时，同级检出两仓会逐条比对文档和页面。`POLICY_GRADE_RULES` 只保留非任务风险的时间、概率边界。

P0-04 按作业实际职责和失败步骤判断。直接承担出账、结算、交易等关键业务的 XXL-JOB 该执行未执行、执行异常，或作业处理资金时已证实资金异常，首次确认即 P0。仅对账监控、统计、文件下载解析、通知或 EAS 财务制证失败均不直接命中。排除说明不参与正向检索。单个生产服务实例非计划宕机至少 P1。查阅标准不触发试算、通知或数据修改，原有权限与服务端自动分级版本保持不变。

### 运维工单与信号趋势

工单中心页头仅保留标题。列表不再显示阶段统计条和单独的刷新按钮，表格仍保留当前阶段。筛选栏末尾依次为「查询」「重置」「新建工单」「分级标准」，空间不足时换行。新建按钮仅对有 `demand:ticket:create` 权限的账号可见。

工单中心沿用 `demand:ticket:view`。普通入口和重置默认当前开发人员、未关闭且包含已上线。看板下钻和工单直达沿用链接条件。标题与来源分列，来源不带环境。巡检工单详情依次展示问题现象、实际影响、根因分析、修复建议和关键证据。各节保留原有换行，长文不折叠。下方仍按时限与升级、复查、巡检与负责人、开发测试验收上线明细、流转记录五个标签查看。

实际影响为巡检详情只读字段 `impactSummary`，来自当前关联报告的同一项发现。页面保留经核实的影响范围和无影响结论。旧接口缺少字段、证据不足或只有预测时显示「待核实」。不从告警次数、金额或判级推算业务后果。其他来源的工单沿用原有栏目，编辑表单不提交此字段。

阅读时，`ticketAnalysisText` 从历史证据中提取可读结论，隐藏查询来源、环境代号、库表字段和原始查询片段。级别提示中的问题摘要沿用同一处理。问题现象缺失时用处理过的标题兜底，跳过空白及重复小节，全部为空时提示「暂无可展示的分析内容」。编辑表单使用原始字段，展示处理不回写工单或报告。

信号列表的处置栏按事件状态显示当前巡检进度或最终方式。「核实安排」说明巡检数字员工本轮的核实次数及等待情况，和工单负责人分开。详情只显示业务线名称，纠正归并规则只影响后续信号。

点击「活跃变化 → 查看」时请求 `/ops/signal-incidents/{id}/trend`。折线按时间段统计异常次数，覆盖所选轮次及此前同范围、同指纹的明细。旧登记时间晚于首批信号、缺少处理时间或明细计数与累计不一致时分别说明。支持指针悬停和方向键查看时段读数。
