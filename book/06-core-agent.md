# 第6章 Agent 与 AgentLoop

## 这一章在脊柱上的位置

第4章讲了会话日志，第5章讲了提示词装配与工具注册表。这两块都是"状态"和"能力"，本章讲的是把它们真正驱动起来的那个东西：Agent。

一个 Agent 在产品里的含义很具体：它把一条会话、一次模型请求、一批工具调用、一串流式文本串成一个可取消、可排队、可恢复的执行单元。DSH 把这个单元拆成两个包：`core/agent` 只声明契约与注册表，`core/agent-loop` 提供唯一的具体实现。这种拆法的直接后果是，所有插件（UI、钩子、编排器、子代理 provider）都只依赖 `@deepseek-ai/dsh-agent`，从不 import 循环包，所以"换一个驱动"在依赖图上是被允许的。

本章按三层讲：谁拥有 Agent（注册表与句柄）、Agent 一次运行长什么样（turn/step 状态机）、驱动内部怎么把每一步做出来（请求装配、请求头、流式帧、失败恢复）。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `core/agent` | `ctx.agents` | 1,831 | 声明 `Agent` 契约、活体注册表、进程本地发起者作用域与 `agent/*` 事件词汇 |
| `core/agent-loop` | `ctx.agentLoop` | 2,130 | 唯一具体驱动：创建/恢复 Agent，跑 turn 与 step，把每个模型可见事实写进会话日志 |
| `core/agent-default-model` | `ctx.agentDefaultModel` | 98 | 部署级默认模型选择，给"没有自带模型路线的入口"一个兜底 |

三个包的源码规模差距很大，读法也不同：`core/agent` 是类型与注册表，重点是所有权与生命周期契约；`core/agent-loop` 是 2,130 行的事务与状态机，必须逐段读；`core/agent-default-model` 只有一个 98 行的服务类，十分钟能读完。

## 三层所有权：消费者、注册表、驱动

先建立所有权的地图，否则后面每个方法都会含糊。

```text
调用方（Host / headless runner / ACP / 子代理 provider）
   │  await ctx.agents.create({ sessionId, agentOptions, setup })
   ▼
AgentRegistry（ctx.agents）
   │  只做三件事：谁活着（AgentEntry）、发起者作用域（AsyncLocalStorage）、事件融合派发
   │  setFactory(AgentLoop)  ← 驱动在构造时把工厂注册进来；消费者不 import 循环包
   ▼
AgentLoop（ctx.agentLoop）
   │  事务边界：拿会话写句柄 → 存构造历史 → setup → 进注册表 → 广播 agent/created
   ▼
ReactLoopAgent
   │  单实例驱动：phase（idle/maintenance/running）、inbox、turn 与 step
   ▼
Session 日志（第4章）：模型可见的唯一真相
```

这张图里有一条容易看漏的边：`ctx.agents` 并不知道怎么构造 Agent。它有一个 `AgentFactory` 槽位，由循环包用 `setFactory()` 填进去；没有填的时候调用 `create()` 会抛 `no agent factory registered (load an agent-loop plugin)`。这条设计的用意是把"消费者依赖"和"实现依赖"切开：ACP 桥、UI、子代理 provider 全都可以只声明 `inject: ['agents']`。

### `core/agent` — Agent 契约、注册表与发起者作用域

- **一句话职责**：声明 Agent 的公开外形，维护活体 Agent 表，给同一进程内的异步链提供"谁发起的"归因。
- **规模**：源码 1,831 行，8 个源文件；服务键 `ctx.agents`。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 690 | `AgentRegistry` 服务、工厂槽位、发起者作用域、`CreateAgentOptions`/`ResumeAgentOptions` |
| `src/runtime-types.ts` | 432 | `Agent`、结构化 `Inbox`、`AgentStatus`，以及 `agent/*` 事件声明 |
| `src/model-selection.ts` | 181 | `AgentModel`、`modelSelection` 投影、可选切换提示监听器 |
| `src/dispatch.ts` | 176 | `agentEvents()` 融合派发器、`assembleContextFor()` |
| `src/types.ts` | 123 | `AgentOptions`、取消原因、inbox 与 model selection 的持久词汇 |
| `src/consumed-work.ts` | 132 | 折叠"已消费的工作"结果（供编排器判断轮次产出） |

- **关键机制**：见下面五小节。

#### AgentHandle 是能力，不是句柄

`create()`/`resume()` 返回 `AgentHandle`，它只有两个成员：

源码：packages/core/agent/src/index.ts

```ts
export interface AgentHandle {
  agent: Agent
  dispose(): Promise<void>
}
```

这个接口的 JSDoc 明确说了它是 **capability（能力凭证）**：消费者里只有持有它的人能拆掉这个 Agent；注册的工厂 provider 是结构性共同所有者，因为 scoped Agent 依赖工厂的服务 API，工厂卸载时会停掉并排空它造出来的每个活句柄。`ctx.agents.get(id)` 只返回裸 `Agent`，拿不到 disposer——这正是"能看见"和"能销毁"被分开的地方。

配置驱动的 Agent（`agent-loop` 的 `agents` 配置行）由循环 fiber 拥有，永远不需要句柄。

#### teardown 顺序

`AgentHandle.dispose()` 的公开语义是"停循环、等退出、注销、移出会话、回卷作用域"。具体顺序由循环包实现，落在 `initializeAgent` 的 `teardown()` 闭包里，反序执行并记忆化，多个所有者竞态时等的是同一份收敛：

```text
handle.dispose()
  1. cancel({ kind: 'disposed' }, { keepInbox: !ready })
       · 已发布（ready）→ 丢弃排队输入；未发布 → 保留，避免把重构中的输入喂给下一个 turn
  2. await machine.whenIdle()
       · 输入清空失败也必须走到这一步；资源不能在工作还在跑时释放
  3. await machine.scope.dispose()
       · 回卷这个 Agent 的作用域注册（工具、提示词段、监听器、restrict）
  4. await stored.handle.close()
       · 关闭会话写入路径；close 会 drain 已路由进句柄的事件
  5. detachAgent() → 广播 agent/disposed
  6. detachSession() → 广播 session/disposed
  7. untrack()  · 工厂不再跟踪这个句柄
```

第 4 步和第 5 步的顺序值得记住：**写入路径在注销之前关闭**，否则驱动的收尾事件（最后一条 `turn/end`）可能落到一个已经注销的会话上。仓库同时记录了一条已知限制：关闭根上下文时如果还有活跃 Agent，最后一条 `turn/end` 可能留在内存里、没进持久化日志。

#### 注册表的插入与广播是分开的

`AgentRegistry` 提供两对方法：

- `register(agent)`：给"已经构造好的 Agent"用的普通入口，包在一个 `ctx.effect` 里，先 `enter()` 再 `await announce(agent, 'startup')`。
- `enter(agent)` + `announce(agent, source, signal?)`：分开的先进后广播，供异步工厂使用。`enter()` 只做校验与插入（校验 `agent.id` 必须等于 `agent.session.id`，同 id 冲突立即抛 `agent "..." is already registered`），返回一个幂等的 detach 闭包；`announce()` 才串行派发 `agent/created`。

分开的原因写在 JSDoc 里：`agent/created` 是 serial 且被 await 的，监听器可能抛错；如果在广播前就进了注册表，广播失败时无法安全回滚。`enter()` 返回的 detach 闭包绑定的是**那个确切的 entry**，所以一个过期的 disposer 不可能删掉后来同 id 的新 Agent；如果 detach 发生在 `announce()` 期间，它会先被标记为 `detachRequested`，等串行派发结束再真正移除。

`announce` 之前还会把 `entry.announcing` 与 `entry.announced` 都置位再派发，注释说明原因：监听器不能再递归创建第二个生命周期边；而一个后来抛错的监听器前面已经有监听器观察到了创建，所以必须能观察到配对的销毁。

#### 发起者作用域（initiator scope）

`ctx.agents.withInitiator(agent, operation)` 把"当前发起者"放进 `AsyncLocalStorage`，于是驱动启动的整条异步链上的辅助函数都能归因，而不需要每个函数都多带一个 `agent` 参数。`withoutInitiator()` 用来遮掉继承值，典型场景是"创建一个懒加载的共享定时器、队列泵、池维护"，这些工作不该继承第一个碰巧初始化它们的 Agent。

这个方法有三条硬边界：

- **只是进程内归因**。JSDoc 原文：ambient presence is neither liveness proof nor authorization。worker、子进程、HTTP、持久队列、重启边界都必须显式带上身份。
- **会拒绝新边界**。服务卸载时先进入 `closing`，新调用抛 `agent initiator scope is disposed`；已返回的 Promise 边界要 drain 完才把底层存储 `disable()`。
- **重入排空豁免**。如果一个嵌套谱系自己触发了所属 fiber 的卸载，它不会被算进自己的 drain 集合，否则永远等不到收敛。

#### `agent/*` 事件词汇

事件声明在 `runtime-types.ts` 里，按用途分四组：

| 事件 | 模式 | 用途 |
|---|---|---|
| `agent/created` | serial（await） | 每个 Agent 的初始化收尾；监听器可以 await 安装工具与提示词 |
| `agent/disposed` | emit | Agent 离开注册表，在驱动收敛与作用域回卷之后、会话解绑之前 |
| `agent/status` | emit | `idle` ⇄ `running` |
| `agent/inbox/inserted` / `claimed` / `discarded` | emit | 逐条的 inbox 投影同步通知 |
| `agent/pre-step` | waterfall | 拒绝或改写即将进入 step 的消息批次 |
| `agent/request` | waterfall（已废弃） | 只调整请求控制项，不得改 provider/model/effort |
| `agent/request-error` | waterfall | 失败模型请求的恢复入口 |
| `agent/turn-stopping` | serial（await，无 `next`） | 回合即将关闭前的最后干预点 |
| `agent/assistant-stream` | emit | 进程本地的一次流式发布（start/chunk/end） |
| `agent/error` | emit | 步骤或回合出错的上报 |

派发不是直接 `ctx.emit`，而是经过 `agentEvents(ctx, agent)` 返回的融合派发器。它把两件事绑在一起：`this` 用的是 `scopeTarget(agent, agent)` 生成的 scope carrier，payload 里的 `agent` 字段由派发器注入。这样"作用域键"和"载荷里的主体"不可能分叉，agent-scoped 监听器只会收到属于自己那个 Agent 的事件。派发器在 Agent 构造时构建一次，热路径上不再分配。

`emit` 的实现特意不用 Cordis 的默认 emit：默认实现通过 `Array.map` 调用回调，一个同步抛错会饿死后面的监听器。融合派发器自己遍历回调集合并逐个捕获同步抛错与 Promise 拒绝，因为 Agent 通知是"不可否决"的。

#### 模型选择的持久化

`Agent.model` 不是内存里的一个字段，而是一个折叠出来的持久状态。它由循环包在 `Service.init` 里注册的 `modelSelection` 投影维护，`AgentModel` 只持有"本 Session + 活 options + 投影读取器"三样东西，**不保留第二份选择副本**。

投影状态只有两个槽：

源码：packages/core/agent/src/model-selection.ts

```ts
export interface ModelSelectionProjectionState {
  readonly lastUsed: ModelSelection | null
  readonly pending: ModelSelection | null
}
```

折叠规则是：`model/selection` 事件把最后一次记录的完整选择放进 `pending`（与已有值相等时返回同一个 state 对象，不产生新引用）；`request/header` 事件把该 header 的 config 折成 `lastUsed`，并且当 `pending` 与被使用的选择相同时清空它。被适配器默认化的 effort 在折 `lastUsed` 时会被省略（`selectionOfHeader()` 检查 `adapterDefaults.reasoningEffort === true`），于是后续请求会重新解析默认值，而不是把它钉成显式选择。

读取优先级由 `AgentModel.current()` 实现：`pending ?? lastUsed`，两者都没有时回落 `AgentOptions` 的 `provider`/`model`/`reasoningEffort`；三者都凑不齐 provider 与 model 时返回 `undefined`，循环随即以"agent 没有 provider/model"报错。`select()` 是全量替换：等值的记录是 no-op，而"只等于初始 options 的选择"仍会被记成 `model/selection` 事件。

`model/selection` 是 **log-only** 事件：它进日志、不进推导出的模型历史。客户端看到的 `ModelSelectionProjection` 是 `{ lastUsed, next }`，其中 `next = pending ?? lastUsed`，而 `next` 为 null 只可能发生在"既没有记录过选择、也没有发过请求"的阶段——那时 route 由 `AgentOptions` 提供。

分叉历史也在里面：投影会包含从父会话继承的事件，所以分叉出来的 Agent 第一次 `current()` 就能读到父会话最后一次请求用的模型。普通恢复保留已记录的选择；只有入口显式覆盖模型时才会先构造一个完整选择再 `select()`，并且只在路线不变而配置省略 effort 时保留上一次的显式 effort。

#### 注册表还有一份兼职：归档准入

`AgentRegistry` 构造函数里调用 `installTurnArchiveAdmission`，回答了 Workspace 注册表的一个问题："这条会话还有东西在跑吗？"运行中的 turn 会以 `workspace/session-activity` 上报 `turn` 家族；`workspace/session-stop` 则用与用户点停止相同的语义取消它——`agent.cancel({ kind: 'user' })`，但**不带**停止按钮的 `keepInbox`，所以排队输入会被一条带日志的 inbox splice 丢弃，而不是在归档后的会话上再次唤醒它。

### `core/agent-loop` — 唯一的具体驱动

- **一句话职责**：把"调模型、跑工具、重复"这个循环实现出来，并把每个模型可见事实落进会话日志。
- **规模**：源码 2,130 行，6 个源文件；服务键 `ctx.agentLoop`。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 846 | `AgentLoop` 服务、Config schema、声明式 Agent 启动、工厂注册、创建/恢复事务与 teardown |
| `src/agent.ts` | 726 | `ReactLoopAgent`：phase、turn/step 状态机、请求装配、取消 |
| `src/inbox.ts` | 318 | `ReactLoopInbox` 与 `inbox` 投影（队列 + 声明 + 结算） |
| `src/assistant-stream.ts` | 141 | `AssistantStreamAttempt`：一次模型尝试的紧凑流 + 三类活帧 |
| `src/runtime-context.ts` | 93 | 每步的运行时上下文快照（`<system-reminder>`） |
| `src/constants.ts` | 6 | 并行工具调用默认上限（从 `dsh-tools/pipeline` 转出） |

#### 创建与恢复共用一条带回滚的初始化

`createAgent` 与 `resume` 最终都进 `initializeAgent`。它做的事按顺序是：

```text
1. 构造 ReactLoopAgent（此时它还不在任何注册表里）        ← 同时建好 scope、model、inbox、dispatch
2. 存储"自上次游标以来"尚未落盘的会话事件（appendUnstoredSuffix）
3. ctx.sessions.enter(session) + announce(session)         ← 会话先进 store
4. inbox.restoreInterrupted()                              ← 恢复被中断回合留下的"未开步"声明
5. await setup(agent.ctx, agent)  →  setupCommit?.commit() ← 作用域在这里被组合出来
6. ctx.agents.enter(agent) + announce(agent, source, signal) ← 串行广播 agent/created
7. ready = true；把句柄返回调用方
```

第 5 步的 `setup` 有个明确契约：**只组合、不驱动**。它拿到的是 `agentCtx` 与一个尚未发布的 `Agent`；`agentCtx` 拥有注册（工具、提示词段/变量、`restrict()`、监听器、await 的子插件），显式传入的 Agent 提供它的 Session，Context 上不设反向的 Agent 属性。回调是受信任的同进程代码，所以这条是约定而不是运行时限制——但如果你在 setup 里驱动 Agent，就会在会话还没进注册表的时候开出模型请求。

失败路径的语义写得很细：

- setup 抛出/拒绝、`commit()` 抛出、所有者被销毁，都会回卷作用域，**不广播** Agent 创建；但**已经写入的会话事件保留**。
- 失败初始化**保留**已恢复的 inbox 输入（`agent.cancel({ kind: 'disposed' }, { keepInbox: true })`），避免把排队输入释放成新回合。
- 已经发出的通知保持可观察，并收到配对的销毁通知：`session/disposed` 在所有移除路径上都会发，包括"Agent 创建还没广播就 setup 失败"。
- 如果取消发生在持久化还在获取写句柄的阶段，可能更早拒绝；那个迟到的句柄在创建结算时被关闭（`raceAbortCall` 的 `releaseAbandoned`）。

`resume` 还多两步，都在拿写句柄之后：

1. `persistence.open(id, 'write')` **先**拿写所有权，于是同进程内并发恢复同一条会话会被排除；冷读之前必须已经有写句柄。
2. 读回物理上合法的日志后，用 `interruptedTurnClosers(persisted)` 为被中断的最后一个回合补上合成收尾（缺的工具结果、`step/end`、`turn/end`），把它们当作普通批次追加到同一句柄上。这就是"中断尾修复"——物理合法性由持久化后端负责，语义合法性属于 Agent 层。

正常恢复保留会话已记录的模型选择；声明式配置的恢复会在发布前把配置里的路线记成 Session 选择（`applyConfiguredRoute`），并在路线不变、且配置省略 effort 时保留上一次的显式 effort。

#### turn 与 step 的状态机

驱动实例的内部状态只有三个 `Phase`：`idle`、`maintenance`、`running`。公开的 `status` 是前两者的合并：只有 `running` 报 `running`。

```text
                 send(wakeup=true) / whenIdle 之后有排队工作
   ┌────────┐ ────────────────────────────────────────────► ┌─────────┐
   │  idle  │                                                │ running │
   │        │ ◄─────────────────────────────────────────── │         │
   └────────┘    kick() 收敛（activityDone resolve），        └─────────┘
     ▲  ▲        且没有 wakeRequested / 队列为空                 │  │
     │  │                                                       │  │
     │  └── runMaintenance(task) ──► ┌──────────────┐           │  │
     │                              │ maintenance  │ ──────────┘  │
     └──────────────────────────────└──────────────┘              │
             任务结算（wakeRequested 且仍有排队 → wakeDriver）     │
                                                                  │
        running 内部按 turn 与 step 推进：                         │
                                                                  ▼
        turn/start ─ 领取（全部 next-step + 1 条 next-turn）
            │
            ├─ agent/pre-step ── reject ─────────────► turn/end: blocked（无 step）
            ├─ 首批被改写为空 ───────────────────────► turn/end: completed（无 step）
            │
            ▼
        step/start
            ├─ agent/request（废弃钩子）→ prepareCall → 提交 system/user → 记 header
            ├─ 流式：start · chunk* · end → assistant/message | assistant/attempt
            ├─ 有 tool-call？ → tools.execute → 结果与 additionalContexts
            │      返回 null  ──► 再进一个 step（工具还欠一次请求）
            │      返回 completed ──► 若 next-step 仍非空，也再进一个 step
            ▼
        step/end
            │  回合要关闭了？
            ├─ agent/turn-stopping（serial，监听器可 agent.steer 续命）
            └──────────────────────────────────────► turn/end
                                                        │
                       还有排队工作？ ── 是 ──► 复用同一 phase，进下个 turn
                                      └ 否 ──► 回 idle
```

三个细节：`wakeDriver()` 在 `maintenance` 或"已 abort 的活动"上不会立刻开跑，而是把 `wakeRequested` 锁存，等收敛时重放；虽然锁存的唤醒如果队列已经空了会被抑制，但"空闲时收到唤醒"**总会**开一个 turn 边界，即使那条消息在驱动领取之前就被清掉。`disposed` 原因的取消从不锁存，所以 teardown 不会等一个模型回合。

#### 一次 step 做了什么

`ReactLoopAgent.step()` 是一个 `while (true)`，每一轮就是一次模型尝试：

1. `prepareRequest()`：读选项与（若自己已记过 header）最后一次 `request/header` 的控制器；把适配器默认化的字段剥掉再交给 `agent/request` 瀑布；校验监听器没有换掉 provider/model/effort；调 `ctx.llm.prepareCall()` 绑定适配器。
2. `systemPrompt.refreshContext()` + `runtimeContext.project()`：算出本次要用到的运行时上下文快照。
3. 提交 `systemUpdates(!firstAttempt)` 返回的写作——首次是增量，重试只写"中间发生过压缩"所要求的重建。
4. 首次尝试才提交被接纳的 `user/message` 批次（含被替换的运行时上下文候选）。
5. `buildRequest()`：按需记 `request/header` 与 `request/context`，从日志 `deriveMessages()` 推导历史并冻结，拼出 `GenerateOptions`。
6. 新建 `AssistantStreamAttempt`，`live.start()` 后逐块 `live.push(chunk)`，每块都检查取消信号。
7. 流结束后按 `finish.kind` 分流：`error`/`aborted` → 落 `assistant/attempt`，进 `agent/request-error` 瀑布；正常 → `live.blocks()` 组装成 `assistant/message`（带 `usage` 与内嵌紧凑流）；`max-tokens` 直接返回。
8. 没有 tool-call 就返回 `completed`；有就走 `ctx.tools.execute()`，然后把 `additionalContexts` 塞回 `next-step` 队列，返回 `null` 表示"还欠一次请求"。

`max-tokens` 是**黏性**的：只要本回合有任何一步撞上输出上限，后续正常完成的步骤不会把回合结果降级回 `completed`。

#### 请求头什么时候重新写

这是本节最值得单独记的一段，因为它解释"为什么日志里没有几十条一样的 header"。

`buildRequest()` 的判断顺序是：

| 情况 | 结果 |
|---|---|
| 本循环实例第一次请求 | 追加 `request/header`，`reason` 为 `initial`（日志里没有更早的 header）或 `resume`（会话已有 header 事件，如重启/分叉） |
| 后续请求且 header 与最近一次不同 | 追加 `reason: 'change'` |
| header 未变但本步声明了新的消息序列（`startsRequestSeries`） | 追加 `reason: 'series'` |
| 以上都不满足 | **不写**，继承最近一次 header |

会触发"新序列"的还有一处：`requestSurfaceGeneration !== session.surface.contentGeneration`，也就是表面被整体替换（含压缩）或发生过 image-offload 决策之后。所以"未改动的后续步骤、重试、同一序列里的普通后续回合"都继承上一份 header；而"历史里追加一条 prompt"不算替换，跟在它后面的请求也继承。

header 变了还会连带一个可见事实：如果工具集合发生增删，立刻追加一条 `developer/message`，内容是 `tool-addition`/`tool-removal` 块（有新增时才带 `headerSeq` 引用）。这条消息是模型可见的，所以必须落盘。

`request/context` 是另一条记录，只在 provider、model、`contextWindow`、`systemPromptUpdate` 任一相对上一份快照发生变化时才写。它承载的是"这条路线报了什么能力"，而不是控制项。

冻结的规则：`buildRequest()` 对推导出的每条消息做一次深冻结，并用一个 `WeakSet` 记住"这个身份已经被本循环冻结过"，所以只在同一 Agent 内部复用这份证明；恢复出来的消息保留自己的身份，构造请求时不会冻结它们的外层事件包。请求对象本身被冻结，但取消信号是活的。

#### 取消语义：半提交

取消是本章最容易讲错的地方。它的实际行为分三段：

- **`step/start` 之前取消**：`agent/request` 与 `prepareCall()` 都是异步阶段，两处都有 `signal.throwIfAborted()`；在这两段里取消，**系统和用户消息都不提交**，回合以 `aborted` 关闭且没有 step。
- **流式过程中取消**：已经投递给用户的文本会被收尾成 `interrupted: true` 的 `assistant/message`（`live.interruptedBlocks()` 非空时），或收尾成 `assistant/attempt`（没有可用内容时）。于是"用户已经看到的那部分"确实进了下一条请求的历史。README 的说法是"取消保留已经投递给用户的文本"。
- **传输句柄写入失败**：`cancel()` 在 `finally` 里 abort，所以清空队列写失败不会阻止中止已准入的工作；失败本身会传播给调用方。

`cancel()` 的默认行为必须背下来：**清空 inbox**（先 `next-step` 再 `next-turn`），除非传 `{ keepInbox: true }`。没有"只停一步、保留回合"的选项。

还有一个细节：`send()` 在插入之前就判定 `wakingAfterAbort`——如果这次是唤醒型投递、而当前 phase 已经 abort，那么目标会被改写成 `next-turn`，等被中止的活动收敛到 idle 后再跑。判定必须早于插入，因为一个重入的 splice 观察者可能在插入过程中再次 cancel，从而把它重新分类。

#### 失败与中断的工具结果修复

失败时循环不会让"有调用、无结果"的历史留在日志里：

- **步骤失败前**：`ToolCallRecovery` 监听 `session/event`，把本步中未得到回答的调用补成 `tool/result`；补写自己失败时抛 `AggregateError`（原始失败 + 补写失败），原始失败保留在 `turn/end` 里。补的代码有两个：已记录 `tool/call` 但没提交结果的用 `TOOL_OUTCOME_UNKNOWN`（结果文本会说明后果未知，只允许对只读/幂等操作自动重试），连调用记录都没有的用 `TOOL_NOT_STARTED`。
- **取消导致的未派发调用**：由工具管线补成合成的 `tool/call` + `ABORTED_BEFORE_DISPATCH` 结果对；模型可见文本固定为 `Error: tool call aborted before dispatch`。
- **已关闭的历史回合**：不重写。README 把这条列进已知限制。

#### inbox 的两个边界

`Agent.inbox` 是结构化的 `Inbox` 接口，但它背后是一个**持久投影**：每次改动都追加一条 `agent/inbox/spliced` 事件，投影注册表在 `Session.append()` 返回前同步折叠，所以活投影在 append 返回时就已经是新的。

两个边界的分工（领取发生在边界上，不是投递发生时）：

```text
 投递方法           目标队列            是否唤醒驱动     何时被领取
 ────────────────  ───────────────────  ──────────────  ───────────────────────
 followup(msg)  →  next-turn          →  唤醒         →  回合边界，每次 1 条
 steer(msg)     →  next-step          →  唤醒         →  最近的步骤边界
 inject(msg)    →  next-step          →  不唤醒       →  下一次被唤醒后的步骤边界

                 ┌──────────────────────────────────────────────┐
                 │  next-turn  [ m1, m2, m3, … ]                │
                 │    每条独占一个 turn；回合边界只取队头一条   │
                 ├──────────────────────────────────────────────┤
                 │  next-step  [ s1, s2, … ]                    │
                 │    回合边界取全部；步骤边界取全部            │
                 └──────────────────────────────────────────────┘
                              ▲
                              │ claim（纯删除 splice + 逐条 claimed 通知）
                              │
 回合边界：全部 next-step + 恰好 1 条 next-turn
 步骤边界：只取全部 next-step
```

三个投递方法其实是同一个 `send(message, target, wakeup)` 的三个固定预设：`followup` = (`next-turn`, 唤醒)，`steer` = (`next-step`, 唤醒)，`inject` = (`next-step`, 不唤醒)。差别只有两个维度：**进哪个队列**、**是否唤醒驱动**。

- `inject` 不唤醒，所以空闲的 Agent 会把它一直留在队列里，直到有 followup 或 steer 把它唤醒；它也可能错过"pre-step 已经领取了批次"的那个请求。
- `steer` 唤醒，空闲时会直接开一个回合；运行中则在下个步骤边界被消费。如果那一步被 `agent/pre-step` 拒绝，steering 会留在 inbox 等下一次唤醒。
- `followup` 的项会成为它自己那个回合的唯一普通消息。

领取（claim）的机制是循环包内部的 `ReactLoopInbox`：它用**纯删除 splice**（没有 `outcome: 'canceled'`）把提议的批次从队列里拿掉，然后逐条发 `agent/inbox/claimed { message, turn }`。只有普通移除和 `clear()` 才带 `outcome: 'canceled'` 并发 `agent/inbox/discarded`。

声明的结算规则全在 `inbox` 投影的 `apply()` 里，四个分支：

| 事件 | 折叠结果 |
|---|---|
| `agent/inbox/spliced`（无 outcome） | 移除的项记进 `claim.pending` |
| `agent/inbox/spliced`（`outcome: 'canceled'`） | 从 `pending` 与 `interrupted` 两个声明列表里剔除被丢弃的 id（插回来的除外） |
| `step/start` | `claim.pending` 清空（这些输入已经开始被使用） |
| `turn/end` | `claim.pending` 清空；若结束原因是 `interrupted`，这批声明转存到 `claim.interrupted` |
| `session/end-seed`（`inherited: true`） | 分叉继承父会话的队列，但**不**恢复父回合留下的未开步声明 |

回退路径：如果一个回合在 `step/start` 之前就因为失败或"保留队列的 Stop"结束了，循环会在写 `turn/end` **之前**调 `inbox.returnClaims()`，把整个已被领取的批次按声明顺序放回 `next-turn` 头部。这件事由 inbox 自己根据它的 `clear()`/`claim()` 调用决定，循环不保留回退状态。恢复会话时，若上一回合被中断，`restoreInterrupted()` 会在 `agent/created` 之前把这些声明放回队列。

所以一条"每次唤醒都在 step 之前失败"的消息会停在队头，直到它的原因被修掉或被所有者移除。

#### assistant stream 的三类帧

`agent/assistant-stream` 是**进程本地**的活发布，不是持久事实。`AssistantStreamFrame` 只有三种：

| 帧 | 关键字段 | 说明 |
|---|---|---|
| `start` | `attemptId`、`revision`、`turn`、`step` | 第一个 chunk 之前发布；`revision` 在一个 Agent 生命周期内单调，替换后从 1 重新开始 |
| `chunk` | `attemptId`、`revision`、`index`、`time`、`chunk` | `index` 从 0 开始稠密递增；`time` 用安全整数时间戳，和持久内嵌流共用 |
| `end` | `attemptId`、`revision`、`index`、`outcome` | `index` 是本次尝试发出过的 chunk 数量；`outcome` 是 `{kind:'committed', eventType, seq}` 或 `{kind:'abandoned'}` |

`AssistantStreamAttempt.settle()` 的次序是关键：**先**同步追加持久事件、拿到 `seq`，**再**发 `end` 帧并把 `eventType` 与 `seq` 带上。所以"已提交"的 `end` 帧一定对应日志里那条 `assistant/message` 或 `assistant/attempt`；`abandon()` 用于"不会再有持久尝试事件可提交"的情形。

每次 `push()` 做三件事：给 chunk 盖时间戳并喂给 `AssistantStreamAccumulator`（持久紧凑流）、喂给 `BlockAssembler`（组装内容块）、发一条 `chunk` 帧（活展示）。Web 的 Session-follow adapter 是这条活事件的唯一远程消费者；重放与恢复仍然展开内嵌的持久流。

#### 声明式 Agent 配置

`AgentLoop` 的 Config 有两块：`maxParallelToolCalls`（volatile，默认 10，`1` 表示串行）和 `agents` 数组。每个条目需要 `id`（稳定标签，新会话默认铸成 `${id}-session-<uuid>`），路线需要 `provider` 与 `model` 在提示词装配之前就有，`reasoningEffort`/`maxTokens`/`cwd`/`sessionId`/`resumeSessionId` 可选。`sessionId` 与 `resumeSessionId` 互斥，重复的精确身份在启动前就被拒绝（`validateConfiguredAgents`）。

`sessionId` 与 `resumeSessionId` 的成功路径还不一样：前者是"恢复或创建"——先按该精确 id 恢复，只有后端报 `SessionPersistenceNotFoundError` 才回落到首次创建，损坏、所有权冲突、后端故障都保持报错；后者必须已有持久历史。失败会通过 `agent-loop/config-start-failed` 上报给按身份缓冲工作的消费者，避免它们永远等下去。

启动器可以先 `ctx.provide(CONFIGURED_AGENT_IDENTITIES_KEY, …)` 给配置里的 `id` 指定精确会话身份；`applyLauncherIdentities` 会同时替换掉两个身份键，保证配置里写的身份不会和启动器给的并存。这条设计解决的是"上层覆盖层改了一行模型路线，顺手把会话身份弄丢了"的问题。

### `core/agent-default-model` — 部署级默认模型

- **一句话职责**：给"新建但没带模型路线的 Agent"回答一个问题——用哪个 provider/model。
- **规模**：源码 98 行，1 个源文件；服务键 `ctx.agentDefaultModel`。
- **关键机制**：
  - Config 三个字段都是 `Volatile`：`provider`/`model` 必填，`reasoningEffort` 可选；`Volatile` 意味着可以在运行时改写，`currentSelection()` 每次都采样当前引用。
  - `currentSelection()` 返回**分离的** `ModelSelection`；捕获到的值在后续操作读新配置时保持稳定。
  - `saveSelection()` 写回 profile：没有 `configEditor` 时是 no-op（保留组合里的那一行）；有编辑器时按提交顺序串行写入（`this.saves = saved.catch(() => {})`），一次失败只拒绝它自己的调用方，不阻塞后续保存。
  - 构造函数里 `settings.configure({ auto: false })`，把这个服务排除在自动设置投影之外。
- **边界**：只有一份进程级默认；它不校验目录成员资格（可用性诊断由真正发起请求的消费者负责）。

这条服务不参与请求装配本身：它只是被入口（Host、headless、ACP）在读"用户没选模型"时调用的一个普通服务。注意它与 `agent.model` 的层次不同——`agent.model` 是**单会话**的持久选择，`agent-default-model` 是**部署**默认，改前者不影响后者。

## 失败与边界行为

| 情形 | 行为 |
|---|---|
| 没有注册工厂就 `create()` | 抛 `no agent factory registered (load an agent-loop plugin)` |
| 同 id 重复注册 | `enter()` 立即抛 `agent "..." is already registered`；这是唯一的并发冲突边界 |
| setup / commit / 创建监听器失败 | 回卷作用域、移除会话、发配对销毁通知；已写入的会话事件保留，已恢复的 inbox 输入保留 |
| 所有者 fiber 在 setup 期间被销毁 | `abort` 以 `setup aborted: owner disposed during setup` 中止，teardown 仍跑到收敛 |
| 创建信号取消 | `raceAbortCall` 与 `raceAbort` 把取消原因透出；迟到的写句柄被关闭 |
| 恢复时没有持久化后端 | 抛 `cannot resume: session persistence is not configured` |
| 恢复读到被中断的尾回合 | `interruptedTurnClosers()` 生成合成收尾并作为普通批次追加 |
| `agent/pre-step` 拒绝，或首批被改写为空 | 不开 step；`reject` 以 `blocked` 关闭回合，空首批以 `completed` 关闭回合 |
| `agent/request` 换掉 provider/model/effort | 抛错并提示改用 `agent.model.select()`（在步骤准备之前） |
| 未注册的路线 | `prepareCall` 抛 `NO_ADAPTER`；若中间件能服务该路线，循环仍以提议配置继续，最终派发时才需要适配器 |
| 模型请求失败 | 落 `assistant/attempt`，进 `agent/request-error`；监听器返回 `{kind:'retry'}` 且不调 `next()` 时由它接管，否则 `LlmError` 关闭 step 与 turn |
| 中间件/结果处理/工具等插件失败 | 直接抛出并关闭回合；**插件失败结束回合，不结束循环** |
| 取消（`user`/`parent`/`hook`/`disposed`） | 写进 `turn/end` 的 `{kind:'aborted', reason}`；`reason` 是复制过的字段，避免把传输层加到 `AbortSignal.reason` 上的 `stack` 写进日志 |
| 队列写失败 | 仍中止已准入的工作，异常传播给调用方 |
| 关闭根上下文时仍有活跃 Agent | 最后的 `turn/end` 可能留在内存没落盘（已知限制） |
| 没有回合预算 | 循环本身不限制工具/steering 造成的回合膨胀；要限流请在 `agent/turn-stopping` 上写策略 |

## 要改这里从哪下手

1. **想让一次请求的采样参数不同**：别改循环。先看 `agent.model.select()`（模型/effort，必须在步骤准备之前）与 `AgentOptions.maxTokens`（输出上限）；`agent/request` 是废弃钩子，只为既有监听器保留。
2. **想在步骤进入前否决或改写输入**：挂 `agent/pre-step`，返回 `{kind:'reject'}` 或 `{kind:'enter', messages}`；如果是包裹型监听器，记得 `{ ...decision, messages }` 保留 `startsRequestSeries` 声明。
3. **想自定义失败恢复（重试/降级/换路线）**：挂 `agent/request-error`。接管时不调 `next()` 并返回 `{kind:'retry'}`；具体的重试执行参考 `llm/llm-retry`（第7章）。
4. **想给一个会话换一套能力（工具/提示词段/限制）**：用 `ctx.agents.create({ setup })` 在未发布的作用域里注册；不要改循环，也不要在 setup 里驱动 Agent。
5. **想加一个"回合结束后还想继续"的判定**：`agent/turn-stopping` 是 serial 且 await 的，对象化决策靠数据——监听器里 `agent.steer(...)` 后机器会重读 inbox；有新的 steering 就再跑一步。

## 本章落点

读完应该能回答：

- `AgentHandle` 的所有权模型是什么，`dispose()` 的七步顺序为什么这么排；
- 一次 `create`/`resume` 失败时，哪些东西被回卷、哪些被保留；
- turn 与 step 的分界在哪，什么时候一个回合可以没有 step；
- `followup`/`steer`/`inject` 三个投递方法差在哪两个维度；
- 请求头在哪些时刻被重写、什么时候被继承；
- 取消在三个阶段的三种结果，以及中断尾是怎么被修复的。

第7章接着往下走一层：`ctx.llm` 如何把循环拼出的 `GenerateOptions` 变成一条流，适配器、重试、token 计量各自负责什么。
