# 第5章 提示词装配与工具系统

## 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `core/system-prompt` | `ctx.systemPrompt` | 1133（3 文件） | 有序系统段落、运行时上下文、提示变量与工具 schema 的装配注册表 |
| `core/tools` | `ctx.tools` | 4455（14 文件） | 工具注册表与调用流水线：校验、策略、调度、结果定型 |
| `core/tool-registry-native` | 无（插件，20 行） | 20（1 文件） | 安装原生根注册表：agent 直接调用它可见的每个工具 |
| `core/tool-registry-ptc` | 无（插件，1733 行） | 1733（10 文件） | PTC 根注册表：模型只直接调 `run_code`，其它工具变成程序里的绑定 |
| `core/agent-tool-presentation` | 无（插件，54 行） | 54（1 文件） | 已弃用的兼容选择器，按 `mode` 挂载原生或 PTC 根 |

后三个包都没有自己的 ctx key：它们是**根注册表插件**，通过 `ctx.tools.setRoot()` 往 `ctx.tools` 这个服务里装一个 root。`ctx.tools` 是唯一对外入口，根是可替换的实现。

提示词装配和工具注册表被放在同一章，因为它们是同一件事的两半：模型"被告知能做什么"和"实际能做什么"必须一致。系统提示词里有一部分文本来自工具的 `guidance`，而工具 schema 本身也是装配的一份输入。

## `core/system-prompt` — 有序提示词装配

### 它解决什么问题

一个 agent 的系统提示词来自几十个插件：身份句、persona、每个工具的使用说明、工作目录、沙箱策略、技能目录……如果每个插件都往一个字符串里拼，结果无法排序、无法做作用域覆盖、无法增量更新、无法在重载后撤销。

`ctx.systemPrompt` 的做法是：注册表 + 协作式装配流水线。每次 `assemble()` 合并全局层和请求作用域的层，规范化顺序，跑一次瀑布，最后把结果交给会话。

### 源码结构

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 866 | 插件入口：`SystemPrompt` 服务、Config、装配流水线、`renderPrompt` |
| `src/admission.ts` | 194 | 从捕获的段落推导出"追加 delta 还是重建整个 prompt" |
| `src/projection.ts` | 73 | 从日志折叠出"已提交段落"与"待重建标记" |

### 注册原语：section / context / variable / tools

四类贡献，各有独立语义。

`section()` 注册一段有序文本。段落有稳定 `name`、有限 `order`、静态或上下文求值的 `text`。排序规则是：按 `order` 升序，同 `order` 按名字的码元序。名字跨更新、插件重载、resume 和 fork 都标识同一个贡献。

每段文本在插值之后、比较/渲染/记录之前都会 trim，段内空白保留。只有空白变化的更新不发消息；替换通知与退役通知也 trim，退役通知 trim 后不能为空。

顺序号不是随手写的数字：仓库维护者在 `SECTION_ORDERS` 里集中分配（`HARNESS_IDENTITY: -1000`、`DEPLOYMENT_PERSONA_PREFIX: 0`、`PLAN_POLICY: 500`、各组工具从 1000 到 3000、`MCP_SERVERS: 3100`、`TOOLS_SDK: 5000`、`DEPLOYMENT_PERSONA_SUFFIX: 10200`），贡献方通过 `getSectionOrder(name)` 取，而不是自己定。运行时上下文用同一套机制的另一张表 `CONTEXT_ORDERS`（`WORKING_DIRECTORY: 100`、`HARNESS_SOURCE: 200`、`PLUGIN_CLIS: 220`），通过 `getContextOrder(name)` 取。

同一个名字的覆盖规则是"最近的作用域胜出，同一作用域内后注册的胜出"。卸载一个注册会露出下一个活定义；只有当会话可见的作用域链里**一个注册都不剩**，并且这个会话此前确实提交过该名字时，才会发出退役通知（`retirement`，缺省文案是 `The earlier instructions from ${name} no longer apply.`）。

`context()` 注册的是**运行时上下文**，不是系统文本：它最终以 user 角色快照进入模型历史。有 `required: true` 的贡献在可选上下文被抑制时仍然保留。

`variable()` 注册 `{{name}}` 引用名，名字必须匹配 `[a-z][a-z0-9_]*`。循环依赖 `provider` 和 `model` 两个变量由 loop 提供，插件注册自己拥有的事实。

`tools()` 注册工具 schema provider：每次装配求值，返回本次对模型可见的 schema 集，以及一个"限制前"的名字全集 `knownNames`（给 `toolOrder` 校验用）。`core/tools` 的服务在构造时就注册了一个这样的 provider（它的导出别名是 `ToolRuntime`），所以绝大多数工具不需要手写这一层：注册进注册表就够了。

另有一个抑制原语：`suppressRuntimeContext()` 在调用作用域里去掉**可选**动态上下文，但不关掉拥有这些事实的服务；多个抑制器叠加，全部撤销后可选上下文恢复。

### 从注册到模型请求的三段路

`renderPrompt()` 是最直观的一段：过滤掉退役段落、按每个段落自己的 `interpolate` 决定是否替换变量、trim、丢掉空文本、用两个换行连接。它返回的就是"如果现在发请求，系统位里会是这段文字"——用于检查，不写日志。

`renderContextSections()` / `renderContextSnapshot()` 是另一段：把登记为 `context()` 的贡献渲染成带名字的段落，再用一句固定的前置语拼成快照。这句前置语是 `Current runtime context. This snapshot supersedes earlier runtime-context snapshots.`——因为它每次以 user 角色整体重发，必须自己声明"前面那些上下文快照作废"。

`refreshContext(assembly, context)` 是第三段，位置在请求准入处：它保留已接受的段落、工具、变量和仅由瀑布贡献的上下文，重新求值当前仍注册的运行时上下文 provider，应用当前的抑制状态，并把缺失的 `required` 贡献按 order 插回原位。它不重跑 section provider，也不重跑瀑布。

装配的调用时机是：loop 在 `agent/pre-step` 之前为每个提议的 step 调 `assemble(context)`，传进 Session、捕获得的模型选择（`context.modelSelection`）和该 step 的 `ToolStep`（`context.toolStep`）。工具注册表只声明 `context.toolStep` 捕获的那些条目，也就是这个 step 的调用将要执行的**同一批定义**；程序注册表读 `context.toolStep` 来渲染这个 step 的绑定。

### waterfall 与 complete

装配的最后一步派发 `system-prompt/assemble`。这是 `waterfall` 模式，带作用域过滤，监听器必须调 `next()` 才算委托。瀑布可以改写段落的文本：从结果里**省略**一个此前已提交的段落，等于保持它已提交的指令不变；返回空文本，等于撤回指令但保留来源活跃；处置注册才是退役。

瀑布之上还有一条硬规则：`complete: true` 的段落会**在瀑布之后被恢复为唯一段落**。所以监听器无法往完整提示词里添加或替换内容。同时存在两个有效的 complete 段落会让装配直接失败。

源码：packages/core/system-prompt/src/index.ts

```ts
async assemble(context: AssembleContext = {}): Promise<PromptAssembly>
section(section: PromptSection): () => void
context(context: PromptContext): () => void
variable(name: string, provider: (context: AssembleContext) => string | undefined): () => void
tools(provider: (context: AssembleContext) => ToolProviderResult): () => void
refreshContext(assembly: PromptAssembly, context: AssembleContext = {}): PromptAssembly
```

### systemUpdates：增量提交

`assemble()` 返回的 `PromptAssembly` 里除了段落、上下文、变量、工具，还有一个关键成员 `systemUpdates(retry)`。这是"把捕获的段落写进会话"的动作，它**在调用时才比较**，而不是装配时。

比较对象是 `this.admission.stateOf(session)` —— 一个从日志折叠出来的投影状态（下一节讲）。比较规则在 `assembleSystemAdmission()` 里：

- 如果 `state.needsRebuild` 为真（压缩摘要之后），走 `rebuild`：把当前有效指令整体重建成一条消息，带 `source.reset: true`；
- 如果 `complete` 状态翻转了，走向整份替换 `replaceSystemPrompt`；
- 否则只算增量：新段落、文本或顺序变了的段落、退役通知；
- 没有变化就返回空数组。

首次提交有个特例：即使所有段落都是空的，也要占用系统表面节点 0，写一条 `content: []` 的 `system/message`。这样后续的替换与压缩有稳定的锚点。

`retry` 参数不是给重试用的复算，而是**短路开关**：如果这次是该 step 的重试，且没有待重建标记，直接返回空数组——重试复用同一次装配结果，不重新求值任何 section 回调。

重建时的写入顺序也是契约：先清空非空的附加 system 节点（用 `replace` 把每个节点替换成空消息），**最后**才替换头部。头重置是"恢复完成"的信号，写在最后保证中断的清理仍然处于待重建状态。

### 投影：已提交段落从哪来

`src/projection.ts` 定义一个投影单元 `sectionAdmissionsDefinition`，`key: 'systemSections'`，`stateVersion: 4`。它的 `apply(state, event)` 只关心两类事件：

- `compaction/summary` → 置 `needsRebuild: true`；
- `system/message` → 读 `message.source.sections`。`source.sections === undefined` 时（早期版本、格式迁移、导入器写的整份提示词或占位符）重置为空并置 `needsRebuild`；`source.reset` 为真时从空开始重建映射，否则在现有映射上增删；`retired` 的段删除，active 的段按 `contentIndex` 取回文本。

`needsRebuild` 的下降只发生在一处：`source.reset` 为真的那次写入。这正是上面"先清附加节点、最后替换头部"顺序的意义——中途失败时重建要求还在。

### 与 `core/scope` 的关系

`SystemPrompt` 内部用 `ScopedLayers` 管理"全局层 + 各作用域层"。`layers.merge(scope, …)` 沿作用域链物化命名遮蔽；`layers.effect(ctx, …)` 让可见性与生命周期来自同一个上下文。瀑布用 `scopeTarget(this, scope)` 派发，所以 agent 级监听器只听自己那一次装配。

## `core/tools` — 工具注册表与执行流水线

### 它解决什么问题

工具系统要做四件互相牵扯的事：

1. **注册表层**：不同插件、不同 agent 各自加工具，要能覆盖、能限制、能组合；
2. **模型面投影**：只把 name / description / parameters 发给模型，执行回调、输出定型、presentation 全部不上线；
3. **调用执行**：参数校验、策略（允许/拒绝/询问）、并发调度、取消、结果定型；
4. **持久化配对**：每次调用与结果要成对进入会话日志。

这四件事分在 14 个源文件里，4455 行。

### 源码结构

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/pipeline.ts` | 876 | 共享调用流水线：`prepare` / `dispatch` / `complete` 三阶段与取消分类 |
| `src/json-schema.ts` | 656 | 被强制的 JSON Schema 子集，工具输出、PTC 类型生成、子代理、workflow 共用 |
| `src/schema.ts` | 649 | 作者侧 schema DSL、类型推导、编译、`defineTool` 与 `projectToolSchema` |
| `src/index.ts` | 568 | `ctx.tools`：把作用域注册路由到选中的根，回答查询与派发 |
| `src/contracts.ts` | 434 | `ToolDefinition`、`ToolExecution` 等共享类型与错误码 |
| `src/presentation.ts` | 389 | 工具卡片渲染意图词汇（provider 中立） |
| `src/batch.ts` | 285 | 一个 assistant step 的调用调度：独占屏障 + 有界并发池 |
| `src/entries.ts` | 266 | 注册与活包含的平坦条目表，被各注册表实现复用 |
| `src/registry.ts` | 111 | `ToolRegistry` 接口、批次输入输出、两个错误类 |
| `src/events.ts` | 65 | 四个执行策略事件与 `tools/change` |
| `src/agent-tools.ts` | 50 | `AgentToolRegistry`：按 agent 状态增删可见工具 |
| `src/step.ts` | 47 | `ToolStep`：一次模型 step 声明的条目 |

### 注册表层：`ctx.tools` 与根

`ToolRegistry` 是个只有四个方法的接口：`register(tool)`、`include(registry)`、`get(name, scope?)`、`getAll(scope?)`。注意它**没有**批次执行方法——`ctx.tools.execute()` 跑的是"选中根的条目"，根自己不拥有批次。

`ctx.tools` 做的事是把"作用域里的注册"路由到"该作用域选中的根"。`setRoot(registry)` 装一个根：根从 `setRoot` 拿到该作用域可见的注册，原生根把它们当条目直接给模型，PTC 根把它们绑成程序里的函数。

选根规则：agent 用最近的作用域根，没有就用无作用域的那个默认根；每个作用域只允许一个根。卸载一个根**不会**清掉选择，而是把它标记为不可用——之后的查询、新批次、提示词装配都会抛 `TOOL_REGISTRY_UNAVAILABLE`，直到装上新根。这是为了防止调用悄悄落到另一个根上执行。

这里有一条硬约束：**根不得包含或读取 `ctx.tools`**。根在 `setRoot()` 时已经拿到了注册，再去读服务就是读自己，会递归。这种情况抛 `ToolCompositionError`，`setRoot()` 时会撤销这次选择并恢复之前的根。

作用域遮蔽与冲突：近的作用域遮蔽远的；同一个作用域对同一个名字给出两个不同定义就是冲突，报 `INVALID_TOOL_COMPOSITION`。注册期就能查出来的冲突在插件加载时失败；后出现的冲突（比如包含的注册表后来给某个 agent 加了第二个定义）只让**走到它的那次查询或那个调用**失败——批次里其它调用照常执行。

`include(registry)` 在每次查询时读源注册表，源保留自己定义的所有权。缺点是源的一个名字可以列出多个定义，包含方必须自己决定怎么办：`get()` 处理，或者把重复名字当冲突。

`restrict(filter)` 只作用于**继承来的**工具：`allow`/`deny` 掩码相交，本作用域自己的注册和包含不受影响，处置即解除。`allow` 里的名字必须是继承得到的；`deny` 可以点一个当前没有任何人提供的名字。保留名 `run_code` 既不能注册也不能被 restrict 点名。

`guard(guard)` 注册一个同步的单调守卫，在可扩展的 `tools/pre-execute` 之后执行；它返回拒绝理由就拒绝，后续监听器无法把它翻回允许。

### 三个阶段：prepare / dispatch / complete

`ToolExecutionPipeline` 是共享实现，原生批次和 PTC 程序内调用都用它。三个阶段分工明确。

`prepare()` 做四件事：快照输入并分配不透明的关联 token；让源做的"预拒绝"先跑（例如模型直接调用了一个只在程序里绑定的工具，这里就拒，且不进入任何策略与包装）；然后跑 `tools/pre-execute` 瀑布得到 `allow` / `deny` / `cancel` / `ask`；`ask` 走审批服务，没有审批能力就降级成拒绝。`allow` 之后才检查 guards。任何一步拒绝都产出 `post-result`，不会再派发。

`dispatch()` 只做一件事：跑 `tools/execute` 瀑布，里面是超时、重试、指标这类环绕包装，`next()` 才是真正的工具体。包装只能替换 `exec.signal`，调用身份不可变；执行器在进工具体之前会把调用方的原始 signal **重新融合**进来，所以包装换 signal 也甩不掉调用方取消。

`complete()` 跑 `tools/post-execute` 瀑布（可接受、可替换内容或值、可阻断），然后应用定义自己的 `finalizeContent`，最后做无损物化并发出 `tools/result`。结果在这里被冻结。

源码：packages/core/tools/src/pipeline.ts

```ts
async prepare(input: ToolExecutionInput): Promise<ScheduledToolPreparation>
async dispatch(exec: ToolRunContext): Promise<ScheduledToolDispatch>
async complete(exec: ToolRunContext, outcome: ScheduledToolDispatch): Promise<ToolExecutionResult>
```

取消是协作式的，分类很细：工具体还没开始就取消 → `ABORTED_BEFORE_DISPATCH`；已经开始 → 只把**成功**的结局换成 `ABORTED`，已经开始的 promise 不会被抛弃，必须跑到静止；工具自己抛的失败保留原样。拒绝、包装失败、工具失败、post 策略失败、超时 `TOOL_TIMEOUT` 都比取消更具体，优先保留。

```text
ctx.tools.execute(batch)
  │
  ├─ 选择根（无根 / 已卸载 → TOOL_REGISTRY_UNAVAILABLE）
  ├─ 构造 pipeline（get / reject 绑定到该根）
  └─ executeToolBatch
       │
       ├─ 逐个解析参数（坏 JSON 保留原字符串，空输入变 {}）
       ├─ 逐个读 executionMode() → parallel | exclusive
       └─ 循环分组：
            ├─ exclusive → 单独一组，前后形成屏障
            ├─ parallel  → 后续调用进有界滚动池（默认上限 10）
            │
            ├─ 每个调用：prepare（策略 → 审批 → guards）
            │             └─ dispatch（包裹瀑布 → 工具体）
            │
            └─ 按模型顺序 commit：complete（post 策略 → finalizeContent）
                 ├─ 追加 tool/call 事件（拿到 seq）
                 └─ 追加 tool/result 事件（sourceEventSeqs 指向那条 call）
```

注意调度里"派发可以重叠、策略与结果必须按模型顺序"这条：`fillPool()` 里每次启动一个调用后立刻 `await commitReady()`，只允许连续就绪的槽按顺序提交，所以并发只发生在工具体。

### batch：exclusive barrier 与并发上限

`executeToolBatch()` 的核心规则：

- 每个调用先读 `executionMode()`。只有定义显式声明 `isConcurrencySafe(args)` 且返回 `true` 才算 `parallel`；省略、异常、返回非 `true`、参数非法，全部按 `exclusive` 处理。这是保守默认：不安全的东西不会因为忘记声明而并发。
- `exclusive` 调用自成一组，单独跑，前后都是屏障。
- `parallel` 组用有界滚动池，上限来自 `input.maxParallelToolCalls`，没给就用 `DEFAULT_MAX_PARALLEL_TOOL_CALLS = 10`。显式值必须是正整数，否则抛 `RangeError`。
- 组内后续调用在开始前**重新读一次**模式：池里如果出现一个已变成 exclusive 的调用，就停下来等池排空，它留给下一个屏障。
- agent-loop 的 `maxParallelToolCalls` 配置会传给每次 `execute()`，优先级高于根自己的上限；改动对下一批生效。

取消时的行为：停止补充新调用，已经开始的排空并提交，然后为每个被跳过的调用写一条合成的错误结果（`Error: tool call aborted before dispatch`，错误码 `TOOL_ABORTED_BEFORE_DISPATCH`），保证回放时每个 call 都有配对的 result。调度器内部失败则先排空再抛 `ToolBatchExecutionError`，附上已提交的部分结果。

### JSON Schema 子集

有两个 schema 层，容易混。

**作者侧 DSL**（`src/schema.ts`）：`string` / `number` / `integer` / `boolean` / `null` / `array` / `object` / 仅供作者用的 `json` / 恰好一支的 `oneOf`。`InferValue` 在 16 层容器内保持精确类型，超过就退化成 `JsonValue`。对象必须显式声明开放性，避免嵌套对象意外获得 JSON Schema 的默认行为。`defineTool()` 在编译期把 DSL 编译成参数 JSON Schema 与输出 JSON Schema，并做参数校验。

**线级裸 schema**（`src/json-schema.ts`）：`JsonSchemaNode` 是 `@deepseek-ai/dsh-tools` 与子代理、workflow、MCP 共用的那一层。它接受任意 JSON 根、只有注解的"无约束"节点、单一标量 `type`、对象的 `properties` / `required` / 布尔 `additionalProperties`、数组的 `items`、标量 `enum` / `const`、以及至少两支且恰好一支命中的 `oneOf`。

关键取舍：**不支持的或放错位置的关键字直接报错，而不是接受却不执行**。`JsonSchemaError` 一次性列出全部违规路径（`violations`），不是遇到第一个就停。需要对象根的消费方（子代理与 workflow 的结构化输出）在收输入前调 `assertObjectJsonSchema()`，这样共享词汇表不被迫收窄。

上面这几个字段就是全部——没有 `format`、`pattern`、`minimum`、`$ref` 之类。要写更复杂的约束，只能在消费方自己校验。

### presentation 词汇

`src/presentation.ts` 定义的是**工具卡片渲染意图**，与任何具体客户端无关。每个视图都是一个以 `card` 为判别字段的联合：

待定状态 `ToolCallView` 三种：

| card | 主要字段 | 用在哪 |
|---|---|---|
| `generic` | `title`、`kind?`、`rawInput?`、`content?`、`locations?` | 默认卡片；`kind` 取图标，`locations` 让编辑器跟随文件 |
| `terminal` | `title`、`description?`、`cwd?` | 本质是工作目录里运行的 shell 命令 |
| `diff` | `title`、`diffs`、`locations?` | 即将发生的文件变更，内联 diff |

完成状态 `ToolResultView` 六种：`generic`、`terminal`（带 `output` / `exitCode` / `signal`）、`diff`、`search`（`shape: 'matches'` 按文件分组，或 `shape: 'paths'` 平铺路径，带 `truncated` / `total`）、`read`（带行号与可选语法高亮的代码视图）、`web`（`kind: 'search'` 或 `'fetch'`）。

共享词汇还有三个：`ToolCallKind`（`read` / `edit` / `delete` / `move` / `search` / `execute` / `fetch` / `other`）、`FileLocation`（`{ path, line? }`）、`FileDiff`（`{ path, oldText, newText }`，新建与覆盖都用 `oldText: null`）。

`presentCall` / `presentResult` 必须是**纯同步、无副作用**的：同一个函数在实时流式渲染时调用，也会在会话日志回放时调用，所以它只能依赖传入的 `args` 与 `result`。

这里有个容易误读的点：内置 Web 客户端**不消费** `presentCall` / `presentResult` 的返回值。它按 `tool.call.toolview` 选渲染器，卡片属性从原始参数、结果内容、失败状态和持久化的 `meta` 派生。所以 `presentCall` / `presentResult` 是给 Host 本地消费方留的接口。

### 硬性的注册约束

`assertToolDefinition()` 在注册时检查：`output` 必须是 `{ schema, render, presentationMeta? }`，`output.schema` 必须通过 `assertSupportedJsonSchema`，`timeoutMs` 若给必须是正有限数，名字不能是保留的 `run_code`。

`timeoutMs` 只是**声明**，注册表从不执行期限；真正的强制需要 `@deepseek-ai/dsh-tool-call-timeout-policy` 这个 `tools/execute` 包装。声明它的意思是"这个工具会把 `exec.signal` 转发给一个能及时静止的实现"。

`pre-execute` 故意不能改写 `exec.arguments`：日志里记的参数和实际跑的会脱钩。

### `ToolStep`：一次 step 的工具快照

`ToolStep` 是"这次模型 step 声明了哪些条目"的捕获结果，由 `ToolStep.capture(tools, agent)` 在每步之前生成。它的 `declares(definition)` 按**定义身份**（不是名字）判断：模型响应期间注册或替换的工具要等下一步才生效，而被声明过、但执行时已不可用的工具失败为 `UNKNOWN_TOOL`。

`AgentToolRegistry` 处理"随 agent 状态变化的工具"：provider 把工具注册进它，再用 `set(agent, names)` 声明这个 agent 该看见哪些；无作用域视图列出全部注册，所以限制和 `toolOrder` 可以在 agent 见到之前就点它的名字。

## `core/tool-registry-native` — 原生根

20 行，只有一个 `apply`：`ctx.tools.setRoot(new NativeToolRegistry())`。于是该作用域的 agent 直接调用它可见的每一个工具，每个条目都是模型可调用的工具。

`NativeToolRegistry` 本身在 `core/tools` 里（`src/native-registry.ts`，35 行），它只是把 `ToolEntries` 包成一个 `ToolRegistry`。根卸载后它保留收到的注册，所以已接受的批次仍能结算自己的调用。

## `core/tool-registry-ptc` — 程序化根

1733 行，10 个文件。同一个 `ctx.tools` 入口，换成另一种模型面。

**模型面**：只有一个直接可调用的条目 `run_code`。其它工具不是条目，而是程序里的绑定，通过生成的 TypeScript SDK 声明。所以模型直接点名一个绑定的调用会失败为 `UNKNOWN_TOOL`，且这个失败发生在 `tools/pre-execute`、审批、guards、执行包装**之前**，错误信息会列出它实际能直接调用的条目。

**两个提示词段落**：`mountRoot()` 在装根的同时注册 `tools:ptc-only`（order 800，一句"只有 `run_code` 能直接调"）和 `tools:sdk`（order 5000，生成的 SDK 声明）。两者都用 `interpolate: false`，因为工具描述和 schema 里可能出现字面量 `{{…}}`。段落只在 step 声明了 `run_code` 时才产出文本，卸载根时按普通段落生命周期退役。

**绑定钉住**：`bindings(scope, toolStep)` 在第一次查询时把该 step 的绑定集合钉进一个 `WeakMap`，所以 SDK 文本、程序的嵌套调用、step 的声明三者用同一批定义。响应期间被替换或新增的绑定，到下一步才生效。

**源码结构**：

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/ptc.ts` | 807 | 程序传输：schema 文本、运行时检查、嵌套绑定、结果投影 |
| `src/ts-types.ts` | 336 | 纯投影：注册的工具 schema → 模型读到的 TypeScript SDK 文本 |
| `src/index.ts` | 226 | `PtcToolRegistry`：单程序条目、step 钉住的绑定、`mountRoot()`、环境重置 |
| `src/ptc-calls.ts` | 116 | 完整 PTC 调用（含嵌套工具）的取消与结算 |
| `src/types.ts` | 70 | 客户端安全的 dispatch 事件与消息来源声明 |

**两个配置项**：`maxSubCallsPerMinute`（默认 1024）与 `maxParallelSubCalls`（默认 10，必须正整数，`1` 等于串行）。调用额度是按超时换算的**总量**而不是滚动窗口：每个 `run_code` 拿到 `floor(resolved timeoutMs / 60000 × maxSubCallsPerMinute)` 次工具调用尝试，默认 Node 两分钟超时就是 2048 次。额度是所有绑定共享的，排队中的、参数非法的、失败的调用都计数；超限会终止整个程序（走运行时 abort），取消活跃子调用、丢弃排队调用，然后返回 `CODE_RUN_FAILED`。抓一个绑定错误并不能让程序继续跑。

**运行时约束**：`PtcRuntime` provider 必须报告 `language: 'typescript'`，其它语言在装配和执行时都拒绝，且**不回退**到原生工具。根只在运行时可用之后才安装；运行时卸载后根保持"已选中但不可用"，新批次与装配失败，直到运行时回来。启用了 PTC 根却没有运行时会让应用启动失败。

**PTC 模式的位置**：`run_code` 调用本身是独占的、串行执行；程序内部的嵌套调用才用并发池。

## `core/agent-tool-presentation` — 兼容选择器

54 行，已标 `@deprecated`。它取一个必填的 `mode: 'native' | 'ptc'`，然后 `ctx.plugin(mode === 'native' ? NativeToolRegistry : PtcToolRegistry)`。

`mode` 是必填而不是有默认值，理由是：没有这一行的预设本来就会拿到部署默认值，省略字段等于这一行完全没写。现在的做法是直接挂 `@deepseek-ai/dsh-tool-registry-native` 或 `@deepseek-ai/dsh-tool-registry-ptc`，这个包只为兼容老配置而留。

## 两个包的接缝：工具 schema 怎么进提示词

工具注册表在 `ctx.systemPrompt.tools()` 上注册一个 provider，每次装配返回本次可见的 schema 集。装配侧负责把 `parameters` 深拷贝（`structuredClone`）后放进 assembly，`projectToolSchema()` 只保留 name / description / parameters（以及 `deferLoading`）。

工具的 `guidance` 则是另一条路：`ctx.tools.register()` 在同一个 effect 里注册工具**和**它的系统提示词段落，段落文本由 `guidanceText()` 动态求值——只有当查看作用域的注册确实解析到这个定义时才渲染，被打上限制或被更近的同名定义遮蔽时就变成空文本。这也是为什么限制一个工具会同时移除它的 schema 和它的 guidance 段落。

多数其它提示词段落不会随工具消失：用 `systemPrompt.section()` 单独注册的段落（比如 bash 的）只要插件在就留着。

## 失败与边界行为

| 失败点 | 实际行为 | 位置 |
|---|---|---|
| 没有可用根 | `TOOL_REGISTRY_UNAVAILABLE`；根卸载后保持不可用，不回落到别的根 | `selectRoot` |
| 根读取或包含 `ctx.tools` | `ToolCompositionError`；`setRoot()` 时撤销选择并恢复旧根 | `callRoot` |
| 同名两个定义 | `INVALID_TOOL_COMPOSITION`；批次里只有受影响的那个调用失败，结果告诉模型工具配置有问题 | `resolveToolCandidate` |
| 调用一个只存在于程序里的工具 | `UNKNOWN_TOOL`，发生在策略、审批、guards、包装之前，消息里列出可直接调用的条目 | `ToolExecutionSource.reject` |
| 模型参数不是合法 JSON | 保留原始字符串交给工具自己的诊断，不在这里报错 | `parseArguments` |
| 工具体没开始就取消 | `ABORTED_BEFORE_DISPATCH` | `pipeline` |
| 工具体已开始后取消 | 等 promise 静止，成功结局改判 `ABORTED`；工具自身失败保留原样 | `dispatchToolBody` |
| 没有审批能力却需要 `ask` | 降级为拒绝 | `serviceAsk` |
| `tools/post-execute` 同时替换 value 和 content | 抛 `TypeError` | `complete` |
| 显式并发上限非法 | `RangeError('maxParallelToolCalls must be a positive integer')` | `executeToolBatch` |
| 调度器内部失败 | 排空已派发调用后抛 `ToolBatchExecutionError`，携带已提交结果 | `executeToolBatch` |
| 提示变量未注册 | 装配抛错，错误里列出已注册的变量名 | `interpolate` |
| 变量已注册但值为 `undefined` | 渲染引用它的段落时抛错 | `interpolate` |
| `{{` 后面还有 `}}` 但不成组 | 抛"malformed prompt variable reference" | `interpolate` |
| 两个 `complete: true` 段落同时有效 | 装配抛错，错误里列出名字 | `assemble` |
| `retirement` 为空 | `section()` 当场抛 `TypeError` | `section` |
| `order` 非有限数 | `section()` / `context()` 当场抛 `TypeError` | `section` / `context` |
| 段落名为空或重复 | `assertDistinctSections` 抛错 | `admission.ts` |
| `toolOrder` 形状非法（没有恰好一个 `<unlisted-tools>` 或有重复） | 配置加载时就失败 | `validateToolOrder` |
| `toolOrder` 点名了一个本作用域没提供的工具 | 装配（第一轮）时才失败，不是启动时 | `orderTools` |
| PTC 运行时语言不是 `typescript` | 装配与执行都拒绝，不回退原生 | `ptc.ts` |
| PTC 调用额度耗尽 | 终止整个程序，取消活跃子调用，返回 `CODE_RUN_FAILED` | `ptc.ts` |

## 要改这里从哪下手

**加一个新工具。** 用 `ctx.tools.register(defineTool({...}))`：在 `parameters` 里写清参数含义，`output` 声明规范输出，`execute` 返回该输出。不要新写 `guidance` 段落——把模型需要的信息放进 description 与参数描述；只有既有工具要保持原有提示词文本时才用 `guidance`。`isConcurrencySafe` 只有在你确信这个调用不改父级状态时才返回 `true`。

**加一段系统提示词。** 走 `ctx.systemPrompt.section()`，顺序用 `getSectionOrder()` 取集中分配的名字；需要按 agent 覆盖就通过 `agent.ctx` 注册。会变的事实放 `context()` 而不是 `section()`，否则每次变化都要发一条系统消息。要整体接管提示词用 `complete: true`，记住它会被瀑布之后恢复成唯一段落。

**改装配顺序或合并规则。** 入口是 `SystemPrompt.assemble()` 里的 `visibleLayers` 循环与 `comparePromptSections`；增量语义在 `admission.ts` 的 `assembleSystemAdmission`。只要改动比较逻辑，必须同时检查 `projection.ts` 的 `apply` 是否还折叠得出同样的已提交状态，否则下次 resume 会算错。

**加一个执行策略。** 按需要选层次：可重排的允许/拒绝/询问用 `tools/pre-execute` 瀑布（注意它**不能**改写参数）；不可翻案的单调拒绝用 `ctx.tools.guard()`；超时、重试、指标用 `tools/execute` 环绕包装（只能换 signal，且必须恢复）；结果改写用 `tools/post-execute`；只观察用 `tools/result`。

**换一种模型面。** 不要改 `ctx.tools`。实现一个 `ToolRegistry` 并用 `ctx.tools.setRoot()` 装进去；根必须只通过 `setRoot` 拿注册，不得读 `ctx.tools`。PTC 那种"一个程序条目 + 生成 SDK"的形态可参考 `PtcToolRegistry.mountRoot()` 的三件事：装根、注册提示词段落、在 `bindings()` 里按 step 钉住定义。
