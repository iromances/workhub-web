# WorkHub 前端指引

`workhub-web` 使用 Vue 3、TypeScript、Vite、Pinia 和 Element Plus，后端位于同级目录 `../workhub-server`。

## 按任务查阅

从用户指定的文件或页面开始，沿实际调用关系读取相关代码与测试。只在需要补充规则时查下表对应章节，信息足够即可停止。已实现的行为以当前代码和验证结果为准，遇到与已确认需求不一致的地方要指出差异。

| 任务 | 从哪里开始 | 何时补查 |
| --- | --- | --- |
| 查找页面、修改交互或样式 | 已知组件直接打开，否则从[路由](src/router/index.ts)定位 `src/views/` | 涉及导航或访问控制时查[菜单组装](src/layouts/menuTree.ts)、[布局](src/layouts/AppLayout.vue)和[登录态](src/stores/auth.ts) |
| 调整角色授权、菜单或按钮 | 从 `src/views/system/PermissionManagementView.vue`、同目录 `permissionManagement.ts` 和后端权限接口开始 | 查[角色与权限管理](docs/frontend-architecture.md#角色与权限管理) |
| 修改接口或状态 | 核对 `src/api/`、`src/types/` 和后端对应接口 | 分层或契约有变时查[状态分层](docs/frontend-architecture.md#5-前端状态分层)或[API 契约](docs/frontend-architecture.md#7-api-契约原则) |
| 调整工作项规则 | 查项目宪章的[对象模型](docs/project-charter.md#4-统一对象模型)或[生命周期](docs/project-charter.md#5-生命周期基线) | 扩展业务范围前核对[变更约束](docs/project-charter.md#8-防飘逸约束) |
| 修改数字员工或监测页面 | 从 `src/views/agent/` 或 `src/views/ops/` 定位具体功能 | 监测详情查[交互约定](docs/frontend-architecture.md#布局与业务监测详情)，任务授权或发布审核查[项目宪章](docs/project-charter.md)的“Agent 工作台扩展” |
| 核对范围、排期或验收 | 查[实施路线](docs/implementation-roadmap.md)中对应的里程碑或验收条目 | 前后端共用的正式需求按 `../workhub-server/AGENTS.md` 定位已有规格 |
| 本地启动或代理排查 | 查[启动方式](README.md#启动方式) | 端口或代理有差异时核对 [Vite 配置](vite.config.ts) |

## 业务边界

- 外部来源的工作项先进入待整理箱。AI 仅生成草稿，经人工确认后才创建正式工作项。每个工作项（含运维事项）必须归属项目，初始状态为“待澄清”，“待整理”仅用于收件箱和草稿。
- 状态流转、指派、转版本和转迭代使用专门动作或接口。数字员工任务独立于工作项，测试发布和生产上线须经人工审核。
- 第三方服务统一经后端 API 访问。高风险操作要有明确确认交互。
- 新增工作项类型、改变主状态、引入审批流、权限流、组织流或基础设施前，先更新受影响的规范。核心页面、全局交互、对象模型或验收计划有变时，同步维护对应章节。

## 实现与验证

- 新页面保持信息紧凑、筛选清晰、操作入口明确。沿用 `<script setup lang="ts">` 和 `@/`，按业务域组织代码。页面局部状态留在组件中，跨页共享状态再放入 Pinia。字段以实际接口契约为准，复杂逻辑移出模板。
- 优先运行改动附近的测试。数字员工报告渲染可用 `node --test tests/*.test.mjs`，结构化报告测试依赖同级后端的样例文件。
- 较大改动交付前运行 `npm run build` 并手工验证受影响页面。说明改动范围、实际验证结果及未验证项。未经授权不安装依赖。
