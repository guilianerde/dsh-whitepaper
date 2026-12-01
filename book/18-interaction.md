# 第18章 人机交互面

Agent 会做一些不该无人值守就执行的事：删文件、往 workspace 外面写、跑一条需要加宽沙箱的命令。它也会需要人给一个它自己得不出的信息：选哪个方案、这段计划能不能过。DSH 把这两类需求拆成互相独立的接缝——一个是“这个具体动作能不能做”，一个是“这个人愿不愿意回答一个问题”。再加上表达这些选择的界面词汇（权限预设、命令面板、动作卡片）、把密钥留在配置文件之外的凭据层、可以热改的插件配置，以及事后的人类反馈，就构成了本章这一整片人机交互面。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `interaction/user-approval` | `ctx.approval` | 430（2 文件） | 一次性权限决策接缝，在 `approval/request` waterfall 上分发给组合好的 answerer，默认 fail-closed |
| `interaction/permission-presets` | `ctx.permissionPresets` | 641（3 文件） | 把沙箱模式与审批策略捆成一个用户可见的 Permissions 选择器 |
| `interaction/tool-ask-user` | 注册到 `ctx.tools` | 332（2 文件） | 暴露 `ask_user_question` 工具，让模型向人提问 |
| `interaction/user-questions` | `ctx.userQuestions` | 985（4 文件） | 提问/回答接缝：校验问题、驱动 answerer waterfall、挂起工具调用 |
| `interaction/commands` | `ctx.commands` | 734（4 文件） | 插件拥有的人类命令注册表，命令不变成模型消息 |
| `interaction/action-cards` | `ctx.actionCards` | 638（4 文件） | 回答下方的可选动作卡片：卡片状态、用户动作、状态通知 |
| `account/deepseek-account` | `ctx.deepseekAccount` | 1,575（7 文件） | DeepSeek 浏览器登录、账号授权记录、Platform 资料与通知读取 |
| `account/deepseek-auth` | `ctx.deepseekAuth` | 372（2 文件） | 一次 DeepSeek 请求用哪种凭据（API key 还是账号登录），并把 header 交出去 |
| `credentials/credentials` | `ctx.credentials` | 485（3 文件） | 凭据引用接缝：配置里只写名字，provider 拥有值 |
| `credentials/credentials-local` | 注册 `ctx.credentials` | 930（1 文件） | 默认的机器本地凭据库：私有 YAML 文件，优先级高于环境回落 |
| `credentials/authorization` | `ctx.authorization` | 541（2 文件） | 插件拥有的授权流程：需要与人对话才能拿到的凭据 |
| `settings/settings` | `ctx.settings` | 704（4 文件） | 从插件 Config schema 派生表单，编辑写入活动 profile 的 patch |
| `feedback/command-feedback` | `ctx.sessionFeedback` | 197（2 文件） | Session 级反馈：仅记录的事件、`/feedback` 命令、`sessionFeedback` Remote |
| `feedback/message-feedback` | `ctx.messageFeedback` | 490（2 文件） | 单条 assistant 消息的评分、类别与备注，写入会话日志 |
| `identity/anonymous-user-id` | —（函数导出） | 100（1 文件） | 每个 harness home 一个匿名 UUID，供遥测与反馈关联 |

## 18.1 一次“要不要批准”的完整瀑布

先看审批，因为它是本章唯一一条强制性的、可以被拒绝的路径。图里的每一层都是真实存在的代码位置：模型发起工具调用，工具管线给出 `ask` 决策，审批服务追加审计对，answerer waterfall 决定结果，调用方按结果继续或失败。

```text
 模型 tool_call(name=bash, sandbox_permissions=danger-full-access)
        │
        ▼
 core/tools pipeline.prepare()
   ├─ tools/pre-execute waterfall ──▶ decision.kind = 'allow' | 'deny' | 'ask'
   │                                   （bash 的沙箱升级在这里给 ask）
   ├─ decision.kind === 'ask'
   │        │
   │        ▼  pipeline.serviceAsk()
   │   ctx.approval.request({ agent, toolName, callId, reason, displayReason, signal })
   │        │
   │        ├─ ① 检查 turn 是否打开（projection approvalState.turnOpen）
   │        │     否 → throw（审计对必须被 turn 的提交/重放边界包住）
   │        ├─ ② session.append('approval/asked', { id, toolName, callId?, reason? })
   │        ├─ ③ decide()
   │        │    ├─ signal 已中止 ────────────────────────▶ 'cancelled'
   │        │    ├─ 有效策略 = 'never' ──────────────────▶ 'rejected'（不分发）
   │        │    └─ ctx.waterfall(scopeTarget(agent), 'approval/request', req,
   │        │              () => 'unavailable')
   │        │         ├─ UI answerer（ui-approval 浏览器卡）──▶ 'allowed-once'
   │        │         ├─ ACP answerer（机器通道）──────────▶ 'allowed-once' | 'rejected'
   │        │         ├─ answerer 抛错 ──────────────────▶ 'unavailable'
   │        │         ├─ 返回值不在词表里 ────────────────▶ 'unavailable'
   │        │         └─ 全部 next() 到底 ────────────────▶ 'unavailable'
   │        ├─ ④ session.append('approval/decided', { id, outcome })
   │        └─ ⑤ 与 request.signal 竞速；signal 胜出则 'cancelled'，迟到答案被丢弃
   │
   └─ 'allowed-once' → 继续执行；rejected/cancelled/unavailable
         └─ ApprovalError(APPROVAL_REJECTED / _CANCELLED / _UNAVAILABLE)
            → tool/result 里一条 Error: 文本，模型看到的是“被拒绝”，不是“失败”
```

这张图里有一个容易被忽略的性质：**审批的结果不是布尔的“允许/禁止”，而是四值闭集**。`allowed-once` 只授予被问的那一次动作；`rejected` 是明确的“不”；`cancelled` 是提问被撤回；`unavailable` 是“没有可用的回答者”。后三者对调用方都等于拒绝，但模型看到的文本不同，因为“人拒绝了”和“没有审批通道”需要不同的下一步。

## 18.2 `interaction/user-approval` — 一次性决策接缝

- **一句话职责**：回答一个问题——这个具体动作可以继续吗；并在回答不明确时一律失败为 closed。
- **规模**：源码 430 行，2 个源文件；`src/index.ts` 337 行，`src/types.ts` 93 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | `ApprovalService`：请求分发、私有审批状态、策略写路径、system-prompt 贡献 |
| `src/types.ts` | `ApprovalRequestId` brand、`ApprovalOutcome`、审计事件与 waterfall 声明 |

### 关键词表

`ApprovalOutcome` 是封闭联合；`ApprovalPolicy` 只有 `'ask'` 与 `'never'`；`ApprovalRequestEvent`（以及同进程的 `ApprovalRequest`）带 `agent`、`toolName`、可选 `callId`、可选 `reason`、可选 `displayReason`、可选 `signal`。请求**故意不带工具参数**：answerer 通过 `callId` 把提示挂到已经流式呈现的那个工具调用上，而不是再渲染第二份可能漂移的副本。

源码：`packages/interaction/user-approval/src/types.ts`

```ts
/** Closed approval outcomes: a one-shot grant, explicit rejection, withdrawn
 *  request, or unavailable answerer. Callers fail closed on `unavailable`. */
export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
```

```ts
/** Localized presentation only; never persisted in approval audit events. */
readonly displayReason?: { readonly en: string; readonly [locale: string]: string }
```

`ApprovalPolicy` 定义在 `index.ts` 而非 `types.ts`：它是服务策略，不是 wire 载荷。

### 分发与审计是同一次操作

`request()` 要求请求方所在的 session 处在一个打开的 turn 里。这条约束不是形式主义：`approval/asked` + `approval/decided` 这对审计事件必须被持久日志的提交/重放边界包住，一个落在两个 turn 之间的裸事件在重载时与崩溃残尾无法区分。所以空闲调用会在追加任何事件之前就抛出。

源码：`packages/interaction/user-approval/src/index.ts`

```ts
async request(req: ApprovalRequest): Promise<ApprovalOutcome> {
  const session = req.agent.session
  // 空闲调用在追加任何事件之前就抛出：审计对必须被 turn 的提交/重放边界包住。
  if (!this.approvalStateOf(session).turnOpen) throw new Error('approval.request() outside an open turn: ...')
  const id = brandString<ApprovalRequestId>(randomUUID())
  session.append('approval/asked', { id, toolName: req.toolName, ... })
  const outcome = await this.decide(req, session)
  session.append('approval/decided', { id, outcome })
  return outcome
}
```

审计事件是 log-only 的，不进入模型 transcript。模型能看到的是调用方最终推导出的工具结果，加上运行时上下文快照里的当前策略。

### `decide()` 的四处防御

私有方法 `decide()` 集中了全部失败语义，值得逐条读：

1. **signal 已中止直接返回 `cancelled`**，不进入分发。
2. **`never` 策略在服务内部、分发之前判定**。这条注释解释了为什么不能做成一个监听器：
   > The 'never' policy is decided HERE, before any dispatch: a listener registered with `prepend: true` after this service mounts would sit ahead of any gate LISTENER, so a listener-shaped gate cannot keep the documented promise.

   只有服务自己的请求路径才能保证“无论注册顺序如何，`never` 都确定性拒绝”。
3. **同步抛错的 answerer 必须落在与异步抛错相同的容纳路径上**。所以先 `Promise.resolve().then(() => this.ctx.waterfall(...))` 进入 promise 链，再分发；若写成 `Promise.resolve(call())`，一个在第一个 `await` 之前就抛出的监听器会逃出容纳。
4. **非词表返回值归一化为 `unavailable`**，不泄漏进调用方的封闭联合 switch。

waterfall 的终点是一个返回 `'unavailable'` 的默认函数，这就是“没有 answerer 就 fail closed”的落点。

### 信号竞速与迟到答案

源码：`packages/interaction/user-approval/src/index.ts`

```ts
if (signal === undefined) return answer
return await new Promise<ApprovalOutcome>((resolve) => {
  const onAbort = (): void => { signal.removeEventListener('abort', onAbort); resolve('cancelled') }
  signal.addEventListener('abort', onAbort, { once: true })
  void answer.then((outcome) => { signal.removeEventListener('abort', onAbort); resolve(outcome) })
})
```

abort 赢了竞速之后，后面那次 `resolve` 是对已结算 promise 的空操作——迟到答案在构造上就被丢弃，不需要额外的“已作废”标志。

### 策略如何到达模型

服务在初始化时注册两个东西：一个私有投影 `approvalState`（`key: 'approvalState'`、`stateVersion: 1`、schema 是 `{ policy, turnOpen }`），以及一个 system-prompt 上下文贡献 `approval:policy`。

投影的 `apply` 只看三类事件：`approval/policy` 改 policy，`turn/start` 与 `turn/end` 改 `turnOpen`，其他事件返回同一个引用（这是注册表的变更门）。它的大小不随事件数增长，注册表把它包含在持久 checkpoint 里，但事件日志仍然是权威。

上下文贡献有两段固定文本，分别是 `NEVER_SENTENCE` 与 `ASK_SENTENCE`。它们跟着保留的历史走，所以切换策略是**追加**一份新的完整快照，而不是重写稳定的请求头前缀——这一点对 KV cache 是决定性的。

源码：`packages/interaction/user-approval/src/index.ts`

```ts
setPolicy(agent: Agent, policy: ApprovalPolicy): void {
  const previous = this.effectivePolicy(agent.session)
  if (previous === policy) return
  setApprovalPolicy(agent.session, policy)
  agent.inject(createUserMessage({
    content: [{ type: 'text', text: `The user changed the approval policy from "${POLICY_NOTICE_NAMES[previous]}" to "${POLICY_NOTICE_NAMES[policy]}".` }],
    source: { kind: 'user-approval' },
  }))
}
```

`effectivePolicy` 的顺序是：投影里的会话覆盖 → 配置默认（schema 已把缺省值填成 `'ask'`）→ `'ask'`。`overrideOf()` 只读覆盖、不套用默认值，供需要区分“用户显式选过”和“走默认”的调用方使用。

## 18.3 `interaction/permission-presets` — 决定要不要问

权限预设回答的是另一个问题：为什么有时候弹审批、有时候不弹。它把两个本来独立的旋钮捆成一个产品级选项：沙箱模式（`ctx.shell.sandboxMode`）与审批策略（`ctx.approval.config.policy`）。两者仍然各自由自己的服务执行——预设只负责选择和写透。

- **规模**：源码 641 行，3 个源文件；`src/index.ts` 554 行，`src/types.ts` 77 行，`src/client.ts` 10 行（类型出口的纯再导出）。
- **关键机制**：

默认表只有两项：`workspace-write`（`workspace-write` + `ask`）与 `danger-full-access`（`danger-full-access` + `never`）。名字 `custom` 与 `auto` 是保留的：前者是“当前旋钮组合不匹配任何预设”的派生状态，后者是 Auto review 集成。

构造函数里有三道硬校验，任何一道失败都意味着组合配置错了，而不是运行时再降级：

- 表里出现 `custom` 或 `auto` → 抛错（保留名不能被配置占用）。
- `ctx.shell.sandboxMode === undefined` → 抛错。预设捆绑了一个沙箱模式，把插件组合在一个不约束的 bash 执行器之上是配置错误。
- 组合默认值不匹配任何预设而 `defaultPreset` 也没给 → 抛错并要求显式配置。

### 写路径：先记意图，再改旋钮

`set()` → 私有 `apply()`：解析预设 → 若目标是 `auto` 先跑同步准入检查 → 读当前值 → 只有 `current !== name` 时才追加 `permission/preset` 事件 → 然后对**差异旋钮**调用各自的规范 setter（`setSandboxMode`、`setApprovalPolicy`）。

顺序很重要：先记身份，后改旋钮。当两个预设共享同一个 bundle（例如 `auto` 与某个记录过的组合），`permission/preset` 事件保留了用户的真实意图，而旋钮事件只记录机制事实。净零选择（选中的就是当前生效的）不追加任何事件。

源码：`packages/interaction/permission-presets/src/index.ts`

```ts
private apply(session: Session, name: string, setApproval: (policy: ApprovalPolicy) => void): void {
  const spec = this.resolve(name)
  if (name === AUTO_PRESET) this.autoAdmit?.()                       // 同步准入检查先于任何写
  const current = this.current(session)
  const knobs = this.permissionState(session)
  if (current !== name) session.append('permission/preset', { preset: name })   // 先记用户意图
  if (spec.sandbox !== (knobs.sandbox ?? this.ctx.shell.sandboxMode)) setSandboxMode(session, spec.sandbox)
  if (spec.approval !== (knobs.approval ?? this.ctx.approval.config.policy ?? 'ask')) setApproval(spec.approval)
}
```

### 读路径与 `custom`

`current(session)` 读必需的 `permissions` 投影（`stateVersion: 2`，折叠 `permission/preset`、`sandbox/mode`、`approval/policy` 与 `session/end-seed` 四类事件）。解析顺序是：仍然匹配的最后一次选择 → 第一个配置匹配项 → `custom`。还有一个 `auto` 的特例：记录过的 `auto` 身份在审批策略为 `never` 时也算匹配，因为委派的子会话会钉住 `never`，让审查者的拒绝成为最终结论。

Client 视图只有 `{ currentValue }`；`catalog()` 返回完整的进程级可选项：配置项按表序，`auto` 在其集成存活时跟随其后。`custom` 可以标注当前控件，但永远不作为可选择的行出现。

### 会话钉住与空会话复用

挂载时会钉住所有活着和未来的 Agent 的 Session：真正全新的会话获得配置默认预设与两个旋钮事实；种子化或部分初始化的会话保留其有效旋钮值，只补齐缺失的持久事实。这个判断由投影拥有的 `seeded` 标记做出，来自与旋钮值同一份增量状态。

`agent/created` 监听器在投影注册之前安装，所以激活期创建的 Agent 会失败而不是跳过钉住；`prepend: true` 让它排在普通创建观察者之前，那些观察者可能读取已经记录的权限事实。反过来，之后用 `prepend` 注册的监听器会跑得更早，不能假定钉住已经完成。

有两条失败路径值得记住：投影读者还没就绪就创建 Agent 会让创建回滚（调用方必须等插件激活之后再创建或恢复 Session）；存储的 `auto` 身份在 Auto 集成缺席或拒绝准入时让发布失败，服务既不重写它，也不悄悄推导成 Full access。

## 18.4 `interaction/tool-ask-user` 与 `interaction/user-questions` — 提问与计划评审

这两包是消费者与接缝的关系：`tool-ask-user` 注册模型可见的工具定义，`user-questions` 拥有服务与投影。

### `tool-ask-user`

- **规模**：源码 332 行，2 个文件；`src/index.ts` 120 行，`src/timed.ts` 212 行。
- **关键机制**：插件以函数形态导出（`name = 'tool-ask-user'`、`inject = ['tools', 'userQuestions']`）。`Config` 的 `mode` 在 `'legacy'` 与 `'timed'` 间选，默认 `legacy`；`timeout` 允许 `-1` 或 1 到 2,147,483 之间的整数，默认 120。`legacy` 注册阻塞式工具；`timed` 交给 `registerTimedAskUser`。

源码：`packages/interaction/tool-ask-user/src/index.ts`

```ts
export const Config: z<Config> = z.object({
  mode: z.union(['legacy', 'timed']).default('legacy'),
  timeout: z.union([-1, z.number().step(1).min(1).max(2_147_483)]).default(120),
})
export const name = 'tool-ask-user'
export const inject = ['tools', 'userQuestions']
```

工具结果渲染是 `JSON.stringify` 到单个文本块，所以模型拿到的是紧凑 JSON，而不是更丰富的内容块词汇。这是有意的：答案的结构化值保留在持久日志里，模型面只需要可读的一种形态。

### `user-questions` 的服务面

- **规模**：源码 985 行，4 个文件；`src/index.ts` 390 行，`src/projection.ts` 332 行，`src/types.ts` 180 行，`src/timed-wait.ts` 83 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | `UserQuestionService`：校验 + answerer waterfall + 已排队回复的记账 |
| `src/projection.ts` | 把 `ask_user_question` 的工具事件折叠成可回答的问题集合 |
| `src/timed-wait.ts` | 前台问题的存活期与 Client claim；持久问题状态留在投影里 |

`ask()` 的校验序列是它最重要的部分，因为每一条都对应一种实际会出错的调用：

| 校验 | 失败码 |
|---|---|
| 信号已中止 | `ASK_ABORTED` |
| 问题数组为空 | `EMPTY_QUESTIONS` |
| 带 agent 但该实例不是注册表里的确切 live root | `CALLER_NOT_LIVE` |
| 该 live agent 的 `origin` 是 `subagent` | `DELEGATED_CALLER` |
| 声明的 `intent` 与选项不一致 / 缺 `detail` / 审批意图带了 `wait` 或 `multiSelect` | `BAD_INTENT` |
| waterfall 没有任何 answerer 接受 | `NO_PROVIDER` |
| answerer 抛了非 `HarnessError` | `PROVIDER_ERROR` |

带 agent 的调用会通过 `scopeTarget(agent, agent)` 分发，agentless 的调用走不限定作用域的 waterfall，只对未限定作用域的本地监听器可用。

### 两种展示意图

一个问题可以带 `intent`，改变呈现方式但保持选项标签与调用方的决策策略不变。

- `plan-review`：命名批准选项，`detail` 是被评审的计划 markdown。UI 可以把它渲染成评审决策而不是一般选项列表。
- `approval`：一个阻塞问题，固定 reject/allow 与可选 always-allow 动作，可带 subject 元数据与本地化文案。它的动作标签必须互异且恰好覆盖提供的选项，不能多选、不能有 timed wait。

这两种意图都返回原始选项标签，老 UI 可以按通用流程渲染。`plan-mode` 用的是 `plan-review`：

源码：`packages/plan/plan-mode/src/index.ts`

```ts
intent: { kind: 'plan-review', approve: APPROVE_LABEL, callId: exec.callId },
```

也就是“演示只改呈现，答案编码两种意图完全一致”——intent 从不改协议。

### 投影与迟到回答

`userQuestions` 投影（`stateVersion: 2`）从既有事件重建可回答的问题集合，没有单独的等待/焦点/截止时间状态。它只看 `request/header` 里记录的**工具 schema**：只有该 header 声明了带 `timeout` 参数的 timed `ask_user_question` schema 时，原生调用才会被跟踪；阻塞的 legacy 工具从不声明它。这条细节在写投影折叠时最容易漏——timed 调用可能省略 `timeout` 实参，但 schema 仍然说明它是 timed。

一个 `tool/result` 只有在带 pending 载荷、或是 Session resume 修复追加的合成 `TOOL_OUTCOME_UNKNOWN` 结果时，才把问题标成 `continued`；答案批次把它移入 `settled`；任何失败把它丢弃。迟到的回复在 `user/message` 被接纳时把 `continued` 移入 `settled`，答案批次从那条消息里读出来——因为那个 timed 调用自己的结果记录的是超时，transcript 行没有别处可读用户最终选了什么。

源码：`packages/interaction/user-questions/src/index.ts`

```ts
@Remote
answer(agent: Agent, callId: ToolCallId, answer: AskUserQuestionAnswer): boolean {
  this.assertLiveRoot(agent)
  const question = this.continued(agent).find(item => item.callId === callId)
  if (question === undefined) return false
  ...
}
```

`answer()` 的授权就是投影本身：`continued` 条目恰好是仍可回答的 timed 提问，而审批提问从不进入投影。直接读折叠还让这个方法避开任何观看者能安装的 answerer。

`attachWait` 是一个流式 Remote（`@Remote({ mode: 'stream' })`），产出一帧 `remainingMs` 后结束——Client claim 是业务 Remote 流，不是 Gateway 的投递。`TimedQuestionWait` 持有原始 Host 截止时间，只在没有 claim 时跑自己的计时器。无人在场时的超时只中止前台 request 的私有 signal 并返回 pending，**从不取消 Turn**。

## 18.5 `interaction/commands` — 人类命令不是模型消息

- **一句话职责**：让用户在交互式 UI 里执行 `/command [input]`，命令与其结果都不变成模型消息。
- **规模**：源码 734 行，4 个源文件；`src/index.ts` 533 行，`src/types.ts` 121 行，`src/builtin.ts` 49 行，`src/brand.ts` 31 行。
- **关键机制**：

命令行的语法是：字节零处的斜杠 + 小写名字（字母、数字、`_`、`-`）+ 行尾或空白。名字之后的一切——包括分隔空白——都是该命令的 `rawInput`，语法由命令自己拥有。不是语法上合法的命令行，或名字未知的行，会被适配器拒绝，而不是变成模型 prompt。

插件用 `ctx.commands.register()` 注册：小写名字、发现用描述、可选 `input` 提示、handler。可选的有品牌 `definitionId` 给定义一个稳定的插件命名空间身份；它与展示文案和执行用的 `commandId` 无关。同一作用域内重复注册同名命令会抛错。

源码：`packages/interaction/commands/src/index.ts`

```ts
register(definition: CommandDefinition): () => void {
  const registered = normalizeDefinition(definition)
  return this.layers.effect(
    this.ctx,
    layer => layer.commands.insert(registered.definition.name, registered),
    { label: 'commands.register()' },
  )
}
```

注册是一次 `layers.effect`：`layers` 按 agent 合并全局层与 agent 作用域层，所以返回的 disposer 正好撤回这一条定义，而作用域由“从哪个 Context 调用”决定——普通 Context 上是全局，命令注入过的 agent Context 子插件上是那个 agent 专用。

### 生命周期是两条 log-only 事件

`execute()` 铸造一个 `commandId`，在 handler 运行之前追加 `command/run`，在结算时追加 `command/done`（带结果 kind 与逐字文本）。两者都是直接的独立追加：没有 turn 包住它们，持久化在普通 checkpoint 与 teardown 时排空它们。只有准入失败（语法或名字未知）不写任何东西——它们从未进入 handler。

`command/run` 追加失败让执行大声失败；`command/done` 追加失败在“handler 本来就失败”的路径上被容纳，这样 handler 自己的错误仍是报告出来的失败。

成功结果可以可选地通过 `sourceEventSeq` 指名一个更早的非命令权威领域事件；抛出或被中止的 handler 结算为 `kind: 'error'`。

### 作用域与附件

注册放在全局层与 agent 作用域层，按 agent 用 `ScopedLayers` 合并。子注入形态——命令生产插件挂在 `agent.ctx` 之下并声明自己的 `commands` 注入——在没有让核心 agent loop 依赖 UI 服务的前提下保留了 agent 作用域。一个 agent 作用域的命令遮蔽同名全局定义，只对该 agent 有效。

附件准入发生在 executor 而不是 composer：发给未声明 `input.attachments` 的命令的附件、缺席的附件存储、未知的 Session 作用域上传收据、超限的图片批次，各自在 handler 运行之前结算为错误。校验拒绝不会开始任何附件写入；一次存储失败可能留下不可达的内容寻址对象等待延迟回收，但不发布任何模型可见消息。

取消是协作式的：调用方的 abort signal 停止注册表继续等待 handler，但忽略信号、已经把副作用放到外部系统的 handler 可能继续跑。被取消或抛出的 handler 结算为 `command/done` 的 error。

## 18.6 `interaction/action-cards` — 回答下方的可选动作

- **一句话职责**：让特性在不新增工具的前提下，于回答下方提供一个可选动作（例如“帮我建一个页面”）。
- **规模**：源码 638 行，4 个源文件；`src/index.ts` 362 行，`src/projection.ts` 130 行，`src/types.ts` 80 行，`src/fence.ts` 66 行。
- **关键机制**：

模型加载该特性的 skill，然后用一个 `action-card` fenced block 结束回答，块里是名词该动作的 JSON 对象（`action`、`title`、`brief`、对象 `details`）。浏览器半边隐藏这个块，turn 结束后卡片出现，**在用户动手之前什么都不运行**。

接纳不检查 kind：一个动作没有任何 kind 注册的卡片、或 `details` 不合 kind schema 的卡片，仍然会出现，但除“暂不”以外的每个动作都以 `unavailable` 拒绝。这个选择避免了“模型写了卡片却什么都不显示”的沉默失败。

卡片状态由 `actionCards` 投影（`stateVersion: 4`）从 `assistant/message` 的文本块里折叠出来：`src/fence.ts` 按 CommonMark 的 fence 规则在顶层和列表项里找块，匹配语言的方式与 Chat client 分发 fence 的方式一致，只接纳该 turn 的第一个有效块。它同时记录来自 `action-cards/decision` 事件与早期构建写下的 `plugin:action-cards/decision` 记录的决策，并把未上报的决策保留到一条 `through` 覆盖它们的 status notice 进入日志为止。

`record()` 也接受一个 kind 已注销的动作，因为 Cordis 并发地销毁插件的 effect，正在卸载的 kind 仍会记录它已经开始的工作的结果。`agent/pre-step` 监听器在更晚的监听器准备好 step 之后追加状态通知。

## 18.7 `credentials/*` — 只存引用，不存值

这一组三个包回答同一个问题的三面：配置怎么在不含密钥的前提下指名密钥、默认的本地存储怎么把解密文放进一个文件、以及“这个凭据必须问人才能拿到”时谁负责那段对话。

```text
   配置文件 / 设置表单                 接缝                      provider
   ─────────────────                 ─────────────            ────────────────────────────
   apiKey: DEEPSEEK_API_KEY  ──ref──▶ ctx.credentials
   （只有名字，没有值）                  │
                                        ├─ resolve(ref) ──────▶ ① 托管文件 $DSH_HOME/.credentials.yaml
                                        │                        ② 启动环境快照（不发事件）
                                        │                        ③ <cwd>/.env
                                        │                        ④ $DSH_HOME/.env
                                        │                       └─ 首个有值者胜；空值 = 不存在
                                        │◀── { value, source }
                                        ├─ describe(ref) ────▶ { configured, source, writable, masked? }
                                        │                       （永不返回完整值）
                                        └─ set(ref, value) ──▶ 在跨进程写锁下重读文档，只 patch 自己的键
                                                                 └─ 提交后发 credentials/reference-updated

   记录半边（没有环境可回落，记录的存在即全部事实）：
   CredentialKey("<owner>/<id>") ──▶ readRecord / describeRecord / listRecords
                                 ──▶ modifyRecord(key, mutate)   ← 唯一写路径（读-改-写，独占）
                                 ──▶ deleteRecord(key)
                                 └─ 提交后发 credentials/record-updated

   要问人才能拿到的凭据：
   ctx.authorization.registerFlow(flow)  →  一个 key 一个 flow、一次一个尝试
   ctx.authorization.begin({ key, method, signal, interaction })
        └─ flow.run 通过 interaction.notify/prompt 与人对话
             └─ 在本次尝试内提交记录 → status 'authorized'
```

图里那条“空值等于不存在”的规则贯穿所有 provider：一个空白永远不能冒充一个已配置的密钥。

### `credentials/credentials` — 接缝本身

- **规模**：源码 485 行，3 文件；`src/index.ts` 341 行，`src/types.ts` 102 行，`src/api-key.ts` 42 行。
- **两个键空间**：`CredentialRef` 是 POSIX 风格的环境变量名，回答“这个名字后面是什么”；`CredentialKey` 是 `<owner>/<id>`，`owner` 是拥有该记录的插件的注册名，`id` 是该插件自己的寻址单元（LLM adapter 用 provider route key），回答“这个插件为这个 id 持有什么凭据”。

两个空间刻意不重叠：`/` 让 key 语法与 ref 语法永不相交，所以两个键空间永远不会撞车。

源码：`packages/credentials/credentials/src/types.ts`

```ts
export type CredentialRef = Branded<'CredentialRef'>
export type CredentialKey = Branded<'CredentialKey'>
```

- **一条全接缝规则**：空存储值处处视为不存在。`resolve` 跳过它，`describe` 报告未配置，`set` 拒绝空串（要移除就 `unset`）。一个空白永远不能冒充已配置的密钥。
- **解析是按操作的**：消费者在每次操作时重新解析，跨操作绝不缓存。这次逐操作的读就是热更新机制——轮换后的凭据到达下一个请求，不需要重启。
- **`describe()` 从不泄露值**：返回 `{ configured, source?, writable, masked? }`，`masked` 是 provider 生成的预览。
- **记录半边的唯一写路径是 `modifyRecord()`**：序列化的读-改-写，`mutate` 看到的是写入独占时刻的记录，返回 `undefined` 表示不动。排他性在底层存储支持时跨进程成立——这正是 token refresh 安全的原因：两个进程并发轮换同一个 refresh token，否则先写的会被丢掉。

### `credentials/credentials-local` — 默认的本地库

- **规模**：源码 930 行，1 个源文件。
- **优先级**：`$DSH_HOME/.credentials.yaml`（provider 管理、由 set/unset 写入）> 继承的进程环境 > `<调用 cwd>/.env` > `$DSH_HOME/.env`。托管存储赢，因为用户在产品里显式保存的凭据必须对所有 provider 一致生效；launch 环境（含 CI secret）只在文件没有存值时适用。
- **文件格式**：带 `version: 1` 的 YAML，只有两个段：`refs`（环境变量名 → 值）与 `records`（`<owner>/<id>` → 带 `api-key` 或 `grant` 标签的记录）。刻意不是 dotenv——一个 Harness 拥有、且从不物化进环境的库，不能同时充当用户的环境层，否则会把非密钥条目遮蔽在自己的优先级后面，让它们静默不可达。
- **权限**：产品以 owner-only 权限创建文件；POSIX 上拒绝加载任何其他用户可读的文件并提示 `chmod 600`。Windows 没有可检查的 mode，检查跳过而不是假装能做。
- **并发与重载**：一次写是“在跨进程写锁下重读文档 → 只 patch 自己的键 → 提交”，注释与未触碰条目的格式存活；外部编辑经 watcher 热发布；每次重载整体替换快照，所以被删的条目不会残留在内存。`DOCUMENT_LOCK_WAIT_MS` 是 30 秒，因为记录变更会在持锁期间跑调用方的决策，而对它服务的操作（owner 刷新过期 token）包含一次网络往返。
- **诊断永不引用值**：YAML 解析器自己的消息会引用出错的那一行源文本，而在这份文档里那行就是密钥本身。所以每条诊断只带错误码与位置。

### `credentials/authorization` — 要问人才能拿到的凭据

- **规模**：源码 541 行，2 文件。
- **一个 key 一个 flow**：`registerFlow(flow)` 在 key 已被占用时抛 `DUPLICATE_FLOW`。两个插件声称同一个 key，各自按自己的格式写记录，最后跑的那个会让另一个读到自己无法解析的载荷。
- **一个 key 同时只能有一次尝试**：第二个调用方被拒绝而不是加入——两者会通过同一个 flow 提示不同的人，第二个人会回答为第一个人准备的问题。

源码：`packages/credentials/authorization/src/index.ts`

```ts
async begin(request: AuthorizationRequest): Promise<AuthorizationOutcome> {
  const { key } = request
  const flow = this.flows.get(key)
  if (flow === undefined) throw new AuthorizationError(`no authorization flow is registered for "${key}"`, 'NO_FLOW')
  const method = request.method ?? flow.methods[0].id
  if (!flow.methods.some(candidate => candidate.id === method)) throw new AuthorizationError(..., 'UNKNOWN_METHOD')
  if (this.running.has(key)) throw new AuthorizationError(..., 'ALREADY_IN_FLIGHT')
  if (request.signal?.aborted === true) return { status: 'cancelled' }
  ...
}
```

注意中止检查的位置：在全部校验之后、占用槽位之前。校验仍然先跑，所以指名不存在的 key 或 method 的调用方会听到那件事，无论它是否也已经放弃；而“在它开始之前就撤回”的尝试永远不会占用槽位，也不会把已中止的 signal 交给一个不检查它的 flow（那会挂住并握着 key）。

`authorization/settled` 对**每一种**终态都发出（含失败），所以一个没启动这次尝试的表面（第二个浏览器标签）也能知道尝试结束了。发出的时机在槽位释放之后，避免“监听器反应是立刻启动下一次尝试”被刚结束的那次拒绝。

## 18.8 `account/*` — 登录与按请求选择凭据

### `account/deepseek-account`

- **规模**：源码 1,575 行，7 文件；`src/index.ts` 876 行，`src/protocol.ts` 279 行，`src/types.ts` 149 行，`src/notifications.ts` 98 行，`src/details.ts` 79 行，`src/client-metadata.ts` 56 行，`src/logout.ts` 38 行。
- **登录是一次 authorization 尝试**：服务持有 `KEY = credentialKey('deepseek-account-platform', 'default')`，把浏览器登录建模成 `ctx.authorization.begin({ key: KEY, signal })` 的一次调用。它不自己管锁、不自己管重入——那些由授权接缝负责。
- **凭据永不过界**：`resolveRequestCredential(url)` 是 Host-only 的。它回答 `undefined`（未登录时、凭据移除期间、以及任何不在配置 `inferenceOrigin` 内的目标），否则返回一个 `headers` 携带 token（header 名 `x-dsh-auth-token`）、带 `reject()` 与 `revoked` signal 的对象。消费方**从不**读存储的 token、不选 header、不决定哪个 origin 可以收到它。

源码：`packages/account/deepseek-account/src/index.ts`

```ts
return {
  headers: { [ACCOUNT_TOKEN_HEADER]: token },
  revoked,
  reject: async () => {
    try { await ctx.get('deepseekAccount')?.rejectToken(token) }
    catch (_credentialRemovalFailed) { /* The destination's rejection is the failure to report; the next rejection retries. */ }
  },
}
```

`reject()` 只在存储的授权仍匹配那个 token 时才删除它，并容纳存储失败——调用方要报告的是目标的拒绝。`revoked` signal 在属于那个 token 的登录登出时中止（用户操作或一次拒绝之后），并在 `deepseek-account/signed-out` 的监听器返回之后才中止，所以登出能结束那些已经发出 token 的请求，即使发它的插件已经卸载。

- **登录的取消优先级**：文件头注释写着 browser approval never bypasses local cancellation。`cancelSignIn` 只取消失败的具名尝试；处于 `committing` 的尝试先结算再返回。
- **凭据永不跨投影**：`types.ts` 头注释 `client-safe account state; credentials never cross this projection`。Client 通过 `account` Remote 命名空间观察状态，那里面没有凭据。

### `account/deepseek-auth`

- **规模**：源码 372 行，2 文件。
- **两种凭据、一次授权操作**：DeepSeek API 接受 API key 与账号登录两种凭据，每个 API 接受一种或两种。消费者声明它的 API 接受哪些 kind，以及它的设置选择哪种计费方式；这个服务排序、把每种 kind 绑到该凭据所属的部署、并释放第一个有凭据的 kind 的请求 header。

源码：`packages/account/deepseek-auth/src/index.ts`

```ts
async authorize(request: DeepSeekAuthRequest, signal?: AbortSignal): Promise<DeepSeekAuthorization | undefined> {
  for (const candidate of this.candidates(request)) {
    if ('unresolved' in candidate) throw new DeepSeekAuthError(..., 'UNRESOLVED_CONNECTION', { cause: candidate.error })
    const authorization = await candidate.resolve(signal)
    if (authorization !== undefined) return authorization
  }
  return undefined
}
```

关键行为藏在循环里：只要更早的候选有凭据、读取失败、或解析不了，**后面的候选就不再被读**。顺序由 `order()` 决定：`billing` 显式给了就只试它；`auto` 时按 route 的 kind——账号路由的会话回落到 API key（`['account', 'api-key']`），API key 路由只试自己，没有插件连接过的路由与对话之外的操作用 `['api-key', 'account']`。

三个失败码：`DUPLICATE_CONNECTION`（同一 kind 的第二个连接；一个 model route 插件拥有一种 kind 的部署）、`INVALID_CREDENTIAL`（配置的 API key 空白或无法放进 HTTP header）、`UNRESOLVED_CONNECTION`（操作到达的那个 kind 的连接解析不了）。`message` 永远不含凭据。

未连接时的默认：API key 是官方 API `https://api.deepseek.com` 的 `DEEPSEEK_API_KEY`，账号登录去 `DEEPSEEK_BASE_URL` 命名的部署。

## 18.9 `settings/settings` — 分层解析与热提交

- **一句话职责**：把每个插件 Config 里的 volatile 字段投影成表单，编辑经 Cordis patch 持久化并由 Loader 应用。
- **规模**：源码 704 行，4 文件；`src/index.ts` 432 行，`src/redact.ts` 116 行，`src/schema.ts` 79 行，`src/types.ts` 77 行。
- **依赖**：`static inject = ['configEditor', 'profileContext']`。表单命名空间就是活动 profile 里一个唯一寻址条目的本地 id，所以同一个插件的多个实例在条目 id 不同时拥有各自的表单。

### 分层

一个描述符同时带四层值：`value`（解析后的生效值）、`base`（继承层）、`user`（活动的 profile override）、以及 `schema` 与 `revision`。

源码：`packages/settings/settings/src/index.ts`

```ts
export interface SettingsDescriptor {
  ns: SettingsNamespace
  autoGenerate: boolean
  schema: unknown
  value: unknown     // 解析后的生效值
  revision: number   // 内容摘要变化时的乐观令牌
  ...
}
```

同一接口还有 `base?`（继承层）、`user?`（活动 profile override）、`applies: 'live'` 与 `secrets?: RedactedSecret[]`（脱敏 sidecar）。

`base` 的推导值得看一眼：继承层不含 profile 字段，所以只 `interpolate` 并校验它们，不走运行中 fiber 的 config hooks。

revision 的计算是内容摘要：`JSON.stringify([fiber.uid, schema.toJSON(), entry.options.config ?? {}])`，与上一次相同则 revision 不变。所以 revision 是“这个表单读到的内容变了没有”的乐观令牌，不是递增计数器。

### 三种写操作与不可见密钥

`update` 合并提交的字段；`replace` 先把活动的 live 字段重置为继承配置再应用提交字段；`mutate` 按路径寻址地改，专门为“持有一份不完整视图的调用方”存在——一个配置 UI 读到的是脱敏后的描述符，按构造永远拿不到 `role('secret')` 字段，这样的调用方可以指名它要改的字段而不必重述整段：一份从脱敏文档重建的整体 `replace` 会静默删除所有 wire 从未返回的密钥。

每次写都会校验完整 Config，并在持久化之前拒绝过期的 revision：

源码：`packages/settings/settings/src/redact.ts`

```ts
export interface RedactedSecret {
  /** Path from the section root to the removed field (concrete dict keys and array indexes included). */
  path: string[]
  /** Whether the field held a value before redaction. */
  set: boolean
}
```

sidecar 记录每个 schema 声明的密钥位置以及它当前是否持有值，所以配置界面能渲染一个 write-only 输入框而从不收到密钥本身。密钥从 `value`、`base`、`user` 与 schema 默认值里都被移除。

### 热提交怎么生效

volatile 字段的语义在 Loader 那边：`Entry.update` 严格比较原始条目选项；当只有 `config` 变了、且在一个已激活 fiber 的未变 context 上，`equalExceptVolatile` 用 Schemastery 元数据比较原始 config，忽略固定对象路径上的 volatile 字段。若只有 volatile 变化：保留原始 Fiber config 供后续激活，`_commitVolatile` 经 `internal/config` hook 与 schema 解析它，在每个普通生效值仍然匹配时把新值提交进运行中的引用，并向所属 fiber 发出 `loader/volatile-update`。候选无效时记日志并让运行中的引用保持不变。

`settings/document-updated` 在 Loader 配置变化之后让表单描述符失效。它是 UI 通知；消费者只在需要刷新注册事实时才用 `loader/volatile-update`。

配置界面自身也有一个开关：`configure({ auto: false }, ctx.fiber)` 作为 `apply` 里可选 `ctx.inject(['settings'], ...)` 子插件内的 effect 注册，声明“这个插件自带页面，不要自动生成”。

## 18.10 `feedback/*` 与 `identity/*` — 反馈与匿名身份

### `feedback/command-feedback`

- **规模**：源码 197 行，2 文件。
- **两条入口，一条事件**：`/feedback <text>` 命令与 Web 反馈对话框走同一个 `feedback/record` 事件。命令追加事件并回执两行（`Feedback recorded for session {sessionId}` 与 `Anonymous user: {userId}.`），对话框经 `sessionFeedback.record`（`@Remote('record')`）追加同一事件但没有命令簿记、没有回执行。每个字段都可选，空提交被接受。
- **模型看不见**：记录是立即的，从不启动模型工作；模型既看不到备注也不被打断。语气上它是一类“关于输出的信号，永不作为输入”。

### `feedback/message-feedback`

- **规模**：源码 490 行，2 文件；`src/index.ts` 313 行（服务与折叠），`src/types.ts` 177 行（公开的请求、值与失败词表）。
- **静态注入**：`static inject = ['sessionPersistence', 'sessions']`。冷操作从不构造 Session 或 Agent——它读持久事件来折叠出当前反馈。
- **每条消息一个可编辑的反馈项**：`list`/`put`/`delete` 是三个 `@Remote` 方法，操作的是 `feedback/message-put` 与 `feedback/message-delete` 两个日志事件上的当前值。`MessageFeedbackVersion` 是不透明的比较并交换令牌：创建用 `ifVersion: null`，编辑与删除用返回的 version。过期变更返回 `version-conflict` 与当前项。

源码：`packages/feedback/message-feedback/src/index.ts`

```ts
@Remote('list')
list(request: MessageFeedbackListRequest): Promise<MessageFeedbackListResult> {
  return this.enqueue(request.sessionId, () => this.withSession(request.sessionId, false, events =>
    success(Object.freeze({ items: Object.freeze(currentItems(request.sessionId, events).map(snapshotItem)) }))))
}
```

### 乐观版本的生命周期

一条反馈项的寿命由日志决定，不由内存决定。折叠函数 `currentItems()` 逐条重放 `feedback/message-put` 与 `feedback/message-delete`，并且在**解析**每一条载荷（`putSchema.parse` / `deleteSchema.parse`）之后才采纳——持久数据是边界，损坏的条目不会被当成一条合法反馈。

身份上，`sessionId` 参与折叠的归属判断：一条带别的 `sessionId` 的事件不改变本会话的集合。这是 fork 语义的实现点——一个 fork 从自己的日志开始，即使继承的前缀里带着父会话的反馈，它也不拥有那些反馈。

版本令牌是 `randomUUID()`，每次实质性的创建或更新都铸一个新的；`createdAt` 由 Host 分配并在编辑时保留，`updatedAt` 是 `Math.max(now, existing.updatedAt)`，schema 还断言 `updatedAt >= createdAt`。所以“令牌变了”与“时间倒退了”都不可见。

源码：`packages/feedback/message-feedback/src/index.ts`

```ts
// 乐观版本：创建传 null，编辑传读到的令牌，两者比较同一个值。
if (request.ifVersion !== (existing?.version ?? null)) return rejected(this.versionConflict(existing ?? null))
const item: MessageFeedbackItem = {
  messageId: request.messageId, rating: request.rating,
  ...note.value === undefined ? {} : { note: note.value },
  ...request.category === undefined ? {} : { category: request.category },
  version: randomUUID() as MessageFeedbackVersion,   // 每次实质变更铸新令牌
  createdAt: existing?.createdAt ?? now,             // 编辑保留原创建时间
  updatedAt: existing === undefined ? now : Math.max(now, existing.updatedAt),
}
```

比较的对象是 `existing?.version ?? null`，所以“创建时传 null”与“编辑时传读到的令牌”是同一套机制的两端；一种状态而不是两种。

- **幂等与空操作**：重复存储相同 rating/note/category 的 `put` 是空操作，返回同一项且**不追加事件**（源码里它会调用一次不带事件的 `append()`，日志内容不变）。删除一个不存在的项无论给的 version 是什么都成功，也不追加事件。重建一个已删项会开启新的创建时间与排序位置。
- **目标约束**：`put` 在版本检查之前就确认目标存在：事件里必须有一条 `assistant/message`、它是 append surface 事件、且 `deriveEventMessage(event)?.id` 等于请求的 `messageId`。用户消息、空的 assistant 占位、replacement-origin 消息都返回 `target-not-found`。
- **备注**：必须含非空白字符（`note-blank`）并符合配置的字节上限（`note-too-large`），`maxNoteBytes` 是必填的正安全整数，文本逐字保留包括首尾空白。备注校验在 Session 查找之前完成。
- **一条并行事件**：写成功之后服务用 `ctx.parallel('feedback/committed', ...)` 通知观察者，不是一个广播 emit。并行意味着每个观察者都被等待，失败被容纳。
- **串行化**：每个会话一条操作链（`enqueue(sessionId, ...)` 与 `operationTails`），同一会话上的并发变更按到达顺序执行，所以两个并发的 `put` 不会交错读到同一个过期 version 又都通过检查。

### `identity/anonymous-user-id`

- **规模**：源码 100 行，1 文件。
- **没有 ctx key**，导出的是函数 `getOrCreateAnonymousUserId(options?)`。
- **文件与格式**：harness home 里的 `.anonymous-user-id`，一行裸 UUID，没有包装格式。
- **不派生自身份**：随机 UUID，永不从 hostname、网络地址、git remote 或任何其他可识别来源推导。它按 harness home 划定范围而不是按机器：共享一个 `$DSH_HOME` 的每个进程报同一个 id，删除文件会在下次启动时生成新身份。
- **同步与记忆化**：读写都是同步的，好让启动期与命令消费者共用一个 API。结果按解析后的文件路径记忆化，一个进程只碰一次磁盘；运行中删掉文件会让该进程保留 id 直到下次启动。
- **并发首启**：用独占创建（`flag: 'wx'`）结算，输家重读赢家的 id。持久化是尽力而为的——只读 home 导致的写失败仍返回一个本次运行可用的 id。

## 18.11 失败与边界行为

**审批**。

| 情形 | 结果 |
|---|---|
| 在打开的 turn 之外调用 | 抛错，且**不追加任何审计事件** |
| signal 已中止 | `cancelled` |
| 有效策略是 `never` | `rejected`，不分发给任何 answerer（`prepend` 也绕不过） |
| 没有任何 answerer 接受 | `unavailable`（终点默认值） |
| answerer 同步或异步抛错 | `unavailable`，绝不把调用方的工具调用打开 |
| answerer 返回词表外的值 | 归一化为 `unavailable` |
| abort 与答案竞速 | abort 胜则 `cancelled`，迟到答案按构造丢弃 |
| 任一审计 append 在提交点之前失败 | 请求被拒——返回一个未记录的决定会破坏这对事件 |

**审批没有内建超时**。`ApprovalService` 自己不起计时器，一次询问只在两种情况结束：调用方给的 `signal` 中止（结算 `cancelled`），或者某个 answerer 返回结果。所以“审批超时”永远不是审批服务的行为——它是提问方（工具调用、turn 取消、进程 teardown）在自己的 signal 上中止的结果。谁需要时限，谁就负责在自己的 signal 上设时限，并负责把 `cancelled` 解释成什么。反过来，这也意味着一个悬挂的 answerer 能让一次工具调用无限期停住；没有第二个兜底定时器。

**权限升级**。审批只存在一次性授予：结果词表有 `allowed-once`，但没有 `allow-always`、没有记忆规则、没有撤销、没有授予存储；会话策略只有 `ask`/`never`。bash 的沙箱升级用同一套：模型在同一个 turn 里对同一条命令重试一次、给出更窄的足够模式与一句 justification，那次重试触发的审批提示就是用户同意的形式；被拒绝的升级对该命令是终局。请求当前模式或更弱的模式是无操作：命令按当前模式运行且不审批，因为沙箱从不收窄一次调用。给出非空理由却不给模式会被拒绝；重复生效模式允许省略或空白理由；请求不同的模式必须给非空理由，而加宽仍然需要审批。

**权限预设**。`custom` 只能离开不能选中；配置的预设表在插件生命周期内固定（只有固定的 Auto 贡献能在不重载服务的情况下改变活动进程目录）；Auto 不能成为默认，它只在其集成 effect 存活时存在，且有意不在 `permission` 设置 schema 里；配置的默认必须指名一个配置预设，删掉被引用的预设必须在同一份 Config 编辑里改 `defaultPreset`。活动读者未就绪时创建 Agent 会回滚。

**提问**。阻塞式 legacy 调用从不报告 pending——它返回答案或错误；原生 legacy 调用不进入 `userQuestions` 投影，被中断的调用也收不到迟到答案。一个被中断的 PTC 等待可能丢掉它的问题：如果 `run_code` 进程在 `ask_user_question` 子调用记录 `tool/ptc-dispatch` 结果之前结束，投影就无法为迟到答案重建那个子调用。运行时拥有的子代理不能提问（`DELEGATED_CALLER`），必须把未解决的决策写进自己的最终结果；持久 lineage 不决定这个边界，所以一个带 lineage 的 session 作为运行时根恢复后可以正常提问。一个已回答的批次可以只保留被跳过的项（`{ id, selected: [] }`），answering 方不得用这种形状表示其他答案。

**命令**。只有无结构文本输入——表单、补全 schema、类型化参数仍是命令自己的解析问题。取消是协作式的（见上）。命令错误会让分发方 composer 的草稿与附件卡片保持原样。

**凭据缺失与信任**。空值处处视为不存在。凭据文件任何其他用户可读时 POSIX 上拒绝启动；YAML 畸形、根不是映射、键不可寻址、值类型错或为空、未知 record 标签或字段、重复键，都在启动时失败；活重载失败则保留最后一份好内容并警告，而不是让进程倒下。一个同 UID 的进程**可以**读这份文档：文件 effect 沙箱模式不拒绝读，而 agent 的工具进程以同一 OS 用户运行。产品从不把文件路径交给 agent，也从不把文件加载进环境，所以拿到一个值需要刻意去读一个没被告知的路径——这是谨慎，不是边界。要真正隔离请用不同的 Host 实例与不同的 `DSH_HOME`。环境变化不可见：快照在启动时冻结，所以启动之后 export 的变量既不到解析也不到 `describe`。同引用的并发写是最后写赢——写锁与读-改-写让并发写者不丢彼此的条目，但两个写者编辑同一个引用仍归结为后写；没有 revision 检查。

**授权**。没有 flow 声称该 key 时 `NO_FLOW`；method 不是 flow 提供的时候 `UNKNOWN_METHOD`；同一 key 已有尝试在跑时 `ALREADY_IN_FLIGHT`；flow 在尝试期间解析成功却没有提交记录时 `NOT_COMMITTED`。flow 在尝试中途注销会带走它的尝试——runner 属于一个正在离开的插件，让它继续提示会活过那个能回答它的 fiber。

**账号**。`resolveRequestCredential` 在未登录、凭据移除期间、以及任何不在配置 `origin` 内的目标上返回 `undefined`。`reject()` 只在存储授权仍匹配该 token 时删除，且容纳存储失败（下一次拒绝会重试）。账号 token 永不过 Remote 边界，也不进日志。一次被重载替换的账号服务释放的凭据保持未中止的 signal，因为替换者只撤回自己释放的凭据。

**凭据过期**。过期有两条路径，都不经过“重试同一个请求”。第一条是服务端拒绝：`reject()` 删除与那个 token 匹配的授权，`deepseek-account/session-expired` 通知发出但**不重放**（订阅迟到的 Client 不会收到旧通知），`watchExpiry` 只推订阅期间的 `'session-expired'`。第二条是登出：`revoked` signal 中止，那些实际携带 token 的请求（模型请求、Files、Search、Fetch）一并结束，即使发它们的插件已经卸载。请求的失败回调由 route 插件拥有，它在 `deepseek-account/signed-out` 之后取消被中断的工作。所以“凭据过期”在这套设计里是一个由 token 归属决定的终止事件，而不是一个可以被重试吞掉的错误。

**设置冲突**。过期写入被拒（`SettingsConflictError`，`code = 'SETTINGS_CONFLICT'`，携带 `expected` 与 `actual` 两个 revision），拒绝发生在 `configEditor.edit` 的回调里——也就是在文件被改之前。这条检查与“非 volatile 字段的写被拒”是两道独立的门：前者防丢更新，后者防改到不该热改的字段。嵌套 Include 拥有各自独立的配置，不能通过活动 profile 的表单编辑。字段级重置恢复继承值，但删不掉下层配置提供的值；`unset` 一个数组索引会移除该元素。早期版本遗留的 `settings.yaml` 在 Loader 稳定后被导入一次，文件在首次写入之前重命名为 `settings.yaml.imported`，运行中组合拒绝的段会记日志并只留在被改名的文件里。

**反馈**。两条反馈都不进模型历史，也不进遥测（message-feedback）；session 备注是一条单向信号，在会话任何时刻记录都安全。带反馈门控的共享策略下，记录一条 session 备注才释放会话以供共享。

## 18.12 要改这里从哪下手

**加一种审批结果或策略。** 结果词表在 `packages/interaction/user-approval/src/types.ts` 的 `ApprovalOutcome`，策略在 `src/index.ts` 的 `ApprovalPolicy`。改结果必须同时更新 `OUTCOMES` 归一化数组、`decide()` 的三处映射、以及所有消费方的封闭联合 switch（`core/tools/src/pipeline.ts` 的 `serviceAsk` 是一个典型）。改策略必须同时更新 `APPROVAL_POLICIES`、schema、`NEVER_SENTENCE`/`ASK_SENTENCE` 与 `POLICY_NOTICE_NAMES`——模型看到的那段文本是契约的一部分。

**让某个工具默认需要审批。** 不要动审批包。工具管线在 `tools/pre-execute` waterfall 上返回 `{ kind: 'ask', reason }`，审批只是被问之后的通道。所以入口是产生 `ask` 决策的插件（例如 `shell/tool-bash` 的沙箱升级检查）以及 `core/tools/src/pipeline.ts` 里那段 `gate.kind === 'ask'` 的分支。

**加一个权限预设。** 只改配置表的 `presets`；`custom`/`auto` 两个名字不能占。如果新增的组合需要新的机制旋钮（例如把 agent preset 也纳入），得先扩展 `PresetSpec` 与 `apply()` 里的写透逻辑——目前只捆绑沙箱模式与审批策略两项。

**加一种提问的展示形态。** 在 `packages/interaction/user-questions/src/types.ts` 的 `AskUserQuestionIntent` 加一个带标签的成员，并在 `src/index.ts` 的 `ask()` 校验循环里给出它的规则（哪些动作标签必须存在、是否允许 `wait`/`multiSelect`）。答案编码不要改：intent 只改呈现，不改协议。

**加一条人类命令。** 在拥有该行为的插件里 `ctx.commands.register({...})`，从 `apply` 内的可选 `ctx.inject(['commands'], child => ...)` 子插件注册，这样没有命令注册表的组合（headless、ACP、JSON-RPC）不会被迫加载它。命令的作用域决定它是全局还是只对一个 agent 生效；要遮蔽全局就用 agent 作用域的子注入形态。命令的文字与结果不会进模型，所以任何需要模型看见的输入必须由 handler 自己通过 agent 提交。

**加一个动作卡片种类。** 在 kind 包里注入 `actionCards`，从自己的插件调用 `ctx.actionCards.register(kind)`，并用 `ctx.skills.registerProvider(ctx.actionCards.skillProvider(candidate, get))` 注册它的 skill，这样 `enabled` 开关能控制它。kind 要提供动作名、`details` 的 zod schema、接受的动作与每个动作需要的共享检查（`global` Remote 访问、只读 Session 里拒绝 `writes`）、仍提供关闭的已记录阶段、可选的状态指引、状态通知要报告的数据字段、可选的 `reconcile`、以及除 `dismiss` 外每个动作的 handler。卸载该插件会移除 kind，其上卡片的动作随后以 unavailable 拒绝，只有“暂不”仍能关闭一个未开始的卡片。

**加一种凭据来源。** 实现 `CredentialProvider` 抽象方法（`resolve`/`describe`/`set`/`unset` 与记录半边），在 `apply` 里注册成 `ctx.credentials`；不要改接缝本身。若它要支持授权流，从另一个包注册 `ctx.authorization.registerFlow`，一个 key 一个 flow。密钥文件若带自己的版本格式，参考 `credentials-local` 的做法：写入时在跨进程写锁下重读文档、只 patch 自己的键、诊断里只带错误码与位置。

**加一个设置项。** 在插件自己的 `Config` schema 上标 `.volatile()`——这是“能不能在活动 profile 里热改”的唯一开关。同时确认它不涉及密钥：`role('secret')` 字段会被脱敏，只能经 `mutate` 的路径操作写入，不能靠整体 `replace`。
