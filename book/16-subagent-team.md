# 第16章 子代理、团队与后台任务

## 这一层解决什么问题

一次 turn 是串行的：模型发请求、返回工具调用、执行、再发请求。任务里只要有互不依赖的长工作，串行执行就会把时间全花在等待上，而模型能看到的上下文又装不下所有细节。dsh 用三种机制把工作移出主 turn：子代理（把任务交给一个有独立 Session 的 child agent）、团队任务板（让一棵子代理树共享一张带依赖关系的任务 DAG）、后台作业（让已经在跑的东西在主 turn 结束后继续跑）。

三者的分工很清楚：子代理回答“谁来做”，团队回答“怎么分工、谁欠谁一个结果”，后台作业回答“跑得久的那部分放在哪、输出怎么读”。它们的共同前提是主 turn 只保留调度与汇总：子会话的工具调用、后台进程的 stdout、被裁掉的中间结果，都不进父会话的模型历史。

本章按这个顺序读：先看 `ctx.subagents` 这个能力接缝怎么注册 provider，再看两个进程内后端（spawn、fork）和四个进程外后端，然后是模型面的两个工具包，接着是树成员身份、递归深度与并发限制，最后是 Team 的任务板与 jobs 的后台作业。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `subagent/subagent` | `ctx.subagents` | 5539 | 子代理能力接缝：命名 provider 注册表、受管 activation、消息、发现与生命周期事件 |
| `subagent/subagent-fork-in-process` | 注册到 `ctx.subagents` | 83 | 进程内后端：用父会话已完成 turn 的前缀作为子会话 seed |
| `subagent/subagent-spawn-in-process` | 注册到 `ctx.subagents` | 59 | 进程内后端：在 `ctx.agents` 上起一个全新空会话的子代理 |
| `subagent/subagent-dsh-sdk` | 注册到 `ctx.subagents` | 561 | 进程外后端：用 TypeScript SDK 通过 stdio JSON-RPC 驱动一个完整 dsh 子进程 |
| `subagent/subagent-acp` | 注册到 `ctx.subagents` | 747 | 进程外后端：通过 Agent Client Protocol 驱动子进程里的 ACP agent |
| `subagent/subagent-claude-code` | 注册到 `ctx.subagents` | 893 | 进程外一次性后端：经官方 Agent SDK 跑真实 Claude Code |
| `subagent/subagent-codex` | 注册到 `ctx.subagents` | 1277 | 进程外一次性后端：经官方 app-server 协议跑真实 Codex |
| `subagent/tool-subagent` | 注册到 `ctx.tools`；可选 `ctx.subagentModelSelection` | 910 | 模型面委派工具：一个实例绑定一个 provider 与一个工具名 |
| `subagent/tool-subagent-control` | 注册到 `ctx.tools` | 388 | 模型面控制工具：`send_message`、`interrupt_agent`、`wait_agent`、`list_agents` |
| `team/agent-team` | `ctx.agentTeams` | 1115 | 共享任务板：带 revision 的 CAS 任务 DAG、Team 模式选择与 `agentTeam` 投影 |
| `team/tool-agent-team` | 注册到 `ctx.tools` | 258 | 模型面任务板工具：`team_task_create`、`team_task_list`、`team_task_get`、`team_task_update` |
| `jobs/jobs` | `ctx.jobs` | 722 | 后台作业接缝：id、所有者隔离、有界输出环、生命周期与事件流 |
| `jobs/jobs-local` | 注册到 `ctx.jobs` | 1055 | 进程内实现：作业记录、环形输出缓冲、拉取泵、按作用域分层的订阅 |
| `jobs/tool-jobs` | 注册到 `ctx.tools` | 699 | 模型面作业控制：`job_output`、`job_list`、`job_kill`，以及完成通知投递 |

## 一、共同骨架：一个接缝、多个 provider、两层消费者

`ctx.subagents` 的角色是 Service Definition（服务定义），它本身不执行任何子代理。执行者是一个个 provider：每个 provider 在 `registerProvider()` 时带一个唯一名字（`spawn`、`fork`、`acp`、`codex`、`claude-code`、`dsh-sdk`，名字可由配置改写），调用方按名字选一个。这与 `shell/` 的写法同构：接缝定契约，provider 定传输，consumer 定模型面。

注册是 Cordis 效果，所以注册与卸载是对称的：

```ts
// 源码：packages/subagent/subagent/src/index.ts
registerProvider(provider: SubagentProvider): () => void {
  const name = provider.name
  if (provider.start === undefined && provider.prepareContinuable === undefined) {
    throw new SubagentError(`subagent provider "${name}" must implement start or prepareContinuable`, 'UNSUPPORTED_CAPABILITY')
  }
  ...
}
```

两条不变量值得记住。第一，provider 必须具备 `start()` 或 `prepareContinuable()` 之一，否则在注册时就被拒绝（`UNSUPPORTED_CAPABILITY`），而不是等到第一次委派才失败。第二，卸载一个 provider 只阻止**新**的启动，不撤销已经交到持有者手里的 run：源码注释写的是 `removing a provider blocks new starts but does not revoke runs that were already returned to their holders`。这条规则让 HMR 或插件重载不会把正在跑的子代理抽掉地板。

### start-time 能力与 runtime 能力的区别

这是读这个包最容易混淆的一处，值得单独拆开。

`SubagentCapabilities` 是**启动时**的能力声明，四个布尔值：`agentOptions`、`agentPreset`、`outputSchema`、`depthLimit`。它的语义是“这个 provider 能不能接受这类启动参数”。`startActivation()` 在创建子代理之前逐项校验，缺一项就拒绝，且不会静默忽略：

```ts
// 源码：packages/subagent/subagent/src/types.ts
interface SubagentCapabilities {
  readonly agentOptions: boolean
  /** Supports selecting a preset independently of the parent's composition. */
  readonly agentPreset: boolean
  readonly outputSchema: boolean
  readonly depthLimit: boolean
}
```

而“这个 provider 是进程内还是进程外”不由能力表决定，由**方法存在性**决定：只要实现了 `prepareContinuable()`，这个后端就是本地的、可续的；只实现 `start()` 的，就是一次性外部执行。`startActivation()` 的分支正是这么写的：`prepareContinuable` 存在就走 `manager.startLocal()`，否则走 `manager.startExternal()`。所以 `SubagentCapabilities` 里没有 `continuable` 这一项——续聊能力不是声明，是有没有那个方法。

这套划分解释了为什么 `agentPreset` 的校验还额外要求 `!provider.inheritsParentContext`：一个已经继承父会话前缀的子代理，再让它换独立 preset，会让继承来的请求前缀与服务端缓存同时失效，所以只允许全新子代理选独立 preset。

### 三个概念：activation、descriptor、catalog

`activation` 是一次受管执行期（residency epoch）：它持有容量槽、子会话锁、执行句柄或外部 `SubagentRun`，对外表现为 `{ childId, name, messageId?, result, dispose }`。`dispose()` 只释放这一次 activation，不释放后来冷恢复出来的另一次。

`subagent/descriptor` 是一条版本化的、对模型隐藏的 session 事件，写在子会话自己的日志里，记录身份与委派后端。模型选择不写在这里，而写在子会话自己的 `model/selection` 事件里。`subagent/catalog` 是**父会话**拥有的记录，每个被创建的子代理一条，用来在没有子会话日志的情况下也能发现成员。catalog 载荷有四个版本（v0 本地模式、v1 增加 `unknown`、v2 增加 `external`、v3 增加名字），读取方支持全部四个版本。

## 二、进程内后端：spawn 与 fork

这两个包加起来 142 行，是整章最薄的两个，但它们定义了“进程内子代理”的全部差异。

### `subagent/subagent-spawn-in-process` — 全新子代理

- **一句话职责**：在同一个 Cordis 上下文里起一个全新子代理，子会话从空开始。
- **规模**：源码 59 行，1 个源文件；不占 ctx key，向 `ctx.subagents` 注册。
- **关键机制**：`prepareContinuable()` 直接返回 `{}`，即不贡献任何 seed；能力表全为 `true`（含 `agentPreset`）；`inheritsParentContext = false`。
- **与其他包的关系**：依赖 `ctx.subagents`；被 `tool-subagent` 或 workflow 之类的程序化消费方通过名字 `spawn` 选中。

它的配置只有一个字段：`providerName`，默认 `spawn`。插件特意不 inject `tools`，源码注释解释了原因：子代理工厂在 setup 阶段已经提供 `tools`，在这里再注入会改变本插件的 apply 时机，从而改变委派工具在模型可见工具列表里的位置。

子代理默认继承父的 provider、model、reasoning effort、maxTokens 与工作目录，这些在 `resolveChildAgentOptions()` 里合并，最后由 `resolveChildDepth()` 盖上子代理自己的深度值。

### `subagent/subagent-fork-in-process` — 带前缀的子代理

- **一句话职责**：把父会话已完成 turn 的前缀当作子会话的 seed，让子代理接着这段对话干活。
- **规模**：源码 83 行，1 个源文件；向 `ctx.subagents` 注册。
- **关键机制**：seed 的切点固定在上一个 `turn/end`，能力表除 `agentPreset` 外全为 `true`，`inheritsParentContext = true`。
- **与其他包的关系**：与 spawn 共用 `SubagentManager` 的本地路径，差异只在 seed。

切点为什么是 `turn/end` 而不是“当前日志末尾”：fork 发生的时刻，父代理自己的工具调用 turn 还开着，一个未闭合的 turn 无法当子会话的合法前缀重放，所以必须排除。源码里这段判断很短：

```ts
// 源码：packages/subagent/subagent-fork-in-process/src/index.ts
function completedTurnPrefix(parent: Agent): SessionEvent[] {
  const events = parent.snapshotEvents()
  const lastEnd = events.findLast(e => e.type === 'turn/end')
  if (lastEnd === undefined) return []
  // seq === array index (the append contract), so slice up to and including it.
  return events.slice(0, lastEnd.seq + 1)
}
```

三个后果需要记住。第一，seed 是**一次性快照**：fork 之后父会话再写什么都不会进子代理，没有实时共享。第二，第一个 turn 之前 fork，seed 为空，行为退化成 spawn。第三，seed 只带历史，不带权限：子代理仍然拿到全新的工具作用域，不继承父的 agent-local 工具限制。继承前缀的正面收益是请求前缀可以按字节复用服务端缓存，所以 shipped 的 fork 工具默认不开子代理模型选择——换模型会让这段前缀作废。

### spawn 与 fork 的对比

| 维度 | spawn | fork |
|---|---|---|
| 子会话初始内容 | 空，只有父代理发的首条任务 | 父会话已完成 turn 的连续前缀 + 首条任务 |
| `inheritsParentContext` | `false` | `true` |
| 独立 preset 选择 | 支持（`agentPreset: true`） | 不支持（`agentPreset: false`） |
| 继承的默认值 | 工作目录、lineage、provider、model、effort、maxTokens | 同上，另加历史 |
| 典型用途 | 自包含的子任务 | 评审、续写、基于本对话的分析 |
| 前缀缓存 | 子代理独立 | 可与父共享继承来的前缀 |

两者的共同点更多：都经 `SubagentManager` 创建，都受深度与容量约束，都进父会话 catalog，都能收到后续消息并冷恢复。

## 三、进程外后端：ACP、DSH SDK、Claude Code、Codex

四个包共享一个形状：每个子代理是**另一个进程**，有自己的运行时、模型和工具；父代理只交出任务与工作目录，收回来的是最终回答或一条安全诊断。中间消息、工具流量、stderr 都留在子进程里。它们的 provider 都实现 `start()` 而不是 `prepareContinuable()`，因此都是一次性执行：不接受后续消息，也不能冷恢复。

| 包 | 注册名默认值 | 启动时能力 | 边界特征 |
|---|---|---|---|
| `subagent-acp` | `acp` | 全部为 `false` | 子进程说 ACP；权限请求按 `permission` 配置自动答（默认 `reject`，或 `allow` 选第一个 `allow_once`/`allow_always`） |
| `subagent-dsh-sdk` | `dsh-sdk` | 仅 `agentOptions` | 子进程是一个完整 dsh 运行时，有自己的 profile 与有序 patch；带 `agentRouteDefaults` 基线 |
| `subagent-claude-code` | `claude-code` | 全部为 `false` | 经官方 Claude Agent SDK 跑真实 Claude Code，用平台固定运行时，不回退到宿主的 `claude` |
| `subagent-codex` | `codex` | 全部为 `false` | 经官方 app-server 协议起一个隔离 thread，`permissionMode` 选择非交互审批与沙箱行为 |

ACP 的 `capabilities` 全为 `false` 有一个明确目的：接缝会当场拒绝请求里出现的 `agentPreset`、`agentOptions`、结构化输出或深度上限，而不是悄悄忽略。同理，`dsh-sdk` 只声明 `agentOptions`，因为它确实能收路由参数，但子运行时自己管递归预算，所以用它的部署会把工具配成 `maxDepth: 'provider-managed'`。

Codex 的 `wire.ts` 有 711 行，注释说明它只做 0.153.4 版 app-server 协议的产物适配，帧与请求关联由共享的 JSON-RPC 传输层负责。这类“协议适配层单独成文件”的结构值得注意：它把会被上游版本打破的东西隔离在一处。

四个外部后端都通过 subprocess 接缝管理子进程，所以进程约束（沙箱、SSH、信号）走的是第9、10章的同一套机制，而不是各自实现一套 spawn。

## 四、模型面：`tool-subagent`

- **一句话职责**：给模型一个具名工具，把任务交给一个配置好的 provider。
- **规模**：源码 910 行，6 个源文件；注册到 `ctx.tools`，另可选注入 `ctx.subagentModelSelection`。
- **源码结构**：`index.ts` 工具注册与 provider 生命周期镜像；`model-selection.ts` 子模型路由合并与预检；`list-models.ts` 的 `list_subagent_models` 发现工具；`preset-selection.ts` preset 默认值与白名单。
- **关键机制**：一个实例 = 一个 provider + 一个工具名；工具的存在时间严格等于 provider 的存在时间；每次调用启动一条受管 activation 并立刻返回子代理名字，不等结果。
- **与其他包的关系**：消费 `ctx.subagents`；被 Team 工具与工作流间接复用。

“工具存在时间等于 provider 存在时间”是它的核心设计：插件在 provider 在场时注册工具定义，provider 离开时随之释放。这样兄弟插件的加载顺序、provider 的重载都不会留下一个指向已消失 provider 的工具。每个实例必须有唯一的 `toolName`，要委派到多个后端就挂多个实例。

工具返回的是名字，不是结果：

```ts
// 源码：packages/subagent/tool-subagent/src/index.ts（工具结果语义见对应 README）
// 顶层调用在结果呈现元数据里记录：
{ kind: 'activation', name: <子代理全名> }
```

它不做等待，因为等待由完成通知负责：调用方仍在线时，运行时在子代理收敛后把通知作为 user 角色消息投给父代理；通知可达一个空闲的父代理，并因此触发一次独立的模型请求。这也是工具指导文本里那句“只在等待子代理结果时结束你的 turn，而不是睡眠或轮询”的来由。

`inheritsParentContext` 还直接改写工具的措辞：全新子代理拿到的描述是“它看不到这段对话”，fork 子代理拿到的是“它看不到当前这个还没结束的 turn”。源码注释说明了理由：让模型不会去复述或省略一段根本不存在的上下文。

深度上限在这里有第二层作用：`maxDepth` 省略时读 Host 的 `subagent.maxDepth` 设置（初始 1），每次委派都重新解析；数字型上限要求 provider 声明 `depthLimit`；`'provider-managed'` 表示把预算留给进程外后端。到达上限时工具**仍然可见**，只是每次尝试启动都会被子代理服务以错误结果拒绝——隐藏工具会误导模型以为自己没有这个能力。

## 五、模型面：`tool-subagent-control`

- **一句话职责**：让树内代理互相发消息、打断后代、等待自己的下一步输入、发现整棵树。
- **规模**：源码 388 行，3 个源文件；注册到 `ctx.tools`。
- **源码结构**：`index.ts` 四个工具的统一注册；`wait-agent.ts` 精确调用者收件箱等待；`list-agents.ts` 整树发现与活动投影。
- **关键机制**：四个工具都不自己做生命周期路由，一律委托 `ctx.subagents`；名字解析只做“地址→Session id”，不授予任何权限。
- **与其他包的关系**：依赖 `ctx.subagents`、`ctx.agents`、`ctx.systemPrompt`。

`send_message` 的语义值得逐条读完：调用者必须是活的 root 或者一个驻留的可续子代理；目标必须是同一棵树里的 root 或可续成员；正在工作的目标在下一步收到 Steer 输入，空闲目标被启动成一个 turn；只有目标会被冷恢复，它的创建祖先保持离线。成功返回**收件箱接受**（`messageId`），永远不等于回复。消息会被框成 `Agent <发送者名字> sent a message:`，并以 `{ kind: 'agent-message', form: 'relay', senderSessionId }` 记账。

`interrupt_agent` 是发令即返回的：取消信号在返回前已经发出，但目标可能还要跑一会儿才观察到。本地目标只停当前 turn：排队的消息留着，后代继续跑，子代理仍可续聊。外部后端则永久停止且不能再收消息。

`wait_agent` 等的是**调用者自己**的下一步收件箱，既不消费输入也不启动代理。它有一个不显眼但重要的细节：同一个模型工具调用里（比如一个 `run_code` 程序块），如果之前的等待已经报告过某些 pending id，后来的等待不会因为这些 id 再立刻返回；否则一个等待循环会在同一批输入上空转。实现上按 Agent 记下 `{ rootCallId, ids }`，只有出现未报告过的新输入才结束等待：

```ts
// 源码：packages/subagent/tool-subagent-control/src/wait-agent.ts
const onInput = (): void => {
  const pending = agent.inbox.nextStep
  if (pending.some(message => seen?.has(message.id) !== true)) {
    reported.set(agent, { rootCallId, ids: new Set(pending.map(m => m.id)) })
    finish(() => { resolve({ timedOut: false }) })
  }
}
```

订阅先于读 pending 建立，所以不存在“刚读完、输入刚好到达”的窗口。`timeout_ms` 默认 30000，取值 10000 到 3600000。等到的 `timedOut: false` 只说明有新输入，并在代码执行结束后才交给模型；`timedOut: true` 只表示超时，不表示任何一方失败。

`list_agents` 返回 `{ running, limit, agents }`。容量来自共享的槽池，包含 starting、驻留空闲、stopping 和外部子代理，不含 root，且降配后 `running` 可以大于 `limit`。行状态只有 `running` 与 `inactive`——它描述 turn 活动，不描述任务是否完成。读不出来的分支会标成 `corrupt`、`unsupported` 或 `unavailable`，而那一行本身仍然是个可寻址成员。

这个包还注册一段 `subagent:identity` 运行时上下文，给每个代理一段身份说明：root 是 `lead`，子是完整路径名，并附带“完成任务时用 `send_message` 把自包含结果发给委派你的人”。这段文本是让子代理在不共享父上下文的前提下仍能交付结果的关键。

## 六、树成员身份、递归深度与并发

这一节把散在各个包里的身份规则集中起来，因为它们是同一套机制的三面。

```text
                       Host 进程
  +--------------------------------------------------------------------+
  | ctx.subagents = SubagentRuntime                                    |
  |   providers: Map<name, SubagentProvider>                           |
  |     spawn / fork / acp / dsh-sdk / codex / claude-code             |
  +--------------------------------------------------------------------+
            ^ registerProvider(provider)：effect 作用域，卸载不撤销已返回的 run
            |
            | startActivation({ provider, label, name?, prompt, parent, signal, delivery })
            v
  SubagentManager（每次调用一条 activation）
    |- 兄弟名预留（同步，先于任何 await）
    |- 深度检查：父 depth + 1 <= maxDepth（Host 设置默认 1，0 表示禁止委派）
    |- 容量槽预留：每棵树的 ActivationPool，Host 设置 maxActiveSubagents 默认 8
    |- 本地路径：prepareContinuable() -> 若带 seed 则作为前缀 -> ctx.agents.create
    +- 外部路径：start() -> SubagentRun（一次性，无收件箱）

  子会话树（root 的模型面名字固定为 lead）
    lead                  depth 0    root，不占容量槽
    |-- reviewer          depth 1
    |     `-- checker     depth 2    （maxDepth = 2 时才允许）
    `-- analyst           depth 1
  每个节点 = 一个独立 Session + 父会话 catalog 里的一条记录
  capacityOf(root) -> { running, limit }
    running 含 starting / 驻留 / stopping / 外部子代理，不含 root
```

### 名字

Session id 是唯一的执行身份：路由、鉴权、持久化、任务归属全都认它。名字只是模型面引用。规则是：每个子代理的名字在自己创建者的孩子中唯一，1–32 个小写字母、数字或连字符，以字母开头，且不能叫 `lead`；省略时取第一个空位 `agent-1`、`agent-2`。全名是从 root 起的斜杠路径，不带 `lead/` 前缀，例如 `reviewer/checker`。任何一环没有名字的后代，其名字退化为 Session id。

`resolveName()` 只沿路径读 catalog：`lead` 直接返回 root 的 id；带斜杠但匹配不到就抛 `AGENT_NAME_NOT_FOUND`；不带斜杠且匹配不到则原样当 Session id 返回——因为单个 token 本身可能就是 id。解析成功**不授予**任何权限，发消息、打断、任务指派都要再按解析出的 Session id 单独鉴权。

### 深度

深度是可持久化的、单调的：`delegationDepthOf(agent)` 取会话头里的 `delegationDepth` 与运行时 `AgentOptions.subagentDepth` 的较大值。源码注释把理由写得很清楚——一个被恢复的子代理带着全新的 options 回来，如果从零开始计数，它就会像顶层代理一样继续委派。

```ts
// 源码：packages/subagent/subagent/src/depth.ts
return Math.max(agent.session.header.delegationDepth ?? 0, runtime ?? 0)
```

深度只在子代理**创建时**被父深度加一算出来，并写进子会话头的创建元数据。它属于 lineage 数据，不影响可见性：子代理看不到父的 agent-local 工具限制，父也不因深度而少看到什么。

### 并发

并发是进程内、每棵树一份的槽计数。`maxActiveSubagents` 默认 8，接受正整数；root 不占槽；创建与冷恢复都在让出之前预留，销毁在清理完成之后才归还；待处理输入与正在停止的 activation 仍然计入。到上限时创建直接拒绝（`ACTIVATION_LIMIT_REACHED`，浏览器侧提示则是 `subagent/delivery-unavailable`），**不排队**——理由写在 README 里：一个正在等后代的父代理，不能再去等自己已占满的那个槽。

## 七、团队任务板：`agent-team` 与 `tool-agent-team`

Team 是加在一棵已有子代理树上的协调层，不是另一套成员模型。

### `team/agent-team`

- **一句话职责**：给一棵子代理树一张持久的共享任务板，以及一个保存下来的 Team 模式选择。
- **规模**：源码 1115 行，10 个源文件；`ctx.agentTeams`。
- **源码结构**：`index.ts` 插件入口与配置校验；`task-board.ts` CAS 命令、DAG 校验与派生视图；`journal.ts` 在 lead 会话日志上的串行事务；`projection.ts` 回放与 `agentTeam` 客户端视图；`task-graph.ts` 依赖图完整性校验。
- **关键机制**：任务是一条完整快照，每次变更 `revision` 加一；`blockedBy` 必须指向未删除的任务且保持无环；`writeScopes` 是咨询性的路径前缀，不是锁。
- **与其他包的关系**：用 `ctx.subagents.rootOf()` 解析树根，不维护第二套成员权威；要求 `sessionPersistence`。

树的身份只有一套：Team 用 `subagents.rootOf()` 得到的 root Session 作为任务板所有者，中间创建者下线不影响这个根，普通 Session fork 会另起一棵树。历史遗留的 `team/member` 记录仍可读，但不再授予任何指派权限。

任务板的核心规则是 CAS。每次修改都带 `expectedRevision`，旧的更新会拿到 `TEAM_TASK_STALE_REVISION`，因此不会覆盖别人的新工作。任务状态四态：`pending`（未开始或已释放）、`in_progress`（有 owner）、`completed`（满足阻塞者）、`deleted`（保留的墓碑，不占 `maxTasks`、不进列表）。

依赖校验在 `task-graph.ts` 里，覆盖三种违规：缺失、重复、成环。它先用一次遍历校验每条边指向的存在且未删除，再用 DFS 检测环，所以任何一次变更之后整张图都是合法的。

```ts
// 源码：packages/team/agent-team/src/index.ts
async updateTask(caller: Agent, request: UpdateTeamTaskRequest, signal?: AbortSignal): Promise<TeamTaskView>
```

指派权限是分开的：root 可以把自己或任意可达的可续后代指为 owner，其他成员只能自己认领。`completed` 与 `deleted` 任务不产生写作用域重叠警告；警告永远不会阻塞任何操作。

### `team/tool-agent-team`

- **一句话职责**：Team 模式开启时，给树内每个代理四个共享任务工具与一段协作政策。
- **规模**：源码 258 行，1 个源文件；注册到 `ctx.tools`。
- **关键机制**：工具与 `team:policy` 段落都跟随 root Session 的 Team 选择；root 不可用时整个 Team 工具集消失；owner 参数走 `ctx.subagents.resolveName()`，结果回显为 `owner: ownerName ?? ownerId`。
- **与其他包的关系**：只消费 `ctx.agentTeams` 与 `ctx.subagents`；不注册任何消息、发现或打断工具，那三个职责留在 subagent 包里。

四个工具是 `team_task_create`、`team_task_list`、`team_task_get`、`team_task_update`。它们与标准子代理工具并存，分工明确：Task 变化**不会**结束 `wait_agent`、不会往收件箱塞消息、不会唤醒空闲代理；需要别的代理行动就显式 `send_message`。这条规则避免了“任务状态变更”变成隐式唤醒源。

政策的固定文本值得抄下来，因为它就是这套分工的说明书：

```md
Agent Teams is available in this session.
The Team Lead and all teammates share the same working directory and filesystem. ...
Use the names returned by subagent, subagent_fork, or list_agents as owner ...
Task changes do not end wait_agent calls, add inbox messages, or start idle agents.
```

工具注册是 per-Agent 的：代理被创建、fork、恢复，或者有子代理在 `subagent/start` 加入树时设置；收到 `team/mode` 会话事件与 `agent/disposed` 后更新。政策文本在提示词装配时求值。政策已经被接受之后再关闭 Team，会追加一条撤回通知；卸载插件则在下次被接受的装配时追加退役通知。

## 八、后台作业：`jobs`、`jobs-local`、`tool-jobs`

### `jobs/jobs` — 接缝

- **一句话职责**：定义后台作业的契约：id、按会话的所有权、生命周期、有界输出环与事件流。
- **规模**：源码 722 行，6 个源文件；`ctx.jobs`。
- **源码结构**：`index.ts` 抽象 `JobRegistry`；`types.ts` 全量共享词汇；`view.ts` 浏览器安全的只读投影；`error.ts` 的 `JobError` 与闭集错误码；`archive-admission.ts` 接入 Workspace 归档判定。
- **关键机制**：抽象类在构造时检查 `new.target`，直接挂这个包会立刻抛错——否则会注册出一个没有任何方法实现的 `ctx.jobs`，把配置错误推到很远的地方才暴露。
- **与其他包的关系**：实现由 `jobs-local` 提供；模型面由 `tool-jobs` 提供；归档判定由 `workspace/workspace` 注册表消费。

作业 id 的形状是 `<kind>-<short-uuid>`，后缀是 16 个小写十六进制字符。id 可预测，所以边界是**授权**而不是保密：每个读写操作都接受一个可选的调用方 Session id，省略时只能看见无主作业；有主作业按 owner 会话围栏，别的代理读不到也停不掉。

输出模型是这个包最需要理解的部分：每个作业有且仅有一条有界输出环，两种读者：

- 模型侧是**消费式读**（`read`）：从模型游标读，读完把游标推进到当前总量，结算后第一次读还会带上生产者结果。
- 观察者侧是**非消费式读**（`readAt`）：按绝对字节偏移读已保留的块，永不移动模型游标。

两者读同一批字节，互不干扰。环形缓冲的保留是有界的：追加超出存活上限就丢最旧的块，读者落在窗口之下会拿到有损读（`lossy`）而**不是错误**；结算时裁剪到结算上限，但绝不低于模型还没消费的字节，所以一个在首次 `job_output` 之前就结束的作业，仍然能交出存活上限里保留的全部内容。

结算是一次性的、先到先得：写一条终态记录、释放所有 waiter、然后派发一轮带容错的 `settled` 事件。事件里的 `awaited` 标记表示这次结算释放了一个活着的 `wait`，于是完成通知方就知道“等待者已经自己收到终态了”，不必再报一次。

```ts
// 源码：packages/jobs/jobs/src/types.ts
export type JobEvent =
  | { readonly type: 'registered' | 'progress' | 'stopping' | 'removed'; readonly job: JobView }
  | { readonly type: 'settled'; readonly job: JobView; readonly cause: JobSettleCause; readonly awaited: boolean }
  | { readonly type: 'output'; readonly id: JobId; readonly owner?: SessionId; readonly total: number }
```

订阅过滤器有三档：`{ owner }`、`{ owners: 'all' }`、`{ owners: 'scope' }`。最后一个是关键：一个注册表服务进程内所有组合，挂在一个 preset 下的作业控制不能收到另一个 preset 的代理的事件，所以按注册上下文的作用域链派发。

### `jobs/jobs-local` — 实现

- **一句话职责**：在 harness 进程里跑作业：内存记录、环形输出、拉取泵、按所有者隔离的准入与拆除。
- **规模**：源码 1055 行，4 个源文件；向 `ctx.jobs` 注册。
- **源码结构**：`index.ts` 配置、准入、生命周期、拆除；`ring.ts` 环形缓冲；`pump.ts` 每个作业一个定时拉取；`events.ts` 作用域分层的事件路由。
- **关键机制**：每个作业一条 `TrackedJob`（状态、环、模型游标），每次调用投影出新的只读视图；准入在启动前完成；拆除永不因取消失败而死锁。
- **与其他包的关系**：实现 `jobs` 契约；被 `tool-jobs` 与实现自身的 shell/PTY 生产方消费。

四个配置默认值决定了资源边界：`maxConcurrentJobsPerOwner` 为 10（按精确 owner 计 `running` 加 `stopping`，无主作业共用一个桶）、`retainBytes` 为 262144、`settledRetainBytes` 为 16384、`pumpPollMs` 为 150。

容量计数没有用引用计数，而是按 owner 的活动作业数：

```ts
// 源码：packages/jobs/jobs-local/src/index.ts
const active = this.activeJobCount(owner)
if (active >= this.maxConcurrentJobsPerOwner) {
  throw new JobError(`background job limit reached for this owner (limit: ${this.maxConcurrentJobsPerOwner}); ...`, 'JOB_LIMIT_REACHED')
}
```

到上限时 `start()` 在生产者运行**之前**就失败，既不排队也不抢占，错误信息直接告诉模型该怎么做：先 kill 一个不需要的、等一个跑完、再重试。终态历史不占容量，一个 stopping 作业的位置只有生产者的 `done` 结算才释放。

启动还有一道前置：没有 controller 服务这个 owner 就拒绝启动，错误码 `JOB_CONTROLLER_UNAVAILABLE`，并把缺哪个插件写进消息里。这道检查的意义是：不允许启动一件 owner 永远收不回来、也停不掉的工作。加载 `tool-jobs` 就是在附着一个 controller。

### `jobs/tool-jobs` — 模型面

- **一句话职责**：给模型三个工具与完成通知，并且是让后台作业能启动的那个 controller。
- **规模**：源码 699 行，2 个源文件；注册到 `ctx.tools`。
- **源码结构**：`index.ts` 工具、结算订阅、模型 kill 集合、持有读、输出封顶；`render.ts` 渲染状态行与消费增量。
- **关键机制**：读可以带等待；通知按“忙碌注入下一步、空闲唤醒一个 turn”分道；`awaited`、模型请求过的 kill、teardown 结算都不发通知。
- **与其他包的关系**：消费 `ctx.jobs`、`ctx.tools`、`ctx.systemPrompt`，并通过 `ctx.agents` 找通知目标。

三个工具的语义分别是：`job_output(job_id, wait?, timeout_ms?)` 消费式读，每个响应以 `[status: ...]` 结尾，`wait: true` 时在结算、超时、或当前 step 有用户输入排队时结束；`job_list()` 一行一个作业；`job_kill(job_id, reason?)` 请求取消，作业真正停下后才结算为 `killed`。

调度上有一个细节：`job_list` 声明为并行安全，因为它只读状态快照；`job_output` 与 `job_kill` 保持独占，因为一个消费流游标和一次性结果，另一个会请求取消。

通知的投递分道是这一层最微妙的地方。忙碌的 owner 把通知注入下一步（turn 在收件箱还有东西时不会关闭，所以同时结算的多个作业只花一个 step，而不是一人一个 turn）；空闲的 owner 则被唤醒一个 turn，因为一条没被认领的通知就是一个模型永远不知道的完成。默认唤醒不设上限，`maxConsecutiveWakes` 才给它设限：每个 owner 被唤醒这么多次之后，通知降级为注入；认领任何用户消息会重置预算。这个上限拦的是“被唤醒的 turn 又启动一个作业、它的完成再唤醒自己”的自激链，代价是预算用尽的无人值守会话会停在那里等下一次用户输入。

有一条容易忽略的实测约束：内联通知只有当**完整文本**装得进 `inlineOutputBytes`（默认 2048 字节）与生产者的 `outputLimitBytes` 时才内联，否则改成“用 `job_output` 读它的输出”，让大输出走工具结果，从而受工具管道的溢出策略约束。

## 九、失败与边界行为

### 子代理失败

`SubagentRun.result` 在子代理层面的失败**不 reject**：模型或传输失败会以 `stopReason: 'error'` 正常 resolve，让消费方能把它映射成一个 `isError` 工具结果；只有接缝无法表示为停止原因的基础设施故障才 reject。`stopReason` 的可选值是 `completed`、`aborted`、`error`、`max-tokens`、`refusal`，且它是合并可扩展的，消费方必须对未知值走默认分支。

清理失败与结果分离：一次清理失败不会替换已经捕获的执行结果，activation 的 `result` 与父通知保留那份结果，同时 `dispose()` reject、`subagent/end` 事件记为失败。反过来，捕获失败会在拆除之后 reject `result`。

启动阶段的失败会回滚：`startActivation()` 在发布之前失败时，provider 必须先清理未发布的半成品再 reject，manager 回滚 activation 与容量槽，不会返回 id。如果 provider 在目录解析期间被移除或替换，创建会在调用任何 provider 之前抛 `PROVIDER_CHANGED`，提示对当前注册重试。

### 递归超限

深度检查在创建时做一次，失败抛 `SubagentDepthError`（`DEPTH_EXCEEDED`），带 `attemptedDepth` 与 `maxDepth` 两个字段。运行时 `subagentDepth` 不是非负安全整数时抛 `INVALID_DEPTH`。深度上限为 0 表示禁止任何委派；宿主设置里显式给了工具深度（包括 `'provider-managed'`）就以工具为准。

注意这里是“拒绝启动”，不是“隐藏工具”：模型在到达上限后仍能看到工具与一段深度提示（`Delegation depth for <tool>: current N, maximum N, remaining levels 0`），真正挡住它的是每次启动时的检查。

### 作业被杀死

`kill` 的顺序是：先调生产者的取消，再改状态为 `stopping`。生产者抛错会原样传播且不改状态。作业只有在工作真正停下后才结算为 `killed`；模型请求过的 kill 会被记住，于是这条结算不发通知（模型自己知道）。

三种失败模式值得单独写。第一，生产者取消后**不结算 `done`**：注册表无法把它与“慢停止”区分，于是这个作业会一直占着一个容量桶，直到服务生命周期结束——只有显式抛错才能被安全地强制失败。第二，最终结算在拆除期间**不保证落盘**：正常的一次性完成、信号关闭或硬退出都可能在最终 `job/settled` 写入之前停掉会话路由或关掉写入方，所以消费方在缺结算时必须把区间当作“不完整”，不能自己发明完成时间。第三，作业记录是进程内的：进程退出后实时记录与输出环都消失，只有已经落盘的 `job/registered` / `job/settled` 还在。

### 树与任务板的边界

`drainDescendants([root])` 会关闭这棵树的准入、停掉所有实例、并等待待启动与清理收敛，任一分支失败则在全部收敛后抛一个聚合错误。宿主必须在释放 root 句柄之前调用它，否则后代继续独立运行。只取消一个 activation 的 `dispose()` 不会停后代。

Team 侧有三个必须承认的缺口：任务变更之后**没有自动释放 owner**（不活动、被打断、进程退出、工作失败都不释放）；派发通知只能到活着的本地成员；历史遗留的 `team/message/queued` 记录永远不投递，也不产生确认。持久化写失败会抛 `TEAM_TASK_PERSISTENCE_UNCONFIRMED`，意思是任务已经可见但持久化状态未知——正确做法是先读这条任务，再决定要不要重试。

另外两个跨包的不对称之处：Team 需要 root 活着才能提供工具，但历史任务在缺少保存过的模式记录时默认视为开启；以及子代理的 `inactive` 状态只是“没有 turn 在跑”，既不代表任务完成，也不保证 `send_message` 会成功。

## 十、要改这里从哪下手

1. **新增一个子代理后端**：实现一个 `SubagentProvider` 类，声明准确的 `SubagentCapabilities` 与 `inheritsParentContext`，然后写 `apply(ctx, config)` 里一行 `ctx.subagents.registerProvider(...)`，配置用 schemastery 定义 `providerName`。进程内的只需要 `prepareContinuable()`，进程外的只需要 `start()`；两者都实现会被当成进程内。参考 `subagent-spawn-in-process/src/index.ts`（59 行）作模板，再看 `subagent-acp` 怎么处理进程边界与权限。
2. **改委派工具的模型面行为**：从 `tool-subagent/src/index.ts` 的 `defineTool` 定义、`DELEGATION_SECTION`（`tool:subagent`）与 `model-selection.ts` 的路由预检入手。注意工具的存在时间绑定 provider，添加字段时也要顾及 `provider.inheritsParentContext` 对措辞的影响。
3. **改树身份或容量语义**：名字规则在 `names.ts`，深度在 `depth.ts`，槽在 `activation.ts` 的 `ActivationPool`，准入在 `manager.ts` 的 `startLocalNamed` / `startExternalNamed`。改容量语义要同时看 `capacityOf`、`list_agents` 的容量行、以及工具指导里插值进去的并发数字。
4. **改任务板语义**：命令在 `team/agent-team/src/task-board.ts`，图校验在 `task-graph.ts`，持久化事务在 `journal.ts`，客户端视图在 `projection.ts`。要让新状态或新字段进模型面，还得改 `team/tool-agent-team/src/index.ts` 的四个 schema 与政策文本。
5. **改作业输出或通知**：环与裁剪在 `jobs-local/src/ring.ts`，拉取泵在 `pump.ts`，消费/非消费读的分界在 `jobs/src/index.ts` 的 `read`/`readAt` 契约里，通知分道在 `tool-jobs/src/index.ts` 的结算订阅与 `render.ts` 的渲染。动这一块时务必保持“消费式读唯一”这条不变量，否则 Web 端的 `job.follow` 与模型会互相偷字节。
