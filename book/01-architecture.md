# 第1章 全局架构：从一行配置到一次模型请求

## 这一章要建立的骨架

dsh 的源码没有主入口。你运行 `dsh --profile web "帮我看下这个 bug"` 时，发生的事情是：

1. CLI 读 profile 文件；
2. profile 里列了一串 bundle；
3. 每个 bundle 指向一个 `cordis.patch.yml`，内容是若干条插件声明；
4. Loader 把所有这些声明按层叠加，形成一棵插件树；
5. 插件互相声明依赖，谁依赖的服务先就绪谁就后加载；
6. 全部就绪后，某个插件（Web host 或 headless runner）创建一个 Agent，Agent 驱动一次模型请求。

这一章把 1 到 6 逐段讲清楚，后面的章节都是在某一层上的展开。

## Cordis 的五个概念（读这个仓库的前提）

dsh 的框架是 Cordis，源码内置在 `vendor/cordis`。只需要五个概念：

| 概念 | 白话解释 | 在本仓库的表现 |
|---|---|---|
| 插件 | 一个可以被挂载和被卸载的对象 | 一个函数带 `apply(ctx)`，或一个 `Service` 子类；`packages/` 下每个包的 `src/index.ts` 就是它 |
| 上下文 | 服务仓库 | `ctx`，通过 `ctx.tools`、`ctx.llm` 取服务 |
| 依赖声明 | “我需要哪些服务就绪” | 插件上的 `inject` 字段；加载顺序由服务可用性驱动，不是手写 boot 顺序 |
| 类型化事件 | 插件间通信 | 通过 TypeScript 声明合并注册事件名，再用 `emit`/`waterfall`/`parallel`/`serial`/`bail` 派发 |
| 可回收注册 | 注册即副作用，卸载时反向执行 | 一切注册走 `ctx.effect()` 或 `ctx.on()`，返回值是 disposer |

一条必须记住的规则：**waterfall 监听器必须调用 `next()` 才算委托**。不调 `next()` 直接返回意味着短路，链后面的监听器看不到这个事件。这条规则解释了为什么很多拦截类插件看起来“什么都没做”，却改变了行为。

源码示例，取自框架的模块头注释：

源码：vendor/cordis/src/index.ts

```ts
/**
 * Cordis: A meta-framework for modern JavaScript applications.
 *
 * @module @deepseek-ai/cordis
 */
```

第3章会把 Cordis 展开讲透，这里先记住这五个概念即可。

## 分层：profile、bundle、patch

这是 dsh 最独特的设计，也是读懂启动过程的关键。

- **profile（配置档）**：Harness home 里的一个具名组合，内容是“有序的 bundle 列表 + 用户自己的补丁”。
- **bundle（分发包）**：一个可安装单元，在自己的 `package.json` 里用 `dsh.bundle` 指向一个 patch 文件。
- **patch（补丁层）**：YAML，内容是对插件行的操作（插入新行、或替换某个 id 的整份 config）。

叠加顺序是**从空到满**：

```text
空的行列表
  → profile 声明的第 1 个 bundle（如 dsh-base）
  → 第 2 个 bundle（如 dsh-web-app）
  → 更多 bundle
  → profile 自己的 cordis.patch.yml
  → home 级 patch
  → 命令行的 --patch 覆盖层
```

每一层都是在前一层结果上做增量操作。因为最后写入者按 `id` 覆盖整份 config，所以“改一个默认值”的正确方式是写一个更靠后的 patch，而不是去改 bundle 源文件。

产物定义在包里非常直接：

```json
{
  "dsh": {
    "bundle": {
      "patch": "./cordis.patch.yml"
    }
  }
}
```

上面是 `packages/bundle/base/package.json` 的 `dsh` 字段。profile 侧则用 `dsh.profile.bundles` 列出它叠加哪些 bundle。

### dsh-base 是什么

`packages/bundle/base` 是 `web`、`headless`、`sdk`、`acp` 四个形态的共同第一层。它用一个巨大的 `insert` 操作把核心行一次性铺开：模型接缝、全部工具、会话持久化、沙箱与审批策略、设置与凭据、遥测。

它的 patch 文件开头写明了这个设计的关键约束，值得原文引用（这是理解整个配置体系的最好入口）：

```yaml
# A patch replaces the targeted row's whole `config` rather than merging into
# it, so a row whose value differs by mode does NOT live here: it belongs to
# each mode bundle, keeping any single row down to one bundle layer plus the
# user's.
```

翻译成操作规则：**跨形态不一致的行必须放到各形态自己的 bundle 里，base 只放共享且中立默认值的行**。这条规则同时保证了“任何一个行最多只有两层来源（bundle + 用户）”，改配置时不会出现三层互相覆盖的迷雾。

`dsh-base` 不做的两件事也值得记住：

- 它不管 HTTP/浏览器外壳（那是 `dsh-web-app` 的事）；
- 它不适用于 `sdk-minimal`——后者是一个刻意自包含、不叠加 base 的独立树。

### 五个形态的差异

| profile | 叠加的 bundle | 形态 |
|---|---|---|
| `web` | base + web-app | 浏览器界面 + HTTP 服务器 |
| `headless` | base + headless | 一次性任务，无服务器 |
| `sdk` | base + sdk-app | JSON-RPC 服务端 |
| `acp` | base + acp-app | 自动化 ACP 服务端 |
| `sdk-minimal` | 仅 sdk-minimal | 刻意精简的独立树 |

要看自己机器实际加载了什么，仓库给的命令是：

```bash
dsh --profile web --dump-config
```

`--dump-config` 用的是与真正加载完全相同的补丁算法（vendored Include 包把上游的 `applyPatches` 以 `applyEntryPatches` 导出，正是为了让“打印”和“加载”不会各算一套）。所以它打印出来的每一行，你都可以写一个 patch 去替换。

## 一次 turn 的完整时序

这是全书最重要的一张图。它把第4到第7章的四个包串成一条线。

```text
用户消息到达
  │
  ├─ inbox 接收（followup / steer / inject 三种语义）
  │
  ▼
turn/start  ──────────────────────────────── 持久事件，开回合
  │  原子领取：下一条 next-step 输入 + 一条排队消息
  │  快照模型选择；捕获本次的 ToolStep（可见工具集）
  │  装配系统提示段 + 工具 schema
  │
  ├─ agent/pre-step（waterfall）───────────── 监听器可接受/改写/拒绝
  │     拒绝或首批为空 → 不产生 step，直接关回合
  ▼
step/start  ──────────────────────────────── 持久事件，开步骤
  │
  ├─ agent/request（waterfall）────────────── 已废弃的调整钩子
  │
  │  ctx.llm.prepareCall() 绑定适配器，解析 reasoningEffort / maxTokens 默认值
  │  提交系统更新（system/message 追加或重建）与已接受的 user/message
  │  按需记录 request/header 与 request/context
  │  deriveMessages() 从日志推导模型历史并冻结
  │
  ├─ llm/stream（waterfall）────────────────── 适配器流式返回
  │     agent/assistant-stream start → chunk* → end（进程本地帧）
  │     提交 assistant/message（完整紧凑流）或 assistant/attempt（失败尝试）
  │
  ├─ tool/call* ─ 持久事件
  │     tools/pre-execute（waterfall）→ tools/execute（waterfall）→ tools/post-execute（waterfall）
  │     tool/result* ─ 持久事件
  │
step/end  ────────────────────────────────── 持久事件
  │
  │  工具是否还欠一次请求？或又有 next-step 输入进来？
  │     是 → 回到 step/start，开下一个 step
  ▼
agent/turn-stopping（serial，无 next）
turn/end  ───────────────────────────────── 持久事件，关回合
  │
  └─ 输入被 drain 完，该回合的承诺全部兑现
```

几个值得单独记住的点：

1. **回合与步骤是两个层级**。一个回合可以没有步骤（输入被拒绝时），也可以有很多步骤（模型反复调工具）。
2. **系统提示不是每次重发**。增量装配只提交差异；压缩之后才有一次“重建整个头部”的特殊路径。
3. **模型可见即已记录**。仓库的硬规则是：任何进入模型请求的东西都必须能从会话日志重建。所以每次请求前，日志里已经有 `request/header`（工具与配置）与推导出的消息。
4. **取消的语义是半提交**。在 `step/start` 之前取消，系统和用户消息都没提交；流式过程中取消，已投递的文本会作为 `interrupted: true` 的 `assistant/message` 落盘，下一次请求包含用户已经看到的内容。

## 事件的三域模型

dsh 的事件不是一团，而是三域：

| 域 | 代表 | 何时用 | 持久化 |
|---|---|---|---|
| 会话事件 | `turn/*`、`step/*`、`user/message`、`assistant/message`、`tool/*` | 事实需要跨重启存活 | 是，追加到日志 |
| agent 事件 | `agent/inbox/*`、`agent/status`、`agent/pre-step`、`agent/request`、`agent/assistant-stream` | 观察或拦截进行中的工作 | 否（活事件） |
| 能力事件 | `fs/*`、`tools/*`、`telemetry/*` | 给某个接缝挂策略或适配器 | 否 |

判断标准很简单：**这个事实如果不落盘，重启后能不能重建？**不能就必须是会话事件。仓库甚至把这条写成了一句话规则：“Model-visible ⟺ logged”。

派发模式同样是契约的一部分，不能随便换：

| 模式 | 是否等待 | 顺序 | 有返回值 | dsh 里的典型用法 |
|---|---|---|---|---|
| `emit` | 否 | 注册顺序 | 否 | 通知类（`session/event`、`agent/status`） |
| `waterfall` | 否 | 注册顺序，需 `next()` | 是 | 拦截与改写（`agent/pre-step`、`tools/execute`、`llm/stream`） |
| `parallel` | 是 | 并行 | 否 | 广播给多个互不依赖的监听器 |
| `serial` | 是 | 注册顺序 | 是 | 顺序决策（`agent/created`、`agent/turn-stopping`） |
| `bail` | 否 | 注册顺序直到有人返回 | 是 | 首个命中者胜出 |

## 接缝：一个能力三种角色

仓库把“可替换能力”定义成三件套，缺一不可：

```text
Service Definition（服务定义）
   │  声明 ctx 键与词汇类型，通常是抽象 Service 类
   ├── Service Provider（服务提供者）
   │     实现接口：本地实现、沙箱实现、SSH 实现……
   └── Consumer（消费者）
         使用服务，最常见的是模型可见工具
```

以 shell 为例：`dsh-shell` 是 Service Definition（`ctx.shell`），`dsh-bash-local` 与 `dsh-bash-sandbox` 是两个 Provider，`dsh-tool-bash` 是 Consumer。

为什么这个模型值钱：**换一个 provider 就换掉整条产品的行为**。当文件系统和子进程两个 provider 一起指向远端时，Bash、PTY、LSP 会跟着一起搬走，不需要给每个工具写一套“远程版”。

这条设计带来的阅读技巧：看到一个新包，先问它是三件套里的哪一个。命名上通常能看出来——定义侧往往就叫能力名（`dsh-fs`、`dsh-llm`），提供者带实现名（`fs-local`、`bash-sandbox`），消费者带 `tool-` 前缀。

## 扩展点总表

想知道“我想加一个 X 该改哪”，查下面这张表。它来自仓库架构文档，本书各章会展开其中的每一行。

| 你想做的 | 挂在哪里 |
|---|---|
| 加一个模型提供方 | 在 `ctx.llm` 上注册适配器 |
| 加一个模型可见能力 | 在 `ctx.tools` 注册；它的 schema 自动进入提示词装配 |
| 给某个会话不同的能力集合 | 组合一个 agent preset；其中的服务行需要 `isolate` 隔离域 |
| 加 shell 执行方式 | 注册 `ctx.shell` 后端；本地后端通过 `ctx.subprocess` 派生进程 |
| 加持久终端 | 注册 `ctx.terminals` 后端 + `dsh-tool-terminal` |
| 加一个人工命令 | 注册到 `ctx.commands`；它不产生模型回合 |
| 加一种后台作业 | 注册 `ctx.jobs`；`job_*` 工具读写作业 |
| 加文件系统访问或策略 | 注册 `ctx.fs` provider 或监听 `fs/*` |
| 约束派生进程 | 用 `ctx.sandbox` 后端；消费者在派生之前包装 argv |
| 拦截一次请求/工具/回合 | 用对应的 `agent/*` 或 `tools/*` 事件；`agent/turn-stopping` 能终止回合 |
| 加模型可见上下文 | 调 `agent.inject()`；它落在下一次被接纳的请求里 |
| 加 UI 或编辑器集成 | 驱动 `ctx.agents`，从 `session/event` 渲染 |
| 加 Web 客户端聊天节点 | 注册 `ConversationNodeDefinition` + 带 key 的渲染器 |
| 加持久会话状态 | 扩展 `SessionEventMap`，从日志渲染并重放 |
| 换一个会话存储后端 | 实现 `SessionPersistence`（`create`/`open`/`stat`/`list`/`export`） |

## 两种运行形态的入口差异

浏览器形态和一次性形态共用同一条脊柱，但入口完全不同：

```text
web：
  dsh 启动 → app-boot 展开 profile → Loader 挂载插件树
      → host/webserver 起 HTTP 服务 → host/frontend-static 提供前端资源
      → 浏览器加载 → client/web 用 __DSH_BOOT__ 组装模块表
      → 客户端插件通过 Typert Remote 调 Host 上的 api/* 控制器

headless：
  dsh 启动 → app-boot 展开 profile → Loader 挂载插件树
      → headless runner 直接 ctx.agents.create() → 跑完一次任务 → 退出
```

桌面应用是第三种：Electron 在 Electron Node 模式下起私有的 Desktop Host，Host 调用同一套 CLI profile runner 和完整的 Web 应用，窗口先装载打包好的 Web 资源，再等启动注入完成后在同一个文档里激活客户端插件。

## 状态放在哪里

新手最容易问的一个问题：模型选择、待处理消息、目标进度这些状态到底存在哪？答案是分两类，并且有明确的归属：

| 状态 | 归属 | 形状 |
|---|---|---|
| 会话历史、模型选择、待处理输入、回合/步骤边界 | 会话日志 + 投影 | 持久事件 → 折叠成客户端视图 |
| 工具与提示词注册表 | 插件实例 | 上下文里的活对象，随插件卸载消失 |
| 目标（goal）、定时任务、设置、凭据 | 各自领域服务 + 持久记录 | 有独立的存储与事件 |
| UI 状态（面板开合、滚动位置） | 客户端插件 | 只有客户端，不进日志 |

投影（projection）是这里的关键机制：`ctx.sessionProjections` 上注册的折叠单元读已提交事件，消费者通过 `snapshot()` 拿到某个域的视图。所以 `turnBoundaryOf(session)` 能给出回合/步骤位置，`modelSelection` 和 `inbox` 能给出模型选择与待处理队列，而它们都不是独立存储——都是从日志折出来的。

## 这一章的落点

读完应该能回答：

- 一条 `cordis.yml` 行如何经过多层 patch 变成运行中的插件；
- 几个 profile 之间到底差在哪一层；
- 一次 turn 里，持久事件与活事件的边界画在哪；
- 看到一个包名，如何快速判断它是定义、提供者还是消费者；
- 想加一个新能力，扩展点在哪。

后面的章节按这个骨架分块展开：第4–7章是脊柱（会话、提示词与工具、Agent 与循环、模型层），第8–13章是能力族，第14–15章是数据面，第16–17章是编排与自治，第18–20章是交互与对外接口，第21–22章是 Host 与客户端，第23章是实验区，第24章是仓库其余部分，第28章收束全仓共用的机制原语（`util`、`test-support`、`telemetry`、`identity`、`shared-texture`、`extensions`），第25–27章是学习路线与两张检索附录，第29章按分组给出全仓总览。
