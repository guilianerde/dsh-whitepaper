# 第19章 Typert 类型图与 Remote API

Host 进程里跑着 Session、Agent、Workspace、终端、后台作业这些业务能力，而 Web 客户端在浏览器里运行，两者之间没有共享内存。Typert 要解决的问题是：让浏览器里的代码可以像调用本地方法一样调用 Host 能力，参数和返回值有编译期类型，运行时有严格校验，并且不必手写任何 wire 代码。本章覆盖 `typert/` 的四个包和 `api/` 的九个包：前者负责把类型变成可运行的契约，后者负责把契约变成真实的 RPC 与访问控制。

## 本章包清单

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `typert/protocol` | — | 1,805（8 文件） | 声明 `@Remote`/`@RemoteScope` 装饰器、Gateway 绑定、lookup/Context 声明与调用描述符 |
| `typert/generator` | — | 7,602（12 文件） | 构建期分析 TypeScript 类型图并产出 Host 与 Host-for-Client 两侧产物 |
| `typert/registry` | `ctx.typert` | 977（4 文件） | 运行期存放生成产物，并提供 lookup/Context/资源提供者注册表 |
| `typert/loader` | —（消费 `ctx.loader`、`ctx.typert`） | 507（1 文件） | 让每个挂载的 Loader 条目自动把自己的 `./typert` 产物注册进注册表 |
| `api/gateway` | `ctx.typertGateway`（Host）/ `ctx.remote`（Client） | 5,739（12 文件） | Host 分发器与 Client 端点：校验参数、解析对象、调用业务方法、承载流 |
| `api/remotes` | —（Host 注册事件源，Client 挂载贡献） | 479（4 文件） | 应用级 BFF：决定哪些 Host 能力与哪些 Host 事件对 Client 可见 |
| `api/remote-access` | `ctx.remoteAccess`（Host 与 Client 同名，两侧不同服务） | 1,073（7 文件） | 非 owner Peer 的方法级访问决策、列表过滤与每 Peer 访问快照 |
| `api/session-controller` | `ctx.sessionController` 等 | 9,729（44 文件） | Session 命令、历史读取、实时控制与 Agent/Session 身份策略 |
| `api/workspace-controller` | `ctx.workspaceController`、`ctx.directoryPickerController` | 1,963（10 文件） | Workspace 变更命令与可重连状态传输 |
| `api/workspace-files` | `ctx.workspaceFiles` | 1,714（10 文件） | 有界文件读取、目录列举、搜索与文件观察变更流 |
| `api/settings-controller` | `ctx.settingsController`、`ctx.credentialsController` | 461（3 文件） | 配置面与凭据引用的 Remote 命名空间 |
| `api/job-controller` | `ctx.jobController` | 997（8 文件） | 后台作业名册与单作业输出观察流、人工 kill |
| `api/terminal-controller` | `ctx.terminalController`、`ctx.webTerminals` | 2,857（16 文件） | Session 归属的交互式终端、屏幕恢复与 Remote 控制 |

## 19.1 一条调用要跨过哪些层

把链路从上到下摊开看，Typert 是四段式的：构建期生成类型图，运行期注册产物，Gateway 在 Host 侧还原调用，Client 侧再挂载成普通方法。下面这张图是本章的骨架，后面每一节都在解释其中一段。

```text
  [构建期]                       [Host 运行期]                     [Client 运行期]
  packages/*/*/src ──┐
                     │  WorkspaceAnalyzer（ts.Program）
                     ▼
              FaceModel + TypeGraph
                     │  FaceModelEmitter
                     ▼
   lib/typert.host.js        ──register──▶  ctx.typert            （registry）
   lib/typert.remote-client.js                    ▲
                     │                           │ lookups / contexts / resources
                     │                    ctx.typertGateway       （gateway）
                     │                           │  invoke / stream
                     │                    Connection /api + /api/remote.mux
                     │                           │
                     └──────$mount────────▶  ctx.remote.<namespace>（client 端点）

  一次 unary 调用的路径：
  ctx.remote.session.list(req)
    → connection.rpc.call('/api', 'session/list', { args })
      → POST /api/session/list（Connection 做 /api 信任检查）
        → Gateway 取描述符 → 校验 args → （非 owner）resolve 资源 + remoteAccess.decide()
          → lookup/Context 还原对象 → 调用业务 Service 方法 → 结果经 codec 编码返回
```

图里两条通道必须区分清楚：**unary 调用**走 Connection 的 `/api` 路由，一问一答；**流**走 Gateway 独占的 `/api/remote.mux` WebSocket，同一条逻辑流还可以带 Client→Host 的上行帧。`api/remotes` 不拥有任何传输，它只决定“选哪些”。

## 19.2 `typert/protocol` — 描述符、绑定与三类声明

- **一句话职责**：定义 Host 方法如何被标记为 Remote、Service 如何绑定到 wire 命名空间，以及 Host 对象与 scoped Context 如何映射到 wire 身份。
- **规模**：源码 1,805 行，8 个源文件；`src/types.ts` 957 行承载协议类型，`src/index.ts` 488 行承载装饰器与绑定。
- **关键文件**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | `@Remote`/`@RemoteScope`、`bindTypertRemote`、`TypertRemoteService`、原型上的版本化描述符 |
| `src/types.ts` | `InvocationDescriptor`、`TypertLookupMap`、`TypertContextMap`、`PrincipalMap`、`PeerScope`、`RemoteInvocation`、`TypertRegistryContract` 等 |
| `src/remote-info.ts` | 用调用方提供的 Zod 惰性组装生成的 Remote 定义，不引入运行期依赖 |
| `src/remote-access.ts`、`src/json-value.ts`、`src/remote-error.ts` | 资源类型、无损 JSON 校验、唯一的 Remote 失败类 |

### 装饰器只是“标记”，不是“实现”

`@Remote` 和 `@RemoteScope` 用标准 decorator 语法把方法名、导出名、`mode: 'stream'`、`resources` readers 写进一个版本化描述符，挂在类的原型上。真正严格的类型反射（参数类型、schema、lookup wire 字段）是 Typert 编译器的职责，不在运行期做。因此源码模式下 Host 也能跑：装饰器初始化器仍然记录标记，`TypertRemoteService` 或 `bindTypertRemote()` 提供显式的 Service 绑定，Gateway 据此构造一个较弱的临时描述符，不需要启动 `ts.Program`。

源码：`packages/typert/protocol/src/index.ts`

```ts
export abstract class TypertRemoteService<out T = never> extends Service<T> {
  readonly typertRemote: TypertGatewayBinding<this>
  protected constructor(ctx: Context, serviceKey: string, options: TypertGatewayBindingOptions = {}) {
    super(ctx, serviceKey)
    this.typertRemote = bindTypertRemote(this, this.name, options)
  }
}
```

已有其他基类的 Service 不能继承 `TypertRemoteService`，于是协议另外导出 `bindTypertRemote(service, serviceKey, options?)`，两者都产生一个冻结、可被检查的绑定对象，不依赖编译器往构造函数里注入符号。默认 wire 命名空间等于 Cordis service key；`options.namespace` 可以改名，典型用法是 `super(ctx, 'sessionController', { namespace: 'session' })`。

读取标记的入口是 `remoteMethods(service)`：它只读原型上的自有属性 `@deepseek-ai/dsh-typert-protocol/remote-methods`，遇到不认识的 `version` 直接抛错，而不是降级解析：

源码：`packages/typert/protocol/src/index.ts`

```ts
function readRemoteMethodDescriptor(prototype: object): RemoteMethodDescriptorV1 | undefined {
  const property = Object.getOwnPropertyDescriptor(prototype, REMOTE_METHOD_DESCRIPTOR)
  if (property === undefined) return undefined
  const descriptor: unknown = property.value
  if (descriptor === null || typeof descriptor !== 'object') throw new TypeError('typert-protocol: Remote method descriptor must be an object')
  const version: unknown = Reflect.get(descriptor, 'version')
  if (version !== 1) throw new TypeError(`typert-protocol: unsupported Remote method descriptor version ${String(version)}`)
  ...
}
```

装饰器在装饰期就做基础校验：私有方法、静态方法、非字符串方法名一律抛 `TypeError`；`resources` 的每个 reader 必须是函数，空对象也抛错。把错误放在装饰期而不是首次调用期，是为了让配置错误在进程启动时就暴露。

### lookup 与 Context：两个可合并的空 map

Host 对象（`Agent`、`Session`、Workspace 类实例）不能直接跨 wire。业务包通过声明合并往两个空 map 里加条目：`TypertLookupMap` 把一个 Host 对象类型关联到一个 wire 身份类型，`TypertContextMap` 把一个 scoped Context 种类关联到一个 wire 身份。生成器读这些键名写进描述符，运行期提供者提供真正的解析行为。`core/agent` 就声明了 `agent: TypertLookup<Agent, SessionId>` 与同名的 Context 条目，`core/session` 声明了 `session: TypertLookup<Session, SessionId>`。

源码：`packages/core/agent/src/types.ts`

```ts
declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertLookupMap {
    agent: TypertLookup<Agent, SessionId>
  }
  interface TypertContextMap {
    agent: TypertContext<SessionId>
  }
}
```

`InvocationDescriptor` 是这套声明的落点：`service`、`namespace`、`method`、可选 `implementation`（导出名是别名时指向真实成员）、`mode`、`invocation`（`direct` 或 `context`）、有序 `parameters`（每个带 `name`、`wire`、`source: 'json' | 'lookup'`、`codec`）、可选 `uplink` codec、可选 `cancellation`、`result` codec。它是本地反射，不是 wire 消息；wire 上只有端点名和具名 `args`。取消信号是带外载体，注入在业务参数之后，不进入 `args`。

### Peer 与 Principal

每个调用都必须指名它代表哪个 Peer，Gateway 从不补默认值。`PeerScope` 带 `id`、连接生命周期的 `ctx`、创建时固定且无法由任何 wire 字段设置的 `principal`、Peer 销毁时中止的 `signal`，以及 `interactions: 'answer' | 'none'`。`PrincipalMap` 是可合并的调用者身份 map，内置条目只有 `owner: { kind: 'owner' }`；授权层只读 `Principal`，不读业务对象。协议还导出 `principalOf`，供业务方法读取当前调用者。

## 19.3 `typert/generator` — 构建期把类型图变成产物

- **一句话职责**：分析 TypeScript 工程，产出与编译器无关的模型，再由模型驱动地发射运行时产物。
- **规模**：源码 7,602 行，12 个源文件；`src/analyzer.ts` 3,475 行，`src/emitter.ts` 1,234 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/analyzer.ts` | `WorkspaceAnalyzer`：face 程序、check/write 模式、批量分析、包发现、源码索引 |
| `src/model.ts` | 与编译器无关的模型类型（`FaceModel`、`TypeGraph`） |
| `src/emitter.ts` | `FaceModelEmitter`：Zod schema 与声明发射、Remote 声明 |
| `src/workspace.ts` | `WorkspaceTypertGenerator`：发现、生成、校验 `package.json` 导出与文件清单 |
| `src/tsdown-plugin.ts` | tsdown 面：先在依赖里降级标准装饰器，再发射产物 |
| `src/artifact-files.ts` | 插件与无打包器生成共用的产物写入器 |

### 一个不肯妥协的分离

生成器的核心决定是“提取”与“发射”解耦：分析器从 tsconfig aggregate 播种的 Program 里读出 `FaceModel` 和 `TypeGraph`，发射器只吃模型，永远拿不到编译器节点。这样 emitter 可以被单测直接喂模型，也能保证同一份模型在不同构建路径下写出同样的字节。模型保留声明身份、泛型参数与应用、显式继承、条件类型与映射类型、import attributes、abstract 修饰符和源码 JSDoc，排除构造函数、静态成员与非公开成员。

Host 与 Client 是两个独立的 TypeScript Program。跨包边界只由 `package.json#exports` 标记，跨 face 的边只允许 import/re-export；如果相对 import 解析到另一个包里，分析直接失败。`check` 模式会在语法/语义诊断、缺失公开注解、跨包私有引用、无法无损保留的声明合并上失败；`write` 模式插入 checker 推导的注解，然后返回一个干净的 check 模型。

### 产物落在 `lib/`，不落在 `src/`

每个贡献包把产物写进自己的 `lib/` 目录。这是刻意的：源码树保持只有源码，产物由构建产生。

| 文件 | 消费方 | 内容 |
|---|---|---|
| `typert.host.js` | Host Loader | Host 面运行期反射、严格调用描述符、schema 注册值 |
| `typert.host.d.ts` | Host 类型系统 | Host 面的生成声明 |
| `typert.remote-client.js` | `api/remotes` | 可挂载的 `TypertRemoteContribution`，含严格描述符与运行期 codec |
| `typert.remote-client.d.ts` | Client 类型系统 | `TypertRemoteNamespaceMap`/`TypertRemoteScopeMap` 的声明合并 |
| `typert.remote-client.d.ts.map` | 编辑器 | 把生成属性映射回 Host 里的 `@Remote` 方法 |

`WorkspaceTypertGenerator` 会校验贡献包的 `package.json`：`./typert` 和可选 `./client/typert`（有 Remote 方法时还要 `./remote`）必须指向确切的产物文件，`files` 清单必须包含它们。缺一个就构建失败，而不是产出一个装不上的包。

### 发射出来的元数据长什么样

每个端点写一个静态 `TypertRemoteMethodSpec`，再用纯函数 `createTypertRemoteInfo` 加上产物自己 import 的 Zod 运行期构造实例。生成声明里 `TYPERT` 是 `unknown`，贡献包因此从不依赖运行期注册表。消费侧的 `./remote` 产物保留默认导出和 `TYPERT_REMOTE`，`TYPERT_REMOTE.methods` 的条目与 `TYPERT_REMOTE.descriptors` 里的直接描述符是同一个对象。没有第二个 `REMOTE_METHODS` 导出，也没有嵌套的 `metadata`。

每个参数 spec 同时含 `codec` 与 `strictCodec`，来自同一份 checker 解析出的类型模型。`method.input()` 选普通 codec（声明的对象接受并剥离未知字段），`method.input({ strict: true })` 选递归闭合的声明对象，两者对具名参数信封都拒绝多余参数。`result` 只有一份普通 codec。工具投影只瞄准 `@deepseek-ai/dsh-tools` 在工具参数、工具输出和生成的 PTC SDK 上强制的那个 JSON Schema 子集，超出的类型被告知而不是被弱化投影。

流方法的返回类型可以是 `Iterable<Out>`、`AsyncIterable<Out>` 或协议的 `RemoteStream<Out, In>`；第二个类型参数不是 `never` 时才产生 `uplink` codec，Client 签名返回 `RemoteStreamHandle<Out, In>`。

## 19.4 `typert/registry` — 运行期的产物仓库

- **一句话职责**：让生成产物在运行期可查询，并提供 lookup、Context、资源三类提供者注册表。
- **规模**：源码 977 行，4 个源文件；`src/service.ts` 817 行。
- **关键机制**：

`ctx.typert` 的类型是 `TypertRegistryContract`，内含五个子注册表：`local`（当前环境的调用定义，含 `hasSeen()` 历史）、`remotes`（调用方 fiber 里挂载的贡献）、`lookups`（lookup 提供者与组合级 resolver 覆盖）、`contexts`（Host Context 提供者与 Client Context 绑定器）、`resources`（每类资源的默认字段或 resolver）。`src/index.ts` 通过声明合并把 `register`/`get`/`resolve`/`list`/`getPackage`/`listPackages`/`toJSONSchema` 加进 `TypertRegistryContract`。

源码：`packages/typert/registry/src/service.ts`

```ts
register(contribution: TypertContribution): TypertDisposer {
  const packageRecord = this.validatePackage(contribution)
  const schemaRecords = this.validateSchemas(contribution)
  const invocations = contribution.invocations
  ...
}
```

一次注册是一个原子的、fiber 拥有的提交：先校验包面身份、schema 与调用描述符，全部通过后在一次 Cordis effect 下整批写入，返回的 disposer 正好撤回这一批。重复的包面身份、schema key、调用 id 或端点在提交前就拒绝整批，不会留下半份状态。

键是稳定的：反射用 `<package>#<face>`，schema 用 `<package>#<name>`，端点用 `<namespace>/<method>`。校验拒绝名字里带 `#`、wire 名字不合 RPC 段语法、重复键，以及生命周期内改变 wire 声明的 lookup 定义。schema 第一次读取时物化一个进程域实例并缓存；`resolve()` 区分“键格式错”“包不存在”“包存在但没贡献这个名字”三种错误。`toJSONSchema()` 每次返回新文档，不缓存投影。

## 19.5 `typert/loader` — 挂载即注册

- **一句话职责**：Loader 条目挂载时，若其包 `package.json` 导出 `./typert`，自动把 Host 面产物注册进注册表，并在条目卸载时撤回。
- **规模**：源码 507 行，1 个源文件。
- **关键机制**：

插件是一个增量扫描器：每个 Cordis `internal/plugin` 事件把 fiber 的条目名标脏，一个微任务 flush 把脏名字与当前 Loader 条目对账；激活期先用所有当前条目播种同一个脏集合。没有 `./typert` 导出的包被静默跳过，所以把插件加进任何组合都是安全的。嵌套在其他 Loader 条目之后的插件，其 fiber 没有可解析的包说明符，需要显式的 `packages` 配置项。

`validateTypertManifest()` 在产物进入类型化注册表之前检查：manifest 必须声明导出包名、`face` 为 `host`、携带 schema 工厂、反射记录形状正确；调用描述符要求严格 codec 带工厂；直接方法的 `input` 与 `invoke` 必须可调用。校验只检查已提供的静态投影数据，**不会**调用 input 选择器、parser 工厂或投影 getter。

值得注意的是缓存语义：解析结论（说明符可解析、导出存在）与已导入的 manifest 按包名缓存且永不过期。一个进程中期才加上 `./typert` 导出的包，必须重启才会被注册。

## 19.6 `api/gateway` — Host 分发与 Client 端点

- **一句话职责**：Host 侧把解码后的请求还原成对活 Service 的调用，Client 侧把生成的描述符挂载成普通方法并发起调用。
- **规模**：源码 5,739 行，12 个源文件；Host 入口 `src/index.ts` 1,726 行，Client 入口 `src/client/index.ts` 896 行。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | 活体 Remote 分发：解析描述符、校验参数、解析对象、调用服务 |
| `src/client/index.ts` | Client 投影：安装 `remote.<namespace>` 服务，不做 Proxy |
| `src/stream-server.ts`、`src/client/stream-client.ts` | 多路复用 Remote 流的 Host/Client 拥有者 |
| `src/stream-protocol.ts` | 流与 `$events/result` 的 wire 消息 |
| `src/access.ts` | 非 owner 调用的资源解析 |
| `src/remote-error-codes.ts` | 合并进共享 Remote 失败词表的 `gateway/*` 码 |

### Host：每次调用都重新解析

`ctx.typertGateway.invoke()` 不复用业务对象缓存：每次调用都从当前注册表解析描述符与活 Service，校验 `args` 的字段与描述符完全匹配，解析 lookup 或 Context 身份，再调用绑定指向的公开方法。严格模式从 `ctx.typert.local` 读生成描述符；lookup 参数用 `ctx.typert.lookups` 当前生效的 resolver（业务包注册稳定声明与默认策略，Host 组合可以用 effect 作用域的 `configure()` 覆盖解析行为而不改参数名、wire 字段或类型符号）。

源码：`packages/api/gateway/src/types.ts`

```ts
interface TypertGateway {
  readonly wireStream: TypertGatewayWireStream
  hasLiveClient(): boolean
  getPendingRemoteEvents(): readonly PendingRemoteEventInfo[]
  registerRemoteEvents(source: TypertRemoteEventSource, host: RemoteEventHostInfo): () => Promise<void>
  invoke(request: InvokeRemoteRequest): Promise<unknown>
  stream(request: InvokeRemoteRequest): Promise<AsyncIterable<unknown>>
}
```

错误词汇是一个封闭联合，共 21 个 `gateway/*` 码（节选如下），覆盖分发、绑定、提供者、lookup、Context、参数、codec 与上行：

源码：`packages/api/gateway/src/types.ts`

```ts
export type TypertGatewayErrorCode =
  | 'gateway/ambiguous-endpoint' | 'gateway/arguments-invalid' | 'gateway/binding-invalid'
  | 'gateway/context-unavailable' | 'gateway/definition-unavailable' | 'gateway/input-invalid'
  | 'gateway/interactions-forbidden' | 'gateway/lookup-unavailable' | 'gateway/method-unavailable'
  | 'gateway/peer-disposed' | 'gateway/protocol' | 'gateway/result-invalid'
  | 'gateway/signature-invalid' | 'gateway/uplink-overflow'
```

`TypertGatewayError` 是 `RemoteError` 的子类，所以 RPC 适配器会把任何结构上可识别的 `RemoteError` 连同 code 与 details 一起透传，只把无法识别的异常折成 `gateway/internal`。反过来，resolver 出于策略原因拒绝（冷恢复失败、所有权栅栏）时抛它自己选的 `RemoteError`，那个 code 原样到达调用方。

### 流与上行

`@Remote({ mode: 'stream' })` 的方法返回 `Iterable`/`AsyncIterable`/`RemoteStream<Out, In>`，Gateway 把每个 yield 出来的项通过 `/api/remote.mux` 送下去。Client 的生成方法返回 `RemoteStreamHandle<Out, In>`：`send(item)` 排队上行帧（流打开后发送），`end()` 半关闭上行，`dispose()` 发 `cancel` 并安静结束下行；提前 `break` 等价于 dispose。

Host 侧在方法里用 `this.ctx.invocation` 读这次调用：`request`、`service`、`peer`、`signal`、`uplink()`。参数列表里没有任何一个是为它准备的——Gateway 从一个携带 `RemoteInvocation` 的 Context 推导出接收者。

上行的边界值是具体的：每个逻辑流最多缓冲 `streamInboxBytes`（默认 262144）字节的上行帧，超出以 `gateway/uplink-overflow` 失败整条流；`end` 之后再发一项以 `gateway/protocol` 失败；被 codec 拒绝的一项以 `gateway/input-invalid`（field `uplink`）失败。三种情况都**不关闭 socket**。下行项是 Host 自己产出的值，不经检查直接通过。

`$events` 是 Gateway 保留的内部逻辑端点，承载应用选定的 Cordis 事件转发。它的上行在打开时就返回，所以给它的 `item` 帧被直接丢弃而不是缓冲。

### Client：具体方法，不是 Proxy

`ctx.remote.$mount()` 校验并注册一个生成的 Host-for-Client 贡献，然后为调用方 fiber 安装具体的直接方法与 scoped 方法。每个命名空间都是一个被追踪的 `remote.<namespace>` 子 Service，最后一个方法撤回后该命名空间卸载。重复端点、命名空间冲突、没有严格生成 codec 的 Client 侧字段，统统在方法变成可调用之前失败。

unary 调用检查位置参数个数，构造描述符要求的具名 `args`，通过 `ctx.connection.rpc.call('/api', endpoint, ...)` 发出，**不在 Client 侧执行 schema**——Host 会在业务调用之前校验收到的 wire 字段。这是有意的分工：校验只在真正执行代码的一侧做。

## 19.7 `api/remotes` — 应用选哪些能力

- **一句话职责**：把应用选择的 Host 能力投影成生成的 Remote 贡献与一个独立的事件源，Client 只依赖这个门面而不是 Gateway 实现。
- **规模**：源码 479 行，4 个源文件。

Host 入口拥有转发事件的选择，并把应用事件源注册给 API Gateway；Client 入口把选中的 `/remote` 产物作为运行期值 import，通过 `ctx.remote.$mount()` 逐个挂载，并再导出它们的声明合并。Client 业务包依赖这个门面，而不是 `dsh-api-gateway` 的具体实现，也不逐个 import 各业务包的 Remote 运行期入口。

转发事件的唯一权威是 `src/remote-events.ts` 里的 `API_REMOTE_FORWARDED_EVENTS`，它同时是 Host 转发循环和 `ctx.remote.$on` 合法键集合的声明来源；类型只需要从它派生，不必复制一份。

源码：`packages/api/remotes/src/remote-events.ts`

```ts
export const API_REMOTE_FORWARDED_EVENTS = [
  { event: 'agent-preset/selected', mode: 'emit' },
  { event: 'approval/request', mode: 'waterfall' },
  { event: 'commands/change', mode: 'emit' },
  { event: 'permission-presets/catalog-changed', mode: 'emit' },
  { event: 'user-questions/request', mode: 'waterfall' },
] as const satisfies readonly TypertForwardableEventEntry[]
```

（节选；完整数组共 31 项。）

每条 `emit` 条目可以声明 `resources` readers，按 `TypertResourceMap` 的 kind 键入、用事件自己的参数做参数，例如 `api-session/added` 上的 `resources: { session: summary => summary.sessionId }`。Host 侧把它们原样挂到每个转发帧上，Gateway 只把通知发给在其资源上通过访问控制的非 owner Peer；没有 `resources` 的通知触碰内置的 `global` 资源。一个通知只指一个资源身份或不指——集合变化走 follow 流，不走通知。

Host 侧为每个 Client 流注册一套独立的 allowlist 监听器与队列。普通事件的非 JSON 参数在入队前被拒；waterfall 只投影顶层 Agent 身份与 JSON 请求字段，Client 的返回值也必须是无损 JSON，`next()` 委派给下一个 Host 监听器。每个 scoped waterfall 请求必须把被路由的 Agent 直接带在 `request.agent` 上。

## 19.8 `api/remote-access` — 非 owner 能调什么

- **一句话职责**：决定非 owner Peer 能调用哪些 Remote 方法、能收到哪些转发事件，并过滤列表结果、向每个 Peer 推送自己的访问快照。
- **规模**：源码 1,073 行，7 个源文件；`src/index.ts` 423 行。
- **关键机制**：

业务包定义角色（`{ name, resource, actions }`，一个角色是一类资源上的动作集合），并为每一种非 owner principal kind 注册一个策略，策略把角色绑定到资源。绑定是 `{ role, resource, condition? }`。策略同步地、从自己内存里的状态回答 `bindings(principal)` 和可选的 `explain(request)`。

源码：`packages/api/remote-access/src/index.ts`

```ts
decide(request: RemoteAccessRequest<Principal>): RemoteAccessDecision {
  const { principal, action } = request
  if (principal.kind === 'owner' || action === FOLLOW_ACTION) return ALLOW
  ...
}
```

允许的判定是逐资源合取：只有当**每个**被解析出的资源上，某个绑定指名了那个资源、其角色列出了该动作、且没有条件或条件允许时，请求才被允许。资源互相独立：`global` 上的授权不蕴含任何其他资源上的权限。条件接收 `{ action, resource, args? }`，只在资源与角色都匹配的绑定上运行；事件、快照、列表过滤没有 `args`。`bindings()` 每次 `decide()` 调一次、每次 `allows()` 检查调一次、每次快照计算调一次，跨决策从不缓存——时间相关的状态因此对下一次调用立即生效。

角色是资源相关的，所以 `global` 角色只覆盖不指名资源的调用。把某个动作放进 `global` 角色，等于允许 principal 在不指名资源的任何调用上用它。这个细节在写策略时最容易出错。

快照方面，服务通过 `webserver/index-inject` 往每个渲染的页面注入一个名为 `REMOTE_ACCESS_SNAPSHOT_KEY`（值 `__DSH_REMOTE_ACCESS__`）的 `global` 行，内容是 `snapshotFor(peer.principal)`。owner 的页面以 `{ type: 'baseline', owner: true }` 打开；为非 owner Peer 渲染的页面（例如在 owner Host 上渲染的 LiveShare 观看页）以那个观看者自己的授权打开。Client 入口挂载时读这个 global。

`follow(signal)` 是 `remoteAccess/follow` 流：先一帧 `baseline`，之后 `upsert` 与 `remove`。service 卸载或 signal 中止时流结束，所以重载后的 service 让每个读者从新的 baseline 开始。

## 19.9 `api/session-controller` — 身份策略的归属地

- **一句话职责**：拥有 Session 命令、历史读取、实时控制状态，以及其它命名空间共用的 Agent/Session 身份策略。
- **规模**：源码 9,729 行，44 个源文件。它是 `api/` 里最大的包，也是唯一拥有 lookup 解析策略的包。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | Session Remote 拥有者：冷读、显式 Agent 命令、实时控制状态 |
| `src/client/sessions/session.ts`（1,101 行） | Client 侧一个 Session 的完整句柄 |
| `src/client/sessions/manager.ts`、`service.ts` | Host 目录、持久投影缓存、精确代际的所有权 |
| `src/commands.ts` | 每个 Remote 方法显式声明激活策略的 Session 命令 |
| `src/history/listener.ts` | 被动的按 Session 流；订阅从不获取 observation |
| `src/state/controller.ts` | 被动 Session 状态、合并观察、静默等待 |

### 三个命名空间，一个身份策略

`SessionController` 用 `super(ctx, 'sessionController', { namespace: 'session' })` 注册，同包另外两个类分别提供 `skills`（`sessionSkillCatalog`）与 `fileReferences`（`sessionFileReferences`）命名空间。`api/remotes` 只负责挂载它们，激活策略留在本包。

它同时为 `typert` 的 `agent` 与 `session` lookup 提供标准 resolver 语义：复用活着的 Agent，自动恢复普通的冷 Session，对并发恢复去重，并拒绝由 subagent 路由拥有的身份；`session` lookup 返回那个 Agent 的 Session。恢复失败与所有权栅栏抛出带自己 code 的 `RemoteError`（`session/not-found`、`session/agent-busy`），Gateway 原样把它编码到 wire，只有未分类的抛出才折成 `gateway/internal`。

### 每个端点都要声明资源

包注入 `remoteAccess`，并通过 `typert.resources` 为 `session` 资源类注册默认 resolver：读一个具名的 `sessionId` 参数，否则读第一个对象参数的 `sessionId` 或 `address`；无关的字符串参数不指任何 Session。同时含 `sessionId` 与 `address` 的对象即使指向同一个 Session 也算无效。

排查一下哪些端点读哪个资源很值得记住：

| 端点组 | 读的资源 |
|---|---|
| `session/events`、`session/page`、`session/observeEvent`、`session/follow` | 从 `address.sessionId` 或 `address.childSessionId` 读 Session |
| `session/projections`、`session/observeProjections`、`session/state`、`session/observeState`、`session/wait` | 从 `request.sessionId` 读这个 Session |
| `session/list`、`session/search`、`session/control` | 不读资源，触碰 `global` |

后一组对非 owner 还要多一道：`list` 只返回 `allows()` 允许的行，`search` 只返回允许的命中，`control` 只返回允许的 baseline 与投影帧，所以那个动作同时要出现在 `session` 角色里。owner 的结果不过滤。

`session/prompt` 在 Remote 方法里构造持久的 `user-rpc` 消息源，只对非 owner 记录 `principal`（通过 `principalOf(this.ctx.invocation)` 读）；没有 `principal` 的源属于 owner。

## 19.10 其余五个 controller

它们结构相似：Host 侧拥有 `<namespace>`，Client 侧提供一个无 React 的状态模型，并各自通过 `typert.resources` 声明一种资源 kind。差异在各自承载的业务事实。

| 包 | 资源 kind 与默认解析 | 观察重点 |
|---|---|---|
| `api/workspace-controller` | `workspace`，默认字段 `workspaceId` | `follow()` 先完整 baseline 再发有序 `upsert`/`remove`/`order`/`archived`/`pinned`；重连换一代 baseline，消费者不依赖“恰好收到每一帧”；archive 时若有运行中工作，`workspace/session-active` 的 details 按 family（`turn`、`subagent`、`job`、`schedule`）列出 |
| `api/workspace-files` | `workspaceFileScope` lookup（Session id → workspace 根，不加载事件体、不激活 Agent） | `read` 按行分页、`readBytes` 取有界字节、`list` 只列直接子项、`search` 用打包的 ripgrep、`changes` 观察文件或目录直接项的失效；方法一律带 Session 身份，Client 从不自己命名根 |
| `api/settings-controller` | 无（凭据面用引用语法守卫） | `settings.describe()` 一律 `redactSecrets: true`；`update`/`replace`/`mutate` 暴露三种写操作并返回新的脱敏视图；`credentials.describe(refs)` 最多 64 个名字，字段逐字段拷贝，provider 多返回的字段不会变宽 |
| `api/job-controller` | 无（registry 的 owner fence 是唯一访问规则） | `job.list` 按会话可见集合整体替换，`job.follow` 从绝对字节偏移发保留输出；两者都不触碰模型的消费游标；`job.kill` 的 reason 是 `cancelled by the user`，且这是**人**的 kill，不是模型的 |
| `api/terminal-controller` | Session 身份逐操作 | `remote.terminal` 暴露 `environment`/`shells`/`list`/`watch`/`create`/`retain`/`attach`/`rename`/`close`；列目录读已保留的 Host 终端，只看离线 Session 不会激活 Agent；用户终端按执行环境的系统用户权限运行，与 Agent 的 sandbox 模式无关 |

`job-controller` 有一个值得单独记的细节：Client 侧插件在自己 context 还当前时解析 Gateway 的流工厂与 `job` 命名空间，因为流的（重）打开发生在调用方栈上，那些动态 context 并没有声明 `remote.job`。

## 19.11 失败与边界行为

**版本与描述符**。协议描述符带 `version: 1`，读到别的版本直接抛 `TypeError`。Gateway 不会把一个无法解析的严格端点悄悄降级成 SRC 推断——一个被热卸载的严格端点不会“变弱但还能用”。这条规则的意义是：热卸载不能降低校验强度。

**参数与资源**。`args` 字段必须与描述符完全匹配，否则 `gateway/input-invalid`。资源解析失败（reader 抛错、返回空列表、身份不是非空字符串）时 Gateway 以 `resource-invalid` 拒绝，**根本不去问 `decide()`**。`decide()` 拒绝时抛 `remote-access/denied`，details 是 `{ action, reason }`，`reason` 取值 `resource-invalid`、`no-allow`、`policy-failed` 或条件/`explain()` 自己给出的原因。被拒的调用在激活任何 Session 之前就失败了。

**Peer 生命周期**。每个调用与流都必须指名 Peer，Gateway 从不默认。已销毁的 Peer 在 unary、流、`$events`、`$events/result` 上一律以 `gateway/peer-disposed` 拒绝，wire 路径在读 payload 之前就检查。非 owner 的 `$events` 流永远收不到它能回答的 scoped waterfall，否则 `gateway/interactions-forbidden`；只有 owner Peer 接收转发 waterfall 并且可以回答。

**流的三种中止**。上行缓冲溢出 `gateway/uplink-overflow`；`end` 之后仍发项 `gateway/protocol`；codec 拒绝某一项 `gateway/input-invalid`。三者都只失败这条逻辑流，不关 socket。Peer 销毁会中止流的 `signal`，流以 `gateway/cancelled` 结束；已经在跑的 unary 调用不会被取消。

**转发事件的丢弃**。非 owner 被拒的转发事件对该流而言是**静默丢弃**的，不构造 error，也不裁剪 payload——整帧到达或整帧不到。一个声明了资源但 reader 返回 `undefined` 的事件，其资源解析无效，因此不会送给任何非 owner，也不经过 `decide()`。

**快照与列表过滤的盲点**。快照与列表过滤的决策不带调用参数，所以一个靠 `args` 细化的条件可能拒绝一次快照显示为允许的调用。资源 readers 与自动解析必须覆盖方法真正碰到的每一个资源；调用没指名的资源不会被检查。默认资源解析按 wire 字段名匹配，给方法加一个与已注册 kind 同名的字段，就会给这次调用加上那个资源。

**精确 Fetch 路由绕过 Gateway**。精确的 Connection Fetch 路由不经过 Gateway，共享 Fetch handler 对每个非 owner Peer 返回 403，直到每个路由声明自己的访问规则。

**注册表与 Loader**。注册表整批拒绝重复键；Loader 的解析结论永久缓存，进程中期新增 `./typert` 导出需要重启；一个已挂载条目里的坏产物会让激活大声失败，更晚的失败按包记录日志而不阻止其他包注册。

**Client 侧卸载**。撤回一个贡献会同时移除描述符与方法、中止在飞的调用与流，并让外部代码保留的旧方法句柄在后续调用上拒绝。

## 19.12 要改这里从哪下手

**新增一个可被浏览器调用的 Host 能力。** 在业务包里让 Service 继承 `TypertRemoteService`（或已有基类时用 `bindTypertRemote`），给公开实例方法加 `@Remote('name')`；方法参数必须是有名字的简单标识符，类型要 JSON 可表示，复杂对象得先在 `TypertLookupMap` 里声明并发运行期 provider。然后到 `api/remotes` 的 Client 入口加一条 `/remote` 值 import 与 `$mount`——能力集是构建期显式选择的，Client 不会在运行期发现 Host 的新服务。改完跑一遍有序的 lib 构建，让 Host 先产出严格契约，Client 再编译打包。

**只改方法体、不动签名。** 不需要重新生成 Typert 产物。一旦动了装饰器、导出名、命名空间、参数、返回值、lookup、Context 或取消签名，就必须重跑完整构建。

**新增一个转发事件。** 只在 `packages/api/remotes/src/remote-events.ts` 里加一条：类型投影、Client 的 `$on` 键面、Host 转发循环全部从这一个数组派生。若是 `emit`，考虑是否要声明 `resources` readers；不声明就落 `global`，非 owner 只有拿到 `global` 角色才能收到。

**新增一种资源 kind 或一条访问策略。** 拥有该身份类型的包在 `TypertResourceMap` 里声明 kind，并在 `typert.resources` 里注册 `{ field }` 或 `{ resolve }`（只能二选一，重复注册抛错，`global` 保留）。业务包再为非 owner principal kind 调用 `registerPolicy(kind, policy)`；授权、撤销、模式变化、过期都要调 `invalidate()`，否则快照不会重算。

**排查一次 `remote-access/denied`。** 先看 details 里的 `reason`：`resource-invalid` 是 Gateway 在问 `decide()` 之前就给出的，问题在 reader；`no-allow` 是策略里没有任何绑定允许该动作；`policy-failed` 是 `bindings()`、条件或 `explain()` 抛了，日志里每个策略在每次 `invalidate()` 之后只报第一次失败。
