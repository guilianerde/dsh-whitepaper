# 第7章 模型层与流式协议

## 这一章要解决什么

第6章讲完循环之后，还剩一层没有解释：`GenerateOptions` 交出去之后，它是怎么变成字节流、又怎么变回一条可持久化的 assistant 消息的。这一层就是 `packages/llm` 组，共 9 个包、16,143 行源码。

模型层被切成三段职责：

- **词汇与接缝**（`llm/llm`）：定义 `Message`、`ContentBlock`、`StreamChunk` 这套 provider 中立的语言，并提供适配器注册表、模型能力解析、`prepareCall()` 绑定与 `llm/stream` 瀑布。
- **传输**（`llm/llm-deepseek` 与 `llm/llm-pi-ai`）：两个结构性完全不同的适配器，前者直连 DeepSeek Messages，后者把请求交给第三方库 `@earendil-works/pi-ai` 的目录与协议实现。认证、目录、限流判定、扩展字段各自再拆成独立小包。
- **观测与恢复**（`llm/llm-retry` 与 `llm/token-meter`）：一个在 Agent 步骤边界上重跑失败请求，一个从会话日志重放出发估算 token 压力。

一条贯穿全组的规则：**一个 adapter 调用等于一次 provider 尝试**。适配器自己关掉库级重试，重试只发生在 agent 步骤边界上，这样每一次计费请求都能从日志重建。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `llm/llm` | `ctx.llm` | 4,273 | 定义消息/内容块/流式 chunk 词汇，维护适配器注册表，解析模型能力并绑定一次调用 |
| `llm/llm-deepseek` | 无（库 + 适配器类） | 3,861 | DeepSeek Messages 传输、序列化、Files 上传复用、SSE 解析与模型目录机制 |
| `llm/llm-pi-ai` | `ctx.piAiProviders` | 5,052 | 由 pi-ai 目录驱动的多 provider 适配器，支持手写网关、OAuth 登录与请求头瀑布 |
| `llm/llm-deepseek-api-key` | 无（函数插件） | 198 | 给 `deepseek-official` 路由提供 API key 认证、官方模型列表跟随与准入 |
| `llm/llm-deepseek-account` | 无（函数插件） | 272 | 给 `deepseek-account` 路由提供账号登录认证、账号目录与模型门槛 |
| `llm/deepseek-llm-api-extensions` | `ctx.deepseekLlmApiExtensions` | 308 | 官方请求顶层字段与 `x-deepseek-harness-` 头的贡献注册表 |
| `llm/llm-retry` | 无（函数插件） | 319 | 在 `agent/request-error` 上执行 provider 的重试策略，先落盘再等待 |
| `llm/token-meter` | `ctx.tokenMeter` | 1,627 | 重放感知的 token 与上下文压力测量，服务压缩、占用显示与遥测 |
| `llm/plugin-package-inventory-deepseek` | 无（函数插件） | 233 | 把活跃的 Loader 插件包清单作为 `dsh_plugin_packages` 字段带上官方请求 |

说明一处与机器抽取事实表的差异：`whitepaper/artifacts/source-facts.json` 给 `llm/llm-pi-ai` 记了 `attachments`、`context`、`messages`、`piAiProviders` 四个 ctx 键，但在该包 `src/` 里逐文件核对，`interface Context` 的声明合并只有 `piAiProviders` 一处（`packages/llm/llm-pi-ai/src/registry.ts:20`），另外三个名字出现在请求转换的局部接口与 `ctx.get('attachments')` 的可选服务读取上。本章以源码为准，只把 `ctx.piAiProviders` 列为本包的服务键。

## 一次模型请求的完整链路

先把链路画出来，后面的包卡都挂在这条链上。

```text
  GenerateOptions（由 agent-loop 从日志推导并深冻结）
      │  provider / model / reasoningEffort / maxTokens / messages / tools / toolHistory / signal
      ▼
┌──────────────────────── ctx.llm（llm/llm）─────────────────────────┐
│ 1. stream(options)                                                 │
│      └─ ctx.waterfall('llm/stream', options, next)                  │
│           下一层是 adapterStream()                                  │
│ 2. adapterStream()                                                 │
│      ├─ 选注册：registration(options.provider) → NO_ADAPTER         │
│      ├─ 若已 prepareCall：沿用捕获的 registration 与 config         │
│      ├─ 请求投影：文件 → 手柄文本；纯文本路由 → 图片占位；           │
│      │            工具更新 → projectToolUpdates                     │
│      ├─ forAdapter()：历史 replay state 只在同一 adapter 实例内保留 │
│      └─ dispatch(options) → adapter.stream(options)                │
└────────────────────────────────────────────────────────────────────┘
      │
      ▼  适配器内部（以 llm-deepseek 为例）
  prepareImages → resolveAuth（拿凭据头）→ RequestFiles/prepareFileIds
      → serialize（Messages 请求体）→ prepareRequestExtensions（顶层字段）
      → fetch(/v1/messages, SSE) ── 非 2xx → providerError → 抛 LlmError
      │                                     2xx → extensions.accept() → parseSse
      ▼
  StreamChunk*（block-start / text-delta / reasoning-delta / tool-call-delta /
               block-end / usage / finish）
      │
      ▼  回到调用方（agent-loop 的 AssistantStreamAttempt）
  BlockAssembler ──► ContentBlock[] ──► assistant/message（含 usage 与内嵌紧凑流）
  AssistantStreamAccumulator ──► AssistantStreamRecord[]（带时间戳的紧凑流）
      │
      ▼
  agent/assistant-stream start · chunk* · end      ← 活帧，仅用于 UI 增量渲染
```

两个容易混淆的层次要分清：`StreamChunk` 是**线上协议**，`AssistantStreamRecord` 是**落盘表示**。前者是 token 级增量，后者把同一块的连续增量压成一条带 `time0` 与逐个时间戳的 run，删除重复的事件信封而不合并 token 边界。

## `llm/llm` — 词汇、注册表与调用绑定

- **一句话职责**：把"模型能收到什么、流式返回什么"定义成一套 provider 中立语言，并让调用方在注册表上选路线、在 `prepareCall()` 上绑定一次调用。
- **规模**：源码 4,273 行，13 个源文件；服务键 `ctx.llm`。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 1,217 | `LlmRuntime` 服务：适配器注册表、可配置 provider 目录、模型发现、`prepareCall()`、流式边界 |
| `src/types.ts` | 608 | `StreamChunk` 协议、内容块表、finish 原因、`GenerateOptions`、`TokenUsage` |
| `src/assistant-stream.ts` | 533 | 紧凑带时间戳流的累积、严格校验、按记录读取 |
| `src/content.ts` | 437 | 文件与图片句柄文本、请求投影（文件转文本、图片占位、工具更新投影） |
| `src/message.ts` | 350 | 消息构造器、`MessageSource` 与 `ContextForm`、`extractTextContent` |
| `src/assembler.ts` | 208 | `BlockAssembler`：chunk 增量组装成内容块 |

### 三套词汇：Message、ContentBlock、StreamChunk

一条会话是 `Message` 序列；一条消息的 `content` 是 `ContentBlock` 数组；一次模型回复是 `StreamChunk` 序列。三者一层比一层细。

`Message` 由 `role` 判别，`MessageRoleMap` 是**闭合**的：`system`、`developer`、`user`、`assistant`、`tool`。闭合的理由写在源码注释里——每个模型可见角色都必须有对应的持久会话事件和适配器投影，加一个角色不能只加类型。

源码：packages/llm/llm/src/message.ts

```ts
export interface MessageRoleMap {
  system: SystemMessage
  developer: DeveloperMessage
  user: UserMessage
  assistant: AssistantMessage
  tool: ToolResultMessage
}
```

每个消息都有稳定身份 `id`、精确的模型可见 `content`、以及记录来源的 `source`。`source` 是**可扩展**的合并映射（`MessageSourceMap`）：`user`、`model`、`tool`、`system-prompt`，各包再往自己的模块里加 `kind`。`kind` 回答"谁产生的"，附加的 `form` 回答"这是哪类信息"，两者轴独立。

`ContentBlock` 走的是**合并扩展表**——`ContentBlockMap` 按 `type` 建键：`text`、`reasoning`、`image`、`file`、`tool-call`、`tool-addition`、`tool-removal`。新增一个模态不是改 union，而是往映射里加一条，并同时补齐适配器、UI 与压缩路径。工具结果不是内容块，它是一等公民 `ToolResultMessage`（带 `toolCallId` 与 `isError`）。

`StreamChunk` 恰恰相反，它是**闭合联合**：

源码：packages/llm/llm/src/types.ts

```ts
export type StreamChunk =
  | { type: 'block-start'; index: number; blockType: ContentBlockType }
  | { type: 'text-delta'; index: number; text: string }
  | { type: 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: ToolCallId; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: ContentBlock }
  | { type: 'usage'; usage: TokenUsage }
  | { type: 'finish'; reason: FinishReason; replayState?: ReplayEnvelope }
```

闭合的好处是：在 `switch (chunk.type)` 上新增分支会让所有消费者编译失败，没人能悄悄漏掉处理。`index` 把交错的 delta 绑回块，`block-end` 直接携带组装好的块，于是消费者不必自己拼。

协议有三条硬性不变量：`usage` 必须在 `finish` 之前，`finish` 之后什么都没有；tool 参数从头到尾是**原始 JSON 字符串**（增量走 `argumentsDelta`，provider 若给的是对象则在 `block-end` 重新字符串化）；每次流恰好以一个 terminal `finish` 结束，其 `reason.kind` 是 `stop`、`tool-calls`、`max-tokens`、`aborted` 或 `error`。`aborted` 与 `error` 两种都带 `failure`。

### `LlmAdapter` 的最小契约

一个 provider 适配器只需要实现一个抽象方法：

源码：packages/llm/llm/src/index.ts

```ts
export abstract class LlmAdapter {
  providerInfo(provider: string): LlmProviderInfo
  providerRetryPolicy(_provider: string): ResolvedRetryPolicy | undefined
  imageRequestPricing(_provider: string, _model: string): LlmImageRequestPricing | undefined
  listModels(_provider: string): Promise<readonly LlmModelInfo[]>
  resolveModel(provider: string, model: string, _signal?: AbortSignal): Promise<LlmResolvedModelInfo>
  async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall>
  abstract stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}
```

（方法体已省略，只保留签名。）

其余方法都有默认实现：没有目录（空列表）、没有重试策略（用普通默认）、没有图片定价（消费者退回启发式）、`prepareCall` 退化为"解析模型 + 直接 stream"。`LlmAdapter` 的 JSDoc 里有一条强制要求：**每个 provider HTTP 请求都必须带 `attributionHeaders()`**，并且要用线上级测试证明头确实被加在请求上（直连的 DeepSeek 与库驱动的 pi-ai 用不同内部实现满足这一条）。

注册适配器是**全有或全无**：

源码：packages/llm/llm/src/index.ts

```ts
export interface AdapterRegistrationHandle {
  (): void
  replace(providers: string[]): void
}

registerAdapter(providers: string[], adapter: LlmAdapter): AdapterRegistrationHandle
```

任何一个 route 已被占用就抛 `DUPLICATE_ADAPTER`，且不会注册其中一部分。返回的句柄既是 disposer，又带一个 `replace(providers)`：完整校验候选集合后，在一个同步区段内换掉整组 route，所以没有任何请求能观察到"空窗"。已释放的注册再调 `replace` 抛 `REGISTRATION_DISPOSED`。空数组在 `replace` 里合法（一个设置节被清空但注册还在），首次注册时非法。

目录（directory）是另一条并行的注册面：`registerConfigurableProviders()` 声明"这个插件**可以**通过配置激活的 route"，即使当前没有注册。配置界面把目录与 `listProviders()` 合并，于是能让用户看到休眠中的 provider。

### `prepareCall()`：把一次调用钉在某一代适配器上

`prepareCall()` 是本章最关键的 API。它解决的问题是：准备阶段要读适配器的能力（上下文窗口、默认输出上限、reasoning 等级、模态），派发阶段要打同一个适配器；如果中间发生 HMR 或设置变更，两代适配器的事实可能被拼在一起。

源码：packages/llm/llm/src/index.ts

```ts
export interface PreparedLlmCall {
  readonly config: LlmCallConfig
  readonly retryPolicy: ResolvedRetryPolicy
  readonly context?: LlmModelContext
  readonly inputModalities?: readonly ModelModality[]
  readonly systemPromptUpdate?: SystemPromptUpdate
  readonly toolUpdate?: ToolUpdate
  readonly adapterDefaults: LlmCallConfigAdapterDefaults
  stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}
```

实现顺序是：

1. `registration(provider)` 取当前注册；没有就 `NO_ADAPTER`。
2. `registration.adapter.prepareCall(provider, model, signal)` 拿到 `PreparedAdapterCall`——它把**模型元数据**与**派发入口**绑在同一代。
3. `normalizeModelInfo()` 校验适配器返回的事实：`provider`/`id` 必须与请求完全一致，`contextWindow` 必须是正整数，`systemPromptUpdate` 只能是 `in-history`，`toolUpdate` 只能是 `in-history` 或 `addition-only`，`defaultMaxTokens` 必须是正安全整数，reasoning 等级非空且不重复。任何一条不符都抛 `INVALID_MODEL_INFO` / `INVALID_MODEL_CONTEXT` / `INVALID_MODEL_MAX_TOKENS` / `INVALID_MODEL_REASONING`。
4. 可选的 `configure(controls, model)` 同步、纯函数地选控制项；它拿到的是深冻结的 controls 与冻结的模型元数据，且不能改 route。
5. `resolveCallWithInfo()` 落实默认值并校验（见下节）。
6. 深冻结 config，记录 `adapterDefaults`（哪些字段是适配器填的而不是调用方给的）。
7. 返回的 `stream()` 是**一次性**的：第二次调用抛 `INVALID_PREPARED_CALL`；如果请求的 call-config 字段与准备好的 config 不一致，也抛同一个码。

### call-config：一次请求的控制面

`LlmCallConfig` 是"这次请求怎么采样"的唯一表达，字段与 `GenerateOptions` 一对一：

源码：packages/llm/llm/src/call-config.ts

```ts
export interface LlmCallControls {
  reasoningEffort?: ReasoningEffortId
  temperature?: number
  maxTokens?: number
  stop?: string[]
}
```

`LlmCallConfig` 在其上再加 `provider` 与 `model`。这套字段是**请求头（request header）状态**：它们影响缓存复用，所以循环把它们当作日志事实来记录，而不是允许每次调用悄悄漂移（第6章讲 `request/header` 的重写时机）。

`call-config.ts` 还提供两个工具：`callConfigEquals(a, b)` 逐字段比较（`stop` 逐元素比），调用方用它判断"提议的配置是真变化还是原样重述"；以及一个进程本地的 `WeakSet` 标记 `markAgentLoopRequest()` / `isAgentLoopRequest()`，用来区分"由循环装配并已深冻结的请求"与"手写的一次性调用"——前者监听器只能读，后者调用方自己负责在流结算前不修改输入。

### reasoningEffort 与 maxTokens 的默认值从哪来

这一段是"配置写不写、请求带不带"三个层次的中介，值得单独讲清。

`resolveCallWithInfo()` 的规则：

| 字段 | 规则 |
|---|---|
| `maxTokens` | 请求省略且模型声明了 `defaultMaxTokens` → 填进去；请求显式给了 → 用请求值 |
| `reasoningEffort` | 模型没有 reasoning 元数据、但请求显式要 effort → `UNSUPPORTED_REASONING_EFFORT` |
| `reasoningEffort` | 模型有元数据：`effective = 请求值 ?? reasoning.defaultEffort`，且必须在该模型的 `efforts` 里，否则 `UNSUPPORTED_REASONING_EFFORT` |
| `reasoningEffort` | `effective` 与 `requested` 不同（即只是默认值被落实）时写进 config，同时在 `adapterDefaults` 里标 `reasoningEffort: true` |

`adapterDefaults` 这两个标记的用途很具体：agent-loop 在下一个请求前会把**适配器默认化的字段剥掉**（`requestProposal()`），让当前 route 重新解析默认值；调用方显式设置的值则保留。这就是"省略 effort 就会一直跟随适配器默认，而不会在第一次成功后把它钉成显式选择"。

注意没有"夹紧"或"别名"：不支持的 effort 直接拒绝，不会悄悄换成最接近的一档。

### 流式边界：`adapterStream()`

`ctx.llm.stream(options)` 不是直接转给适配器，它先过 `llm/stream` 瀑布，再进 `adapterStream()`。这个内部生成器承担四件事：

1. **选注册并绑定派发**：已准备过就用捕获的那一代；否则现场 `prepareCall`。
2. **请求投影**：`FileBlock` 一律换成确定性手柄文本（名字、字节数、可读路径），任何 provider 都拿不到文件字节；纯文本路由（`inputModalities` 里没有 `image`）把图片换成占位文本；工具更新走 `projectToolUpdates` 投影成 route 声明的模式。
3. **replay 隔离**：`forAdapter()` 把 assistant 消息上的 adapter-private replay state 去掉，除非历史 route 与目标 route 由**同一个** adapter 实例持有。
4. **失败归一**：适配器选择、`prepareCall`、迭代器构造与迭代抛出的错误，全部变成一条 terminal `finish` chunk（`adapterFailureChunk()`）；而中间件、下游消费者、清理阶段的失败保持抛出。

这条边界的语义值得记住：**适配器失败是"模型请求的结果"，中间件失败是"插件的错误"**。前者要有数据可重试，后者直接关掉回合。

### `BlockAssembler`

`BlockAssembler` 是唯一的组装算法。它接受 delta-only 协议（没有 `block-start`/`block-end` 也照样工作），某个 block 被 `block-end` 关闭后，后续落到同一 index 的 delta 会被忽略（防止坏适配器撑爆内存或污染已完成块）。它保留 `usage`、`finish`、`replayState` 三个终局读数，并提供 `interruptedBlocks()` 给取消路径：只返回安全可见前缀，让"用户已经看到的部分"能作为 `interrupted: true` 的 assistant 消息落盘。

## `llm/llm-deepseek` — 直连 Messages 的传输层

- **一句话职责**：提供 DeepSeek Messages（Anthropic 兼容）传输、请求配置、序列化、SSE 翻译与图片 Files 上传复用，本身**不注册 route**。
- **规模**：源码 3,861 行，29 个源文件；无 `ctx` 键（导出库与 `DeepSeekAdapter` 类，由 provider 插件注册）。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/file-store.ts` | 428 | 上传复用、按端点与凭据摘要隔离、过期刷新、配额回收 |
| `src/config.ts` | 368 | Config schema、`resolveAdapterOptions()`、模型目录条目校验 |
| `src/listing.ts` | 269 | `/models` 列表请求与解码 |
| `src/files-api.ts` | 266 | Files API 客户端（上传/列表/检索/删除） |
| `src/upload-index.ts` | 225 | 上传映射索引与失效 |
| `src/adapter.ts` | 191 | `DeepSeekAdapter`：一次请求的完整生命周期 |

### 一次 `stream()` 的内部步骤

`generate()` 先做取消与超时的合流：它自己持一个 `AbortController`，与调用方 signal 用 `AbortSignal.any` 合并，再套一个 `idleWatchdog`。看门狗只在 `next()` 未完成时武装，超时映射成 `TIMEOUT`，而更早的调用方取消映射成 `ABORTED`。`finally` 里它会 abort 并**不等待** `iterator.return()`，注释解释了原因：被超时放弃的请求可能永远挂起，等它会把已经结算的结果再挂住。

`request()` 的顺序是：`prepareImages()` 算出确定性的请求图片版本 → `resolveAuth(connection, baseURL)` 拿凭据头（没有则用插件的 `missingCredential`）→ 用凭据的 `revoked` 信号与调用方 signal 合并成 `live` → 进入"文件 id 优先 / 内联 base64 兜底"的循环 → 序列化 → 准备扩展字段 → `fetch`。请求头里同时有 `attributionHeaders()`、`anthropic-version`、按需的 `anthropic-beta`、匿名用户 id、Session id、注册的 `x-deepseek-harness-` 头、凭据头、以及 `purpose` 为 `compaction` 时的 compact 标记。

响应非 2xx 时，先让 Files 层尝试一次 `files.retry(detail)`（stale-file 场景允许一次替换请求），不行就 `providerError()` 映射成稳定 failure 并抛 `LlmError`；2xx 时才 `extensions.accept()`，然后 `parseSse` + `translate` 进入 chunk 序列。

### 两种认证：API key 与账号登录

这是"同一个传输、两个 route、两个认证插件"的结构。

| 维度 | `deepseek-official`（`llm-deepseek-api-key`） | `deepseek-account`（`llm-deepseek-account`） |
|---|---|---|
| 凭据来源 | `ctx.deepseekAuth.authorize({ accepts: ['api-key'], … })`，按 `apiKeyEnv` 引用解析 | `ctx.deepseekAuth` 转调账号服务的 `resolveRequestCredential(url)` |
| 请求头 | `x-api-key` | `x-dsh-auth-token`（无 Bearer 前缀） |
| 缺失凭据 | `MISSING_CREDENTIAL` | `ACCOUNT_SIGN_IN_REQUIRED` |
| 凭据无效 | `INVALID_CREDENTIAL`（诊断里只给引用名，不给 key 片段） | HTTP 401 → `ACCOUNT_TOKEN_INVALID`，账号服务仅在 token 仍匹配时清除登录 |
| 目录 | `models`，或在官方端点且未自定义时跟随官方 `GET /models` | 账号的 `GET /models`，不可配置端点 |
| 模型门槛 | 列表未命名的 id 直接透传 | 需要 `client_requirements["deepseek-harness"].min_version` 或内置目录已知，否则 `CLIENT_UPGRADE_REQUIRED`/`MODEL_UNSUPPORTED` |
| 配额 | `QUOTA` | 传输报的 `QUOTA` 被改写为 `ACCOUNT_QUOTA` |
| 回退 | **不**回退到账号 | **不**回退到 API key |

两个 route 共享同一个 Messages 传输，但凭据、目录、失败分类与准入规则各自持有。源码注释把这条写死了：`deepseek-official` 只解析配置的 API key 引用，`deepseek-account` 只解析账号服务发放的授权，谁都不做对方的兜底。

列表缓存是**内存态**、按端点加凭据头的 SHA-256 分键，所以换一把 key 或一个账号会加载自己的列表；首次访问最多等 `modelsTimeoutMs`（默认 5 秒），之后每 `modelsMaxAgeMs`（默认 10 分钟）自动刷新，失败或空列表保留上一份（含 badge），首次成功前服务内置目录。列表变化发 `llm/models-updated`，选择器据此重载。

### 请求扩展从哪来

适配器在序列化出基础请求体之后，会向 `ctx.deepseekLlmApiExtensions` 要当前贡献的顶层字段与 `x-deepseek-harness-` 头，合并后再发 HTTP。那个注册表有自己的包卡（见下一节），这里只需要记住两条：扩展字段**不在模型输入里**，且字段冲突或序列化失败时适配器会退化成"只发基础请求"。

## `llm/llm-pi-ai` — 库驱动的多 provider 适配器

- **一句话职责**：用 pi-ai 的 provider 目录与协议实现，从一个配置里服务多个 provider、OpenAI 兼容网关与自托管服务。
- **规模**：源码 5,052 行，19 个源文件；服务键 `ctx.piAiProviders`。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/catalog.ts` | 987 | 已安装目录的集成与漂移门 |
| `src/config.ts` | 613 | profile schema、解析、可服务性校验 |
| `src/adapter.ts` | 513 | `PiAiAdapter`：每次操作取一次不可变快照 |
| `src/index.ts` | 422 | 配置快照、目录与 route 注册、请求头瀑布接线 |
| `src/discovery.ts` | 419 | 面向配置界面的端点探测 |
| `src/context.ts` | 380 | harness 到 pi-ai 的上下文转换、图片处理、replay 恢复 |
| `src/auth.ts` | 231 | 凭据存储与 ambient 认证上下文 |
| `src/registry.ts` | 218 | `ctx.piAiProviders`：provider 行注册 route 的服务 |

### 与 DeepSeek 适配器的结构性差异

两个适配器是"双胞胎"，但内部完全不同：

| 维度 | `llm-deepseek` | `llm-pi-ai` |
|---|---|---|
| 线路实现 | 自己的 `fetch` + SSE 解析 + 手工序列化 | 交给 pi-ai 的 provider/协议实现 |
| route 来源 | 每个插件注册一个固定 route | `providers` 字典 + 其它组合层追加的 provider 行 |
| 配置有效期 | 每次操作读一次 Config 引用（`resolveAdapterOptions` thunk） | 每次操作捕一个完整快照（profiles + `createModels()` 集合） |
| 目录 | 官方列表或配置的 `models` | 已安装目录 + `models` 替换 + `modelOverrides` 局部修正 |
| 认证 | `resolveAuth(connection, endpoint)` 返回凭据头与失败回调 | `apiKey` 选项（最高优先级）+ 凭据存储 `llm-pi-ai/<provider id>` + ambient 认证上下文 |
| 停止序列 | 支持 `stop` | 拒绝 `GenerateOptions.stop`（`UNSUPPORTED_OPTION`），因为 pi-ai 的通用流选项无法跨 provider 保证 |
| 请求头扩展 | `x-deepseek-harness-` 注册表 | `llm-pi-ai/request-headers` 瀑布，编辑本次请求的 `Headers` 副本 |
| 思考块 | 原生 Messages thinking 与 signature 回传 | Anthropic 前缀摘要（`prefixDigest`）判定，前缀变了就丢弃签名的 thinking |

**关键差异之一：不可变快照**。pi-ai 适配器在每个操作的第一个 `await` 之前捕一次完整快照（profile、模型描述、模型集合），配置变更构造**新**集合而不是改当前集合，所以"一个在一次配置下开始的请求不会在另一次配置下结束"。

**关键差异之二：凭据语义**。`apiKeyEnv` 一旦写了，解析不到就 `MISSING_CREDENTIAL`，绝不把 `undefined` 交给 pi-ai，否则 pi-ai 会捡起无关的 ambient key（`OPENAI_API_KEY` 之类），把请求计到另一个租户头上。不写 `apiKeyEnv` 才是"交给 pi-ai 自己的 ambient discovery"。存了登录的 route 走凭据存储，跨进程锁下自动刷新。

**关键差异之三：上下文映射**。初始提示与活跃工具分别进 pi-ai 的 `Context.systemPrompt` 与 `Context.tools`，之后的系统与工具更新留在 `Context.messages` 里由各协议自己序列化。系统文本块会用空行连接（pi-ai 默认用单换行），空块剔除；用户与工具文本保留原始空白。

**关键差异之四：Anthropic 思考前缀绑定**。Anthropic 可以把每个签名 thinking 块绑到它生成时的请求前缀。pi-ai 适配器在响应里记录请求上下文的 SHA-256 摘要（`prefixDigest`），后续请求重算摘要，不一致就省略该响应的签名与 redacted thinking。这是"压缩、工具结果裁剪、图片卸载、系统提示或工具变更之后仍能继续对话"的机制。

### 发现的失败分类差异

pi-ai 的 error 事件**不暴露稳定的 HTTP 状态**，所以失败分类只能从错误文本推断：消息以 4xx/5xx 开头时（Anthropic/OpenAI SDK 风格）只读该状态；其它格式（如 `Mistral API error (<status>): ...`）匹配文本里任意位置的状态；配额、限流、无效请求的措辞规则读整条消息。结果是网关 5xx 转发上游的 `insufficient_quota` 会变成**不可重试**的 `QUOTA`。这条限制写在包的已知限制里，读代码时不要假设"5xx 一定可重试"。

## `llm/deepseek-llm-api-extensions` — 官方请求字段与头的注册表

- **一句话职责**：让插件在不改适配器的前提下，为一个官方 DeepSeek 请求贡献一个受校验的顶层字段或一个 `x-deepseek-harness-` 头。
- **规模**：源码 308 行，2 个源文件；服务键 `ctx.deepseekLlmApiExtensions`。
- **源码结构**：`src/index.ts`（229 行）是 `DeepSeekLlmApiExtensionRegistry` 服务本身；`src/types.ts`（79 行）声明 `DeepSeekLlmApiExtensionMap` 与 `DeepSeekLlmApiHeaderMap` 两个可合并的映射，字段与头的可用名字由这里决定。
- **关键机制**：
  - `register(field, provider)` 为调用方 fiber 占一个字段；重名或名字非法同步抛错，dispose 释放。`registerHeader(name, provider)` 同理，但头名必须以 `x-deepseek-harness-` 开头、后接连字符分隔的小写字母与数字。
  - `prepare(request)` 先快照当前 provider 集，并发准备，克隆并冻结返回的 JSON，得到 `{ fields, accept }`。某个 provider 准备抛错就省略它、其余照常返回，且只记第一次失败；取消会拒绝并停止等待——即使某个 provider 无视 signal。
  - `accept()` 把捕获的 post-2xx 回调各跑一次；并发调用加入同一次结算，所有回调先结算完再报错，多个失败合成一个 `AggregateError`。
  - `headers(request)` 同步取每个头的值，只保留非 `undefined` 且是"无首尾空白的可打印 ASCII"的结果；抛错或不合法的值本次省略，也只记第一次。
  - 每个字段 provider 看到的是**精确的序列化后 Messages 请求体**、请求 signal、可选 `sessionId` 与 aux 调用的 `purpose`；头 provider 只看 `sessionId` 与 `purpose`。
- **边界**：注册表只管增删与生命周期，不管字段语义；它**只服务官方 DeepSeek 路由**，provider 中立的 `ctx.llm` 与 `llm-pi-ai` 都不消费它。

字段与头的具体归属写在下两节：`dsh_session_log` 与两个 subagent 头归 `session-log-deepseek`，`dsh_plugin_packages` 归本章最后一个包。

## `llm/llm-deepseek-api-key` — `deepseek-official` 的 API key 认证

- **一句话职责**：给 `deepseek-official` 这一个 route 提供 API key 认证、官方模型列表跟随与模型准入。
- **规模**：源码 198 行，2 个源文件（`src/index.ts` 137 行、`src/config.ts` 61 行）；**无 ctx 键**——它是函数插件（导出 `name`/`inject`/`Config`/`apply`），也不默认导出服务类。它 `inject: ['llm', 'deepseekAuth']`，把 route 注册到别人的 `ctx.llm` 上。
- **关键机制**：
  - 认证：`ctx.deepseekAuth.authorize({ accepts: ['api-key'], billing: 'api-key', apiKeyHeaders: ['x-api-key'], … })` 解析 `apiKeyEnv`（默认 `DEEPSEEK_API_KEY`），凭据服务存在时走它的优先级，否则读启动环境。只对 base URL 同源的目放行这把 key；凭据不可用时包装成 `INVALID_CREDENTIAL`。
  - 目录：`models` 与当前版本内置目录相等、且 Messages 端点是官方 API 时，跟随官方 `GET /models`；否则只服务配置的 `models`，不发列表请求。列表请求带 `x-api-key` 与 harness 的 `User-Agent`，**拒绝重定向**，没有 key 时根本不发。
  - 准入：列表命名的模型被合并进本版本的条目并逐个过 `refuseListedModel`，不合格的在网络 I/O 之前就被拒（`CLIENT_UPGRADE_REQUIRED` 或 `MODEL_UNSUPPORTED`）；列表未命名的 id 原样透传。
  - 缓存：内存态，按端点加 key 的 SHA-256 分键；首次访问最多等 `modelsTimeoutMs`（默认 5,000），之后每 `modelsMaxAgeMs`（默认 600,000）自动刷新，失败或空列表保留上一份（含 badge）；变化时发 `llm/models-updated`。
- **与其他包的关系**：它自己不实现传输，全部复用 `llm/llm-deepseek` 的 `registerDeepSeekProvider`、`createModelListingCache`、`resolveListedCatalog`；凭据来自 `account/deepseek-auth`。

## `llm/llm-deepseek-account` — `deepseek-account` 的账号登录认证

- **一句话职责**：给 `deepseek-account` 这一个 route 提供账号登录认证、账号模型列表与模型门槛。
- **规模**：源码 272 行，3 个源文件（`src/index.ts` 126 行、`src/config.ts` 97 行、`src/account-tasks.ts` 49 行）；**无 ctx 键**——同样是函数插件，`inject: ['llm', 'deepseekAuth']`。
- **关键机制**：
  - 认证：`ctx.deepseekAuth` 内部转调账号服务的 `resolveRequestCredential(url)`，把登录发放的令牌放在 `x-dsh-auth-token`（无 Bearer 前缀），并附一个"使同一凭据失效"的失败回调。未登录或不适用时 `ACCOUNT_SIGN_IN_REQUIRED`，发现返回空目录；**绝不**回退到 API key。
  - 目录：只能来自账号在本端点的 `GET /models`，端点不可配置。每个账号令牌有自己的列表，因此可以按账号灰度发布模型。
  - 门槛：模型若声明 `client_requirements["deepseek-harness"].min_version`，当前版本不低于它才提供（预发布低于对应正式版，所以 `0.2.1` 会拒绝 `0.2.1-alpha.2`）；没有该声明的，只有内置目录认识的 id 才提供。
  - 失败改写：传输报 `QUOTA` 时在离开 provider 前改写成 `ACCOUNT_QUOTA`，覆盖 HTTP 402 与 SSE 内联错误两种情况，让"充值"入口只出现在账号 route 上。
  - 登出：`account-tasks.ts` 监听 `deepseek-account/signed-out`，取消"最近绑定请求用了这个 route"的活跃 Agent（保留 inbox），并登记运行中任务，让登出确认框知道还有工作；进行中的请求靠凭据的 `revoked` 信号结束。
- **与其他包的关系**：同样复用 `llm/llm-deepseek` 的传输与列表机制；它与 API key 版本共享传输但凭据、目录、失败码、准入规则各自持有。

## `llm/llm-retry` — 在步骤边界重跑失败请求

- **一句话职责**：把 provider 的 `retryPolicy` 执行出来，且**先落盘再等待**。
- **规模**：源码 319 行，3 个源文件；无 `ctx` 键（函数插件，无配置）。
- **关键机制**：
  - 它挂在 `agent/request-error` 瀑布上，而不是包住 `ctx.llm.stream()`。理由写在 README：裸流无法把已经发出的 chunk 安全地持久化再切开，而循环能在同一个未关闭的 turn 里重跑失败的 step。
  - `mode: 'normal'`：先检查失败码在不在 `retryableCodes` 里、预算有没有用完；用完了就调 `next()` 把失败交回下游。
  - `mode: 'always'`：先 `await next()` 看下游有没有接管重试；下游接管就用它的决定，否则自己无限重试。
  - 延迟计算：provider 的 `Retry-After` 合法且在 `maxDelayMs` 内就直接用；超过上限时 normal 模式交回下游，always 模式退回本地退避（否则策略会被 provider 的指令终止）。本地退避是指数加对称抖动，上限 `maxDelayMs`。
  - 顺序是：算延迟 → 追加 `llm/retry`（带 retryId、provider、mode、policyKey、retry 序号、delayMs、失败事实）→ 可取消的等待 → 追加 `llm/retry-started` → 返回 `{ kind: 'retry' }`。
  - 计数由投影维护：`llmRetry` 投影按 `[provider, policyKey]` 存最近一次 retry 与 retryId，`step/start` 与 `turn/end` 清空；`policyKey` 包含 mode、`maxRetries`、排序后的 code 集合、三个退避参数，所以"route 被替换成不同策略"会从 1 重新计数。
  - 取消或插件卸载会 abort 活跃等待、drain 已委托的恢复，并让卸载前捕获的回调 fail closed。

默认策略（省略 `retryPolicy` 时）：5 次重试，初始 500ms，上限 10 秒，抖动 0.1，可重试码是 `EMPTY_RESPONSE`、`INVALID_TOOL_ARGUMENTS`、`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`。

这里有个容易误读的点：`LLM_FAILURE_CODES` 里标了 `retryChoice` 的码（还包括 `QUOTA`、`MALFORMED_RESPONSE`、`STREAM_CLOSED`）只是**设置表单里的可选项**，不是默认重试集合。`QUOTA` 默认不重试，因为重试一个余额不足的请求只是重复计费失败。

## `llm/token-meter` — 重放感知的 token 计量

- **一句话职责**：从会话日志重放出一个"当前请求会有多大、上下文有多满"的确定性快照，不发任何模型调用。
- **规模**：源码 1,627 行，12 个源文件；服务键 `ctx.tokenMeter`。
- **源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 296 | `TokenMeter` 服务：重放状态、折叠、`measure()` 与 `estimateMessage()` |
| `src/turn-usage.ts` | 274 | 把一个完整 turn 折成精确的按次与整轮用量 |
| `src/usage-projection.ts` | 213 | `tokenUsage` 与 `contextPressure` 投影 |
| `src/breakdown-projection.ts` | 184 | `contextBreakdown` 投影 |
| `src/surface-fold.ts` | 142 | 与 `measure()` 共享的位置化表面折叠 |
| `src/estimate.ts` | 104 | 固定启发式：每 4 字符 1 token，加块与角色开销 |

### 测量模型：锚点 + 带符号增量

一次 `measure(session, requestHeader?)` 返回的 `TokenMeasurement` 有五个关键字段：`logRevision`（消费到的事件数）、`baseline`（复用的 provider 用量或启发式估算）、`surfaceDeltaTokens`（相对锚点的带符号重定价）、`totalTokens`、`surfaceTokens`（等于 `nodes[].tokens` 之和）。`nodes` 是位置化的表面节点，每个带 `seq`、`tokens`（按当前 route 定价）与 `heuristicTokens`（与 route 无关，用于替换的影价）。

复用 provider 用量要满足两条：**最新成功调用的规范请求信封与当前测量信封相同**，且它的总量**不低于**该调用按 route 定价的完整锚点成本。满足才用 `usage` 作锚；否则把整个信封与表面自己估一遍（`estimated`）。锚点包含成功 `assistant/message` 之前的完整表面，包括 `step/start` 之后被接纳的 system 与 user 消息、以及重试前做过的替换。于是"durable 输出没变"的完成调用负责零表面增量，后续变化成为带符号增量。

定价有三个来源：文本走固定启发式（`CHARS_PER_TOKEN = 4`，`BLOCK_OVERHEAD = 4`，`ROLE_OVERHEAD = 4`）；图片在该 route 的适配器声明了 `imageRequestPricing` 时用视觉 token 加实际发送的文本，被 `image/offload` 选中的出现按占位文本计价；文件一律按"适配器派发时会用的同一段手柄文本"计价，包括当前执行世界的路径或明确的"无路径"说明。

### 四个投影

| 投影键 | 宿主/客户端 | 内容 |
|---|---|---|
| `tokenUsage` | 客户端视图 | 整份日志的 `uncachedInputTokens`、`outputTokens`、`cacheReadTokens`、`cacheWriteTokens` |
| `contextPressure` | 客户端 + 宿主同步读 | `pressureTokens`（最近一次 provider 报的提示词大小）、`projectedTokens`、`contextWindow` |
| `contextBreakdown` | 客户端视图 | 启发式的 `systemTokens`、`toolsTokens`、`messageTokens` |
| `tokenMeasurement` | 仅宿主 | 头部引用、未关闭 step、最近成功调用的用量与输出计价 |

用量折叠有一个"最近一次采样槽"的设计：合法日志不会在后一步已经报用量之后又给前一步报用量。`llm/retry-started` 会结束上一次尝试的替换范围，所以同一步里的重试算作另一次计费尝试。

### 三个必须记住的边界

- **启发式是近似的**：没有可复用 provider 用量时按字符数加结构开销计，CJK 与 JSON schema 会明显低估；占用显示必须标明这是参考值，不是账单。
- **每次测量都克隆当前表面**，所以读是 O(surface)，包括"低于阈值"的压力检查。
- **系统提示重写没有影价**：循环替换一个 system 节点时不伴随计量事件，所以 `projectedTokens` 在那次替换上按零增量折叠，直到下一次成功调用报用量；而 `contextBreakdown.systemTokens` 与 `measure()` 会立刻按新提示重算。

## `llm/plugin-package-inventory-deepseek` — 带上活跃插件清单

- **一句话职责**：把当前活跃的、由 Loader 挂载的插件包清单作为 `dsh_plugin_packages` 顶层字段附在官方 DeepSeek 请求上。
- **规模**：源码 233 行，2 个源文件；无 `ctx` 键（函数插件，`enabled` 默认 `true`）。
- **关键机制**：
  - 每次请求重新读宿主 Loader 树里的活跃非分组条目；如果 `ctx.agentPresets` 存在且 `sessionId` 解析到一个加入某个常驻 preset 的活 Agent，那个 preset 的独立 Loader 树也加入同一份集合。
  - 只收根 fiber 为 `ACTIVE` 且 Loader 状态为启用的条目。禁用、待激活、失败、已销毁、卸载中、结构性 `cordis:` 行、普通依赖、没有包身份的文件、程序化挂载的子 fiber、内存动态插件都不收。
  - 激活时采样可选的 `ctx.pluginPackages` 服务；没有就退回 Node 原生包搜索，并且**本生命周期内不再切换**——所以低层嵌入者要在 Loader 条目与本插件之前挂 `PluginPackages`。
  - 条目按名字与可选版本去重，用与 locale 无关的比较排序；名字-only 的排在同名版本化条目之前，不同版本分开保留。
  - 字段是 version-1 结构：`{ name, version }` 或 `{ name }`，`version` 只在是非空字符串时出现。

这个字段**完全不进模型输入**：不改变 messages、system prompt 或工具 schema，只增加 HTTP 请求字节，也不影响 KV cache 前缀。

## 失败与边界行为

| 情形 | 行为 |
|---|---|
| 请求的 provider 没有注册适配器 | `registration()` 抛 `NO_ADAPTER`；agent-loop 会捕获这个码，允许中间件先服务该 route，但最终派发仍需要适配器 |
| 同一 route 被两个适配器注册 | 注册全有或全无，抛 `DUPLICATE_ADAPTER`，先前状态不变 |
| 已释放的注册再 `replace` | `REGISTRATION_DISPOSED` |
| 适配器返回的模型元数据不合法 | `INVALID_MODEL_INFO` / `INVALID_MODEL_CONTEXT` / `INVALID_MODEL_MAX_TOKENS` / `INVALID_MODEL_REASONING` |
| 准备了两次，或请求改动了 config | `INVALID_PREPARED_CALL` |
| 显式 effort 不被该模型支持 | `UNSUPPORTED_REASONING_EFFORT`，在任何网络 I/O 之前 |
| 适配器抛错（选择/派发/迭代） | 归一成 terminal `finish {kind:'error'}`；调用方取消时归一成 `{kind:'aborted'}`；中间件与消费者失败保持抛出 |
| 流中断（连接断、协议违规、空闲超时） | DeepSeek 侧 `STREAM_CLOSED`/`MALFORMED_RESPONSE`/`TIMEOUT`；pi-ai 侧按错误文本分类；两者都由 agent-loop 落 `assistant/attempt` 后进 `agent/request-error` |
| 流式过程中被取消 | 已投递文本落成 `interrupted: true` 的 `assistant/message`；无内容时落 `assistant/attempt` |
| 空响应（`stop` 但无内容块） | 两个适配器都映射成 `EMPTY_RESPONSE` 的 `finish {kind:'error'}`，默认策略会重试 |
| 限流（HTTP 429 / 配额） | `RATE_LIMIT` 默认可重试且优先用 provider 的 `Retry-After`；`QUOTA` 默认**不**重试；账号 route 把 `QUOTA` 改写为 `ACCOUNT_QUOTA` |
| 认证失效 | API key 路由 `INVALID_CREDENTIAL`（诊断只给引用名）；账号路由 HTTP 401 → `ACCOUNT_TOKEN_INVALID` 且只在 token 仍匹配时清凭据；403 不清登录 |
| 账号在请求途中登出 | 凭据 `revoked` 信号结束请求与文件操作，失败为插件声明的回调码，否则 `TRANSPORT` |
| 凭据缺失 | `MISSING_CREDENTIAL`（api-key）或 `ACCOUNT_SIGN_IN_REQUIRED`（account）；两条 route 都不回退到对方 |
| 图片超出 route 预算 | `IMAGE_OFFLOAD_REQUIRED`，failure 里的 `offloadImages` 说明还要卸载多少个最旧出现，由 `dsh-compaction-image-offload` 记录后重试 |
| tool-call 增量拼装 | 参数全程原始 JSON 字符串，`block-end` 交付完整块；某块被关闭后同 index 的 delta 被忽略；pi-ai 传入的解析对象会在 `block-end` 重新字符串化，完成参数不是合法 JSON 对象则整次尝试 `INVALID_TOOL_ARGUMENTS`（默认重试） |
| 请求扩展字段冲突/序列化失败 | 冲突在 HTTP 前抛 `REQUEST_EXTENSION`；整体序列化失败则只发基础请求并跳过 accept |
| 重试等待期间的取消/卸载 | 活跃退避被 abort，`llm/retry` 已落盘但不会再有 `llm/retry-started`；已委托的下游恢复被 drain |
| 测量历史损坏 | 只记录第一个失败位置并原样报错，不推进游标；`stateVersion 2` 之前的旧行被丢弃并从日志重建 |

## 要改这里从哪下手

1. **加一个 provider**：写一个 `LlmAdapter` 子类，用 `ctx.llm.registerAdapter([route], adapter)` 注册；必须实现 `stream()`，并让每个 HTTP 请求带 `attributionHeaders()`。不要在 `stream()` 里做重试——那是 `llm-retry` 的职责。模型目录、`resolveModel`、`prepareCall()` 按需覆盖。
2. **想改一次请求的控制项而不动模型选择**：给 `prepareCall()` 传 `configure(controls, model)`，它同步、纯、只能用捕获的模型元数据，晚写的覆盖早写的。要改 route 必须在准备之前用 `agent.model.select()`。
3. **想加官方 DeepSeek 的请求字段或 `x-deepseek-harness-*` 头**：在 `ctx.deepseekLlmApiExtensions` 上 `register(field, provider)` 或 `registerHeader(name, provider)`，字段名要先进 `DeepSeekLlmApiExtensionMap`；需要"HTTP 成功了才提交"的状态就实现 `accept()`。
4. **想改重试行为**：改 provider 配置里的 `retryPolicy`（normal 模式改 `maxRetries`/`retryableCodes`/`backoff`，或换 always 模式）；不要写进 `llm-retry`，它刻意无配置，并会拒绝 `retryPolicy` 键。
5. **想加 token 计量口径**：先看 `src/estimate.ts` 的固定启发式与 `src/route-pricing.ts` 的 route 定价，再考虑约定边的形状——不要为了某个 UI 数字去改 `measure()` 的语义，压缩策略读的是同一份结果。

## 本章落点

读完应该能回答：

- `Message`、`ContentBlock`、`StreamChunk` 三套词汇为什么一个闭合、一个开放；
- 一个适配器最少要实现什么，`prepareCall()` 为什么要把 route 钉在注册代上；
- `reasoningEffort` 与 `maxTokens` 的默认值在哪一层被落实，`adapterDefaults` 标记给谁用；
- DeepSeek 的两条认证路线在凭据、头名、失败码、目录与准入上差在哪；
- pi-ai 适配器为什么每操作捕一次快照，以及它的 `apiKeyEnv` 语义为什么必须 fail loud；
- 重试为什么只发生在步骤边界、`llm/retry` 为什么必须先于等待落盘；
- token-meter 的锚点复用条件与三个"近似"边界。
