# 第22章 Web 客户端

## 本章覆盖的包

`client/` 组共 80 个包，全部列在下表；标 ★ 的在后面展开。

| 包目录 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `web` ★ | — | 911 | 浏览器启动内核：静态模块表、Cordis Loader、无框架启动页，以及交给渲染器的挂载点 |
| `modules` ★ | `ctx.clientModules`（node 半边）、`ctx.modules`（browser 半边） | 3886 | 客户端模块系统：node 半边扫描 `dsh.client` 组合出 `__DSH_BOOT__` 并服务 bundle，browser 半边按需物化 |
| `connection` ★ | `ctx.connection` | 2312 | 浏览器与 Host 之间的认证 RPC 传输、连接代际与重连 |
| `remote-connection` ★ | `ctx.remoteConnection` | 3370 | 扫码登录、私有登录链接、owner 批准的浏览器配对 |
| `resources` ★ | `ctx.resources` | 371 | 统一资源模型：协议 provider 把 URL 地址变成活值，组件用 `useResource` 读 |
| `store` ★ | — | 427 | 无 React 的可观察与快照 store 原语，共享 Zustand/Immer 引擎 |
| `config` | `ctx.config`（由 `modules` 提供） | 59 | 浏览器侧同步插件配置的类型，仅类型无运行时代码 |
| `locale` | `ctx.locale` | 1280 | 语言偏好、可扩展语言目录、浏览器兜底与内建词典 |
| `hmr` | `ctx.pluginEvents`（node 半边） | 387 | 把客户端插件图与重建后的 bundle 通过认证 Remote 流送到页面 |
| `shortcuts` | `ctx.shortcuts` | 1255 | 应用级键盘命令注册与物理按键路由 |
| `script-realm` | `ctx.scriptRealms` | 143 | 直接引用式脚本环境与 Cordis 拥有的 provider 注册 |
| `script-realm-iframe` | — | 189 | 可选的 iframe ScriptRealm provider |
| `file-upload` | `ctx.fileUpload` | 975 | 按 Session 寻址的浏览器文件上传、流式接收与暂存凭据 |
| `product-analytics` | `ctx.productAnalytics` | 495 | Desktop 产品事件采集与认证的 Host 上报 |
| `ui-slots` ★ | —（引擎，由 `ui-renderer` 装成 `ctx.slots`） | 2057 | 槽注册纯核心：类型化 Slot 与可复用 Component Factory、派生 props、store 座位 |
| `ui-renderer` ★ | `ctx.slots`、`ctx.uiRenderer` | 3296 | React 槽绑定、唯一的 `useSyncExternalStore` 适配点、组装后的应用根 |
| `ui-conversation` ★ | `ctx.conversation`、`ctx.uiConversation` | 18636 | 目标中立的 Conversation 组装、外壳、输入区、队列与视图导航 |
| `ui-chat` ★ | —（其 `chatFileMentions` 槽位道具由 `ui-deliverables` 提供） | 17355 | Chat 目标：Node 定义、渲染器、详情面 |
| `ui-tool` ★ | —（实用 `userQuestionPanels`，由 `ui-user-questions` 提供） | 5526 | Tool 调用树渲染与按工具名分派的呈现槽 |
| `ui-trajectory` ★ | （node 半边 `ctx.sessionToolResults`） | 11306 | Trajectory 事件台账与时间总览，带实时工具结果检视 |
| `ui-layout` ★ | `ctx.layout` | 1113 | 三栏 AppFrame、拖拽把手与观看状态服务 |
| `ui-sidebar` ★ | —（`sidebar` 槽位拥有者） | 1289 | 侧栏：Session 多级树、搜索、分组、状态点 |
| `ui-primitives` ★ | — | 14325 | 零 Cordis 的纯 React 原子件：控件、图标、Markdown 与 JSON 检视器 |
| `ui-settings` ★ | `ctx.configForms`、`ctx.settingsSchema` | 1122 | 设置域基础插件：共享配置表单与设置槽类型契约 |
| `ui-dockkit` ★ | — | 4594 | 停靠布局套件：可逆操作的 split 树引擎与驱动它的 React 组件 |
| `ui-account-notifications` | — | 583 | 展示账号通知并刷新本地化内容 |
| `ui-action-cards` | `ctx.actionCards` | 501 | 完成回答下方的行动卡：共用卡框、种类正文、以及隐藏提供它们的回答块的那层 |
| `ui-agent-preset` | — | 2509 | Agent preset 界面：后续 session 的默认、本 session 的座位、组合编辑器 |
| `ui-agent-team` | — | 895 | 一个 subagent 树共享的任务板 |
| `ui-approval` | — | 653 | 审批请求接管输入区，坐在作用域化的 Remote 事件瀑布上 |
| `ui-attachment` | — | 957 | 动态附件呈现：输入区、消息图片、trajectory 图片三处槽位 |
| `ui-brand-official` | — | 462 | 官方品牌图形与点击触发的首页背景 |
| `ui-commands` | `ctx.commandUi` | 1855 | 命令面板：全局目录缓存、`/` 来源、三种命令 UI 种类、popupSelect 注册 |
| `ui-connector-account` | `ctx.connectorAccounts` | 960 | 连接器账号面：插件与 MCP 连接器在 Host 注册账号，Plugins 页展示 |
| `ui-context-menu` | `ctx.contextMenus` | 817 | 类型化、可插件扩展的上下文菜单，带捕获目标与共享 Web 呈现 |
| `ui-creation-recommendations` | — | 603 | 个性化页面卡正文：位置选择、创建进度、撤销与恢复 |
| `ui-deliverables` | `ctx.chatFileMentions` | 2649 | 变更文件卡、逐文件对比标签、交付卡与可点开的最终回答文件引用 |
| `ui-directory-picker-browse` | — | 1300 | 应用内目录浏览面：workspace 目录流的拥有者，渲染宿主的列目录与建目录原语 |
| `ui-directory-picker-native` | — | 121 | 原生目录选择面：无渲染的目录流占据者，驱动本机 OS 选择器 |
| `ui-entry-customization` | — | 231 | 自定义左侧栏、对话视图、右侧栏的插件入口，并快速新建插件 |
| `ui-file-actions` | `ctx.fileActions` | 424 | 原始文件保存与图片剪贴板动作，Web 与 Desktop 共用 |
| `ui-file-drag` | `ctx.fileDrag` | 274 | 应用自有的文件拖放传输与本地化失败提示 |
| `ui-goal` | — | 874 | Session 目标面：输入区上方的 GoalBar，读 goal 会话投影 |
| `ui-input-trigger` | `ctx.inputTriggers` | 1853 | 输入触发流水线：`/` 与 `@` 识别、候选菜单、选择路由到注册来源 |
| `ui-jobs` | — | 1035 | Session 面板的后台作业列表，按需流式打开记录面 |
| `ui-message-feedback` | `ctx.feedbackUi` | 1185 | 消息点赞/点踩与反馈对话框，背后是 messageFeedback 与 sessionFeedback 两个 Remote |
| `ui-model-selection` | `ctx.modelDirectories` | 1708 | 在共享模型目录、会话投影与 `session.selectModel` 之上做模型选择 |
| `ui-open-in-app` | — | 1589 | Session 应用子菜单与目录、预览文件的原生打开控件 |
| `ui-permission-presets` | — | 1275 | 权限面：General 里的新会话默认，以及当前会话的 `/permission` 弹层 |
| `ui-plan` | — | 783 | Plan 模式控件、持久的计划卡与侧栏 Markdown 预览 |
| `ui-plugin-manager` | `ctx.pluginChanges`、`ctx.pluginRegistryProbe` | 8160 | 插件管理面板：安装、启停、重试与组合已装插件包 |
| `ui-plugin-market` | — | 2209 | Plugins 页的 Discover 标签：浏览已配置的插件索引并安装其中的 bundle |
| `ui-plugin-recommendations` | — | 535 | 官方插件推荐卡正文，带目录文案与启用 |
| `ui-reference` | — | 871 | Web 统一的 `@file` / `@session` 引用来源 |
| `ui-responsive` | `ctx.uiResponsive` | 77 | 给每个槽组件提供窗口媒体查询答案与移动设备判定 |
| `ui-schedule` | — | 8413 | Host 任务管理页与 Session 提醒目录 |
| `ui-secret-mask` | — | 914 | 把已识别的凭据在发出的用户文本里遮蔽显示 |
| `ui-session` | `ctx.uiSession` | 674 | Session Controller 到 React 与 session 作用域槽位的适配器 |
| `ui-session-panel` | — | 1308 | 从 Session 头部打开的浮动面板，由插件注册的 section 组成 |
| `ui-session-status` | `ctx.uiSession.sessionStatus` | 739 | 客户端 Session 状态表：运行状态、有效待处理交互、已读未读提醒 |
| `ui-settings-account` | `ctx.accountUi` | 3065 | DeepSeek 登录管理与打开 Platform 账单页 |
| `ui-settings-agent-loop` | — | 314 | Plugins 页上 agent-loop 的设置页：并行工具调用上限 |
| `ui-settings-general` | — | 2340 | General 设置节、shell 触发与头部装饰、设置词典、版本化欢迎提示 |
| `ui-settings-models` | — | 6818 | Models 设置与共享的产品引导对话框，建在既有 settings 与 credentials 接合上 |
| `ui-settings-session-log` | — | 212 | General 里控制随 DeepSeek API 请求上传 Session 日志 |
| `ui-settings-shell` | — | 352 | Plugins 页上 shell 执行器的设置页：命令超时与单流输出上限 |
| `ui-settings-subagent` | — | 1350 | Plugins 页上 Subagent 委托的设置页：递归深度、并行容量、默认子代理模型 |
| `ui-settings-web-search` | — | 1466 | Plugins 页上 Web 搜索与抓取的设置页：provider 菜单、结果数、计费说明 |
| `ui-shortcuts` | — | 886 | 键盘快捷键参考、录制与本地偏好编辑 |
| `ui-sidebar-browser` | — | 1814 | 右侧栏的沙箱化 Web 浏览标签 |
| `ui-sidebar-documentpreview` | `ctx.documentPreviews` | 6483 | 可扩展侧栏预览：Office、表格、Markdown、代码、图片、PDF、HTML、纯文本 |
| `ui-sidebar-files` | — | 4058 | 工作区文件页，每个面板一棵工作区目录树，旁边挂停靠与浮动预览 |
| `ui-sidebar-right` | `ctx.sidebarRight`、`ctx.sidebarRightTabs` | 4770 | 右侧栏：停靠面的会话绑定状态、面板与头部展开控制、导航服务 |
| `ui-sidebar-terminal` | — | 1006 | 右侧栏的交互式 shell 标签 |
| `ui-skill` | — | 616 | Web 的技能引用与专用技能工具行 |
| `ui-subagent` | — | 2083 | 子代理会话目录、继续路由 UI 与 `@` 引用来源 |
| `ui-theme` | `ctx.theme` | 1690 | 主题插件：插件加载前的调色板引导、light/dark/system 状态、`--dsw-*` token 与外观设置行 |
| `ui-user-questions` | `ctx.userQuestionPanels` | 2510 | `ask_user_question` 的输入区接管与计划评审呈现 |
| `ui-workflow-run` | — | 921 | 持久 workflow 运行的 Conversation Node 与嵌套成员展开 |
| `ui-workspace` | `ctx.uiWorkspace` | 7240 | 工作区选择插件：一个 WorkspacePicker 注册进侧栏与空状态槽位 |

表里有两处需要说明的偏差。`ui-tool` 的 `userQuestionPanels` 与 `ui-chat` 的 `chatFileMentions` 在机器抽取里挂在它们的名下，但源码里分别是 `ui-user-questions/src/client/index.ts` 与 `ui-deliverables/src/client/index.ts` 调 `provide`，读的时候按提供方算。`ui-conversation` 的 `context`、`key` 是 `SlotMap` 键名与对象字段名，不是服务。`ui-slots` 自己不注册服务：`SlotCore` 是纯引擎，`ui-renderer` 把它装成 `ctx.slots` 并实现渲染契约。

## 一次页面加载的完整链路

```text
浏览器 GET /
 └─ Host: webserver → frontend-static（fallback 座位）
     └─ renderIndex(html, peer)  ← 注入行来自 client/modules 的 webserver/index-inject
         ├─ <script> 内联 __DSH_BOOT_READY__（deferred）
         ├─ <script> 自播的 __DSH_BOOT__（WebBootGraph：rev / release / entries / batches）
         └─ <script src="/plugins/??a/client.js,b/client.js&rev=…">   ← bootstrap 批
最后 <script type="module" src="…/main.ts 的 Vite 入口">

apps/web/src/main.ts  →  new AppWebEntry(#root).run()
 └─ await __DSH_BOOT_READY__
 └─ window.__ModuleLoader__.create({ boot: __DSH_BOOT__, staticModules, ...seams })
     ├─ 模块阶段：静态模块表（React/Cordis/Zod/TanStack/client-store…）
     ├─ 预取 immediately 层（一次 application 批 URL）
     └─ 插件阶段：ctx.plugin(Loader) → loader.internal = modules
         ├─ 每行 loader.create({ name })           一行 = 一个浏览器插件
         ├─ loader.await()                          等整棵树静止
         └─ assertEntriesActive：必需行没起来 → 抛聚合错误
 └─ ctx.uiRenderer.mount(#root)
     ├─ 安装已物化模块的样式，hydrate 无框架启动 DOM
     └─ ctx.slots.renderSlot('root')              唯一一次 context 级根渲染
         └─ ui-layout 的 AppFrame → sidebar / main / rightbar 三个子槽
             └─ ui-conversation → conversation.view → ui-chat / ui-trajectory
                 └─ conversation.chat.node（keyed）→ ui-tool → tool.call.toolview

数据往返（一次调用）：
组件回调（闭包里握着 apply 期的服务）
 → ctx.sessions / ctx.workspaces / 生成的 ctx.remote.<ns> 方法
 → api/gateway 的 Client 半边：生成描述符 → 具体函数，rpcId = Connection 铸造
 → Connection：POST /api（单值）或 /api/remote.mux WebSocket（流）
 → Host WebServer 准入（来源 + 凭据 → Peer）→ Gateway 派发 → 业务服务
 → 结果回到 Connection → 解包（含 multipart 附件）→ 调用方
流式：Host 侧 @Remote({ mode: 'stream' }) → RemoteStreamHandle（iterate + send/end/dispose）
事件：$events 逻辑流 → ctx.remote.$on() → 根 Context 普通事件 / Session Context 瀑布事件
```

## `client/web` — 浏览器启动内核

- **一句话职责**：把 Host 组好的插件图变成一个活着的浏览器应用；它只管三样东西——模块系统、Cordis Loader、无框架启动页。
- **规模**：911 行，12 个源文件；不注册服务。

### 源码结构

| 文件 | 职责 |
|---|---|
| `src/boot.ts` | `AppWebEntry`：模块阶段、启动页、immediately 层预取、darwin 拖拽矩形监视、然后 `bootClient` + `mountClient` |
| `src/boot-client.ts` | `bootClient` / `assertEntriesActive`：挂 Loader、每行建一个 entry、激活审计 |
| `src/mount.ts` | `mountClient`：通过一个 `uiRenderer` 依赖 fiber 交出挂载点 |
| `src/boot-page.ts` | 无框架启动页：转圈、逐行状态、失败呈现 |
| `src/platform.ts` | `PLATFORM_MODULES` / `PRELOADED_CLIENT_EXTERNALS`：隐式外部基线 |
| `src/seed.ts` | 交给 Loader 的静态模块表（shell 自播的那几项） |
| `src/window-drag/` | darwin 应用区域模型与唯一的拖拽矩形监视器 |

### 关键机制

启动分两阶段。**模块阶段**采纳解析器预加载的 bootstrap 批，用 Host 提供的 boot 图构造模块系统，并通过共享的 application 批 URL 预取 `immediately` 层（那个 URL 只执行一次）。**插件阶段**把图里每一行都建成 Loader entry，等全部静止，然后做激活审计。

`__DSH_BOOT_READY__` 是一个 deferred：服务端渲染的索引在 HTML 尾部 resolve 它，所以 `await` 在下一个 microtask 就返回；异步自播（Desktop 走 IPC）在最后一行之后 resolve，失败则 reject 进失败呈现。没有这个全局量说明没人自播这个文档，直接往下走。

`__DSH_TRANSPORT__` 是页面传输的可选预注入：带 `loadBundle` 时模块阶段采纳它作为 bundle 传输，带 `resolveAsset` 时采纳它作为把 `require.asset` 包资源引用映射成 URL 的解析器；显式 `seams` 仍然优先（jsdom 测试就是这条路，因为外部 `<script>` 在测试环境里执行不到页面上下文）。

可选的 `run(onFailure)` 让载体在保留加载页的同时把错误拿到外面呈现；Desktop 用它请求原生恢复。

启动页是纯 DOM 加本地 CSS，字体与颜色跟加载期间到达的主题 token 对齐。`internal/status` 事件驱动一个转圈节点。**失败的行在审计之前不绘制**，因为它可能是可选的。必需行失败时，页面逐个点名每个未激活的行与原因（缺服务、import 失败、激活错误），并标注必需项，而不是留一片白。可选行的失败只在 console 里一条警告，不阻止应用挂载。

必需行清单是写死的八个：`dsh-client-modules`、`dsh-api-session-controller`、`dsh-client-ui-renderer`、`dsh-client-ui-layout`、`dsh-client-ui-session`、`dsh-client-ui-session-status`、`dsh-client-ui-chat`、`dsh-client-ui-sidebar`。图里没有某个必需名字不产生影响；必需行在等待的某个行会让它保持 pending，于是它的失败同样拒绝启动。

`PLATFORM_MODULES` 列出每个动态 bundle 默认交给模块表的外部说明符：shell 自播的 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`，静态客户端库 `client/store`，以及通过各自 `immediately` 行应答的 `ui-slots`、`ui-primitives`、`ui-dockkit`。同一页面里的内建与已装浏览器插件因此拿到同一批模块实例。

模块表不按插件协商版本：shell 提供本包 `package.json` 里声明的版本。要复用这些模块的外部插件必须对准提供了所需说明符与 API 的宿主，并在构建自己的客户端 bundle 时把它们保持 external。

### 与其他包的关系

上游是 `client/modules`（图的格式与模块系统实现）与 `client/connection`（传输钩子）。下游是 `ui-renderer`（拿到挂载点）与 `apps/web` 的 Vite 入口。`client/web` 不是 Loader entry：它的静态 import 播种 `PLATFORM_MODULES` 里那几项。

## `client/modules` — 客户端模块系统

- **一句话职责**：把包 `package.json` 里的 `dsh.client` 声明变成可加载的浏览器 bundle——node 半边扫描并组图，browser 半边按需物化。
- **规模**：3886 行，双面。

### 线的格式：`WebBootGraph`

```ts
interface WebBootEntry {
  /** Entry name == package name. */
  id: string
  url: string
  /** Opaque plugin-artifact revision used for HMR cache busting. */
  rev: string
  inject?: string[]
  immediately?: boolean
  external?: string[]
  config?: SyncedConfigValues
  isolation?: ClientIsolation
}
```

源码：packages/client/modules/src/client/manifest.ts

整张图是 `{ rev, release?, entries, batches }`。`rev` 是 entry 与 batch 描述符的一致性锚；`release` 是本包版本加上客户端构建固定进宿主产物的源码 commit，**不进入**图的 revision。页面只在 Host 提供的是它启动时那一版时才应用图与重建帧；换版本要重载页面。

每行的 `rev` 由文件的 mtime、ctime、size 派生，**不哈希可执行字节**，所以同样的产物在宿主重启后保持同一 revision。

### node 半边

扫描按 Loader entry 名字增量：每次 Cordis `internal/plugin` 发出（fiber 构造或处置）就把该 fiber 的 entry 名标脏；每次非空 flush 枚举一遍所有 Loader entry，按名字索引；激活时播种全部当前名字并同步 flush，之后的通知排队成一个 microtask flush。

`bundle` 路由是 `GET`/`HEAD /plugins/??<pkg-a>/client.js,<pkg-b>/client.js&rev=<rev>`：一段组合脚本，第一次 `GET` 时拼接一次，结尾带一个只含组合查询的 `sourceMappingURL`。每个启动请求 URL 按 UTF-8 字节不超过 3 KiB，切分按更长的 map 形式算。未知或改过的资源列表、缺 revision、陈旧 revision 一律 404，而不是给不同字节，也不让 SPA 回退把 HTML 当 JS 返回；其它方法 405。

### browser 半边

bundle 执行是懒的：跑一个 bundle 只注册工厂，模块副作用在物化时才发生。所以插件在被第一次用到之前什么都不跑。源码里的 `import()` 被 tsdown 拆成 `require.async("./client.<name>.js")`；它的带版本兄弟脚本只在那条表达式执行时才到。一个包内的 chunk 可以互相同步 `require`，注册该 chunk 时把同组的 chunk 作为 `deps` 一起下载并注册。

一个组合 `<script>` 加载失败会再请求一次；加载成功却没注册任何行的组合**不会**重跑（批脚本按序注册，重跑会撞上第一个重复注册）。两种情况之后，每个仍缺的行再走自己那条单资源组合 URL，所以一次失败批最多给每个缺行三次请求，且不打扰它已经注册好的行。

模块系统按行记录最后一次 import 失败（传输、注册、依赖级联、工厂执行），启动审计就按这段文字报每个 entry。

### 与其他包的关系

下游：`client/web`（构造模块系统）、`client/hmr`（把图变更推给页面）、`host/webserver`（`/plugins` 路由与 `webserver/index-inject` 行）、`ui-renderer`（`ctx.modules` 的样式安装）。每个客户端插件包都必须声明 `dsh.client`（`platform: 'web'`、可选的 `inject` 边与 `immediately`、非基线的 `external`）并导出 `./client`。

## `client/connection` — 传输与代际

- **一句话职责**：扛浏览器到 Host 的 Remote 调用、精确 Fetch 响应与连接代际；重连由它负责。
- **规模**：2312 行；`ctx.connection`。

一个代际在它的来源报告 ready 时才可见；来源结束、失败、撤回或显式停止都会先清掉它，再交给 `ConnectionController` 应用重试策略。

`installConnection(ctx, options)` 是唯一的装配入口：页面传 `location`（`interactions` 解析为 `answer`），非页面调用方解析为 `none`。只有会应答的 Client 才把内部 `$events` 逻辑流注册成唯一的代际来源，与有没有 `$on` 监听者无关。Host 在 API Remotes 的来源工厂里挂完全部增量监听，然后先发一条 `{ type: 'ready', clientId, host: { home } }` 再发事件——基线获取因此不可能跑到增量观察前面。

重试是带抖动的指数退避：浏览器报告网络可用时发布 `connecting`，在 50%–100% 抖动下按 500ms、1s、2s、4s、8s、10s 的上限重试，之后一直停在上限直到恢复。每次重试都让 Gateway 换一次物理 WebSocket 并重开 `$events`。握手 pending 3 秒记一条慢宿主警告，15 秒（含等物理 socket 的时间）记就绪超时并中止。

浏览器 `offline` 中止当前工作、发布 `disconnected`、暂停自动重试；下一次 `online` 重置序列并从 500ms 那档重新开始。只有 ready 条目才发布 `connected`。

**信任栅栏**：每个 Remote 方法和 WebSocket 流都要求已认证 Peer。`Host` 必须是 loopback、等于监听器的绑定 IP 字面量（任意端口），或匹配 `trustedHosts`（`host:port` 精确，无端口的条目任意端口）。带上的 HTTP(S) `Origin` 必须命名同一个 authority；`sec-fetch-site: cross-site` 被拒。畸形配置的 authority 让插件加载失败。这套检查防的是 DNS rebinding 与跨站请求，不是身份。

来源拒绝一律 403（连匿名资源与登录路由也一样），可信但未认证的受保护请求 401。

API 表态也在这里：`ctx.connection.admit(request)` 保留来源与凭据检查供其它适配器用；`createPeer({ principal, interactions })` 在调用方 Context 里建 Peer；`peer.principal` 与 RemoteAccess 决定权限，没有 page/API 目的分级。

## `client/remote-connection` — 远程配网

- **一句话职责**：让已登录的 owner 把另一个浏览器带进同一个 Host。
- **规模**：3370 行；`ctx.remoteConnection`，Host 半边要求 `connection`、`connection.authentication`、`credentials`、`webServer`、`webApp`，Client 半边通过 `settings.section` 贡献设置面板。

设置页先给共享的登录指引，再给访问地址卡与扫码登录卡。已登录 owner 可以生成一次性二维码，或复制一条带令牌的 URL 把另一个浏览器登进同一个 Host。扫码兑换通过 Remote 下发浏览器 cookie；凭据链接走独立的 Token 登录。没有凭据链接时，复制用的是干净地址。

二维码登录用**对外公布的**应用 URL：支持 HTTP 与 HTTPS，必须命名一个手机可达的非 loopback 地址，且必须过 Connection 的 trusted-host 检查。这个插件从不改监听接口、也不自己发现网络地址；反代必须保留外部 Host、剥掉配置的路径前缀、并保护它的上游连接。

删掉这个插件会删掉它的页面、端点、未完成的邀请与 Remote Peer。已经发出的远程 cookie 需要这个 provider 处于活动状态才可用；有效 cookie 在这个插件用同一份凭据记录重载之后还能再用。

## `client/resources` — 资源模型

- **一句话职责**：让一个组件只知道内容的 URL 地址就能拿到活数据，而不必 import 拥有它的包的运行时代码。
- **规模**：371 行；`ctx.resources` 加全局标准 hook `useResource`。

资源地址是 `dsh-resource://<type>/…`。`protocolOf(address)` 返回 `dsh-resource://` URL 的小写 host，其它 scheme 一律 `undefined`——所以侧栏的 `sidebar://guide` 是一个导航地址，读出来是 `none`。

一个协议恰好一个 provider，第二个注册会抛。`register(provider)` 在调用方自己的 `ctx.effect` 里，所以协议活得跟插件一样长；注册时如果该协议已有地址被持有，会立刻打开它们的流；处置 provider 会结束这些流，地址回到 `none` 直到 provider 回来。

provider 的 `open(address, { signal })` 返回 `RemoteResult` 帧流：第一帧是当前状态，之后每帧一次变化，`signal` 中止必须停。**失败也是一帧**（`ok: false` 带 `RemoteFailure`），流里抛异常是编程错误，不会被捕获。

读取只有四种状态：`none`（没有对应协议的 provider，或不是资源地址）、`loading`（流开了还没产出）、`live`（最后一帧成功）、`failed`（最后一帧报失败，**保留**上一个成功值在 `value` 里）。消费者自己呈现 `failed`：模型保留陈旧值加失败并存，页面可以显示旧内容加一条提示，而不是一片空白；下一次 `ok` 帧清掉失败。

生命周期按持有者算：一个订阅的 `useResource`，或一个 pin。`pin(address, signal)` 在不订阅的情况下把资源开着直到 signal 中止；右侧栏就给每个打开的标签记录 pin，所以切标签会卸载 body 但不关流。最后一个持有者释放时中止 provider 的流、丢弃值、把快照退回 `loading`（有 provider）或 `none`（没有）。

`source(address)` 是 hook 底下那个裸可观察源，同一个地址引用稳定；读它的快照**不**持有资源。

局限写在包 README 里：记录活到页面生命周期结束，一个地址的最后一个持有者离开后记录还在（不挂流、不挂值），所以内存随"曾经读过的不同地址数"增长；忽略 `signal` 的 provider 会一直跑到它下一次产帧。

## `client/store` — 无 React 的状态原语

- **一句话职责**：客户端控制器与渲染器适配层共用的可观察与快照 store 原语。
- **规模**：427 行；零 Cordis、零 React。

它拥有同步与动画帧两种发布方式、Immer 支撑的更新、能认任意 JavaScript realm 的 Map/Set 的浅比较，以及可选的浏览器持久化。**React hook 的构造留在 `ui-renderer`**，这是刻意的分层：store 产出的是裸可观察源，hook 绑定属于渲染机制。

持久化的边界同样明确：持久 store 用 `localStorage` 里的 JSON，非浏览器运行时关掉持久化，也没有跨设备同步。

## `ui-slots` — 槽注册核心

- **一句话职责**：定义类型化的扩展位置与可复用组件工厂，并从声明合并出来的类型里派生 scoped 状态、注入、locale 与子渲染 props。
- **规模**：2057 行；纯引擎，不注册服务。

### 五种基数与三种作用域

| 基数 | 含义 |
|---|---|
| `single` | 一个格子，优先级胜者渲染。要做加法就用子槽，不要把它当列表。 |
| `list` | 单元格按必填 `id` 寻址，按 `order` 再按注册顺序排。 |
| `keyed` | owner 派发一个 `entryKey`，匹配的那个单元格带 key 专属 props 渲染。 |
| `chain` | 每个条目给一个纯 `select(owner)`；优先级顺序里第一个非 null 结果当选，并以 `matched` 传给组件；全 null 落到 owner 的 fallback。 |
| `hoc` | 条目层层包住 owner 的 `renderSlot(key, owner, { children })` 内容，最低的在最外层；可选 `key` 按 owner 的 `entryKey` 选层。 |

作用域是 `root`（一份 root 级组件与 store 实例）、`session-maybe`（继承外层 Provider 但没绑定也能渲染）、`session`（必须有一个解析好的 Provider 绑定并拿到确定的 Session 值）。

**声明即授权**：声明一个槽就是占住它——注册的那个 entry 是唯一允许渲染这个键的 entry；注册进未声明的槽、声明一个已被别人声明的子槽、把一个共享 handle 挂到两个作用域下、注册一个没有 `select` 的 chain，都会在加载时抛。一个 entry 的 disposer 递归收掉它声明的子槽：账本行、贡献、store 挂载死在同一条生命周期轴上。

组件收到的 props 由五个 share 组合：runtime share（owner 在现场给的值加 session 标准件与全局座位）、子渲染 share（静态收窄到已声明 children 的 `renderSlot`）、Factory 渲染 share、store share、业务 share（由 `inject` 推断）。组件引用派生别名，从不自己重写某个 share。

业务代码绝不创建 hook 或 selector 当 prop 值——传普通数据与回调。组件内部"不订阅任何外部东西"的行为 hook 是允许的。

## `ui-renderer` — 渲染机制

- **一句话职责**：把裸可观察源绑成 React hook、渲染整棵树、并拥有应用根；它是唯一做 ctx 到 React 集成的地方。
- **规模**：3296 行；`ctx.slots`（`SlotCore` 的装配与渲染实现）与 `ctx.uiRenderer`。

`mount(container)` 同步安装已物化模块的样式、在存在启动 DOM 时 hydrate、然后渲染应用；它的 disposer 先卸载 React 再释放样式。一个渲染器实例只拥有一个活动挂载：第二次同时挂载会拒绝，旧的 disposer 也删不掉后来的挂载；插件处置同样释放活动挂载。

它执行**唯一一次** context 级 `renderSlot('root')`，根占据者拥有产品布局。业务组件永远拿不到 `ctx`、拿不到 React context，也拿不到另一个特性插件的实现。

`useDocumentPortal()` 返回一个稳定组件，渲染进应用文档的 body，并在源处保留最近的 `data-plugin` 标记；`useDocumentViewport()` 返回剔除滚动条后的 CSS 像素尺寸。两者都不依赖插件的执行窗口。

样式隔离是可选的：在 Loader entry 上设 `__unstable_enable_client_isolation: style`，插件自己的选择器就被限在它的内容里；`scriptandstyle` 同时选脚本隔离，只写 `script` 时 CSS 仍然全局。已加载的包会在重载时采纳改过的设置。浏览器必须在一条原生 `@scope` 规则里解析那张表，失败时**省略**该表而不是全局安装它。

## `ui-conversation` — 对话组装

- **一句话职责**：Session 历史窗口与浏览器视图之间那层目标中立的组装：事件与视图两个注册表、每个 `SessionBinding` 一份身份稳定的绑定、Turn/Step 位置、增量 Context 组装、共享外壳与输入编排。
- **规模**：18636 行；`ctx.conversation`（服务）与 `ctx.uiConversation`（组装）。

### 数据模型

每个 `SessionEventLikeEntry` 要么是 `{ type: 'event', event }`（一个持久事件），要么是 `{ type: 'transient', event }`（一个仅客户端的 `assistant/live-chunk`）。两者都暴露 `type`、`seq`、`time`、`data`。这个包把这些条目交给组装器，**不**另开第二条历史流。每个 Session 一个 `ConversationNodeAssembler`，应用全部已注册 Definition，并为每个已注册视图目标发布一份独立源。

业务包注册一个 `ConversationNodeDefinition`：`match(event)` 只读当前事件并给出稳定业务 id 与生命周期角色；`start()` 从当前加载窗口里最早的那次 start 建 State；`update()` 折叠后续 Match，且在按日志 `seq` 升序重放时结果确定；`publication(match)` 选择发布节奏，省略即立即。

**增量是受支持的**：每个 delta 都必须携带稳定 id 并能确定性重放；如果当前窗口只有 update，组装器保留一个 pending Context，不建 State，直到更早的一页带来 start。要在 start 之前就渲染，终止或检查点事件必须自己带足够整值。

实时 Assistant 增量以 `assistant/live-chunk` 到达；重连基线把活动进程内的紧凑流展开成同样的 transient 事件，而持久的 `assistant/message` 与 `assistant/attempt` 事件内嵌完整紧凑流供历史重放。所以 Chat、Trajectory、Turn Tail 三处对实时 chunk 与持久结算的解释一致，重连与翻页能重建同一个 Assistant 状态。

目标激活是单调的：创建或读一个目标源**不**激活它；外壳显式激活它持久或新选择的 View，另一个消费者靠第一次订阅激活。第一次激活建那个目标的 builder 并 `replace()` 一次，之后的 flush 对每个活动目标 `apply()`，退订不移除一个目标。

这个包还拥有每 session 的持久图片 URL 缓存：`ctx.uiConversation.imageUrl(sessionId, attachment)` 为每个附件解析一个 Gateway 授权的浏览器 URL，并随 Session 绑定撤销，所以每个 Conversation 目标共享同一次 `session.attachment` 读取。

`useConversation`、`useInput`、`inputActions` 是通过 `ctx.uiSession` 贡献的标准 props。

## `ui-chat` — Chat 视图

- **一句话职责**：把记录下来的 Session 会话渲染成浏览器聊天，包含历史图片、本地化动作与恢复的滚动位置。
- **规模**：17355 行；注册 `conversation.view` 的 `id: 'chat'`。

它注册的东西很具体：`conversation.view`（`id: 'chat'`、`order: 0`、带本地化标签）声明自己的子槽 `conversation.chat.flow`（single）、`conversation.chat.text-interaction`（keyed）、`conversation.chat.markdown.fence`（hoc，按围栏语言）、`conversation.chat.aside`（single），并带自己的 store 与 inject 面。

工作详情模式控制推理预览与过程可见性，但**不隐藏** Assistant 回复；Verbose 让已完成 turn 的过程行保持可见。本地 transcript 与 steering 提交立即出现在原来的表面，并在权威 Session 记录到达时原子地消失；排队的提交留在 Chat 之外。

它自己实现加载体：`useChatViewport` 拥有 turn 感知的 DOM 读、钳制写、原生事件与一个保留的翻页锚；`useChatReading` 拥有跟随策略与采样读者输入；`useChatNavigation` 拥有 turn 跳转与保存请求；`useChatScroll` 协调它们已提交的输入。显式导航把测到的落点带进阅读策略，所以它不用碰撞测试再发现已知目标。

文件提及 provider 拿到的是被查看的 Session id 加上关闭 turn 的 owner，所以指向继承历史的链接能寻址到 fork 本身。

## `ui-tool` — 工具调用树

- **一句话职责**：渲染对话里的每一次工具调用；它渲染 root 与 PTC 派发子节点，再把每个原子调用按工具名派发到 keyed 的 `tool.call.toolview`。
- **规模**：5526 行；业务 UI 包只注册自己的 wire 工具名与原子视图。

未注册的工具名走通用卡。业务包不配对 Session 事件、不重建 transcript、也不拥有 root/子调用拓扑——Runtime 仍然是调用/结果配对、生命周期与递归 `subCalls` 投影的权威。

每个已注册视图收到显式的 `preparing`、`start`、`result` 三段 props；所有 block 都暴露 `name` 与一个懒 `args` 读取器。参数依赖的组件在渲染时才读 `args`：preparing 的读取器原地生长，只有已经观察过的答案变化才触发后续 block 发布。

`ToolCallTree` 收一个 Tool 节点、Session `cwd` 与导航回调；每个分支收到稳定 block 并记住自己的显式阶段 props，所以改一个子调用不会重渲未变的兄弟分支。子调用超过 `SUB_CALL_LIST_LIMIT` 时容器只挂前 `SUB_CALL_LIST_INITIAL` 个分支，后面一个省略按钮，每次激活翻倍挂载数；这个计数是容器本地状态，容器重挂即重置。

`code` 行变体（PTC 的 `run_code` 之类）默认折叠，只有展开时才挂它自己的 toolview 与子调用容器。

## `ui-trajectory` — 轨迹台账

- **一句话职责**：把 agent 活动看成一个 turn 感知的台账加交互式时间总览。
- **规模**：11306 行；注册 `conversation.view` 的 `id: 'trajectory'`。

它分组 User、Assistant、Tool、嵌套 Subtool 与压缩记录，标记 turn 与 step 边界，并打开记录检视器看 token 用量、时长、输入、输出、计时、图片与附件摘要。长历史从当前尾部打开，按需加载更早的页，只渲染可见行。流式期间视图跟随尾部直到读者向上滚；在飞的记录显示一个开始标记，**不**编造流逝时间。

它的 Host 半边拥有 `ctx.sessionToolResults` 与 `toolResults.watch` 流，按 Session 与结果事件序号检视一个成功工具的最终后策略值。值只存在于内存、只对那个活着的 Session 实例有效：Session 卸载会清掉 pending 与 committed 值并使打开的检视器失效，冷读、恢复的 session、fork 与导出都不恢复也不继承。Host 配置 `maxResultsPerSession` 默认 1000，必须是正整数；pending 与 committed 共享这个每 session 计数，新结果挤掉最老的并通知打开的检视器。这个能力从不写 Session 事件或投影检查点。

Chat 与 Trajectory 可以识别同一事件族，但各自保留自己的 Definition State 与最终节点载荷，不互相 import 也不共享对方的最终展示模型。

## `ui-layout` — 应用骨架

- **一句话职责**：三栏 AppFrame、边栏宽度与 `ctx.layout` 呈现控制服务。
- **规模**：1113 行；`ctx.layout`（通过 `ctx.reflect.provide('layout', …)`）。

右栏先让出空间，中栏才收缩；右栏占据者全屏渲染时，框架在底下保留宽屏的轨道。主题呈现者拥有配色、别名 token、字号、字体列表与文档元数据。布局状态在重载时重置。

它声明 `sidebar`、`main`、`rightbar`、`shell.bottom`、`shell.overlay`、`shell.leading` 六个子槽；`usePanelInfo` 作为全局标准 prop 通过 `ctx.slots.provideRoot({ hooks: { panelInfo } })` 提供。

## `ui-sidebar` — 左侧栏

- **一句话职责**：让用户认出手上的构建、新建 session、把导航收成 56px 的窄条、浏览 Workspace 与 Session、打开设置。
- **规模**：1289 行。

它拥有 `sidebar.panellist` 列表与 `sidebar.panellist.trailing`、`sidebar.panel.icon` 工厂、`sidebar.brand.mark` 等位置；面板图标按注册项的 `id`、`size`、`active` 渲染，侧栏行与 More 菜单共用同一份注册。More 按钮与菜单只在对应列表有注册时才画出来。每个区域把未固定的入口 id 记在内存里，`ui-entry-customization` 注册随包发行的那些行。

底部的 Settings 入口是钉住的；闲置滚动条隐藏但不移动浏览器行。"新建 session"的顺序是：显式选中的 Workspace → 当前 Session 的 Workspace → 最近活跃的 Workspace；一个都没有就开一个空白 New Session 页。部署方可以替换品牌标记或名字而保留导航控件与窄条几何。

搜索遵循客户端统一的用户搜索规则：行显示当前 locale，匹配覆盖该值携带的所有语言；名字、标题、标签、可读 id 按子串或"从词首开始的模糊子序列"匹配，描述、prompt、路径与不透明 id 只按连续子串匹配；排序先是名字前缀，再名字子串，再模糊名字，最后文本子串。

## 会话适配、面板与主题

这一组包把 Client 模型接进槽位世界，读者只要记住一个分工：**适配器产出标准 hook，特性包消费它们**。

`ui-session`（674 行，`ctx.uiSession`）安装 Session 作用域适配器，发布 `useSessions`、`useSessionRetainInfo`、`useSessionAccess`、`useSession`、`sessionId`、`useProjection` 与作用域版 `useAccess`。它把每个 `SessionBinding` 的 hook 与 props 物化出来，`SessionProvider` 可以继承外层绑定，也可以显式绑一个 `SessionReference`，所以同一页面里并发子树能指向不同的 Session。它还拥有进程内的待处理交互策略：领域插件用 `ctx.uiSession.registerPendingInteraction(precedence)` 登记在等用户的请求，`ctx.uiSession.pendingInteractions` 暴露每个 Session 中优先级最高的那个，只读。它**不**拥有 Controller 传输、历史或引用。

`ui-session-status`（739 行，`ctx.uiSession.sessionStatus`）在 Host 内存里保留阅读记录，与对话日志分开：记录带 `sessionId`、最新的 `completedTurn`、该 turn 是否 `failed`、已确认的 `readTurn` 与 `manualUnread` 标志。一个 Session 在"标志被设"或"最新结束的 turn 超过已确认 turn"时算未读。读位置只会前进，不会后退，也不会越过 Host 最新的已完成 turn。它的 Host Remote 流每一代以 `baseline` 开场、之后每帧一条完整的 `changed`，重连替换整代记录。阅读状态不改变模型历史。

`ui-session-panel`（1308 行）加一个 Session 头部的开关，打开一个浮动的 Session 事实面板，住在 Chat 视图里：它停靠在 transcript 旁边（Chat 视图的末端围栏，或 transcript 挪到起始围栏后留下的空间），两处都放不下时照请求浮在 transcript 之上。读者可以把 section 拖成别的顺序；面板只画 section 标题，内容留给注册 section 的插件。自带的 Environment section 给出工作目录行。

`ui-sidebar-right`（4770 行，`ctx.sidebarRight` 与 `ctx.sidebarRightTabs`）是每 Session 一个的停靠面，住在 session 作用域的槽 store 里。一个 tab 类型是共享同一个 `id` 的两个注册：`ctx.sidebarRightTabs` 里的静态定义说它的 `kind` 打开哪些地址，加一个 keyed 槽注册提供它的 body。tab 身份是 `(kind, address)` 这一对，地址原样作为记录的 `contentId`，所以同类型开同一地址会找到已有 tab，同一地址走两个类型是两个 tab。

`ui-theme`（1690 行，`ctx.theme`）让用户选 `light`/`dark`/`system`，并分别设置文本、代码、终端的字体与字号；每个已认证浏览器把这些值存在 `ui-theme` 设置 namespace 里。`system` 通过 `prefers-color-scheme` 解析，产出不可变的 `ThemeSnapshot`，由 `ui-layout` 应用到文档。它还提供 `--dsw-*` token 样式表与一段同步引导，让选定的调色板、字号与字体在 shell 加载**之前**就生效。第三方主题可以通过 `ctx.theme` 注册别名 token 覆盖。读法有两种：组件用全局 `useTheme(selector)`，apply 层读 `ctx.theme.getTheme()` 与 `theme/change`；明暗分支判 `active.colorScheme`，绝不判 `preference`（它可能是 `system`）或主题 id。

`ui-responsive`（77 行，`ctx.uiResponsive`）给每个槽组件 `useMediaQuery` 与 `useMobile`。`useMediaQuery(query)` 回答窗口里这条 CSS 媒体查询是否匹配并在答案变化时重渲，所以它只用于"答案决定渲染结构或行为"的场合，纯样式差异留在 CSS 的 `@media` 里；`useMobile()` 回答页面是否跑在手机或平板上，整个页面生命周期固定，只用于自动聚焦与软键盘行为，布局选择仍然用宽度媒体查询。

## `ui-primitives` — 纯 React 原子件

- **一句话职责**：控件、图标、受锚定的浮层，以及 Markdown（含 TeX）、终端输出、文件读取、diff、搜索、Web 抓取与 JSON 的渲染器。
- **规模**：14325 行；零 Cordis，调用方提供已本地化的标签，主题色只用 `--dsw-*` token。

它处理不可信模型输出的方式值得单独记：丢掉原始 HTML、限制链接、解析 ANSI 转义序列。所以业务包把模型输出交给它时不需要自己再加一层净化。

`Modal` 与设置外壳共用顶层的 Escape 与 Tab 处理并恢复之前的焦点；`closeTopModal(document)` 请求前台模态当前的关闭动作，更新的菜单或未注册的对话框会挡住它后面那个模态的关闭；菜单先消费自己的 Escape 再轮到模态。`observeComposition` 给本地模态与录制处理器同一套 composition 结束与旧式 IME 守卫。

检测到粗主指针（`pointer: coarse`）且键盘导航不活跃时，菜单隐藏快捷键提示。

## `ui-settings` — 设置域基础

- **一句话职责**：让特性包暴露由 Host settings 文档支撑的可编辑偏好，而不用自己实现传输或 schema 处理。
- **规模**：1122 行；`ctx.configForms` 与 `ctx.settingsSchema`。

每次特性适配用 `ctx.configForms.get(entryId)` 拿到已接受的值与一个跨所有编辑器共享的写队列。快照包含解析后的 `value`、继承的 `base`、原始 `user`、revision 与可写性。`set`/`unset` 提交一个操作；`mutate` 提交一个原子的操作列表。分阶段编辑器带上编辑前读到的 revision，冲突时保留草稿；取消设置会移除覆盖并恢复继承。

`ctx.configForms.whileServed(namespaces, register)` 是给"编辑别人拥有的 namespace"的页面用的：只要列出的任一 namespace 出现在共享镜像里 `register` 就跑一次，拿到当前被服务的集合，返回的 disposer 在它们都不再被服务时（或 `whileServed` 返回的 disposer 跑时）执行。从未组合过 owner 的部署因此看不到这个页面的任何痕迹。

槽位面：设置页注册 `settings.section` 贡献；`settings.section.view` 这个 Component Factory 由 `ui-settings-general` 注册，声明那个槽并渲染调用方指定 `id` 的条目，设置页与 Plugins 页都用它；引导步骤注册 `settings.onboarding`；导航图标用 `ctx.slots.inject('settings.section.icon', …)` 与它的 `settings.section` 贡献同 `id`。

General 设置暴露 root 级 `settings.general.group` 列表，每个 group 自己声明并渲染 `settings.general.group.<id>.item` 子列表；自定义 group 要把精确的子键 declaration-merge 进 `SlotMap`。

## `ui-dockkit` — 停靠布局引擎

- **一句话职责**：一个可逆操作的 split 树引擎加上渲染并驱动它的 React 组件；Harness Web 客户端是它的第一个嵌入方。
- **规模**：4594 行；零 Cordis，**内部引擎**——它的导出可能在任何发布里变，且没有一个出现在服务接口里。

**引擎**是纯逻辑：没有 UI 框架、没有 DOM、没有宿主概念。布局是一棵规范化的递归 split 树（`nodes` 按 id，`rootId` 是停靠根，`floats` 自底向上），`PaneId`、`SplitId`、`TabId` 是 branded string，只有 `Mint` 或套件自己的 DOM 往返能造出来，所以 pane、split、tab 永远不会互相顶替，也不会变成裸字符串。浮动面板不是第二个概念——它就是一个 `host: 'float'`、容量一个 tab、不画标签条的 pane。

`applyOp(state, op)` 返回下一个状态**以及撤销它的操作**：逆操作在操作执行时就捕获，因为到撤销时操作前的状态已经不在了。每个操作携带它创建的 id，所以 `replay(initial, ops)` 能重放出同一棵树；引擎不读时钟、不读随机源。

`Sequencer` 保持一条线性历史，一个意图一条：一次手势或命令产生的操作一起前进后退，连续只改焦点的条目当一个走，后退之后的新条目丢掉前进分支。`planSettle` 是可选的"每个停靠 pane 保持有内容"规则；`planDropTab` 接同一个工厂——给了工厂，在 pane 自己边缘放手的独占 tab 会分裂并把工厂的 tab 补进它腾出的 pane。

**组件**渲染布局快照并报告已结算的意图，一个手势一个，从不报拖拽帧。拖拽在本地状态预览，手势自己的事实留在闭包里；松手时净结果经一次 `DockIntents` 调用出去。标签条遵循 WAI-ARIA tabs 模式的手动激活：选中的 chip 在 tab 序里，左右（含回绕）、Home、End 只在 chip 间移动焦点不选中，Enter 或 Space 通过与点击同一个意图选中它。

宿主相关的一切都从 props 进来：`DockLabels`（每个已本地化的字符串，含无障碍名）、`TabRenderer`（一个 tab 的正文，可选它作为标题显示什么）、`DockIntents`（每个手势的结算结果）。

## 客户端插件与 Host 插件的关系

同一个 npm 包里可以有两副面孔：Host 半边是普通 Cordis 插件（它拥有权威状态、持久化、变更顺序、访问策略与流的产生），Client 半边是 `./client` 导出的浏览器 bundle。`dsh.client` 声明把后者登记进模块图，`exports["./client"]` 指向构建产物。

三层单向知识：Host 状态 → Remote 传输 → Client 模型 → UI 适配 → Conversation 或呈现 → 槽 → React。用户动作沿回调往回走，回调闭包里握着注入的 Client 服务或生成的 Remote 命名空间。

**Typert Remote 是这条线的主干**：Host 业务服务用 `@Remote` / `@RemoteScope` 标出开放给 Client 的方法，构建期生成 Host 侧描述符与 Client 侧的具体函数。Client 拿到的是普通对象上的函数，不是 JavaScript Proxy；它们出现在 `ctx.remote.<namespace>` 与 `agentCtx.remote.<namespace>` 下，每个 namespace 是一条被追踪的 Cordis 子服务 `remote.<namespace>`，最后一个方法撤走时卸载。

Host 对象不能直接过线：业务包用 `TypertLookupMap` 声明它与 wire 身份的关联，运行期由 `ctx.typert.lookups` 的 provider 解析。`@Remote({ mode: 'stream' })` 的方法在 Client 侧返回 `RemoteStreamHandle<Out, In>`，可以对它 iterate，也有 `send`、`end`、`dispose`；上行项由生成的 `In` 编解码器校验，因为它来自浏览器。

`rpcId` 严格双向：发起方铸造，应答方回显，铸造权留在 Connection。

客户端应用只组装 `@deepseek-ai/dsh-api-remotes` 这一个包，它 import 选定业务包的 `/remote` 子路径运行时值、通过 `ctx.remote.$mount()` 挂载，并再导出同一批文件里的声明合并。所以"某个 Host 方法对浏览器可见"是客户端组合拥有者的一次显式选择，不是自动的。

## 断线重连与状态恢复

物理恢复与逻辑恢复是分开的。Gateway 的 mux 恢复物理 WebSocket；每个 `RemoteStream` 在 Connection 发布一个可用代际时重开自己的逻辑源。载体失败可重试，而业务错误、畸形的开场项、协议违规对拥有它的逻辑流是终止性的。

恢复按数据的语义走：持久 Session 日志校验逻辑序号区间，并从每一代的开场快照替换窗口，`page()` 补更早的历史并修复后来的区间缺口；Session 控制流与 Workspace 流在断线时保留最后发布的值，重连后从一个全新的开场基线原子替换；普通转发的通知**不**重放，有状态的域必须带基线、游标或显式查询，作用域瀑布保留自己的请求生命周期。

没有一个大而全的客户端 `Runtime`、`HostFrame`、`events.mux`、`resync()`：Connection 暴露代际状态，Gateway 拥有逻辑流监督，每个 Client 模型定义适合自己数据的替换或继续语义。

## 关键签名

源码：packages/client/web/src/boot.ts

```ts
export class AppWebEntry {
  constructor(container: HTMLElement, seams?: BootSeams) { … }
  async run(onFailure?: (reason: unknown) => void): Promise<void>
}
```

源码：packages/client/web/src/boot-client.ts

```ts
export async function bootClient(options: ClientBootOptions): Promise<void> {
  const { ctx, manifest, onEntryState } = options
  await ctx.plugin(Loader)
  const loader = ctx.loader
  loader.internal = options.modules as never
```

源码：packages/client/connection/src/client/index.ts

```ts
export function installConnection(ctx: Context, options: ConnectionInstallOptions = {}): void
```

源码：packages/client/resources/src/client/contract.ts

```ts
export interface Resources {
  register<P extends ResourceProtocol>(provider: ResourceProvider<P>): () => void
  pin(address: string, signal: AbortSignal): void
```

源码：packages/client/ui-renderer/src/client/index.ts

```ts
export interface UiRendererService {
  mount: (container: HTMLElement) => () => void
}
```

源码：packages/client/ui-conversation/src/client/contract/conversation.ts

```ts
export interface ConversationNodeDefinition<State = unknown> {
  readonly kind: string
  readonly target?: string
  match(event: SessionEventLike): ConversationMatchResult | null
  start(context: ConversationNodeContext<State>, match: ConversationStartMatch,
        reader: ConversationContextReader): State
  update(context: ConversationNodeContext<State> & { readonly state: State },
         match: ConversationMatch): State
}
```

## 失败与边界行为

**必需插件失败**：`assertEntriesActive` 汇总每个未激活的行与原因（import 失败时说"看 console 拿原始错误"，pending 时列出缺的服务），只要有一个在必需清单里就抛一条聚合错误，同时点名每个未激活的行并标注必需项；这种情况下不写警告。可选行的失败只写一条 `web boot: warning: …` 的 console 警告，应用照常挂载。

**可选插件失败只在 console**：启动时失败的、包括 Loader 拒绝创建的那些，先出现在 console 警告里；Plugins 页的同步提示要等之后某次图同步把它对账进来才列它。

**图同步的两种失败**：激活期畸形声明、缺 bundle、flush 枚举失败会聚合成一个组合错误，fiber 失败并由启动上报；稳态期包级失败只写警告，不影响其它名字对账；枚举失败消费掉这一批、写一条警告、包状态与已发布的图保持不变，受影响的名字等下一次通知再试。

**bundle 请求失败**：未知或改过的资源列表、缺 revision、陈旧 revision → 404（绝不给不同字节，也不让 SPA 回退把 HTML 当 JS）；其它方法 405；组合脚本加载失败重试一次，仍失败则每个缺行改走自己的单资源 URL。每个行记录最后一次 import 失败的文字，启动审计逐 entry 报出来；传输失败的文字按尝试首次出现的顺序各点名一次，重复尝试以 `(2 attempts)` 收尾。

**包资源缺失**：`/plugins/<package>/assets/<path>` 里解析不出、扩展名不在白名单、转义畸形、包未激活 → 404；每次请求现读磁盘、不缓存，但带一年期 immutable 的 `cache-control` 与按请求路径生成的 etag，`If-None-Match` 相等时 304；SVG 额外带 `content-security-policy: script-src 'none'`。

**前端资源缺失**在 Host 侧的另一半（见第21章）：dist 内缺失或非文件 → 空 404，穿越 → 403，fallback 座位无人占 → 404。

**鉴权失败**：来源检查失败 403（连匿名资源与登录路由），可信但未认证 401，没有 provider 接受凭据 401，校验抛异常 503。Cookie 过期仍会拒绝新请求，但 API Peer 可能活到 Host 关闭。

**断线**：握手慢 3 秒警告、15 秒超时中止；`$events` 结束、Remote 流错误、非 ready 的开场项、畸形事件项都让当前代际失效；退避到 10s 上限并一直重试；`offline` 暂停、`online` 重置。被取消的来源迟到的 ready 不能发布代际。

**资源 provider 失效**：provider 被处置时，它名下被持有的地址全部结束流并读作 `none`，直到新 provider 出现；协议拼错或地址畸形同样读作 `none`，没有别的诊断；provider 忽略 `signal` 会一直跑到下一帧。消费者的 `failed` 状态永远保留上一个成功值，所以界面可以显示陈旧内容加提示。

**槽位误用**：注册进未声明的槽、声明已被别人声明的子槽、chain 没给 `select`、同一个共享 handle 挂两个作用域、同一个格子的同一优先级被第二次注册——全部在插件激活时抛，不静默。hoc 层崩溃时报告错误并把同样的 `children`（含它的 outlet）当作回退，直到这次挂载结束；那层仍然注册着，所以别的出现位置照常用它，重挂后它会再渲染一次。

**渲染器挂载冲突**：第二次同时 `mount` 抛；`dispose` 过的渲染器再 `mount` 抛；挂载过程中渲染器被处置会卸载刚建好的根。

**配置同步**：Client 半边自己导出了 `Config` schema 的行在有同步值时**无法激活**；每个同步字段都可能读到 `undefined`（secret 字段永远不到浏览器），插件必须在每次读取时处理缺失。

**Host 版本变化**：页面只在 Host 提供的 release 与它启动时那一版相同时才应用图与重建帧；Host 换成别的版本时页面什么都不应用、保持当前插件运行，并发布 `ctx.modules.entries.releaseChange`；只有重载页面才会加载另一个版本。在 Plugins 页重试失败的插件也拿不到另一个版本，因为重试请求的是启动那一版的产物。

## 要改这里从哪下手

1. **加一个新的浏览器可见功能**：建一个 `packages/client/<名字>` 插件包，`package.json` 里写 `dsh.client`（`platform: 'web'`、`./client` 导出），`src/client/` 里写 `apply`，向父级已声明的槽注册组件，用 `ctx.slots.inject(key, () => ctx.slots.register(...))` 等别人的声明。三处注册面缺一个都会在更晚的地方失败：`tsconfig.client.json` 的 references、`bundle/web-app/cordis.patch.yml` 的 `dsh.client` 行、`bundle/web-app/package.json` 的依赖。
2. **加一个对浏览器可见的 Host 方法**：在业务服务上加 `@Remote`（或 `@RemoteScope`），在 `api/remotes` 的选定集合里加上它的 `/remote` 子路径，然后在特性包里 `import type` 声明合并、`inject: ['remote', 'remote.<ns>']`。不要绕过 Gateway 直接连 Connection。
3. **加一个资源协议**：在 `ResourceProtocolMap` 上 declaration-merge 你的值类型，在 `ctx.effect` 里 `ctx.resources.register({ protocol, open(address, { signal }) })`，然后让组件用 `useResource<'<proto>'>` 读。地址格式自己负责编码，模型只读 scheme 与 host。
4. **加一个 Conversation 节点种类**：先定一个稳定业务 id，让每个参与同一个 Node 的事件都携带它或从自己的载荷独立派生它；在生产者侧带上 `SessionEventMap` 合并与载荷类型；在客户端注册一个 `ConversationNodeDefinition` 加它对应的 `conversation.chat.node` 渲染器。不要去改 `Session`、`SessionManager` 或中央分发器。
5. **加一个设置页**：注册 `settings.section` 贡献（用 `ctx.slots.inject`），需要编辑配置就先用 `ui-settings` 的 `ctx.configForms.get(entryId)`；要复用 Plugins 页的展示就用 `settings.section.view` 工厂。别自己写一套 transport 或 schema 处理。
6. **改启动顺序或必需行**：`requiredClientEntryNames` 在 `client/web/src/boot-client.ts`；改它同时会影响启动页的报错文案与 `test:web` 的快照。Cordis 的服务注入决定激活顺序，模块图的顺序只决定同步 import 能不能物化——两者不要混。
7. **查某个槽位现在归谁**：`docs/subsystems/slots.md` 的当前层级图是权威列表；运行中的动态包可以 `cordis_inspect what:"client"` 查活树与精确键，源目录由 `pnpm run gen-client-catalog` 从 `SlotMap` 声明与 `slots.register()` 调用点生成。
