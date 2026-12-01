# 第17章 长程自治：goal、schedule、plan、todo、guard、compaction、preset

## 这一层解决什么问题

一个会话只要活得足够长，就会同时遇到四个问题：目标还在，但一轮 turn 做不完（需要一个跨轮次的目标对象）；时机到了，但没人在等（需要一个定时投递机制）；想先设计后动手（需要一个被评审的暂停点）；上下文装不下了（需要压缩）。dsh 用五个独立的能力包回答这四类问题，加两个收尾件：`guard/` 防止循环把时间烧光，`preset/` 决定一个会话到底由哪些能力组成。

这一层的共同设计取向是“**状态与调度分离**”。goal 包只存目标、不管什么时候继续；继续由 `goal-round-driver` 决定。schedule 包只存任务与时序、不管谁执行；执行就是往目标会话的收件箱投一条消息。plan-mode 只记录“现在处于计划模式”，不动任何工具可用性。compaction 接缝只定义“把一段历史换成一个摘要节点”，什么时候压缩、压哪一段由 provider 决定。preset 只管组合，不实现任何能力。

理解了这条分界线，就能解释很多看起来奇怪的行为：为什么 goal 的 `active` 状态在会话恢复后不会自动继续、为什么 `/compact` 是人命令而不是模型工具、为什么 plan mode 说自己是“引导而非限制”。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `goal/goal` | `ctx.goals` | 1309 | 事件溯源的同会话目标：阶段、CAS 变更、进程内激活状态、严格回放折叠与 `goal` 投影 |
| `goal/goal-round-driver` | 无（监听 agent/session 事件） | 510 | 同会话目标轮驱动：在空闲、已武装、还有轮次预算时排队一轮继续 |
| `goal/command-goal` | 注册到 `ctx.commands` | 200 | 人命令 `/goal`：查看、创建、编辑、暂停、恢复、清除当前目标 |
| `goal/tool-goal` | 注册到 `ctx.tools` | 483 | 模型面目标工具：`get_goal`、`create_goal`、`update_goal`，带执行期权限检查 |
| `schedule/schedule` | `ctx.schedule` | 3791 | Host 级持久定时任务：七种时序、三种投递目标、管理 FIFO 与投递历史 |
| `schedule/tool-schedule` | 注册到 `ctx.tools` | 492 | 模型面定时任务工具：`schedule_create`、`list`、`view`、`edit`，拒绝被委派调用者 |
| `plan/plan-mode` | `ctx.planMode` | 617 | 每代理的计划模式：日志化的 `plan/mode`、`/plan` 命令、`exit_plan_mode` 评审退出 |
| `todo/tool-todo` | 注册到 `ctx.tools` 与 `ctx.sessionProjections` | 493 | 模型面待办清单：整表替换的 `todo_write`、`todos` 投影、可选过期提醒 |
| `guard/repeat-tool-reminder` | 无（挂 `tools/post-execute`） | 245 | 循环防护：检测完全相同的工具调用并追加建议性提醒 |
| `guard/timeout-policy` | 无（挂 `tools/execute`） | 81 | 每工具调用超时：按工具声明的 `timeoutMs` 布防，超时映射成 `TOOL_TIMEOUT` |
| `compaction/compaction` | `ctx.compaction` | 505 | 压缩能力接缝：三个操作、日志化的锁与摘要事件、checkpoint 识别器 |
| `compaction/compaction-basic` | 注册到 `ctx.compaction` | 1806 | 默认压缩后端：token 压力策略、溢出恢复、LLM 摘要与日志事务 |
| `compaction/compaction-tool-result-pruner` | `ctx.toolResultPruner` | 303 | 无模型剪枝：按码点保留头/尾、替换超预算工具结果，replay-safe |
| `compaction/compaction-image-offload` | 无（挂 `agent/request-error`） | 197 | 图片卸载：路由拒绝图片请求时把旧图片换成占位文本并重试 |
| `compaction/command-compact` | 注册到 `ctx.commands` | 109 | 人命令 `/compact`：不等待压力阈值，立刻压缩一次 |
| `preset/agent-preset` | 无（声明行） | 30 | 在普通 Cordis YAML 里声明一个 preset 的身份与子插件列表 |
| `preset/agent-preset-registry` | `ctx.agentPresets` | 1096 | preset 注册表：版本保留、会话绑定、profile 编辑与组合检查 |
| `preset/persona` | 无（组合行） | 67 | 由组合装配的人格段落：前缀/后缀覆盖与可选运行时上下文开关 |

## 一、goal：状态、轮次与激活

先明确三个词的区别，它们在本章反复出现。

**turn** 是一次输入排空（模型与工具停下来为止）；**step** 是一次模型请求加上它引起的工具执行；**goal round** 是当前目标被允许的一轮继续，由驱动者物化成**一个 goal 来源的 turn**，这个 turn 里可以有零到多个 step。同一会话里与目标无关的人类 turn 不消耗轮次配额——这一点由“只有被接受的 goal 来源 `user/message` 才推进 `roundsStarted`”这个折叠规则保证。

### `goal/goal` — 目标域

- **一句话职责**：一个目标从创建到清除的全部持久状态与进程内激活权限。
- **规模**：源码 1309 行，6 个源文件；`ctx.goals`。
- **源码结构**：`index.ts` 服务、配置、变更方法、激活缓存、投影单元；`fold.ts` 严格回放折叠与解码；`types.ts` 纯客户端安全类型与 `goal` 投影键声明；`domain.ts` 持久变更载荷、`goal/changed` 事件、消息归属；`runtime.ts` `GoalId` 品牌与错误码。
- **关键机制**：每次变更追加一条 `goal/change`（版本 1），携带**变更后的完整快照**；清除写入一条带 revision 的墓碑。
- **与其他包的关系**：是纯状态服务，不调度；消费方是 `goal-round-driver`、`tool-goal`、`command-goal`。要求 `ctx.sessionProjections`。

四个持久阶段与一个进程内标志是分开的两层，这是本域最重要的设计：

```ts
// 源码：packages/goal/goal/src/types.ts
export type GoalPhase = 'active' | 'paused' | 'blocked' | 'complete'
/** Whether this live process may automatically continue an active goal. */
export type GoalActivation = 'armed' | 'disarmed'
```

`active` 与 `paused` 的区别是“还想继续”和“暂时不继续”，`blocked` 与 `complete` 的区别是“因问题停住”和“做完了”。`phase` 回答“这个目标发生了什么”，`activation` 回答“这个进程现在能不能继续它”。后者**刻意不进持久化**：一个全新的进程、一次会话恢复、一次 fork，激活状态都从 `disarmed` 开始。原因写在术语表里——恢复和 fork 之后必须由人来授权一次恢复，自动工作才该继续。这条规则也让“崩溃后自动跑掉一百轮”变成不可能事件。

变更方法是严格的状态机，不是自由写：

| 方法 | 允许的起始阶段 | 结果阶段 | 激活 |
|---|---|---|---|
| `create` | 无目标，或当前目标已 `complete` | `active` | `armed` |
| `edit` | 任意 | 不变 | 不变 |
| `pause` | `active` | `paused` | `disarmed` |
| `resume` | `active`（未武装）、`paused`、`blocked` | `active` | `armed` |
| `complete` | `active`、`paused`、`blocked` | `complete` | `disarmed` |
| `block` | `active` | `blocked` | `disarmed` |
| `clear` | 任意 | 墓碑 | `disarmed` |

`resume` 有两条额外前置：轮次预算必须还有余量（`roundsStarted < maxGoalRounds`），且会清掉之前的阻塞原因。`pause`、`complete`、`block`、`clear` 一律解除武装。`edit` 既不换阶段也不动激活——它只通过 revision 围栏让在途的那一轮作废。

所有变更都是 CAS：调用方必须带上从读视图拿到的 `{ id, revision }`，每次持久变更把 revision 加一，旧的 ref 会拿到明确的陈旧 revision 错误，而不是静默覆盖。这是让“模型拿着上一轮读到的状态去改目标”变得安全的唯一办法。

```ts
// 源码：packages/goal/goal/src/index.ts
@Remote('resume')
resume(agent: Agent, ref: GoalRef): GoalView {
  ...
  if (current.phase === 'active' && runtime.activation === 'armed') {
    throw new GoalError(`goal "${current.id}" is already active and armed`, 'GOAL_INVALID_TRANSITION')
  }
  if (currentState.roundsStarted >= current.maxGoalRounds) {
    throw new GoalError(`goal "${current.id}" exhausted ${current.maxGoalRounds} goal rounds; increase maxGoalRounds before resuming`, 'GOAL_INVALID_TRANSITION')
  }
  return this.commitCurrent(agent, currentState, runtime, 'resume', this.withPhase(current, 'active'), 'armed')
}
```

轮次上限来自配置 `defaultMaxGoalRounds`（默认 256，必须是正整数），创建请求可以显式覆盖。它只计轮次，不计量 token、金额、墙钟时间或供应商配额——README 把这条限制写得很直接。目标也是“一个会话一个当前目标”：未完成的目标必须先编辑、暂停、恢复、阻塞或清除，才轮得到下一个；已完成的目标可以直接被替换。

回放是严格的。折叠会拒绝形状非法、revision 不连续、阶段跃迁非法、同目标时间戳非单调、以及轮次不连续的记录；正数轮次只在被接受的 goal 来源 `user/message` 上推进；时间倒退时会按前一次更新时间做钳制。投影单元保留“第一次严格回放失败”，此后 `GoalService` 的访问一律以 `GOAL_STATE_CORRUPT` 拒绝——宁可让目标不可用，也不在一份可能被伪造的日志上继续动作。

`blocked` 是唯一的“因问题而停”状态，它的原因是一个结构化的对：

```ts
// 源码：packages/goal/goal/src/types.ts
export interface GoalBlockReason {
  /** Stable lower-kebab-case classification chosen by the blocking policy. */
  readonly code: string
  /** Non-empty explanation shown to humans and models. */
  readonly message: string
}
```

`code` 给策略路由用（`round-limit`、`queue-failed`、`prompt-rejected`、`model-reported` 都是仓库里真实写出的值），`message` 给人看。把供应商限额、预算耗尽、执行错误、需要人工介入统统收进一个阶段，是为了避免为每种原因发明一个生命周期状态。

### `goal/goal-round-driver` — 轮驱动

- **一句话职责**：当代理空闲、目标 `active` 且 `armed`、预算还有余量时，排队一轮继续。
- **规模**：源码 510 行，2 个源文件；不占 ctx key，靠监听 agent/session 事件工作。
- **源码结构**：`index.ts` 状态机、竞态围栏、拆除；`prompt.ts` 那一块保留在历史里的 `<goal_round>` 提示。
- **关键机制**：先预留再准入；`agent/pre-step` 在 `next()` 前后各校验一次；`goal/changed` 产生一个持久化义务；拆除 fail-closed。
- **与其他包的关系**：注入 `agents`、`goals`、`sessions`，机会性使用 `subagents`（`ctx.get`）。

它的循环长这样：

```text
          +-----------------------------------------------------------+
          | 触发源：agent/status->idle、goal/changed、agent/created、 |
          |        inbox inserted/claimed/discarded、session/event    |
          +-----------------------------+-----------------------------+
                                        v
            requestDrive(agent)：每个 Agent 一条串行驱动器
                                        |
                          +----------------------------+
                          | readyToDrive?              |
                          |   fiber 活跃 且未 stopping |
                          |   agent 仍是同一个活实例   |
                          |   status === idle          |
                          |   没有竞争性的排队输入     |
                          +-------------+--------------+
       [否] 任一不满足，结束本次驱动 <--+
                                        |  [是]
                         +------------------------------+
                         | needsCheckpoint?             |
                         |   await ctx.sessions.flush() |
                         |   失败 -> disarm，结束这一趟 |
                         +--------------+---------------+
                                        |  flush 后再查一次 readyToDrive
                            +-----------------------+
                            | drivable(goal)?       |
                            |   需要 active + armed |
                            |   有 subagents 服务则 |
                            |   先等子树工作收敛    |
                            +-----------+-----------+
             [否] 目标不可驱动，结束 <--+
                                        v  [是]
                                    roundsStarted >= maxGoalRounds ?
                                        [是] -> block(code: round-limit)
                                        [否] -> round = roundsStarted + 1
                                        source = { kind: goal, goalId, revision, round }
                                        agent.followup(message)  <- 预留
                                        |
                                        v  agent/pre-step 收到这条消息
                                    validReservation 校验（next() 之前）
  [失败] 拒收该 step、还原消息 <-------+  [通过]
                                        v  await next()，之后再校验一次
                                        [通过] -> startsRequestSeries: true
                                        |
                                        v  只有进入历史的 user/message 让 roundsStarted += 1
```

`startsRequestSeries: true` 这一项容易被忽略：它让这一轮成为一个独立的请求序列，于是 Chat 会先渲染它自己的请求头再显示目标消息。

停止条件是显式清单，每一条都有代码对应。目标完成、暂停、阻塞会抑制继续；宿主发起的暂停还会**中止正在跑的那个 turn**，而模型在自己的 turn 里发起暂停则正常跑完——因为前者是外部意图，后者是模型自己的决定。turn 以 `max-tokens` 结束时驱动自行停止并解除武装；持久化写失败经 `agent/error` 到达时先解除武装，避免又起一轮；插件卸载取消在途轮次并保证之后不再起轮；轮次耗尽则记录 `round-limit` 阻塞。

取消的处理很讲究：取消**从不**自动重启一轮。正在进行目标轮时被取消，会在下一个空闲点把目标**暂停**；与目标无关的取消只解除武装。代理被销毁（优雅关停或重载拥有它的插件）以 `disposed` 原因中止，只解除武装、目标保持 `active`。一条还在排队的 `<goal_round>` 提示在代理到达空闲时会被从收件箱移除，免得排在后面的人类输入被它堵住。

### `goal/tool-goal` — 模型面

- **一句话职责**：让模型读目标、按直接人类请求创建目标、按精确 revision 更新目标。
- **规模**：源码 483 行，3 个源文件；注册到 `ctx.tools`。
- **源码结构**：`index.ts` 工具注册、配置、系统提示段落、结果渲染；`authority.ts` 执行期权限检查；`wrapup.ts` 终止性自主更新的收尾指令。
- **关键机制**：三个工具共享一份紧凑 JSON 输出；权限在**执行时**判定，而不是靠 schema 省略。
- **与其他包的关系**：消费 `ctx.goals` 与 `ctx.agents`；`goal-round-driver` 依赖它定义的阻塞阈值语义。

权限规则是这一包的核心：

```ts
// 源码：packages/goal/tool-goal/src/authority.ts
export type GoalToolAuthority =
  | { readonly kind: 'direct-human' }
  | { readonly kind: 'goal-round'; readonly goal: GoalView }
```

`create`、`edit`、`pause`、`resume` 要求 `direct-human`：必须是运行时的根代理，且它当前的 turn 里有一条被接受的 `{ kind: 'user' }` 消息或 steer 事件。`origin: 'subagent'` 的会话无法提供这种权威，所以子代理不能创建或编辑目标。历史遗留的普通 fork 因为有 `parentSession` 仍然合格。

`complete` 与 `blocked` 还额外接受 `goal-round`：一个 goal 来源的轮次可以立刻完成目标，但 `blocked` 调用在配置的连续轮数（`blockedAfterConsecutiveRounds`，默认 3）之前会被机械拒绝。运行时不判断“障碍是不是同一个”，它只数轮；是否真的同一条件持续存在，由模型判断，并写进 `blocked_reason`（持久化时固定写成 `model-reported` 这个 code）。

`resume` 还会在跑到目标服务之前拒绝一个持久 `paused` 的目标（`GOAL_TOOL_RESUME_PAUSED`）——那个转移属于用户面的 `/goal resume` 或 Web 控件。这是一条很少见但明确的“模型不许做”的边界。

自主轮次里成功的 `complete` 或 `blocked` 还会在那一 step 之后**结束物理 turn**，模型收到一段收尾指令，要求它给用户写最终消息。直接人类发起的变更不会触发这个停止，助理可以确认变更，而循环继续接受人类的 steer。

系统提示里有一段固定的目标政策，把上述判断浓缩成模型可执行的规则：

```md
create_goal may infer goal intent from a direct human request in any language. After session resume or fork, an active goal is disarmed: when a human asks to continue or resume in any wording or language, use update_goal action resume to rearm it. Mark complete only when the objective is actually achieved. Mark blocked only after the same blocking condition persists for at least 3 consecutive goal rounds, ...
```

最后一句“难度、不确定、还有有用的剩余工作都不算 blocked”是经验条款，它防的是模型把“我有点卡住”误报成长期阻塞。

### `goal/command-goal` — 人命令

- **一句话职责**：给人一条不经过模型 turn 的目标控制入口。
- **规模**：源码 200 行，1 个源文件；注册到 `ctx.commands`。
- **关键机制**：控制词只有占满整段输入时才是控制词，否则一律当目标文本。
- **与其他包的关系**：注入命令注册表与目标服务；自动继续是独立选择。

语法规则值得背下来：`/goal pause after verification` 会创建一个字面目标“pause after verification”，而不是暂停。“`edit`”单独出现是非法的；“`edit`”拒绝直接替换一个未完成的目标。预期内的域拒绝会被转成稳定的命令错误，且渲染时不暴露品牌 id 与 revision；`GOAL_STATE_CORRUPT` 和意外失败则重新抛出，让适配器报成命令失败。

附件只伴随目标出现：只有在创建或编辑成功之后，命令才提交**一条**用户 followup，内容是选中的图片与文件块按选择顺序加上固定文本 `Reference attachments for the goal objective.`。之后的目标轮次读到的就是这条普通会话历史；目标域不存任何附件状态。

### goal 的激活与驱动循环

```text
  人 / 模型 / Web                  goal 域（持久）              驱动者（进程内）
  --------------------------------  ------------------------  ---------------------
  /goal <objective>  ------------>  create -> goal/change            （无动作）
  create_goal（直接人类请求）----->  phase=active, rev=1             armed（仅此一次）
                                    roundsStarted=0                        |
                                                                           |
  --- 会话恢复 / fork / 新进程 --------------------------------------------
                                                                           v
                                    activation 缓存为空         ==> 一律 disarmed
                                    （durable phase 仍是 active）     * 永不持久化
                                                                           |
  --- 人：/goal resume 或 update_goal resume ------------------------------
                                                                           v
                                    resume -> goal/change              重新 armed
                                    phase=active, rev++                （paused 只能走用户面）

    +-----------------------------------------------------------------------------+
    | 驱动循环（只要 active + armed 且预算未尽，就一轮接一轮）                      |
    |                                                                             |
    |   空闲判定 -> 预留第 N 轮 -> pre-step 双次校验 -> [进入历史] -> turn 结束     |
    |        ^               |            |                        |               |
    |        |               |            +-- 失败：拒收、清预留     |               |
    |        |               +--------------- 重新驱动（不消耗轮次） |               |
    |        +---------------------------- 回到空闲，下一轮 <--------+               |
    +-----------------------------------------------------------------------------+

  终止分支：complete / paused / blocked  ==> disarmed（并停止后续轮次）
            轮次耗尽                      ==> block(code: round-limit)
            max-tokens / 持久化失败       ==> disarm
            插件卸载 / 代理销毁           ==> disarm（disposed 只解除武装，阶段仍是 active）
```

## 二、schedule：时序与投递

### `schedule/schedule` — Host 级定时任务

- **一句话职责**：给 Host 一份与任何会话激活无关的持久提醒任务表，并按时把它投进目标会话。
- **规模**：源码 3791 行，12 个源文件；`ctx.schedule`。
- **源码结构**：`domain.ts` 任务解码、时序校验、次次出现选择与提醒框；`index.ts` 服务与管理 API；`types.ts` 持久与模型面类型；`runtime.ts` 由时间回调驱动的投递；`storage.ts` Host 级存储；`update.ts` 时序构造与编辑。
- **关键机制**：七种时序判别式，共用一套 evaluator；管理写与投递写共享一个 Host FIFO。
- **与其他包的关系**：要求 `agents`、`sessions`、`storageDomain`、`sessionPersistence`；需要创建目标的部署还要提供会话创建方（Web 组合注入 `sessionController` 作为兜底）。

七种时序各有唯一权威字段，解码器拒绝多余或缺失字段：

```ts
// 源码：packages/schedule/schedule/src/types.ts
export type ScheduleTiming =
  | { readonly kind: 'after'; readonly after_seconds: number }
  | { readonly kind: 'at'; readonly at: AtInput }
  | { readonly kind: 'every'; readonly every_seconds: number }
  | { readonly kind: 'daily'; readonly daily: DailyInput }
  | { readonly kind: 'weekly'; readonly weekly: WeeklyInput }
  | { readonly kind: 'cron'; readonly cron: CronInput }
  | { readonly kind: 'rrule'; readonly rrule: string }
```

### rrule 语义

`rrule` 输入是**两行**：一行 `DTSTART`、一行 `RRULE`，中间一个换行，不接受其他内容行。`DTSTART` 是真实的 `YYYYMMDDTHHMMSS` 日期时间，带 UTC 的 `Z` 或显式 IANA `TZID`；浮动的本地时间、数字偏移、只有日期的值都被拒绝。锚点与时区都藏在这个字符串里，所以 `rrule` 记录没有单独的 `timeZone` 字段。

接受的子集是固定清单：`FREQ`、`INTERVAL`、`COUNT`、`UNTIL`、`WKST`、`BYSECOND`、`BYMINUTE`、`BYHOUR`、`BYDAY`、`BYMONTHDAY`、`BYYEARDAY`、`BYWEEKNO`、`BYMONTH`、`BYSETPOS`；`FREQ` 支持 `MINUTELY`、`HOURLY`、`DAILY`、`WEEKLY`、`MONTHLY`、`YEARLY`；一次性任务用 `COUNT=1`。校验先于枚举：`SECONDLY` 被拒、`BYSECOND` 只接受一个值、每个频率周期最多 10080 个候选、`COUNT` 是 1 到 1000 且不能与 `UNTIL` 共存、`BYSETPOS` 最多 31 个值。分钟/小时规则不接受任何 `BY` 部件；`BYMONTHDAY` 与序数 `BYDAY` 要求 Monthly 或 Yearly；`BYYEARDAY`、`BYWEEKNO` 要求 Yearly；序数 `BYDAY` 不能和 `BYWEEKNO` 组合；`BYSETPOS` 需要另一个 `BY` 部件。

本地日历规则的两个细节：不存在的墙上时间点被跳过且**不消耗** `COUNT`；重叠时刻取较早的那个实例。`DTSTART` 本身若不存在于当地日历则直接拒绝。

Cron 与 RRULE 是两条平行的权威路径，永远不互相转换：Cron 记录保留五字段表达式与显式时区，读取、描述性编辑、改写目标、重启都保持它；Cron 的日匹配遵循 Vixie 规则（两个日字段都受限时是“或”，任一字段以 `*` 开头时是“与”）。

### 投递语义

三个目标各自有不同的生命周期：

| 目标 | 行为 |
|---|---|
| `session` | 投给一个已存在、未归档、非被委派子的会话；武装时在 FIFO 内校验存在性 |
| `new_once` | 首次投递前预留一个会话 id，需要时创建那个确切的会话，然后转为 `session` 复用；重试与重启都保留预留 |
| `new` | 每次投递创建一个会话；创建前先持久化 `pendingDelivery.targetSessionId`，失败重试同一个会话 |

省略目标时默认 `new_once`。新增或替换 `new`/`new_once` 目标需要嵌入方提供会话创建方；没有它的组合会在保存前用 `invalid_rule` 拒绝这些请求，而已有的 `session` 目标仍然可用。

时序语义里最重要的是**补投只取最新一次**。每次投递之后，任务把下一个未来出现持久化下来；如果 Host 停机跨过了若干次出现，重启后只投递最新那一次到期出现，然后直接把 `scheduledAt` 推到第一个未来出现。固定间隔规则把这叫做“合并错过的间隔，而不是逐次重放”；`every` 锚点对齐到已提交的间隔基准，停机不会把锚点往后推。耗尽（例如 `COUNT` 用完或 Cron 无未来出现）把任务留在存储里标记为 `ended`。

投递本身是“至少一次”的：会话收件箱的持久化先于任务 receipt 的写入，所以两次存储之间的崩溃可能导致重复投递。receipt 记录 `scheduledAt`、`deliveredAt`、`messageId`、`targetSessionId`，确认的是**收件箱写入**，不是模型完成——README 专门写了这一句。

投递下限是每任务 60 秒；`new` 目标可以通过 `newSessionIntervalSeconds` 提到最长一周。这个下限从上一份 receipt 的 `scheduledAt` 起算（当存储的出现还保持着那个间隔时），否则从最后一次确认起算，所以投递延迟不会把整个重复序列推走。手动投递与来源投递可以和定时投递抢同一个执行槽，从而推迟下一次定时投递，但**不改**存储的 `scheduledAt`。

存储是 v2，`compatibleVersions: [1]`，两种介质（JSON 与 SQLite）共用同一个任务解码器；SQLite 把整个任务作为 JSON 文本放在 `u_schedule_tasks.value`，物理 schema 版本仍是 1。读取永不写盘；编辑把被编辑的行以当前格式写回，并把单元版本打到 2。

### `schedule/tool-schedule` — 模型面

- **一句话职责**：让某个 preset 下的代理管理 Host 定时任务。
- **规模**：源码 492 行，1 个源文件；注册到 `ctx.tools`。
- **关键机制**：四个工具在能解析 `ctx.schedule` 的作用域里注册；每个调用都先读调用者的委派深度。
- **与其他包的关系**：只消费 Host 的 `ctx.schedule`；`minimal` preset 不挂它。

四个工具是 `schedule_create`、`schedule_list`、`schedule_view`、`schedule_edit`。`rrule` 是 `schedule_create` 的必填项——模型面只教并只接受 RRULE，而共享管理 API 显式接受每一种时序。目标用 `this_session`、`new_once`、`new` 三个选择表达；编辑时省略 `target` 就是保留原目标与设置。

这个包有一道别处没有的守卫：任何调用都先看 `delegationDepthOf(agent)`，大于 0 就返回 `{ code: 'subagent_session', message: 'A delegated subagent cannot use scheduled tasks.' }`。守卫放在这个包里、用的是与委派上限相同的那套账本，所以任何挂载它的 preset 下都成立。注意它不隐藏 schema：一个子代理即使会拿到四份 schema 的 token 成本，也仍然会被执行期拒绝。

系统提示里还有一句授权政策，只在 `schedule_create` 或 `schedule_edit` 可见时出现：

```md
Only create or modify scheduled tasks at the user's explicit request; prior explicit user authorization for the running scheduled task remains valid.
```

## 三、plan mode：进入、引导与评审退出

### `plan/plan-mode` — 计划状态

- **一句话职责**：把“先探查设计、再让人评审”做成一个可持久、可恢复的每代理协作状态。
- **规模**：源码 617 行，4 个源文件；`ctx.planMode`。
- **源码结构**：`index.ts` 配置、服务、`plan:policy`/`plan:status` 段落、`/plan` 命令、`exit_plan_mode` 工具；`types.ts` `plan` 投影键与 `PlanProjection`；`error.ts` 闭集错误码。
- **关键机制**：状态是一条日志化的整值替换事件 `plan/mode`，最后一个值就是当前状态；其余全是派生。
- **与其他包的关系**：要求 `ctx.sessionProjections`；命令子项只在组合了命令服务时激活。

它是**产品包而不是能力接缝**：没有可换的后端，状态、引导、命令、退出工具都在一处。这个选择是为了避免为只有一个实例的产品概念造一个注册表。

进入与退出有两条通道。人命令 `/plan` 进入，`/plan <message>` 进入并把这段文本通过 `agent.steer()` 作为下一步的普通用户消息提交（图片与文件块按选择顺序保留），`/plan off` 直接退出且会取消一个尚未生效的进入；`/plan off` 带附件会在模式变更之前被拒绝，草稿与卡片保留。程序侧则直接调 `ctx.planMode.set(agent, active)`。

`set()` 的返回值说明了它的边界情况：

```ts
// 源码：packages/plan/plan-mode/src/index.ts
set(agent: Agent, active: boolean): 'committed' | 'queued' | 'cancelled' | 'noop'
```

没有打开的 turn 时立即追加 `plan/mode` 并返回 `committed`；有打开的 turn 时选择**挂起**，等到下一个被接受的 turn 内 pre-step 才追加，返回 `queued`。这是一条有意为之的追加点限制：turn 进行中的唯一合法追加点就是 pre-step，其他位置追加会破坏步骤的输入集合。反向选择清掉挂起时返回 `cancelled`，已经是目标状态时返回 `noop`。

引导是两段提示词。`plan:policy` 承载配置的 `section` 文本，一旦进过计划模式就一直注册着；`plan:status` 只说当前是开还是关。第一次进入时两者一起出现，之后的切换只改状态这一句，所以既有指令前缀不被重写——这是给 KV cache 留的余地。压缩之后，服务会把政策与当前状态一起恢复。

评审退出由 `exit_plan_mode` 承担，它是**渐进披露**的：服务把它注册在一个 `AgentToolRegistry` 里，只有当这个代理选中的计划状态为 active、或它的会话进过计划模式之后才加上；第一次进入计划模式时它和引导一起出现，取消一次尚未追加的进入会把它又拿掉。调用时：

1. 计划必须以一级标题开头（`#`），否则在评审之前以 `ToolArgsError` 失败；
2. 计划模式未提交时以 `PLAN_NOT_ACTIVE` 失败；
3. 没有用户提问通道时以 `ToolContextUnavailableError` fail closed，`/plan off` 仍是手动出口；
4. 评审期间服务被重载则以 `PLAN_REVIEW_INTERRUPTED` 失败，要求重新呈现计划；
5. 用户选 `Approve` → 记录一次静默的挂起退出，由下一个被接受的 turn 内 pre-step 追加，当前工具批次仍带着计划引导；返回 `{ approved: true }`；
6. 用户选 `Keep planning`（可带自由文本反馈）→ 以 `PLAN_REVISION_REQUESTED` 失败并把反馈带回去；
7. 用户关掉评审直接打字 → 返回 `{ approved: false }`，结束这个 turn，不起新的模型请求。

它明确**不限制**任何工具：每个工具都仍然可调用。需要强制约束的部署另配沙箱模式与审批策略，这条边界在 README 与组 README 里都写了。

## 四、todo：整表替换与会话所有权

### `todo/tool-todo` — 模型面清单

- **一句话职责**：给代理一个会话级任务清单，跨 turn 与重开会话都能恢复最新的那一份。
- **规模**：源码 493 行，4 个源文件；注册到 `ctx.tools`，并在组合了投影注册表时挂 `ctx.sessionProjections`。
- **源码结构**：`index.ts` 配置、工具、`todos` 投影、消息来源增强；`reminder.ts` 只存在于 Host 的 `todoReminder` 投影与提醒渲染；`types.ts` `todos` 投影键声明。
- **关键机制**：每次调用提交**整张表**，成功时追加一条 `todo/write` 快照事件，回放是最后写入者胜。
- **与其他包的关系**：不依赖其它能力包；同一进程里别的代理各有一份自己的清单。

清单条目刻意极小：`content` 加三态 `status`（`pending`、`in_progress`、`completed`），没有 id、优先级或进行时措辞——因为整表替换不需要稳定身份。这也解释了为什么没有读回工具：最后一条 `todo/write` 就是当前清单。

`allowParallelInProgress` 是**必填**且无默认值：漏配会在加载时失败。源码注释给了理由——工具无法观察运行时并发，所以这是一个部署决策，而不是一个可以猜出来的规则。为 `true` 时多个条目可以同时 `in_progress`，为 `false` 时多于一个会以 `ToolArgsError` 失败，描述里的措辞也随之切换。

可选提醒默认关闭。开启后，触发条件三者同时成立：最新的 `todo/write` 至少还有一个未完成条目、此后至少有 `reminder.intervalSteps`（默认 64）条 `assistant/message`、且当前代理的工具视图仍然暴露 `todo_write`。判定发生在下游 `agent/pre-step` 监听器接受这一步**之后**。触发后注入一条保留在历史里的用户角色消息，内容是固定维护指南加上以第一个未完成条目为中心的清单摘录；完整消息超过 `reminder.maxReminderChars`（默认 16384）时保留一个连续窗口，并带上确切标记 `[todo items outside this excerpt omitted; rebuild or clear the list instead of guessing their contents]`。

调度的权威是会话日志而不是内存：开启提醒时插件注册一个只存在于 Host 的 `todoReminder` 投影，折叠 `todo/write`、它自己的 `todo-reminder` 快照消息与 `assistant/message`，不加 wire 视图。所以重开的会话、压缩过的对话、checkpoint 恢复过的会话都能保住清单与提醒节奏，而不需要第二份 Todo 副本或一条新事件。客户端的 `todos` 投影在下一个 `turn/start` 清空，提醒则刻意不读它——一份未完成的手写清单仍可能需要在后来的 turn 里对账。

## 五、guard：两个循环防护

### `guard/repeat-tool-reminder`

- **一句话职责**：模型反复用完全相同的参数调同一个工具时，追加一条建议，让它换方法或收工。
- **规模**：源码 245 行，1 个源文件；不占 ctx key，挂 `tools/post-execute`。
- **关键机制**：按 `(工具名, 规范化参数)` 建链，存在 `WeakMap<Agent, Chain>` 里；只提醒，永不阻塞或改写调用。
- **与其他包的关系**：依赖工具管道提供的 post-execute 判定结构；`dsh` base 默认开启，阈值 3、5、8。

规范化是深键排序加 `JSON.stringify`。源码注释说明为什么这就够了：参数到达守卫时已经是循环 `JSON.parse` 的结果（或它的原始字符串兜底），JSON 的值域就是全部输入域，不存在 bigint、环或 `undefined` 需要处理。代价是**只有精确重复会被发现**：改一个路径、多一个空格都会逃出这条链。

三个配置项各自修掉一类误报。`restartCountAfter` 里的工具调用成功时先删链再判断，所以 `list_agents → wait_agent → list_agents` 不会累计；失败或被拒的调用仍走普通链，所以拿错 job id 反复撞仍然会被提醒。`exclude` 与 `include` 之外的未跟踪调用对链**透明**：既不增也不重置，于是 `grep X → todo_write → grep X` 仍算两次连续。判定放在 post-execute 意味着**被拒绝的调用也计数**——反复锤一个被拒的调用正是值得打断的循环。

提醒通过 post-execute 判定的 `additionalContexts` 走，来源是 `{ kind: 'repeat-tool-reminder', form: 'notice', summary: '<tool> × <count>' }`，而不是替换 `content`：`tool/result` 事件必须保持工具自己的输出以便审计。循环把这段上下文缓存下来，在该步的工具结果之后追加成一条注入的 `user/message`，所以它模型可见、带来源、且能从会话日志重建，不需要新事件。

默认阈值下模型会收到两条不同的文本：第三轮是短提醒（“仔细分析上一个结果再调用”），第五与第八轮是详细提醒（点名工具、连续次数、被截断到 `argumentsPreviewChars` 的参数预览）。超过最高阈值之后链会沉默——提醒只在精确的配置次数触发。

### `guard/timeout-policy`

- **一句话职责**：给声明了时间预算的工具调用布防，超时后返回一个清楚的错误而不是无限等待。
- **规模**：源码 81 行，1 个源文件；不占 ctx key，挂 `tools/execute`。
- **关键机制**：从一个 `tools/execute` 监听器读被派发工具定义上的 `timeoutMs`，用 `deadline(exec.signal, timeoutMs, TOOL_TIMEOUT)` 造一个融合信号。
- **与其他包的关系**：依赖 `dsh-timeout` 提供的计时与分类；每个能力自己拥有终止方式。

```ts
// 源码：packages/guard/timeout-policy/src/index.ts（契约见对应 README）
// 监听器读的是调用解析到的定义，所以拼错工具名不可能发生：
exec.definition?.timeoutMs
// 超时最终替换成结构化结果：
{ isError: true, content: 'Error: tool call timed out after <ms>ms', error: { name: 'ToolTimeoutError', code: 'TOOL_TIMEOUT' } }
```

三个实现细节决定了它的真实行为。第一，它是**协作式**的：deadline 只通过 `exec.signal` 通知，工具不理信号就不会停，包装器仍然停在 `await next()` 里，模型拿不到超时结果直到下游收敛。第二，`next()` 在 Cordis 里忽略传入参数，所以包装器**就地改** `exec`：把派生的 deadline 信号换上去派发，在 `finally` 里恢复调用者的信号，这样 `tools/post-execute` 的监听器永远不会看到这个插件那个可能已被中止的信号。第三，分类被 `TOOL_TIMEOUT` **限定作用域**：`timeoutOf(d.signal, 'TOOL_TIMEOUT')` 只在真的是自己这一层计时器先触发时才认，外层另一个包装器的 deadline 会读成普通的上游取消。

多个 `tools/execute` 监听器按 Cordis 注册顺序组合，于是注册顺序决定语义：超时注册在外层，覆盖整个重试操作；注册在内层，覆盖每一次尝试。

## 六、compaction：触发、预算与 replay-safe

压缩这一族有四个角色，读之前先分清：接缝（`compaction`）定义操作与日志词汇；默认后端（`compaction-basic`）决定何时压缩、压哪一段、怎么摘要；无模型剪枝（`compaction-tool-result-pruner`）先削掉工具结果里的文本；另外两个是触发器（`command-compact`）与图片恢复（`compaction-image-offload`）。

### `compaction/compaction` — 接缝

- **一句话职责**：定义“把一段历史换成一个摘要节点”的三个操作、日志化锁、结果词汇与 checkpoint 识别器。
- **规模**：源码 505 行，5 个源文件；`ctx.compaction`。
- **源码结构**：`index.ts` 抽象 `CompactionEngine` 与触发/失败词汇；`types.ts` `CompactionResult` 与 `compaction/*` 会话事件；`tool-pairing.ts` 切点平衡缓存；`checkpoint.ts` 无 Cordis 依赖的 checkpoint 源构造器与谓词；`brand.ts` `CompactionId`。
- **关键机制**：日志记录的锁是 `compaction/start` 到 `compaction/end` 的括号；表面只被改一次，摘要骑在一条带 `surfaceOp: { op: 'replace' }` 的 `user/message` 上。
- **与其他包的关系**：必要的依赖 `dsh-session` 与 `dsh-llm`（这是对“接缝只依赖 Cordis”惯例的一次有意偏离）；消费者是 `/compact`、自动策略、溢出恢复。

```ts
// 源码：packages/compaction/compaction/src/index.ts
abstract compactIfNeeded(agent: CompactionAgentContext, trigger: CompactionTrigger, signal: AbortSignal): Promise<CompactionResult | null>
abstract compactNow(agent: ManualCompactAgentContext, signal: AbortSignal, sourceCommandId?: CommandId): Promise<CompactionResult | null>
abstract compactRegion(start: SessionSeq, end: SessionSeq, agent: CompactionAgentContext, signal?: AbortSignal): Promise<CompactionResult>
```

三个操作的分工是：`compactIfNeeded` 给自动策略用，`trigger` 是 `'pressure'` 或 `'context-overflow'`；`compactNow` 给空闲会话的一次显式精简，在压力阈值以下也能做；`compactRegion` 给一个显式的、包含两端的平衡区间，且区间必须排除初始 system 消息。

锁是这段设计的关键。括号**包住整个操作**：先追加 `compaction/start`，然后摘要、`compaction/summary` 记录、`user/message` 替换全都落地，最后才 `compaction/end`。把释放锁放在最后，意味着一场中途崩溃留下的是可检测的孤儿锁，而不是一条谎称完成的 `compaction/end`。一个活着的未配对 start 会挡住所有入口；但如果它早于一条更新的 `session/end-seed`，就被当成上一条生命周期的陈旧证据忽略。

标记是锁的时间点，不是排他容器：在独立手动 start 与 end 之间可以出现一条无关的空闲注入，手动路径只重新校验它选中的**位置区间**，所以那条注入的上下文在检查点之后仍然存活。

每个后端都必须用同一个构造器造替换消息的来源：

```ts
// 源码：packages/compaction/compaction/src/checkpoint.ts
export function compactCheckpointSource(compactionId: CompactionId, sourceCommandId?: CommandId): CompactionCheckpointSource
export function isCompactCheckpointSource(source: MessageSource): source is CompactionCheckpointSource
```

这个构造器放在无 Cordis 依赖的 `./checkpoint` 叶子上，让客户端与 wire 程序不必加载 Host 插件的 Context 合并就能命名它。事务身份把替换检查点关联起来；谓词让识别不依赖任何特定后端。

切点必须是工具配对平衡的。服务定义导出了 `toolPairingBalancedBefore(session, seq)` 与 `toolPairingBalancedAfter(session, seq)`，一个安全切点没有任何未回答的助手工具调用穿过它；两个 helper 校验事件在当前表面上，并按表面顺序缓存每个切点的平衡，所以重复检查不读事件。区间边界保留工具调用/结果的配对，但**不**保留整个 turn——于是一个超大 turn 的早期已闭合步骤可以被压缩。

### `compaction/compaction-basic` — 默认后端

- **一句话职责**：按 token 压力自动压缩较早历史、在溢出后压缩并重试，也让 `/compact` 能立刻压一次。
- **规模**：源码 1806 行，6 个源文件；注册到 `ctx.compaction`。
- **源码结构**：`index.ts` 后端与自动监听器；`region.ts` 保留选择与共享的括号优先事务；`config.ts` 加载校验与路由模型策略解析；`summarizer.ts` 默认 `ctx.llm.stream()` 摘要与检查点框；`answered-route.ts` 最新助手消息路由的 Host 投影。
- **关键机制**：一次测量服务为每个决策定价；括号即事务；摘要复用供应商的暖前缀；`summarize()` 是唯一子类钩子。
- **与其他包的关系**：要求 LLM、会话存储、投影与 `ctx.tokenMeter`；可选消费 `ctx.toolResultPruner`。

预算是这一包最需要算清楚的公式。设上下文窗口为 `W`、本次请求实际输出上限为 `O`、余量为 `B`（`headroomTokens`，默认 65536），触发阈值就是 `floor(min(W × 0.8, W − O − B))`。

保留段是 `W − O` 的最新 16%（或 `retainTokens` 指定的绝对预算）。这些默认值可以用 `modelPolicies` 按 `{ provider, model }` 精确覆盖。

误配是加载时立刻失败，不是运行时才发现：未知字段、重复的按模型覆盖、非法 token 数、两种保留形式同时给、保留比例不小于阈值比例，都会拒绝插件。首次使用某个模型时，`W − O − B` 必须为正、解析出的保留预算必须低于阈值；余量为零时必须在全局或该模型策略里显式给出正的 `maxTokens`。

自动触发有三条入口，全部走同一个括号优先的区域事务：

- `agent/pre-step` 里的 model-switch 检查：当这一步选中的 provider/model 与最新持久路由不同，就在**已提交的请求头**上直接量压力，早于这一步的输入被提交，所以失败会把输入退回队列而不是丢掉。
- `agent/pre-step` 里的常规压力检查：串行监听器在请求派生之前定价最新的持久请求信封，越线则先剪枝、再摘要最老的平衡区间、保留一段已定价的近期尾巴。
- `agent/request-error` 里的溢出恢复：只对 `CONTEXT_WINDOW_EXCEEDED` 反应，绕过正常阈值与保留策略，做一次最大化的平衡头部缩减，并且只有表面替换代次推进之后才授权重试。

摘要请求的构造是这一族里最巧的一处。它不另起一个“摘要器系统提示”，而是重放会话自己的 system 消息、上一次路由请求的工具声明、以及被阴影区间里的消息，逐字节一致。

最后把压缩指令作为**最后一条用户消息**追加。这样这次辅助调用就是上一次真实请求的合法前缀，供应商的暖前缀缓存可以直接复用，只有尾部指令与摘要输出是未缓存的。

```md
<!-- 源码：packages/compaction/compaction-basic/src/summarizer.ts 输出的检查点前言 -->
This is an automatically generated checkpoint condensing an earlier span of the conversation to free up context. Treat the captured context as established background and build on it without restating it. Continue the task directly from the messages that follow, without acknowledging this checkpoint.
```

摘要文本被 `<compacted-summary>` 标签框住，原始摘要另存在 `compaction/summary` 事件上。只有返回的文本进检查点，推理与工具调用被排除；图片输出直接以 `UNSUPPORTED_CONTENT` 失败而不是悄悄消失。

替换之前还有一道收缩校验：框好的摘要必须比被选中的区间小。它比较的是摘要与区间本身，**不**包含随后的系统提示重建，所以它不保证下一次完整请求一定更小——这条限制写在 README 里。

### 压缩的一条完整链路

```text
  +-------------------------------------------------------------+
  | 触发源                                                      |
  |   * agent/pre-step：model-switch 检查 -> 常规压力检查       |
  |   * agent/request-error：供应商确认 CONTEXT_WINDOW_EXCEEDED |
  |   * /compact（人命令，不等阈值）                            |
  |   * compactRegion（程序化显式区间）                         |
  +-------------------------------+-----------------------------+
                                  v
       +-----------------------------------------------------+
       | ctx.tokenMeter 定价最新持久请求信封与当前表面       |
       |   （同一消费日志 revision；读取不产生任何写入）     |
       +--------------------------+--------------------------+
                                  |  未越线 -> 什么都不写，结束
                                  v  越线，或供应商确认溢出
       +-----------------------------------------------------+
       | 若挂了 ctx.toolResultPruner：先剪枝，无模型调用     |
       |   * 超预算工具结果 -> 头 + 标记 + 尾                |
       |   * 每条替换前紧邻一条 compaction/prune 阴影价      |
       +--------------------------+--------------------------+
                                  |  重新测量
                                  |  仍越线？[否] -> 结束：只落剪枝，不起摘要
                                  v  [是]
       +-----------------------------------------------------+
       | 追加 compaction/start（同步，取得日志锁）           |
       |   校验：tool-pairing 平衡、两端在表面上、           |
       |         排除初始 system 节点                        |
       +--------------------------+--------------------------+
                                  v
       +-----------------------------------------------------+
       | ctx.llm.stream(purpose: compaction)                 |
       |   重放：system 头 + 工具声明 + 被阴影消息           |
       |   末尾追加压缩指令（唯一新输入）                    |
       +--------------------------+--------------------------+
                                  |
         [失败] 派发 compaction/summary-error（同步 waterfall）
           监听器须先记录一次持久输入变更才可要求重试；
             后端重新派生选择、重新定价后再试；
             取消与选择变化拒绝本次恢复。
                                  v  [成功]
       +-----------------------------------------------------+
       | 再校验稳定（自动：整面；手动：选中区间）            |
       | 收缩校验：框好的摘要 < 选中区间                     |
       | 追加 compaction/summary + user/message 替换         |
       |   （surfaceOp: replace，来源 compact-checkpoint）   |
       +--------------------------+--------------------------+
                                  v
       +-----------------------------------------------------+
       | 恰好一次 compaction/end（带 error 则记录失败）      |
       +--------------------------+--------------------------+
                                  v
       +-----------------------------------------------------+
       | 下一次请求前：系统提示服务按当前来源重建指令        |
       |   （压缩本身不评估当前系统来源）                    |
       +-----------------------------------------------------+
```

图里最后一步值得单独强调：压缩**不**试图改写系统提示。它把当时表面上的 system 消息当历史重放给摘要器，然后在摘要落地之后由系统提示服务按当前来源重建系统指令。所以一次压缩之后，缓存的失效点有两处：第一处是被替换的历史 token，第二处可能出现在被替换区间之前的系统头。

### `compaction/compaction-tool-result-pruner`

- **一句话职责**：在压缩触发之后、摘要之前，把超预算的工具结果文本换成有界的头、中段标记、尾。
- **规模**：源码 303 行，3 个源文件；`ctx.toolResultPruner`。
- **关键机制**：按 Unicode 码点切片；替换事件引用被阴影的原始事件；一次遍历收敛；没有模型调用。
- **与其他包的关系**：由 `compaction-basic` 在触发确认后调用；读 `ctx.tokenMeter` 定价。

三个预算默认值：文本超过 8192 码点就剪，保留前 4096 与后 1024，中间插入标记。校验要求「头 + 标记 + 尾」落在阈值之内，所以一个合法的配置对每个超预算结果都会真的变小，不会有生长或反复重写。

切片按码点而不是 UTF-16 码元，因此不会切开代理对；但多码点的字形簇仍可能被切断。

replay-safe 的约束由两条机制共同保证，缺一不可：

1. **引用而非覆盖**：新追加的 `tool/result` 通过 `sourceEventSeqs` **引用**它替换的原始事件，原始事件留在追加日志里，回放可以还原出剪枝前的确切输入。
2. **阴影价协议**：替换之前紧邻追加一条 `compaction/prune`，把被替换区间按注入的 token meter 定价，于是纯消费者可以减去它而无需保留每个节点的价格。源码注释把这条协议写死了：替换事件**必须**紧接在这个事件之后同步追加。

除此之外只改 `content`：工具调用、步骤、错误、元数据全部保留，非文本块保持原来的相对位置。一次遍历失败时，同一趟里更早提交的替换仍然持久——这不是原子操作，也不打算是。

它只在触发确认后运行。压力以下的会话永远不被碰，剪枝本身也不发模型调用；如果剪完之后重新测量已经降到阈值以下，`compaction-basic` 会跳过摘要。这也是它最实际的收益：用一次纯计算替代一次模型调用。

### `compaction/compaction-image-offload`

- **一句话职责**：图片密集的对话在超过某条路由的图片预算时，把旧图片永久换成说明文本并重试。
- **规模**：源码 197 行，4 个源文件；不占 ctx key，挂 `agent/request-error` 与 `compaction/summary-error`。
- **关键机制**：只对带 `offloadImages` 的 `IMAGE_OFFLOAD_REQUIRED` 失败动手；每次决策追加一条 `image/offload` 事件，按“当前消息事件 seq + 深度优先图片下标”精确标识被选中的出现位置。
- **与其他包的关系**：路由预算由 `llm-deepseek` 与 `llm-pi-ai` 适配器决定并报出需要卸载的数量；`compaction-basic` 的摘要重试通过 `compaction/summary-error` 复用它。

它按模型请求顺序走表面，跳过助手节点与已标记的图片，标记所需数量的出现位置；没有可卸载的剩余就委托下游，交给普通恢复或普通的 turn 错误。重试**不消耗**供应商的重试预算，也不写 `llm/retry` 事件。

消息事件与表面节点身份保持不变，所以后续请求的替换是纯投影：`image/offload` 事件记录一次永久选择，之后的请求、路由切换、恢复、回放都保留它。

代价写在 README 的三条限制里：被卸载的图片**永不自动回来**（更大的预算、更大的路由、压缩降低总量都不撤销标记，恢复手段是占位文本里那条只读路径）；每次卸载都花掉一次失败尝试，因为没有任何机制在派发前规划卸载，路由的拒绝就是信号；一个临时的小预算会做永久卸载——比如 Files 服务故障逼出的内联兜底，会把一张后来路由本可发送的图片卸掉。

### `compaction/command-compact` — 人命令

- **一句话职责**：给聊天 UI 一个立刻压缩的入口，不等压力阈值。
- **规模**：源码 109 行，1 个源文件；注册到 `ctx.commands`。
- **关键机制**：处理器只依赖 `compactNow(agent, signal)`，所以对任何 `CompactionEngine` 实现都成立；命令生命周期是 `command/run` / `command/done` 两条**日志专用**事件。
- **与其他包的关系**：消费命令注册表与压缩接缝；`command/done.sourceEventSeq` 指向本次事务的 `compaction/summary`，让呈现层能把命令生命周期折进检查点，而不必解析结果文本或假设行相邻。

它只接受无参数形式：`/compact <anything>` 返回 `Usage: /compact (no arguments)`。每条预期失败都映射成一句可以直接展示的稳定文本：忙碌、历史在压缩中被改动、没能产出有用摘要、没有干净收尾、会话存不下来。取消只停止等待——后端仍完成它必须的清理，命令以 `Compaction cancelled.` 结算。

忙碌判定是**进程作用域**的：一个活着的未配对标记挡住；早于最新 `session/end-seed` 的标记是陈旧的，不挡。压缩期间提交的提示仍然被接受到代理的普通 FIFO，只在这条压缩的显式持久化检查点与准入释放之后才开始。

## 七、preset：按会话组合一个代理

### `preset/agent-preset` 与 `preset/agent-preset-registry` — 声明与注册

- **一句话职责**：`agent-preset` 是一行声明，写下一个预设的身份与子插件列表；`agent-preset-registry` 收下声明、为每个声明保留一个可挂载的修订，并把会话绑定到其中一个。
- **规模**：`agent-preset` 30 行、`agent-preset-registry` 1096 行；前者不占 ctx key，后者是 `ctx.agentPresets`。
- **源码结构**：registry 的 `index.ts` 注册、版本与绑定；`mount.ts` 作用域插件树与激活审计；`composition-inventory.ts` 组合清单；`session.ts` 会话日志里的选择记录；`display.ts` 预设名的展示解析。
- **关键机制**：每个声明急切地创建一个注册表拥有的作用域与内存里的 Loader 树；更新或删除一个声明会退役它之前的版本，最后一个引用释放时那棵树被销毁。
- **与其他包的关系**：`agent-preset` 注入 `agentPresets` 并把配置交给 `register()`；`persona` 通过 `ctx.systemPrompt.section()` 注册人格段落，是预设里最常见的一张子插件行。

最小的组合长这样，它同时暴露了“声明行 id”和“preset 身份”两个不同的 id：

```yaml
- id: agent-preset-registry
  name: '@deepseek-ai/dsh-agent-preset-registry'
  config:
    default: standard
- id: preset-standard
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: standard
    plugins: []
```

`id: preset-standard` 是 Loader 用来编辑这一行的定位符；`config.id: standard` 是会话保存下来的预设身份。子插件行的 id 可以省略，由 Loader 分配。

会话侧的组合是双份记录：创建头里的 `agentPreset` 是**创建事实**且被深冻结；一个会话在还是空白的时候换过预设，那次变更由 `agent-preset/selected` 事件记录，重建时读的是 `agentPreset` 投影而不是只看头。源码注释把理由写得很直接：预设决定模型看到的工具 schema 与提示段落，而仓库有一条“模型可见 ⟺ 已记录”的硬规则，所以这次变更必须进日志。

绑定与退役规则：`presetForSession(session)` 同步读最新记录的预设 id，没记录时返回 null；`select` 对一个记录过请求预设、且已经在跑当前修订的空白会话是空操作，不产生第二条选择记录也不产生 `tools/change`。恢复时使用该 id 的**当前**定义，缺定义就拒绝；重启之后旧修订的实现不再保留。

激活审计检查导入失败、缺失服务与全局泄漏的服务，任一失败就拒绝挂载；一行在等某个 Host 服务的插件会保持挂载，且每次读取与绑定都会在 Host Loader 树收敛之后重新审计，所以启动顺序不决定结果。有一个容易踩的约束：preset 的服务提供方与消费者必须共享同一个 `cordis:group` 隔离域，因为 entry-local 隔离不会穿过 Agent 注册作用域传播。

### `preset/persona` — 人格段落

- **一句话职责**：用两段可选提示词给一个作用域换上自己的人格外壳。
- **规模**：源码 67 行，1 个源文件；不占 ctx key，作为组合行挂在 preset 里。
- **关键机制**：分别注册 `deployment:persona-prefix` 与 `deployment:persona-suffix` 两个段落，并在需要时抑制可选运行时上下文。
- **与其他包的关系**：只消费 `ctx.systemPrompt`；被 `agent-preset` 的 `plugins` 列表引用。

它分别注册 `deployment:persona-prefix`（order 0）与 `deployment:persona-suffix`（order 10200）两个段落，模板里的 `{{…}}` 组在渲染时严格按已注册的提示变量解析。`complete: true` 会让渲染后的前缀成为**唯一**段落：装配仍然解析上下文、工具、变量与协作监听器，但提示注册表只保留这一段，任何身份、后缀、工具指导或监听器都无法再追加文本。`includeRuntimeContext: false` 会改成调 `ctx.systemPrompt.suppressRuntimeContext()`，抑制这个作用域的可选上下文贡献，而必需贡献（比如当前工作目录与子代理身份）仍然保留。

## 八、失败与边界行为

### 目标阻塞与轮次上限

`blocked` 只能从 `active` 进入，且必须带一个非空的 `blocked_reason`。它的两个来源有不同门槛：模型在自主轮次里报阻塞，运行时会机械地要求同一条件至少持续 `blockedAfterConsecutiveRounds`（默认 3）轮；人来报阻塞可以立即生效。

轮次耗尽是驱动者自己记录的一种阻塞，code 固定为 `round-limit`，消息里带完整的配额数。它不会自动重试：想继续就得先把 `maxGoalRounds` 调大（`edit` 允许改上限且不动阶段），再 `resume`。`resume` 在预算用尽时会以 `GOAL_INVALID_TRANSITION` 拒绝，并明确要求先增加上限。

队列与提示这两个环节也各有一个阻塞码：`queue-failed`（`agent.followup()` 抛错）与 `prompt-rejected`（下游 pre-step 监听器在双重校验之后仍然拒收这一轮）。两者都会先把目标视图重新读一遍、确认还是同一个 `{ id, revision }` 且仍 `active` + `armed` 才写阻塞——否则会把一个已经被别人改过或已经恢复的目标错误地标成阻塞。

一条必须承认的空窗：Cordis 插件卸载是异步的，一条已经被代理收件箱接受的目标提示可能在卸载开始之前就启动并消耗掉它的轮次，随后拆除才取消请求、解除武装、等收敛。结果是“不会有更晚的一轮”，但可能多了一轮。

### 定时任务错过后只投递最新一次

这是 schedule 最重要的降级行为，值得当成一条规则记住：**任何一次投递之后，下一个未来出现就被持久化**，所以停机只丢失中间那些出现，不丢失时序。重启后补投最新一次到期出现，然后直接推进到第一个未来出现。`every` 用合并而不是逐次重放；`daily`/`weekly` 取最新一个实际到期出现再推进到后来的匹配本地日期；Cron 与 RRULE 同样只取最新。

三条相关边界：Host 必须在跑，没有重试循环——恢复、创建、入队或写盘失败会保留任务并告警，之后的管理变更、唤醒或重启才能再试；投递是至少一次的，会话收件箱持久化与任务 receipt 是两次提交，中间崩溃可能重复投递一次；优雅的代理销毁可能在 receipt 已保存之后丢弃队列里的输入，所以 receipt 证明的是收件箱持久化，不是执行。

历史保留也只在追加时剪：默认最多 200 条 receipt、30 天，并总是保留最新一条。丢掉旧历史时保留最新 receipt 并标记更早记录不可用，不发明丢失的历史或指令快照。

### 压缩失败降级

`/compact` 的每一种预期失败都有稳定出口：`busy`、`changed`、`summary`、`commit`、`persistence`，以及独立的 `cancelled`（它保留确切的 abort 原因）。`changed` 与 `summary` 会关掉并持久化这次失败尝试但不写摘要替换；`commit` 可能在部分变更之后；`persistence` 表示内存里的括号已关闭但 flush 失败。只有 `compaction/start` 标记之后的失败会被记录成带 error 的 `compaction/end`；`busy` 拒绝与 start 之前的取消不留记录。

自动路径的降级更安静：pre-step 里的常规压力摘要失败只记一条警告并继续这个 turn，而 model-switch 压力失败会**拒绝**目标请求并保留之前的请求头（`MODEL_SWITCH_COMPACTION_FAILED`）。溢出恢复只在表面替换代次推进后才授权重试，即使在剪枝之后摘要又抛错也一样；取消自始至终有最终决定权。已经完成的剪枝与更早的检查点在任何失败中都存活。

还有两条必须接受的结构性上限：平衡的摘要压缩**不能切开**一个不可分单元，而“信封本身接近窗口”的问题不属于表面压缩的工作——把对话历史压小，并不能让必需的系统指令与工具 schema 装进更小的窗口。剪枝器能在文本型工具结果上救回一些场景，但一个非工具的大节点、或者一个剩余部分仍超窗口的工具单元，压不动。

### 剪枝的 replay-safe 约束

三条同时成立才算安全。第一，原事件必须留在日志里，替换事件只引用它（`sourceEventSeqs`），所以回放能还原剪枝的**确切输入**。第二，`compaction/prune` 必须紧邻在替换事件之前同步追加，把被替换区间按固定启发式定价；否则纯消费者无从知道该减掉多少 token。第三，剪枝必须是确定性的单趟收敛：固定的码点预算让每个输出结果恰好是配置的头、标记、尾，不超过阈值，且严格小于输入，于是不会出现“剪完还是超预算、再剪一次”的循环。

字符预算并不等于 token 预算，这一点不能混淆：供应商的 token 密度差异很大，判断“剪枝是否真的缓解了压力”的权威始终是 `ctx.tokenMeter`。同样，剪枝是语法的——它保留开头与结尾，不理解中段哪些行语义重要。

### 超时策略

它是协作式的，这决定了它不能替代硬性终止。不声明 `timeoutMs` 的工具完全没有 deadline，仓库里 shipped 的 `bash`、`read`、`write`、`edit` 都不声明，也没有注册表级的默认预算。因此它挡不住“某个工具就是不理信号”的情况：包装器会一直停在 `await next()` 里，模型直到下游收敛之前拿不到超时结果。

组合顺序是语义的一部分：注册在外层的超时覆盖整个重试操作，注册在内层覆盖每次尝试。想改变“一次总预算”还是“每次尝试的预算”，改的是注册顺序，不是配置。

### plan、todo、preset 的边界

plan mode 有三个必须知道的洞。挂起的选择是**进程内**的：在 turn 的最后一个被接受 pre-step 之后做的选择，如果进程在下一个被接受的 turn 内 pre-step 之前退出就丢了，UI 必须重新施加。子代理会话不能打开评审（`exit_plan_mode` 会失败并被告知把未决决定写进最终结果），但历史遗留的普通 fork 可以。只有 Web UI 有一个专门的 `plan-review` 呈现，其他交互提供方走通用选项流。

todo 的边界是单所有者与整表替换：清单属于创建它的那一个代理会话，子代理与别的代理各有一份，无法共享；没有部分更新、没有读回工具、没有单条编辑。从代理会话之外发起的调用会被拒绝，让代理知道写入失败了，而不是静默写到一个不存在的地方。

preset 的边界要严肃对待：preset **不是**安全沙箱，YAML 与插件能执行 Host 代码；一次用户覆盖会替换整份子插件列表，且不会自动合并内建列表后来的变更；重启之后旧修订的实现也不再保留。所以 preset 是组合工具，不是隔离机制。

## 九、要改这里从哪下手

1. **改目标的阶段或轮次语义**：状态机在 `packages/goal/goal/src/index.ts` 的 `create`/`pause`/`resume`/`complete`/`block`/`clear`，折叠校验在 `src/fold.ts`，投影版本在 `src/types.ts` 与 `index.ts` 的投影单元。改阶段规则要同时改工具权限（`goal/tool-goal/src/authority.ts`）与命令语法（`goal/command-goal/src/index.ts`），否则三条入口会给出不一致的答案。
2. **改自动继续的时机或停止条件**：`packages/goal/goal-round-driver/src/index.ts` 的 `drive()` 与 `validReservation()`，以及 `agent/pre-step` 那段双重校验。轮提示文本在 `src/prompt.ts`；想让新条件生效，必须同时把它写进 `readyToDrive`/`drivable` 这类纯判定函数，否则围栏会把它漏掉。
3. **改定时任务的时序或投递**：解析与任务策略在 `packages/schedule/schedule/src/domain.ts`，纯 Cron/RRULE 算法在 `packages/util/time`，投递事务在 `src/runtime.ts`，管理 FIFO 在 `src/index.ts`。改时序必须同时更新 `src/types.ts` 的判别式、存储解码器与 `docs/subsystems/schedule.md` 的字段表——解码器会拒绝多余字段，漏改一处就会让旧任务读不出来。
4. **改压缩预算或摘要行为**：预算公式与校验在 `packages/compaction/compaction-basic/src/config.ts`，区间选择与事务在 `src/region.ts`，摘要请求与检查点框在 `src/summarizer.ts`。只换摘要器就覆盖 `summarize()` 这一个钩子；动阈值公式则要同步 `README` 里的默认值表与按模型覆盖的合并规则。
5. **改剪枝或图片策略**：剪枝预算与码点计数在 `packages/compaction/compaction-tool-result-pruner/src/config.ts`，替换与阴影价在 `src/index.ts` 的 `pruneSession`；图片选择在 `compaction-image-offload/src/image-offload.ts`。这两个包都动了“表面替换”，改动必须保持 replay-safe 的三条约束，否则回放会得到与原始日志不同的对话。
6. **改会话组合**：新预设是一个 bundle patch——在 profile 里 `insert` 一行 `@deepseek-ai/dsh-agent-preset`，或按该行 id 打一个只换 `plugins` 的 patch；人格段落用 `packages/preset/persona/src/index.ts` 的 `prefix`/`suffix`/`complete`/`includeRuntimeContext` 四个字段组合。要改“哪个会话跑哪个预设”的绑定，看 `agent-preset-registry/src/index.ts` 的 `select` 与 `src/session.ts` 的 `agent-preset/selected` 记录，两处必须一起改。
