# 第13章 PTC 代码执行与 workflow

前十二章里，模型通过一个个工具调用推进工作：每次调用一次、每次结果进上下文、每次都要等一轮模型。这一章讲两种打破这个节奏的能力。

**PTC**（programmatic tool calling）把工具变成程序里的函数：模型写一段 TypeScript，`await tools.read(...)`、`await tools.grep(...)`，中间值留在程序里，只有外层结果回到模型。**workflow** 把这个思路推到编排层：模型写一段 JavaScript，用 `agent()` 起子代理、用 `parallel()`/`pipeline()` 组合它们，返回一个 JSON 值。

两者共用同一个执行底座 —— `ptc-runtime` 定义的接缝与 `ptc-runtime-node` 提供的 Node 进程实现。workflow 之所以复用 PTC 而不是自建进程管理，是因为「模型写的代码 + 宿主提供的异步函数 + 有界的进程与预算」这三件事完全相同，差别只在绑定的是工具还是子代理。

## 13.1 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `ptc-runtime/ptc-runtime` | `ctx.ptcRuntime` | 391 | PTC 执行接缝：一次运行的请求/结果词汇、绑定命名空间、失败分类，以及 `resolve`/`run` 两段式 |
| `ptc-runtime/ptc-runtime-node` | 注册到 `ctx.ptcRuntime` | 4129 | Node 实现：四种求值形态、可选保留状态、文件策略与进程预算 |
| `workflow/workflow` | `ctx.workflowEngine` | 397 | workflow 接缝：脚本/运行/结果/事件词汇与 `WorkflowError` 的 fatal 纪律 |
| `workflow/tool-workflow` | 注册到 `ctx.tools` | 621 | 模型可见的 `workflow` 工具：前台/后台运行、结果封套、持久运行记录 |
| `workflow/workflow-ptc` | 注册到 `ctx.workflowEngine` | 1355 | 引擎实现：把 workflow 脚本放进共享的沙箱 Node PTC 运行时，绑定子代理 |

另有 `core/tool-registry-ptc` 是 PTC 的模型面（`run_code` 入口、绑定生成、子调用调度），细节在第 5 章；本章只在 13.7 节交代它与运行时的分工边界。

## 13.2 PTC 的完整流程

```text
1  模型调用 run_code({ code, description, timeoutMs?, sandbox_permissions?, justification? })
        |
        |  core/tool-registry-ptc 解析 code、按当前步骤固定绑定集、组装 TypeScript SDK
        v
2  Consumer 调 ctx.ptcRuntime.resolve(request)
        |   校验 cwd / timeoutMs / sandboxPolicy，套用 provider 默认值
        v
   PtcRunSpec { program, bindings[], cwd(绝对), timeoutMs(数值或 null), sandboxPolicy?, signal? }
        |
        v
3  Provider (ptc-runtime-node) 准备执行
        |   a. 擦除 TypeScript 类型；按 programFormat 选求值器
        |   b. ctx.sandbox 做 argv 围栏；再 ctx.subprocess 起子进程（此后再次检查取消）
        |   c. 子进程接管继承的控制管道，清空 program 可见的 process.env
        |   d. 传 program + 绑定名（不传实现）+ 求值形态 + 保留标志
        v
4  沙箱 Node 进程内
        |   new ProgramWorker：绑定代理对象（console / inspect / Image 已由运行时占用）
        |   evaluate(program)
        |        |
        |        +-- await tools.read({ file_path: '...' })
        |                 |
        |                 | 换行分隔的 JSON 控制帧（与 stdout/stderr 分离的继承管道）
        |                 v
        |            Host：校验绑定名与无损 JSON，再走正常工具管线
        |            （审批、守卫、日志、并发契约全部照旧）
        |                 |
        |                 +--> 回帧 { value, inspection? }
        |        |
        |        +-- inspect(result)  -> 捕获的文本/图片条目
        v
5  子进程返回完成值 + 输出 + 失败分类（换行分隔的 JSON，单条消息受 maxMessageBytes 约束）
        |
        v
6  Provider 汇总 PtcRunResult { value?, output[], outputTruncated?, error?, sandbox? }
        |
        v
7  Consumer 投影成工具结果：run_code 设 discardCompletion，只呈现 inspect 出来的内容
```

这张图里最该记住的是第 4 步的箭头方向：程序在子进程里跑，**工具在 Host 上跑**。绑定不是把 Host 函数搬进沙箱，而是把沙箱里的调用请求送回 Host。因此嵌套工具调用保留它自己的一切规则 —— 审批、沙箱升级、守卫、日志、结果投影 —— 运行时无权绕过它们。

## 13.3 为什么把工具变成函数

这个取舍在 `packages/core/tool-registry-ptc/README.md` 与 PTC 设计记录里都有直接表述，可以归纳成四条。

第一，**中间值不进模型上下文**。「读 40 个文件、找出所有引用旧 API 的地方」用普通工具调用意味着 40 次结果都进历史并被反复重发；用程序则是一段循环，只有最后的摘要回模型。包 README 的原话是「中间绑定值只在执行内存在，只有外层 `run_code` 结果有硬性大小上限」。

第二，**组合比轮次便宜**。过滤、映射、比对、去重都在程序里做，不需要把数据搬进模型再搬出去。`maxParallelSubCalls`（默认 10）让「并行安全」的子调用真的并行，而独占调用（例如 bash）仍然形成屏障 —— 并发契约沿用原生工具的那一套，不另立一套。

第三，**一段程序是一个语义单元**。失败不再表现为「第 17 次调用失败」，而是「这个程序失败了，而且它可能已经完成了 16 个效果」。这让模型面对的因果更清楚，也让重试的判断更明确：`packages/core/tool-registry-ptc/README.md` 要求模型「先检视已完成的效果，再显式重试被拒的程序」，且「程序从不自动重放」。

第四，**代价被显式承认**。程序的返回值默认被丢弃（`run_code` 设 `discardCompletion: true`），因为让模型写「返回什么」会诱导它把数据搬回上下文；只有 `inspect(...)` 显式展示的值才算输出。这不是限制能力，而是把「什么进模型上下文」变成一个需要模型主动做的决定。

## 13.4 `ptc-runtime/ptc-runtime` —— 执行接缝

391 行，`src/types.ts` 179、`src/index.ts` 167、`src/image.ts` 23、`src/inspectable-value.ts` 22。它只是 Service Definition：抽象类、词汇、绑定规则常量。它刻意不认识工具、不认识 Session、不认识 workflow —— 收到的是「程序、命名绑定、已解析的执行选项」，返回「捕获输出、结果、适用的沙箱事实」。

```ts
// 源码：packages/ptc-runtime/ptc-runtime/src/index.ts
abstract resolve(request: PtcRunRequest): PtcRunSpec
abstract run(spec: PtcRunSpec): Promise<PtcRunResult>
release(owner: object): Promise<void>
registerEnvironmentInitializer(program: string): () => Promise<void>
```

两段式不是形式主义。`resolve` 校验调用方给的选项、套用部署默认值，返回**完整**的执行输入（绝对目录、已被封顶的截止时间或显式的 `null`）；`run` 只执行，不再补任何缺失值。`timeoutMs` 的三态是：省略用 provider 默认；数字表示请求一个被封顶的预算；`null` 表示**不要**时间截止。workflow 适配器明确请求 `null`，而模型面 `run_code` 只接受正的数值覆盖 —— 同一份契约，两种消费者，各自选自己需要的语义。

provider 的描述子也是诊断性的，不是安全声明。`language` 让消费者能检查自己的需求（PTC 工具注册表要求 `'typescript'`）；`isolation` 描述执行底座但不声称安全；`programFormat` 区分四种求值形态；`retainsState` 报告是否为显式 owner 保留内存；`sandboxMode` 广告文件策略支持，不支持围护的 provider 给 `undefined`；`timeout` 报告默认与上限供消费者展示；`executionInstructions` 提供 provider 自己的语法与状态规则，由消费者拼进模型可见的 schema —— 这样消费者不必从 language 去猜怎么解释语法。

绑定命名空间是本章最需要精确理解的结构。

```ts
// 源码：packages/ptc-runtime/ptc-runtime/src/types.ts
interface PtcBindingNamespace {
  global: string
  functions: Record<string, PtcBindingFunction>
  errorClass?: PtcBindingErrorClass
}
type PtcBindingFunction = (args: unknown) => Promise<PtcJsonValue>
```

`global` 是程序看到的那一个全局对象名（PTC 用 `tools`，workflow 用 `workflowHost`）。它必须匹配 `[A-Za-z_$][A-Za-z0-9_$]*` 且不能是 `RESERVED_BINDING_WORDS` 里的关键字或严格模式名，也不能占用运行时自己的输出全局 `console`、`inspect`、`Image`（`RESERVED_BINDING_GLOBALS`）。`functions` 的键是程序实际调用的名字，**任意字符串**都合法 —— 运行时必须把 `__proto__`、`constructor` 这类名字当作普通自有属性处理（空原型构造），而不能让它们撞进原型链。

参数与返回值必须是**无损 JSON**。`PtcJsonValue` 是递归定义的 JSON 值；宿主发行的 `PtcImage` 与 `PtcInspectableValue` 是两种允许的例外描述子，由 provider 适配。一个既有 bridge 级的字节上限（`maxMessageBytes` 默认 128 MiB，也管绑定参数的未决字节与排队控制写），但接缝本身不设统一的绑定结果字节上限 —— 各 provider 拥有自己的传输限制。

`errorClass` 让程序看到**有类型的拒绝**而不必让运行时认识某个具体消费者。运行时在程序里注入一个真正的错误构造函数（名字由 `name` 给），被拒绝的成员调用变成它的实例，并通过 `memberNameProperty`（不能是 `name`/`message`/`stack`）暴露确切的成员名。这两个字符串都是运行时数据，不是对 PTC 这个消费者的引用。

## 13.5 `ptc-runtime/ptc-runtime-node` —— 执行沙箱

4129 行、31 个源文件。`src/index.ts` 只负责准入、取消与服务委托（149 行），重量在 `json-wire.ts`（456）、`worker.ts`（416）、`bootstrap.ts`（388）、`evaluators/scoped-repl.ts`（339）、`evaluators/vm-script-await.ts`（290）。它注入 `fs`、`subprocess`、`sandbox`、`sandboxPolicy` 四个服务，缺一个就跑不起来。

### 四种求值形态

`executionMode` 决定程序怎么看：

| 模式 | 程序形态 | 进程生命周期 | 状态 |
|---|---|---|---|
| `persistent-in-memory`（默认） | scoped REPL 语句（`replScoped: false` 时是 Node 的 REPL 求值器） | 每个 owner 一个进程 | 保留 |
| `per-call` | async 函数体 | 每次一个全新进程 | 不保留 |
| `vm-script` | `node:vm` Script | 每次全新上下文 | 默认不保留 |
| `vm-script` + `scriptPersistence: true` | 同上 | 每个 owner 复用进程与上下文 | 保留 |

`per-call` 的程序是 async 函数体：顶层 `await` 与 `return` 可用，只接受可擦除的 TypeScript。`vm-script` 允许顶层声明与 `await`，但**不支持**顶层 `return` 与静态 `import`/`export`；运行时 await 最后一个表达式并用它的无损 JSON 作为完成值。Script 语法非严格模式除非程序自己选择进入严格模式。

`scoped-repl` 是默认形态，它的语义写得很细：每次调用都在**同一个保留上下文**里编译为独立的严格 VM Script，调用开始时拿到的是此前调用留下的顶层绑定**副本**，并且可以用任何关键字重新声明这些名字；函数与仍在运行的代码保留它们自己捕获的绑定；前一次代码在调用开始后做的赋值不会被复制。于是 `const` 名字可以被本程序重新赋值而只影响本程序及其后的副本 —— 这是为了让「重跑一次改一行」在长会话里可行。`eval`、`new Function`、WebAssembly 编译在程序上下文里被拒绝。

### 沙箱与进程

「沙箱」在这个包里有三个独立的层次，混为一谈会得到错误的结论。

文件策略在**进程启动时**应用：Host 擦除类型、解析可执行文件与 bootstrap、通过 `ctx.sandbox` 做 argv 围栏、再经 `ctx.subprocess` spawn；围栏之后**再次**检查取消，所以一个在取消之后才返回的 provider 无法把程序跑起来。程序可见的 `process.env` 被换成空字典（命名的 `node:process` 导出也会刷新，所以 import 拿到的也是空环境），只保留可执行文件搜索、Windows 系统与临时路径这些原生需要的东西。

内存上限用 V8 老生代限制表达（`maxOldGenerationSizeMb` 默认 512），通过 Node argv 或 provider 自己造的 `NODE_OPTIONS` 生效；环境里的 loader 与 inspector 标志被丢弃。README 明确这条限制的边界：**堆上限不是进程树内存上限** —— 原生分配与后代内存不在其中，也没有进程树级的 CPU 计量。

控制通道是独立的：换行分隔的 JSON 走一条**继承管道**，与 stdout/stderr 分开。RPC 适配器约束每条消息与排队原生写，连接关闭时拒绝所有未决传输调用并不再跑任何方法。所以「程序 print 一大堆」不会污染控制面，而「程序写坏控制帧」会作为 `protocol` 失败。

取消与超时是两件事，但共用一套收尾。截止时间覆盖运行时建立与执行，包括等嵌套工具或审批的时间；它不是 CPU 表。超时或取消会请求**协作撤销**：Host 拒绝新的绑定调用与迟到结果、发一次性 `revoke()` 通知、在 `stopGraceMs`（默认 3000）内等原 `run()` 响应。撤销会让未完成的工具调用正常拒绝，于是用户的 `catch`/`finally` 可以运行；确认保留则 VM 与变量一起保留（含此前的变更）。如果执行线程在宽限内无法确认（例如同步死循环），Host 终止受管进程范围并等待清理，结果仍是 `timeout` 或 `abort`，但会报告变量是被保留还是被清除。

这里有一条必须知道的事实：定时器、用户自建的 Promise、I/O 回调、Worker 与子进程**没有**逐求值的取消保证。确认只等当前求值落定，不建立这些资源的清理；未受管的异步工作可能在确认后改动保留下来的全局。README 的建议是「返回前 await 必需的工作，资源不可信时用 Host 重置」。

### 输出捕获

程序用 `inspect(...values)` 展示内容。一次调用可以混多个文本与图片，包括嵌套在数组与对象里的图片；`Image.attachmentId` 与模型图片描述里的 attachment ID 一致，`path` 指向执行环境里可读的文件，`width`/`height` 是像素。

捕获输出在 `maxOutputBytes`（默认 67,108,864）处停止：运行时保留一个有序的文本与图片前缀、丢弃后续输出、置 `outputTruncated: true`，而**执行继续**。完成值与失败诊断在这个合并预算里优先，所以收尾可能缩短已保留的前缀；必需完成值保持无损，装不下就是 `output-limit` 失败，诊断超限只截断而不改变失败类型。截断本身既不失败也不清变量。

`inspect` 与宿主文本的关联是 `PtcInspectableValue` 做的事：它把一个无损 JSON 对象或数组与宿主写的文本关联起来，provider 把**数据本身**交给程序、不暴露描述子；只有当那个未变的值被直接 `inspect` 时才用它的文本。副本、字段选择、修改过的结果、嵌套值都用普通格式化。这个关联由子进程拥有，既不入 Session 日志，也不随值的复制而转移。

## 13.6 失败分类

`PtcRunFailure.kind` 是**彼此正交**的结果，不是一棵异常树：预算到期不是异常，取消不是超时，底座死亡两者都不是。这张表是排查问题的第一分诊表。

| kind | 含义 | 后续动作 |
|---|---|---|
| `exception` | 程序抛出，或解析/变换失败 | 让模型读消息并修正程序 |
| `timeout` | 实现拥有的预算到期，消息说清是哪一段 | 缩小工作量或提高预算 |
| `abort` | 调用方的 `signal` 触发 | 外层取消的结果，不是程序的错 |
| `worker-exit` | 执行底座未落定就死了（例如 OOM） | 重试；保留状态已丢 |
| `invalid-output` | 完成值不是无损 JSON | 让模型返回可序列化的值 |
| `output-limit` | 必需完成值超过配置上限 | 减小返回值，或用 `inspect` 分段 |
| `protocol` | 程序发出非法或超预算的控制流量 | 视为程序缺陷或运行时缺陷 |
| `sandbox-unavailable` | 必需的围护无法建立 | 部署问题，换后端或改模式 |

失败是 `PtcRunResult` 上的**字段**，不是 `run()` 的拒绝：报告一个失败的程序是调用方的职责，而不是异常路径。`run()` 只在**契约误用**时拒绝，抛 `PtcRuntimeError`，code 有三个：`PTC_RUNTIME_UNAVAILABLE`（已销毁，或某个保留环境的清理未完成）、`PTC_RUNTIME_CONFLICT`（同一 owner 已有程序在跑，或该 owner 的保留环境是在另一个沙箱策略下建立的）、`PTC_RUNTIME_INVALID_ARGUMENT`（请求或 spec 违反契约，例如相对 `cwd`、未解析的 spec）。

`sandbox` 是独立的一组事实：`mode`（本次使用的文件模式）、`denied`（程序失败文本匹配到后端诊断 —— 明确说明这**不是**执行证明，也不是穷尽的拒绝记录）、`enforcement`（所选围护后端报告的完整性，全权访问时缺失）。三者与成功/失败分开报告的意义是：一个成功的程序**不**证明所有请求的限制都被强制了。

## 13.7 与 `core/tool-registry-ptc` 的分工

细节在第 5 章，这里只交代边界，因为它是本章流图的第 1、2 与第 7 步。

注册表拥有模型面与调度：`run_code` 是 PTC 根的**唯一**入口（`ctx.tools.getAll()` 在 PTC 根下就是 `[run_code]`），其余工具以生成的 TypeScript SDK 声明出现，程序通过绑定调用它们。绑定在模型步骤开始时**固定**：一次绑定查询钉住这一步声明的定义，中途被替换或新增的绑定会以 `UNKNOWN_TOOL` 失败直到下一步 —— 于是 SDK、这一步骤的程序、以及程序的嵌套调用用的是同一套定义。

调用额度也是注册表的：`maxSubCallsPerMinute`（默认 1024）按 `floor(超时/60000 × 该值)` 折算成一次 `run_code` 的总尝试数（默认两分钟节点上限即 2048 次）。这是**总额度而不是滑动窗口**，可以突发；所有绑定共享计数，包括排队的、参数非法的、失败的。下一次尝试会通过运行时的 abort 路径终止整个程序、取消活跃子调用、放弃排队调用，然后返回 `CODE_RUN_FAILED`。与超时一样，catch 一个绑定错误不能保住程序继续跑，保留状态被丢弃，而已完成的效果留下。

运行时的分工因此很干净：注册表决定「哪些名字可调用、怎么调度、错误怎么投影成工具结果」，运行时不认识工具，只认识「一个程序 + 一组异步绑定」。workflow 用的是同一个运行时、同一个 `run`，只把绑定换成了子代理回调。

## 13.8 `workflow/workflow` —— 编排接缝

397 行，`src/index.ts` 209、`src/types.ts` 139、`src/runtime-types.ts` 49。它是 Service Definition，只允许**一个**引擎实现一个 context（像 bash 一样，没有命名 provider 注册表；第二个引擎通过插件配置替换第一个，而不是并排跑）。

```ts
// 源码：packages/workflow/workflow/src/index.ts
abstract class WorkflowEngine extends Service {
  abstract start(request: WorkflowStartRequest): WorkflowRun
}
// 源码：packages/workflow/workflow/src/runtime-types.ts
interface WorkflowRun {
  readonly id: WorkflowRunId
  readonly result: Promise<WorkflowResult>
  cancel(reason?: string): void
  dispose(): Promise<void>
}
```

三个词汇决定了它的行为形状。

`WorkflowStartRequest` 带 `script`（纯 JS 主体，允许顶层 await，以 `return <json-value>` 结束）、`meta`、可选 `args`、可选 `subagentProvider` 与 `maxTotalAgents`、**必需的** `parent`、可选 `signal`。`parent` 必需的理由很直接：脚本起的每一个子代理都归属它，cwd、谱系与深度都经子代理接缝传递。`meta` 与 `args` 是**纯 JSON 数据**，引擎在跑任何东西**之前**按 schema 校验并大声拒绝 —— 从不为了取得它们而求值脚本文本。

`WorkflowResult.stopReason` 是引擎拥有的闭合联合 `'completed' | 'cancelled' | 'error'`。`value` 只在 `completed` 有意义；非 `completed` 时失败在 `error` 里，消费者把它映射成 `isError` 工具结果，而不是把部分输出当成成功。`errorCode` 是结束这次运行的致命 `WorkflowError` 的 code，如果运行以脚本自己的异常或引擎运行时结束则缺席。`agentsStarted` 在优雅落定时是脚本侧计数（含仍在排队等并发槽的调用），在终止路径（取消或进程失败）退化为 Host 观测到的计数 —— 被终止脚本内部排队的调用已不可知。

`result` **从不拒绝**：脚本失败 resolve 成 `stopReason: 'error'`，取消 resolve 成 `'cancelled'`。调用方拥有这次运行，必须在每条路径上调 `dispose()`；dispose 会按需取消并等待脚本与子代理清理，PTC 引擎在取消时立即 abort 受管进程。

### fatal 纪律

`WorkflowError` 带一个 `fatal` 标志，而**每一个** code 都是致命的：`SCRIPT_PARSE`、`META_INVALID`、`INVALID_ARGUMENT`、`UNSUPPORTED_OPTION`、`UNSUPPORTED_SCHEMA`、`AGENT_CAP`、`ITEM_CAP`、`AGENT_START`、`AGENT_RESULT`、`RESULT_UNSERIALIZABLE`、`CANCELLED`、`RUN_FAILED`。标志存在的意义是让「必须杀死脚本」与「可以让脚本自己处理」在结构上可分，而不是靠每个 catch 点记得推断。

`parallel()` 与 `pipeline()` **重抛** fatal 错误，而不是把这一项映射成 `null`：一个拼错的选项必须响亮地杀死脚本，绝不能溶解成看起来像「普通的子代理失败」的东西。逐项的 `null` 只留给子运行失败（非 `completed` 的停止原因）与阶段内普通的脚本异常。fatality 的判定用宿主 realm 的 `instanceof`，脚本构造的对象无法伪造通过。

## 13.9 `workflow/tool-workflow` —— 模型面与持久记录

621 行，`src/index.ts` 493、`src/record.ts` 64、`src/types.ts` 64。它注入 `tools`、`workflowEngine`、`systemPrompt`。

### 前台与后台

前台一次成功返回 `{ kind: 'foreground', runId, agentsStarted, result }`，渲染成 `workflow "<name>" completed (<count> agent<optional-s>).` 加 `Return value:` 加美化 JSON，超过 `maxResultChars`（默认 50000）时截断并注明。脚本解析或 meta 校验失败返回模型可以据此修正的错误；调用步骤被取消给工具运行时的 `AbortError`/`ABORTED` 结果；其它取消与执行失败返回 `Error: workflow run was cancelled`（`WorkflowError` `CANCELLED`）或 `Error: workflow run failed: <error>`（带结束这次运行的致命 code，例如 `AGENT_CAP`，没有则是 `RUN_FAILED`）。**部分输出从不作为成功报告**。

前台运行的实现是「start → await result → finally dispose」，`exec.signal` 桥接到 `run.cancel()`，包括「开始前就已中止」这种情况。

`run_in_background: true` 立刻返回 `{ kind: 'background', jobId, runId }`：运行被注册为 `ctx.jobs` 上的一个 owned `workflow` job，会话头的任务列表从 job 的输出环里实时流出 `phase()`、`log()` 与成员生命周期行，行的进度文案跟踪当前阶段。后台运行**没有**工具步骤信号可达，取消它的是 `job_kill`、列表里的停止控件、或所有者销毁。落定就是 job 的落定：完成的运行把同一份渲染后的返回值作为 job 的结果（完成通知宣告它，落定后模型第一次 `job_output` 会拿到一次），取消的运行以 kill 原因结算 `killed`，失败的运行以脚本的失败消息结算 `failed`。缺活的任务注册表或服务调用方的控制器时，调用失败并点名缺失的组合部件。

### 持久运行记录

这是「模型可见 ⟺ 已记录」在编排层的落地。对一个根传输执行（`exec.parent` 缺席），工具把这次运行投影进调用 Agent 的 Session，用四个**只进日志**的事件：`tool-workflow/run-start`（`start()` 返回之后）、成员开始与结束（按 `run.id` 过滤）、以及只在结果已知且 dispose 到达静止之后的 `tool-workflow/run-end`。嵌套传输调用正常执行但**不写记录**。

```ts
// 源码：packages/workflow/tool-workflow/src/types.ts
'tool-workflow/run-start': { runId: WorkflowRunId; name: string }
'tool-workflow/agent-start': { runId; seq: number; label: string; phase?: string; childId: SessionId }
'tool-workflow/agent-end': { runId; seq: number; outcome: WorkflowAgentOutcome }
'tool-workflow/run-end': { runId; stopReason: WorkflowStopReason }
```

记录协议有硬约束：每次运行只允许一个 start、成员序号是正且唯一的、成员结束成对、不允许运行带着未结束成员收尾、运行结束后不再有更新。**缺失的成员结束或尾部的运行结束是有效的中断证据，而不是损坏** —— 这个区分让崩溃后的日志仍然可读。

第一次追加失败会关闭这次运行后续的写入，于是日志要么为空、要么是一个合法的连续前缀，且工具结果不受影响。这条选择把「记录失败」与「执行失败」彻底解耦。另外，`workflow/phase` 与 `workflow/log` 事件**没有**逐行的持久面：Session 日志刻意只记运行与成员生命周期，Web 记录由这些记录派生；后台运行的行通过 job 的观察记录到达人，那是设计上的短暂产物。

## 13.10 `workflow/workflow-ptc` —— 引擎

1355 行，`src/runtime.ts` 365、`src/host.ts` 338、`src/index.ts` 195、`src/realm.ts` 147、`src/types.ts` 90、`src/meta.ts` 82、`src/guest.ts` 75、`src/guest-types.ts` 59。

它注入 `subagents`、`ptcRuntime`、`sandboxPolicy`、`workingDirectory`，并在**加载时**拒绝非 TypeScript 的 PTC provider。

### 一次运行的建立

`start()` 同步完成四件事，任何一件失败都在**发布运行之前**抛 `WorkflowError`：`validateMeta` 按字段逐条校验（未知字段、类型错误、空的 `name`/`description`、非法 `phases` 都点名拒绝）；`assertBodyParses` 在宿主侧解析同一段 async wrapper（只解析、不执行），并特别拒绝仍带着 `export const meta = {...}` 的脚本 —— meta 走请求字段，不走脚本；`resolveSubagentProvider` 确认该 provider 已注册（否则 `AGENT_START`）；`resolveMaxTotalAgents` 确认请求值不超过引擎上限（否则 `INVALID_ARGUMENT`）。

`parallel()`/`pipeline()` 的逐项容量与总子代理容量分别有上限：

| 配置 | 默认 | 作用 |
|---|---|---|
| `provider` | `spawn` | `agent()` 用的子代理 provider |
| `maxConcurrentAgents` | `0` → `min(16, max(1, 核数 - 2))` | 并发 `agent()` 上限，FIFO 取槽 |
| `maxTotalAgents` | `1000` | 一次运行可起的调用总数，防跑飞 |
| `maxItemsPerCall` | `4096` | 单次 `parallel()`/`pipeline()` 接受的项数 |
| `syncTimeoutMs` | `5000` | 脚本初始同步片的 VM 超时 |

`maxConcurrentAgents` 是**本引擎**的槽，而子代理接缝还有自己的容量：Host 级 `maxActiveSubagents` 默认 **8**，对一棵子代理树里的存活与正在物化的子代理生效，根父级不占槽；到容量时创建或冷恢复以 `ACTIVATION_LIMIT_REACHED` 拒绝，**不排队**（理由是「等后代的父级不能等自己占住的槽」）。所以一次 workflow 的真实并发是两层上限的较低者：引擎槽位多、子代理池 8 个，就卡在 8；再加 PTC 进程的 `maxPendingCalls`（默认 128）也限制着并发，因为子代理启动、结果等待与销毁都要占它的控制槽。README 建议给 `maxPendingCalls` 留余量。

### 脚本怎么被执行

引擎把一个**自包含的 guest 程序**送进沙箱 PTC 进程。这个 guest 是 `src/guest-source.ts` 里由 `scripts/gen-workflow-guest.ts` 生成的字符串，它内含 VM 求值、五个 helper、组合子实现与跨 realm 的 JSON 物化 —— 也就是说脚本本身在 PTC 进程里再开一层 `node:vm` 上下文。

绑定只有一个命名空间 `workflowHost`，五个成员，全部走无损 JSON：

```ts
// 源码：packages/workflow/workflow-ptc/src/guest-types.ts
begin(input): Promise<WorkerInit>
startChild(request): Promise<StartedWorkflowChild>
childResult(request): Promise<ChildResult>
disposeChild(request): Promise<null>
progress(events: WorkflowProgress[]): Promise<null>
```

于是「脚本里的 `agent()`」实际是：VM 里的 helper 调 `workflowHost.startChild` → Host 用 `ctx.subagents.startActivation` 起一个 `delivery: 'caller'` 的 Activation → 返回宿主分配的 `callId` 与子 Session id → helper 再调 `childResult` 等结果、调 `disposeChild` 等清理。`delivery: 'caller'` 是关键：workflow 自己收集成员结果，**不**把子代理加进父级的子代理目录、也**不**给父级模型发子代理落定通知。

```ts
// 源码：packages/workflow/workflow-ptc/src/host.ts
this.runtime.run(this.runtime.resolve({
  program: ...,
  bindings: [{ global: 'workflowHost', functions: this.bindings() }],
  cwd,
  ...this.runtime.sandboxMode === undefined ? {} : { sandboxPolicy: this.policy },
  timeoutMs: null,
  signal: this.controller.signal,
}))
```

### workflow 的编排图

```text
workflow({ script, meta, args?, run_in_background? })
        |
        v
engine.start：校验 meta（数据，不求值）→ 宿主侧解析脚本 → 解析 provider → 解析上限
        |   失败即同步抛 WorkflowError，不发布运行
        v
WorkflowRun { id, meta, result(永不拒绝), cancel, dispose }   ← 调用方拥有，必须 dispose
        |
        v
PTC 进程（calling Session 的文件策略，timeoutMs: null）
  guest：node:vm 上下文 + 五个 helper
        |
        +-- phase('review')      → workflowHost.progress([{type:'phase'}])   → workflow/phase
        +-- log('checking a.ts') → workflowHost.progress([{type:'log'}])     → workflow/log
        |
        +-- agent('Review a.ts') ──► startChild ──► ctx.subagents.startActivation
        |        |                                      （delivery: 'caller'，不通知父模型）
        |        |◄── childResult(未落定就 await，落定带 output/stopReason/structured)
        |        └── disposeChild ──► 释放子代理直到静止
        |
        +-- parallel([...])   零参函数并发，await ALL —— 屏障
        |      每一项: 成功得值；子运行失败或阶段内异常 → null；致命 WorkflowError → 重抛
        |
        +-- pipeline(items, ...stages)  每项独立串过各阶段，无跨阶段屏障
        |      stage(prev, item, index)；阶段 throw 让**这一项**变 null 并跳过剩余阶段
        |
        +-- return <JSON>  → 跨 realm 物化（拒绝函数/符号/循环/稀疏数组/非有限数/嵌套 undefined）
        v
WorkflowResult { value, stopReason, error?, errorCode?, agentsStarted }
        |
        +--> tool-workflow：前台渲染 或 后台 job；顶层运行写四条持久记录
        +--> workflow/end（只带结果数据，刻意不带 value）
```

`parallel()` 与 `pipeline()` 的分工值得单独说：`parallel` 是**屏障**，只在某个阶段真的需要所有前序结果时才用；`pipeline` 让每一项独立地串过所有阶段，没有跨阶段屏障，多阶段工作应该优先用它。脚本可以混用两者 —— 常见形状是「先 `pipeline` 把 N 个文件各自处理，再用一次 `parallel` 对汇总结果做多角度复核」。

### 结果 schema 校验

`agent(prompt, { schema })` 的 schema 必须落在工具系统共享的**强制子集**内：对象根、`type`/`properties`/`required`/`additionalProperties`/`items`/`enum`/`const`/`oneOf`（恰好一个），以及 `description`/`title`/`default`/`examples` 这类注解。不支持或错位的关键字会被拒绝而不是被默默接受；消费者要求对象根时会先跑 `assertObjectJsonSchema`。这就是为什么 `agent()` 的 schema 报错是 `WorkflowError` 的 `UNSUPPORTED_SCHEMA`，而不是一次「子代理返回了奇怪的东西」。

一个实现细节保证这条校验无法被脚本绕过：`agent()` 的选项包从 realm 物化之后，用宿主的 `assertObjectJsonSchema` 检查，抛出的 `JsonSchemaError` 被包成 `WorkflowError`；失败发生在**起子代理之前**。于是「schema 写错」是一个脚本级致命错误，不是一次子代理失败。

## 13.11 文件策略与取消

引擎分别捕获调用 Session 的**有效工作目录**与**当前文件策略**。PTC 进程与该 workflow 起的每个子代理都保留捕获到的目录，即使父级之后改目录也不受影响。

围护有一个硬门槛：一个不提供围护的运行时**只**接受 `danger-full-access`；`read-only` 与 `workspace-write` 在运行之前就失败。这条检查在 `drive()` 里先于 `runtime.run` 执行，消息是「workflow runtime cannot enforce the <mode> file policy」。同样的门槛也存在于 PTC 工具面（注册表在无围护时会拒绝），但这里是引擎自己再检查一次。

取消的路径很短：外部 signal 或 `cancel(reason)` 立即 abort PTC 进程，并销毁待启动与已接受的全部 Activation；在取消之后才 ready 的子代理也会被销毁。Host 分开记录「待启动」与「已接受」，每个 Activation 的销毁都指向那次执行并被所有清理路径共享。取消**不**等 guest 确认 —— 与 PTC 的协作撤销不同，workflow 不等脚本回应。

`finally` 里的收尾顺序是：abort 控制器 → 销毁所有已发布子代理（这会释放绑定的等待）→ `while (pending.size > 0) await Promise.allSettled(...)`（因为待启动的子代理可能又发布新的）→ 再次 `disposeChild` 全部 → 清表 → 把仍然活着的成员以 `outcome: 'cancelled'` 合成结束事件。这解释了 `workflow/agent-end` 的合同：进程失败或取消时，结束事件是引擎**合成**的，每个已开始的调用在每条停止路径上都恰好有一条。

workflow 向 PTC 请求 `timeoutMs: null`，所以**没有**整体经过时间截止。仍然约束它的有三样：`syncTimeoutMs` 管脚本的初始同步片，调用方 signal 管取消（含外层工具截止），以及 PTC 的输出/控制上限。README 明说「一次运行可以一直活动到它完成、失败或被取消」。

## 13.12 失败与边界行为

**脚本超时**分三层，看到的消息不同。`syncTimeoutMs`（默认 5000）是 `vm.Script` 给脚本初始**同步片**的超时，一个跑不完的长同步循环会因此抛错。PTC 的整体预算对 workflow 是 `null`，所以「workflow 跑了一小时」不是超时，而是它还在跑。`run_code` 的 `timeoutMs` 默认 120000、上限 600000，超时消息区分「`execution timed out before code started`」（程序还没提交给就绪进程）与「`execution timed out during execution`」；超时结果保留已捕获输出。

**内存上限**是 V8 老生代（默认 512 MiB）。它管的是 JS 堆，不管原生分配、也不管后代进程；一个保持大量图片引用或反复格式化大对象的程序可能在「逻辑上」还没超预算就被堆限制打断，此时结果是 `worker-exit`。README 有一条容易忽略的警告：**格式化本身在输出记账之前分配内存** —— 完整格式化一个大对象或 TypedArray 可能远超出保留输出所需的量，而输出预算不约束这些临时分配。

**输出上限**是 `maxOutputBytes`（默认 64 MiB），它同时约束序列化日志与完成值/诊断。超限的行为是「保留前缀、丢弃后续、执行继续、置 `outputTruncated`」；必需完成值装不下则是 `output-limit` 失败。两个方向都不要混淆：截断不是失败，失败不会被诊断截断改变类型。

**工具调用失败**在 PTC 里有三种表象。嵌套工具抛错时，程序里的 `await tools.x(...)` 正常 reject，用户的 `try/catch` 可以接住 —— 但 `run_code` 的调用额度用尽例外：它通过 abort 路径终止整个程序，catch 接不住，保留状态丢弃。绑定名不存在（这一步没声明、或声明在固定之后被替换）报 `UNKNOWN_TOOL`，而且这一步既不会声明也不会派发它。审批被拒的标准形式是 `ApprovalError` 加 `APPROVAL_REJECTED`/`APPROVAL_CANCELLED`/`APPROVAL_UNAVAILABLE`，程序侧看到的是一次带 code 的拒绝而非静默失败。

**进程崩溃**分两种后果。进程早退、控制传输丢失、受管清理失败都是 `worker-exit`；控制 I/O 失败会保留传输诊断并附上观测到的进程退出状态。保留状态下，崩溃意味着变量丢失 —— 下一次调用建立空环境，而 README 要求「重获缺失变量与资源」，且明确「会话历史不恢复状态」。清理失败会阻塞复用直到 Host 释放成功。对于 workflow，进程失败让运行以 `stopReason: 'error'` 落定，`agentsStarted` 退化为 Host 观测计数，已开始的成员由引擎合成 `cancelled` 结束。

**结果 schema 校验失败**有三处。`agent()` 的 schema 越出强制子集在起子代理之前抛 `UNSUPPORTED_SCHEMA`（致命）；`meta` 不符合形状在发布运行之前抛 `META_INVALID`（致命）；脚本返回值不是无损 JSON 在物化时抛 `RESULT_UNSERIALIZABLE`（致命）。其余普通失败是**非致命**的：子代理以非 `completed` 落定、或某个 stage 抛普通错误，只让那一项变 `null`，脚本自己决定怎么处理。脚本作者需要知道这两类失败的区别 —— 一个 `if (result === null)` 只能处理后者。

**其它已记录的边界**：`per-call` 是一次性的，保留状态需要 `persistent-in-memory`（默认）或 Script 模式加 `scriptPersistence: true`，没有任何模式提供 yield/wait API；await 降级会放宽声明语义（被变换的程序里顶层 `let`/`const`/`class` 在运行前是可变且初始化为 `undefined`，原生 TDZ 不适用），顶层 `using` 被拒；scoped REPL 在调用开始时复制值，之后前一次代码的赋值不可见；脚本值可以跨 realm，`instanceof Array`/`instanceof Error` 可能为假，应改用 `Array.isArray` 与声明的绑定错误类；内存环境每个存活 owner 保留一个进程，空闲 owner 一直占着堆直到显式 release；镜像引用随进程存活，长捕获循环会累积引用。

## 13.13 要改这里从哪下手

**要加一种求值形态或改现有形态的语义**：改 `packages/ptc-runtime/ptc-runtime-node/src/evaluators/` 下的对应求值器，并在 `evaluators/index.ts` 的选择入口接上；形态本身的词汇在 `ptc-runtime` 的 `PtcProgramFormat`，加一种就是跨接缝与所有消费者的编译强制变更。如果只是调整配置默认值，改 `src/config.ts`，注意 README 记录的两个约束：`scriptPersistence: true` 只能配 `vm-script`，`replScoped: true` 只能配 `persistent-in-memory`，错配在加载时拒绝。

**要让一个新的宿主能力变成程序里的函数**：做一个 Consumer，构造 `PtcBindingNamespace` —— 选一个合法的 `global`（避开关键字与 `console`/`inspect`/`Image`）、把成员实现包成 `PtcBindingFunction`、保证参数与返回值无损 JSON、需要类型化拒绝时给 `errorClass`。不要试图让运行时认识你的领域概念：接缝刻意只传字符串键与 JSON 值。如果绑定要跨序列化边界，注意 provider 的 `maxMessageBytes` 与 `maxPendingCalls`。

**要改 PTC 的模型面**（schema、绑定生成、调用额度、错误投影）：那属于 `core/tool-registry-ptc`，第 5 章的范围。特别注意 `tool/ptc-dispatch` 与 `tools/ptc-dispatch-log` 这对机制：前者把子调用的**渲染后内容**记进 Session（让呈现可重建），后者允许监听者替换那份**日志副本**（例如溢出策略把超大文本换成预览加定位符）。程序本身拿到的值不受影响，模型两者都看不到 —— 这是「中间值不进上下文」原则在记录层的体现。

**要改 workflow 的脚本语义**（新 helper、组合子行为、上限）：guest 是生成产物，`src/guest-source.ts` 由 `scripts/gen-workflow-guest.ts` 从 `src/runtime.ts` 等源文件生成，所以改源文件再重生成，不要手改那份字符串。加一个新 helper 要同时改 `runtime.ts` 的 globals、`guest-types.ts` 的绑定契约、以及 `packages/workflow/tool-workflow` 里 schema 对 hook 的描述 —— 模型是照那份描述写脚本的。

**要改 workflow 的并发或额度**：`maxConcurrentAgents` 的槽逻辑在 `runtime.ts` 的 `acquireSlot`/`releaseSlot`（FIFO）；总上限在引擎的 `resolveMaxTotalAgents` 与 `agent()` 里的 `AGENT_CAP` 检查；但**真实并发**还受 Host 的 `maxActiveSubagents`（默认 8）与 PTC 的 `maxPendingCalls` 约束，调一层不会突破另一层。要放宽整棵树，得同时改子代理接缝的配置。

**要改持久记录或后台运行**：记录的四条事件声明在 `packages/workflow/tool-workflow/src/types.ts`，写入点在 `src/index.ts` 的 recorder；后台的实时行镜像在 `src/record.ts`（订阅 `workflow/phase`、`workflow/log` 与成员事件，按 `run.id` 路由进 job 的输出环）。改变记录形状要同步想清楚重放与 UI 派生：Web 的 `workflow-run` 节点只从这四个事件折叠，不读 `workflow/phase` 的逐行内容。

## 13.14 与相邻章节的关系

`ptc-runtime` 的接缝形状与第 11 章的 `ctx.fs` 是同一套做法：Service Definition 定义词汇与两段式（`resolve`/`run` 对应 `resolve`/各操作），Provider 拥有机制，Consumer 拥有模型面。区别在于 PTC 的 provider 本身就是一台进程编排器，所以它额外依赖 `sandbox`、`subprocess`（第 9、10 章）与文件策略（第 11 章）。`tool-registry-ptc` 的绑定生成与调度在第 5 章，`tool-workflow` 的持久记录依赖第 4 章的 Session 事件，`agent()` 与 `parallel()` 的容量依赖第 16 章的子代理接缝，后台运行依赖第 16 章的任务系统。这一章讲的是把这几块接起来的那层：一段模型写的代码，怎么能安全、有界、可诊断地驱动整个 harness。
