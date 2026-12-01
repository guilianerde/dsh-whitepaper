# 第20章 对外接口：SDK 与 ACP

DSH 的能力都在一个 Harness 运行时里，但有两类调用方不在这个进程内：一类是别的程序想驱动一个完整的 DSH 运行时跑任务，另一类是程序化客户端想按标准协议管理持久会话。这两类需求对应两条互不重叠的对外接口：`sdk/` 用自有的 JSON-RPC 协议，`acp/acp` 用标准的 Agent Client Protocol。两者都是 stdio 上的换行分隔 JSON 帧，都不经过 Web 的 Remote API 那条路。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `sdk/protocol` | — | 577（3 文件） | 共享 wire 协议：换行分隔 JSON-RPC 传输与具名请求/结果/通知类型 |
| `sdk/server` | —（插件 `name: 'sdk-jsonrpc-server'`，`inject: ['agents', 'workingDirectory']`） | 1,299（7 文件） | 在 stdio 上服务 SDK 客户端的 `jsonrpc` 插件 |
| `sdk/client` | — | 1,438（6 文件） | 派生并驱动运行时子进程的 TypeScript 客户端（`DeepSeekHarness` 与 `HarnessClient`） |
| `acp/acp` | —（插件 `name: 'acp'`，`inject: ['agents', 'llm', 'sessionPersistence', 'sessions']`） | 1,786（7 文件） | 自动化专用的 ACP 服务器 |

## 20.1 进程拓扑：谁在谁的 stdio 上说话

两个对外接口的共同点是“以进程为边界”：服务器永远是被 `dsh --profile` 启动的那个进程，客户端永远是另一个进程。差别在于谁定义协议——SDK 是 DSH 自己的，ACP 是外部的。

```text
  ┌────────────────────┐   spawn(dsh --profile sdk --patch …)   ┌──────────────────────────┐
  │ SDK client 进程     │ ──────────────────────────────────────▶ │ dsh 进程（profile=sdk）   │
  │  DeepSeekHarness    │                                        │  Loader 组合树           │
  │   └ HarnessClient   │ ◀──── stdin/stdout 换行 JSON-RPC ────▶ │  sdk-jsonrpc-server 插件  │
  │      JsonRpcLine    │   client→server: initialize,           │   └ 业务能力来自周围插件  │
  │      Transport      │     session/prompt|query|resume|wait,  │      （agents、llm、      │
  │                     │     session/working-directory/*,       │       persistence、tools）│
  │                     │     shutdown                           │                          │
  │                     │   server→client: approval/request,     │                          │
  │                     │     user-question/ask, session.event,  │                          │
  │                     │     session.status, subagent.*         │                          │
  └────────────────────┘                                        └──────────────────────────┘
            stdout 只承载协议帧；诊断走 stderr

  ┌────────────────────┐   spawn(dsh --profile acp)             ┌──────────────────────────┐
  │ 任意 ACP 客户端      │ ──────────────────────────────────────▶ │ dsh 进程（profile=acp）   │
  │  （dsh-subagent-acp │ ◀──── ndJsonStream(ACP v1) ───────────▶ │  dsh-acp 插件            │
  │   、测试运行器、      │   initialize / authenticate            │   └ AgentSideConnection  │
  │   脚本控制器）       │   session/new|list|resume|close        │   └ 每会话一个 AcpSession │
  │                     │   session/prompt|cancel|set_config_option│                          │
  │                     │   ◀── session/update                    │                          │
  │                     │   ◀── session/request_permission        │  ← 回答 approval/request │
  └────────────────────┘                                        └──────────────────────────┘
```

两条拓扑的服务器侧规格在 bundle 里就分开了：`packages/bundle/sdk-app/cordis.patch.yml` 插入 `sdk-jsonrpc-server` 行并关掉 `hmr` 与 `session-title-llm`（头部注释写明“Stdout belongs exclusively to JSON-RPC”），`packages/bundle/acp-app/cordis.patch.yml` 插入 `acp` 行并同样关掉 `hmr`。两处都把 stdout 当作协议独占通道。

## 20.2 `sdk/protocol` — 线格式与全部方法名

- **一句话职责**：一个换行分隔的 JSON-RPC 2.0 传输类，加上两端共享的具名类型索引。
- **规模**：源码 577 行，3 个源文件；`src/transport.ts` 286 行，`src/types.ts` 248 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/transport.ts` | `JsonRpcLineTransport`：分行、请求/响应/通知分派、错误映射、pending 记账 |
| `src/types.ts` | 具名请求/结果与通知 payload 类型，按方法名索引 |
| `src/index.ts` | 消费方接口：传输类 + 具名 wire 类型 |

它是纯库：没有插件、没有配置、没有注册。服务端与客户端各自拥有围绕它的行为。

### 分帧规则

一行一条 JSON-RPC 消息，以 `\n` 结束。

- 同时带 `id` 和 `method` 的帧是请求，交给 request handler；没有 handler 就回 `-32601`；handler 抛错回 `-32603`。
- 只带 `id` 的帧是响应，解析到对应的 pending 请求；error 帧以 `JsonRpcResponseError` 拒绝，保留 wire 上的 `code` 与可选 `data`。
- 只带 `method` 的帧是通知，交给 notification handler；没有 handler 的通知被丢弃。
- 畸形行被忽略。

`start()` 挂上输入监听器，`close()` 摘下它们并失败所有 pending 请求，但**不销毁流**。闭包、输入结束、输入错误会永久性地让之后的所有出站请求失败，且 `start()` 不会重置这个失败。

源码：`packages/sdk/protocol/src/transport.ts`

```ts
export class JsonRpcLineTransport implements JsonRpcTransportPeer {
  constructor(private readonly input: Readable, private readonly output: Writable) {}
  start(): void
  close(): void
  onRequest(handler: RequestHandler): void
  onNotification(handler: NotificationHandler): void
  request(method: string, params: object, signal?: AbortSignal): Promise<unknown>
}
```

`request()` 的取消语义值得单独记：`signal` 中止时会从 `pending` 表里删掉这个 id 并拒绝，**不保留任何状态等待一个可能永远不来的响应**。这条设计让 aborted 的请求不会泄漏，也意味着迟到的响应会被静默忽略。

### 方法清单

两端共享一套方法集：client→server 请求、可选的 server→client 请求、以及 server 通知。

| 方向 | 方法 | payload |
|---|---|---|
| client→server | `initialize` | `InitializeParams` → `InitializeResult` |
| client→server | `session/prompt` | `SessionPromptParams` → `SessionPromptResult`（持久入队收据） |
| client→server | `session/query` | `SessionQueryParams` → `SessionQueryResult` |
| client→server | `session/resume` | `SessionResumeParams` → `{}` |
| client→server | `session/wait` | `SessionWaitParams` → `{}` |
| client→server | `session/working-directory/get` / `set` | 目录读写 |
| client→server | `shutdown` | 无参数 → `{}` |
| server→client | `approval/request` | `ApprovalRequestParams` → `ApprovalRequestResult` |
| server→client | `user-question/ask` / `user-question.cancelled` | 结构化提问与取消 |
| server→client | `session.event` | `SessionEventNotification`（运行时里**每个**会话，不过滤） |
| server→client | `session.status` | 整 agent 的 `running`/`idle` 转换 |
| server→client | `session.query.completed` | 命令收尾 |
| server→client | `subagent.started` / `subagent.finished` | 子代理生命周期 |

四个 map 把这些形态按方法名索引：`HarnessSdkRequestMap`、`HarnessSdkClientRequestMap`、`HarnessSdkHostRequestMap`、`HarnessSdkNotificationMap`。`serverInfo.name` 是 wire 上稳定的 `deepseek-harness-sdk-runtime`。

### 两个容易混淆的语义

第一，`SessionPromptResult.messageId` 只标识**已入队的用户消息**，不标识后续的 assistant 消息、不标识 turn 结束、也不是 prompt 结果。第二，审批请求只有在 `InitializeParams.approvalRequests: true` 时才启用；省略或 false 表示现有的 answerer 继续负责。`ApprovalRequestResult` 是 `{ outcome: 'allowed-once' | 'rejected' | 'cancelled' }`，只有 `allowed-once` 授予一次操作；取消丢弃 pending 请求与迟到响应；shutdown 与传输丢失把 pending 决策失败为 closed。

`timeZone` 在 `session/prompt` 与 `session/query` 上都可给，取值是 `UTC` 或 IANA 的 `Area/Location`。运行时会规范化它，所以 `US/Eastern` 会被记为 `America/New_York`；其他值以 JSON-RPC `-32603` 失败，且消息会点出被拒的值与可接受的格式。省略时运行时在**每个 prompt 接受时**采样自己的进程时区，不可用则不记录。

## 20.3 `sdk/server` — 把协议接到运行时

- **一句话职责**：在 stdio 上服务 SDK 客户端，按 `sessionId` 打开会话、把用户输入入队，并把每个会话事件与 agent 状态转换流回客户端。
- **规模**：源码 1,299 行，7 个源文件；`src/server.ts` 760 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | 插件入口：`Config` schema、stdio 接线、请求分派、共享的 shutdown/exit 任务 |
| `src/server.ts` | `HarnessSdkJsonRpcServer`：协议方法、每 `sessionId` 建 agent、生命周期订阅、teardown |
| `src/process-events.ts` | 记录 runtime teardown 之前看到的最后一个信号/致命失败/输入结束 |
| `src/user-questions.ts` | 原生提问适配器：转发、答案校验、取消 |
| `src/query-activity.ts`、`src/query-content.ts`、`src/query-input.ts` | 命令写入活动的静默观察、内容块校验与提取、桌面文本输入识别 |

插件入口用命名导出（`name`、`inject`、`Config`、`apply`），没有默认导出——这是 Loader 的 `unwrapExports` 要求，混用两种导出形态会让 Loader 丢掉函数插件的命名空间。

源码：`packages/sdk/server/src/index.ts`

```ts
export const name = 'sdk-jsonrpc-server'
export const inject = ['agents', 'workingDirectory']
export interface JsonRpcConfig {
  maxTokensAsSuccess?: boolean
  startupWaitMs?: number
  input?: Readable
  output?: Writable
  exit?: (code: number) => void
  processEvents?: RuntimeProcessEvents
}
```

`input`/`output`/`exit`/`processEvents` 是运行期测试钩子；生产走 `process.stdin`、`process.stdout`、`process.exit` 和 `process`。

### `initialize` 是就绪边界

被 Loader 组合挂载时，`initialize` 会等当前插件树静默之后再回复，所以首个 prompt 就能看到异步兄弟能力（例如初始 MCP 工具发现）。Loader 静默之后才完成的工作另有 `startupWaitMs` 等待上限，用在路由校验之后：组合提供 `mcpManager` 时，服务等到 `whenSettled()` 报告没有受管服务器还在首次连接尝试。在这段时间内连上的服务器会把工具贡献给第一个 prompt；失败的尝试同样结束等待。等待耗尽时 `initialize` 仍然成功，把仍在连接的服务器记到 stderr，它们的工具在连上之后加入工具列表。

需要把 `startupWaitMs` 保持低于客户端的握手超时，后者还覆盖运行时启动。握手返回 wire 上稳定的身份 `deepseek-harness-sdk-runtime`。服务在存下 provider/model 路由与可选的非空 `reasoningEffort` 之前，先通过所选 adapter 校验它们；省略就不存 effort，模型保持自己的默认值。可选的 `maxTokens` 成为每个 SDK 创建的 agent 及其进程内后代的请求输出上限。

JSON-RPC 请求会并发分派，所以 `session/prompt` 在**一次** `initialize` 成功完成之前一直拒绝。客户端必须等握手完成再发 prompt。

### 每个会话一个 agent

源码：`packages/sdk/server/src/server.ts`

```ts
async prompt(params: SessionPromptParams): Promise<SessionPromptResult> {
  if (!this.initialized) throw new Error('SDK server is not initialized')
  const rec = await this.getOrCreateSession(params.sessionId)
  this.assertLiveAgent(rec, params.sessionId)          // 附件准入之前
  const content = await durablePromptContent(this.ctx, params.contentBlocks)
  this.assertLiveAgent(rec, params.sessionId)          // 跨过异步边界之后再确认
  return { messageId: message.id }
}
```

注意 `assertLiveAgent` 被调了两次：一次在附件准入之前，一次之后。原因写在注释里——附件准入要跨一个异步边界，shutdown 或 agent-loop 重载可能在这期间把保留的句柄摘掉。这是一个真实的边界，不是防御性冗余。

注册的 adapter 赢得路由；无主的 `deepseek-official` 路由会挂载 DeepSeek adapter，任何其他无主 provider 都让 initialize 失败。所选 adapter 在 initialize 成功之前解析出确切的模型与可选 effort。

### 事件投影

服务订阅 session、agent、subagent 生命周期事件，把它们作为 wire 通知转发。子代理完成只在服务快照的生命周期 `local` 标志为真时转发——provider 名、子会话 id、持久 lineage 都不能确立局部性。`subagent.started` 与 `subagent.finished` 都在 `parentSessionId` 里标识持久的直接创建者，即使那个创建者已经退出；Team root 只圈定运行期分派。`subagent.started` 要求 `origin: subagent` 且有直接创建者 id；普通 fork（包括带父 id 的历史 fork）不产生该通知。

### 命令输入

`session/query` 是高层的 `run()` 用字符串与内容块数组走的 wire 入口。普通输入保留自己的块、走既有的 prompt 队列。识别出的命令集是：裸 `/compact`、带非空白 preset 的 `/permission <preset>`、`/plan [off|message]`、`/goal [objective|clear|edit objective|pause|resume]`，按官方 definition ID 识别。裸 `/permission` 或 `/权限`、`/compact extra`、以及其他一切输入（包括 `/model`）都当普通 prompt。缺少命令也保留 prompt 路径；选中了的 handler 失败**不会**回退。

第一个文本块提供完整命令行；编码后的图片可以在它之前或之后。当那一行匹配某条支持的命令时，它必须是唯一的文本块，其他每个块都必须是编码图片。额外的文本块、持久图片引用、其他内容类型在执行或入队之前就以 JSON-RPC 错误拒绝，且不回退成 prompt。空数组与只含空白文本的数组被拒绝；只有图片的输入是允许的。

别名与桌面适配器共享 `dsh-commands/builtin`：`/压缩`、`/权限`、`/计划`、`/目标` 在改名后跟随各自的官方定义，执行用当前注册的名字。精确名字优先，但一个不相关的同名定义不是 SDK builtin，仍按普通 prompt 处理。

### 关闭与退出

`shutdown` 先把响应刷出去，再销毁根 context 让 SDK 拥有的 agent、订阅与持久化到达静默，然后以 0 退出。EOF 与信号退出属于 app bin，它也负责销毁根 context。只卸载这个插件会停止服务但不退出进程。共享的 exit 任务保证竞争的 `shutdown` 请求不会销毁两次或退出两次。

源码：`packages/sdk/server/src/index.ts`

```ts
const disposeAndExit = (): Promise<void> => {
  exitTask ??= (async () => {
    await Promise.allSettled([Promise.resolve().then(() => transport.flush())])
    await Promise.allSettled([Promise.resolve().then(() => rootFiber.dispose())])
    exit(0)
  })()
  return exitTask
}
```

`server.shutdown()` 则关闭其确切根 Agent 之下的后代准入，并 child-first 排空受管后代再释放根句柄与 adapter；只卸载这个插件时，无关的父树与周围 context 继续运行。

## 20.4 `sdk/client` — 分层驱动一个运行时

- **一句话职责**：两层的客户端——`DeepSeekHarness`（有主的活动区间）压在 `HarnessClient`（协议客户端）之上，镜像 Python SDK 的分层。
- **规模**：源码 1,438 行，6 个源文件；`src/client.ts` 670 行，`src/api.ts` 387 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/client.ts` | `HarnessClient`：spawn、握手、请求、订阅 fan-out、类型化错误 |
| `src/api.ts` | `DeepSeekHarness` + `HarnessSession`：统一输入路由、活动区间、命令结果 |
| `src/launch.ts` | 把公开的启动配置解析成一条 dsh 子进程命令行 |
| `src/dispose.ts` | 私有 teardown 阶梯：stdin EOF → SIGTERM → SIGKILL，直到进程真的退出 |
| `src/types.ts` / `src/index.ts` | 启动与超时选项、通知、`RunResult`；消费方接口 |

它跑在任何 harness context **之外**，所以直接 `spawn`，而不是走 `dsh-subprocess` 服务——这是该接缝为 SDK 管理传输写明的例外，它自己的 teardown 阶梯也放在这个包里。

### 一次 `run()` 的活动区间

一次 run 先订阅会话树，把 prompt 入队，等它的 message id 出现在持久的 `agent/inbox/spliced` 收据里，然后收集通知直到整个 agent 报 `idle`。`finalResponse` 取自收集到的事件里最后一条 `assistant/message`。**它不是**因果上分配给这个 prompt 的响应：steering、注入的上下文、其他排队工作都可能在 idle 之前贡献内容。

源码：`packages/sdk/client/src/api.ts`

```ts
export class DeepSeekHarness implements AsyncDisposable { ... }
export class HarnessSession {
  async run(input: string | SdkPromptContentBlock[], options?: Pick<RunOptions, 'onNotification' | 'timeZone'>): Promise<RunResult>
}
```

子进程在首次使用时惰性启动，并在多次 `run()` 之间由实例持有；用 `close()` 或 `await using` 让它总被回收。`start()` 记忆一次有界的 `initialize` 握手，携带 workspace cwd、provider/model 路由、可选的 adapter-owned `reasoningEffort` 与可选的正 `maxTokens` 输出上限。`initializeTimeoutMs` 默认 10 秒，诊断里会带上所选 profile 和保留的 stderr 尾巴。

### 四类错误与一条阶梯

每个失败模式映射到一个导出的错误类，调用方因此可以按类型分支：

| 类 | 含义 |
|---|---|
| `JsonRpcResponseError` | wire 错误响应，保留 `code` 与 `data` |
| `RequestTimeoutError` | 配置的边界到期 |
| `SdkProtocolError` | 响应超出文档化的协议（例如命令完成却没有配套的 `command/run`、`command/done`） |
| `TransportClosedError` | 运行时没了；消息携带退出码与有界的 stderr 尾巴 |

关闭是私有、幂等的升级阶梯：先 `shutdown` 请求（受 `shutdownTimeoutMs` 约束，默认 1000 ms），然后是 stdin EOF → SIGTERM → SIGKILL，直到进程真的退出。一次关闭之后客户端拒绝复用。

`HarnessClientOptions.env` 给出时会**整体替换**子进程环境（`undefined` 才继承父进程）。凭据策略由调用方负责，`dsh-subprocess` 的 `scrubbedParentEnv` 是面向隔离启动的共享清洗基座。

### 客户端侧回答审批与提问

客户端拥有的审批要先 `harness.client.start()`、装 `onRequest(handler)`，再以 `harness.start({ approvalRequests: true })` 启动。handler 收到 `approval/request` 参数并返回 `{ outcome: 'allowed-once' | 'rejected' | 'cancelled' }`；handler 抛错会让运行时那次审批以 closed 失败。换一个客户端需要自己的 handler；已关闭的客户端不能重启。启用了审批却没有装额外请求 handler，会得到 unknown-request 错误，并把审批以 `unavailable` 失败为 closed。

原生提问走 `onUserQuestion`：回调收到 `{ requestId, sessionId, questions }` 与 `{ signal }`，返回 `{ answers: [{ id, selected, custom? }] }`（每个 question id 一项），或返回 `{ cancelled: true }` 表示用户关闭。plan review 被关闭会结束原生 turn 并保持 plan 模式。`{ cancelled: true }` 映射到原生 `ASK_CANCELLED`，**不是**运行时取消、不是 provider 失败、也不是审批。没有回调时原生进程内 answerer 仍然可用，缺 answerer 报 `NO_PROVIDER`。

## 20.5 `acp/acp` — 自动化专用的标准 ACP 服务器

- **一句话职责**：让受信程序通过标准 ACP v1 自动化持久的 DSH agent，并有意省略 DSH 特有的展示数据与交互 UI 能力。
- **规模**：源码 1,786 行，7 个源文件；`src/index.ts` 529 行，`src/session.ts` 536 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | 插件入口：`Config` schema、`AgentSideConnection` 接线、每会话记录、准入与结算、teardown |
| `src/session.ts` | 一个标准 ACP 会话的 agent、配置、prompt、update 与 teardown 生命周期 |
| `src/content.ts` | wire 内容准入与投影：图片校验、路由再检查、prompt 重建、assistant 块转换 |
| `src/updates.ts` | 从已提交的 DSH 会话事件派生标准 ACP update |
| `src/model-control.ts` | 一个 agent 的模型选择上的标准 ACP 会话配置 |
| `src/mcp.ts` | 标准 ACP MCP 服务器声明 → Agent 作用域的 DSH MCP 客户端 |
| `src/codec.ts` | harness 生命周期到 ACP wire 的纯翻译 |

### 与 SDK 的根本差异

SDK 是 DSH 自己的协议，服务端只回答“如何把运行时的事实投影出去”。ACP 是外部标准，服务端要**主动**保证自己宣称的能力与它真正挂载的支持一致：`initialize` 只广告已挂载的支持，拓扑变化时发布完整的配置选项，一条 prompt 钉住它准入的确切路由。三个承诺概括了它的设计：只送标准语义更新（原始 provider delta、重试尝试、DSH 展示数据、不支持的内容都不上网）；能力与配置状态必须诚实；结算前必须静默。

### 标准 v1 表面

| 调用 | 得到什么 |
|---|---|
| `initialize` | 稳定的 ACP v1，加 `session/list`、`session/resume`、`session/close`、Streamable HTTP MCP 支持；只有当持久附件存储与配置的确切路由都支持时才支持图片 prompt |
| `authenticate` | 立即成功；服务器不要求认证 |
| `session/new` | 一个全新的持久 agent，其绝对 workspace（按 canonical 路径记录）与 stdio/HTTP MCP 服务器在发布前校验，并返回完整配置选项状态 |
| `session/list` | 持久、可恢复的根会话的确定性最新优先分页；可选绝对 `cwd` 过滤，尽量用物理目录身份 |
| `session/resume` | 一个持久非活动会话，其 canonical workspace 在组合前校验；日志恢复但不重放旧 update |
| `session/close` | 静默取消、update 排空、后代销毁、持久化 flush，只销毁被指名的 Agent 作用域 |
| `session/set_config_option` | 串行更新已广告的 `model` 或 `reasoning_effort`，返回完整结果状态 |
| `session/prompt` | 有序的文本、资源链接与受支持图片；每会话一次一个 prompt；结算跟随根与后代完成，加有序 update 投递 |
| `session/cancel` / `$/cancel_request` | prompt 拥有的取消路径；没有在飞 ACP prompt 时取消自主工作，未知 session id 是无操作 |
| `session/update` | 已提交的 assistant 消息与 thoughts、通用工具生命周期、配置变化、上下文用量，按会话串行 |
| `session/request_permission` | 带一次性 allow/reject 选项的权限提示；客户端可以自动回答 |

服务器明确不支持或拒绝：`session/load`、删除、fork、额外目录、SSE 或 ACP-transport MCP、modes、commands、plans、terminals、客户端文件系统操作、elicitation。

### 权限请求的回法

源码：`packages/acp/acp/src/index.ts`

```ts
ctx.on('approval/request', (request, next) => {
  const record = ownedRecord(request.agent)
  // 不认识的 agent 或没有 callId 的请求委派下去：ACP 机器通道要求 call id。
  if (record === undefined || request.callId === undefined) return next()
  return record.drainUpdates().then(() => conn.request(methods.client.session.requestPermission, {
    sessionId: record.agent.session.id, toolCall: { toolCallId: request.callId },
    options: [{ optionId: 'allow-once', kind: 'allow_once' }, { optionId: 'reject-once', kind: 'reject_once' }],
  })).then(({ outcome }) => outcome.optionId === 'allow-once' ? 'allowed-once' : 'rejected')
})
```

三个细节藏在代码里：不认识的 agent 或没有 `callId` 的请求直接 `next()` 委派下去（ACP 机器通道要求 call id）；问之前先 `drainUpdates()` 把待发的 update 冲出去；**任何**不是 `allow-once` 的未知响应都归结为 `rejected`，绝不从陌生客户端的回答里推断出一份持久授予。

### 会话生命周期

一个连接可以同时跑多个会话，各自独立。每个会话模块拥有自己的 agent 句柄、MCP 挂载、未来与 turn 钉住的模型选择、prompt 槽、update 链与记忆化的 close 操作。显式关闭、客户端断开、Cordis 销毁走同一个静默 teardown：停止新工作、取消 prompt 准入与 agent 活动、排空已提交的 update、child-first 销毁可继续的后代、flush 持久化、释放拥有的 Agent 作用域。会话关闭之后持久状态仍可用于 list 与 resume，其他会话或共享同一 Context 的前端不受影响。

准入方面，每个会话允许一个在飞 prompt。准入校验整批 prompt、快照选定的路由、再检查确切的 Agent 身份与图片能力、持久化图片附件，然后才入队用户消息——赢得准入的取消永远不会让一个迟到的 turn 入队。一旦入队，会话模块把快照与 inbox 消息关联到 claim，并在该 turn 的 prompt 变量与每个模型步之间钉住同一个 provider、model 与 reasoning effort。

结算优先级是显式的：明确的取消、已提交输出的失败、区间内整段 Agent 失败、然后才是相关联的 turn 结束。

源码：`packages/acp/acp/src/codec.ts`

```ts
export function turnEndToStopReason(reason: TurnEndReason): StopReason {
  switch (reason.kind) {
    case 'completed': return 'end_turn'
    case 'max-tokens': return 'max_tokens'
    case 'aborted': return 'end_turn'      // hook 或其他拥有者中止 = 普通静默
    case 'interrupted': return 'cancelled' // 只有显式取消/销毁报 cancelled
    case 'blocked': case 'error': return 'end_turn'
    default: return 'end_turn'
  }
}
```

`cancelled` 保留给显式的客户端取消与销毁（两者都带外结算）；被 hook 或其他拥有者中止的 turn 是普通静默，报 `end_turn`。这个区分让客户端能分辨“我叫停的”和“自己停的”。

### 内容与更新映射

一条 prompt 的文本与图片序在一个用户消息里保留：相邻文本拼接，一个 resource link 变成 `[resource_link name=… uri=…]` 引用，模型可以用自己的工具打开。内联图片 base64 在批次准入之后被丢弃，所以持久消息里只有已校验的附件引用。协议元数据、客户端能力、权限选择、session id 都不进入模型请求。

update 侧，`assistantUpdates()` 把一条已提交的 assistant 消息按块序转成标准 thought/message/usage 更新，`toolCallUpdate()` 把 `tool/call` 转成 `tool_call`（`kind: 'other'`、`status: 'in_progress'`），`toolResultUpdate()` 给出完成或失败。每个会话的 update 投递串行；已提交的图片会被重新读取并校验完整性，所以缺失或损坏的图片会让相关联的 prompt 失败，而不是发一个占位符。

## 20.6 失败与边界行为

**SDK 协议侧没有版本协商**。握手里只有 `serverInfo.version`（`0.0.1`，客户端不校验），这是 pre-release 立场，没有兼容性承诺。SDK 也没有取消方法或关闭会话方法：客户端放弃一个 turn 的方式是关掉运行时进程。

**提示词收据 ≠ 结果**。`MessageId` 只标识 inbox 准入。如果一个 turn 在认领的 prompt 的 step 开始之前就失败，这条 prompt 会回到队列头部并在下一个 prompt 时运行；wire 上没有可以移除它的队列管理方法。拥有自动化区间的客户端必须自己定义并观察它。

**进程退出**。`TransportClosedError` 携带退出码与有界的 stderr 尾巴。服务端在回答一个已销毁 agent 的请求时，失败信息里带观察到的上下文，分四种：整个运行时正在销毁但看到了最后一个进程事件（`SIGTERM`、`SIGINT`、`uncaught exception: …`、`unhandled rejection: …`、`stdin closed`——这是**最后看到**的事件，不是已确立的原因）；整个运行时正在销毁但没观察到进程事件；这个插件正在卸载或正在回答 `shutdown`；只有 agent loop 被卸载而进程仍在运行（会点名最先开始卸载的插件）。信号与未处理拒绝只在另一个监听器已经处理该事件时才被记录，所以挂载这个插件从不改变进程是否终止。

**stdout 纯净性是部署责任**。周围配置仍然可以加载一个 stdout logger 并破坏 JSON-RPC 通道；这个插件不检查也不否决兄弟 logger。

**自动 adapter 挂载是 DeepSeek 特有的**。`initialize` 可以复用任何预注册的 adapter，但它唯一的兜底是挂载 DeepSeek adapter。

**位置与可观察性**。`subagent.finished` 只在服务快照的生命周期 `local` 为真时转发；`session.event` 通知是**未过滤**的，运行时里每个会话的事件都会发出去，会话树范围是客户端侧的过滤器（这正是 SDK 客户端要做 `subscribeSessionTree` 的原因）。

**审批超时与迟到回答**。请求取消会放弃 pending 的 wire waiter；shutdown 在排空 agent 之前放弃所有这类 waiter。迟到的回答**不能**授予一个已被放弃的操作。客户端必须在自己等待 agent 完成的同时持续读并回答 server→client 请求，否则审批会卡住。

**提问等待是进程局部的**。question request id 不是运行时重启后还能回复的持久句柄。会话历史通过通常的持久化路径保留已完成的工具结果。

**ACP 的准入失败与排队残留**。一个 `session/prompt` 请求可能在它的输入仍留在队列时就失败；那条输入可能在之后的某次唤醒里运行，包括被另一个 prompt 触发的唤醒。`turn/start` 或 `turn/end` 追加失败会拒绝 prompt，即使前一个 turn 已经完成。

**ACP 的信任模型**。ACP 客户端是**受信控制器**：stdio MCP 条目授权其绝对命令与环境，HTTP 条目授权其绝对 HTTP(S) URL 与 headers，任何初始连接或发现失败都会回滚未发布的 Agent。这是为什么它被定义为自动化专用——它不试图在一个交互用户面前猜测权限。

**ACP 能力降级**。图片只在持久附件存储与配置的确切路由都支持时才广告；`initialize` 的 `imagePromptEnabled` 是运行期算出来的，不是配置里写死的。

## 20.7 要改这里从哪下手

**加一个 SDK 方法或通知。** 先在 `packages/sdk/protocol/src/types.ts` 加具名类型并登记进对应的 map，再在 `packages/sdk/server/src/server.ts` 实现 handler/发送点，然后在 `packages/sdk/client/src/client.ts` 或 `api.ts` 暴露调用面。三处必须在同一次改动里完成：Python SDK 是**镜像**（不是 import）这些形态的，所以改 method、payload 或 wire 稳定的 `serverInfo.name` 都要同步更新 `python/sdk`。这由仓库规则强制（“Both SDKs project the loop”）。

**排查一次 SDK 会话挂住。** 先确认客户端在等 agent 完成时仍在读 server→client 请求——`approval/request` 和 `user-question/ask` 是反向请求，客户端不读就会让服务端等待。再确认 `initialize` 已经成功：`session/prompt` 在握手完成前一直拒绝。

**改 SDK 的启动装配。** 看 `packages/sdk/client/src/launch.ts`（解析与同版本校验，客户端要求与 `@deepseek-ai/dsh` 同版本，否则报错）和 `packages/bundle/sdk-app/cordis.patch.yml`（profile 里插哪些行、`startupWaitMs` 取多少）。改 profile 组合会同时影响 Python SDK，因为两者启动同一个 profile。

**改 ACP 的会话行为。** 会话级的东西在 `packages/acp/acp/src/session.ts`（准入、prompt 槽、模型选择、teardown），wire 内容与图片在 `content.ts`，标准 update 派生在 `updates.ts` 与 `codec.ts`。要加一个新的标准调用，除了 `index.ts` 里的 `.onRequest`/`.onNotification` 接线，还必须同步 `initialize` 广告的 `agentCapabilities`——广告与实现不一致是这个包最严重的失败模式。

**调整 ACP 的权限交互。** 改 `index.ts` 里那个 `approval/request` 监听器。增加一个选项时，`RequestPermissionRequest.options`、返回值映射（`allow-once` 之外一律 `rejected`）与 README 的“one-shot choices only”承诺必须一起改；不要从陌生响应里推断持久授予。

**在两条接口之间做选择。** 需要 DSH 特有的事实（工具调用细节、子代理树、goal/schedule 控制）走 SDK；需要跨 harness 的标准互操作（别的 ACP 客户端也能驱动）走 ACP，并接受它有意省略的展示与交互能力。两者都不经过 `api/` 的 Remote 层：那是浏览器与 Host 之间的通道，与本章的进程边界无关。
