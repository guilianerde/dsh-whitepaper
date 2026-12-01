# 第3章 Cordis 插件框架：dsh 的地基

## 为什么把框架放在正文第三章

如果跳过这一章，后面每一章都会卡在同一个问题上：为什么一个包只要写个 `Service` 子类就自动出现在 `ctx` 上？为什么卸载插件时注册的工具会消失？为什么两个插件不写加载顺序却能正确启动？

答案是 Cordis。它是 dsh 的框架层，源码以**内置副本**的形式放在 `vendor/` 下，共 12 个包。这一章按“框架包逐个拆 + 核心机制讲透”的顺序走。

一个前提：`vendor/` 下的代码不是 dsh 原创，是从上游 Cordis 仓库带过来的源码副本，用 `@deepseek-ai` 作用域重新发布，并附一份逐条的本地修改日志。读读法不同于读 `packages/`：先把上游语义搞清楚，再看 dsh 改了哪里。

## vendor 全景

```text
vendor/
  cordis/            框架核心：Context、Service、Fiber、Events、Registry、Reflect、Logger
  schemastery/       类型驱动的 schema 校验器（配置校验的主力）
  cosmokit/          通用小工具（deepEqual、defineProperty、Binary…）
  loader/            插件加载器：把 Entry 声明变成运行中的插件树
  include/           YAML 配置文件读取与 patch 应用
  group/             嵌套插件组
  timer/             可回收的定时器服务
  hmr/              热模块替换
  http/              HTTP 客户端服务
  element/           元素操作（给浏览器侧用）
  fetch-file/        file: URL 的 fetch 支持
  logger-console/    控制台日志导出器
  im/                从 Satori 派生的 IM 包（自己维护清单）
```

体量对照（`src/` 行数）：

| 包 | 源码行 | 角色 |
|---|---|---|
| `cordis` | 2,865 | 框架核心，本章重点 |
| `loader` | 1,564 | 配置驱动的插件树，本章重点 |
| `include` | 1,199 | YAML 方言 + patch 算法，本章重点 |
| `schemastery` | 962 | 配置 schema 与校验 |
| `cosmokit` | 591 | 底层工具 |
| `http` | 511 | Host 侧出站 HTTP |
| `hmr` | 464 | 模块热重载 |
| `element` | 434 | DOM 辅助 |
| `timer` | 153 | 定时器 |
| `logger-console` | 145 | 控制台日志 |
| `fetch-file` | 89 | `file:` 抓取 |
| `group` | 3 | 嵌套组（逻辑几乎全在 loader 侧） |

## cordis：五个机制

### 上下文是代理

`Context` 不是普通对象，它把自己包进一个 `Proxy`，所有属性读取都走服务解析器。源码里写得很直白：

源码：vendor/cordis/src/context.ts

```ts
/**
 * A context is a proxy: normal property reads go through the service resolver,
 * ...
 */
const self = new Proxy<this>(this, ReflectService.handler)
this.reflect = new ReflectService(self)
```

这解释了三个日常现象：

1. `ctx.tools` 能直接拿到服务，不需要先 import 具体类；
2. 未就绪的服务读到的是 `undefined` 或抛错（取决于是否声明了依赖）；
3. 因为读的是代理，**插件树的拓扑会影响属性解析**——所以仓库规定可选服务必须用 `ctx.get(name)` 读全局服务存储，只有声明过 `inject` 的才允许 `ctx.<name>` 属性读。

### Service：一个类的构造函数完成注册

`Service` 子类的构造函数里调 `super(ctx, name)`，服务立刻注册到当前上下文，并且随所属 fiber 一起卸载。

源码：vendor/cordis/src/service.ts

```ts
/**
 * Register this instance as `name` in the current context.
 *
 * Calls `ctx.reflect.provide(name, this, this[Service.check])`, so the
 * service is unregistered automatically when the owning fiber unloads.
 */
constructor(protected ctx: Context, name: string) {
```

dsh 里几乎所有能力服务都是这个形状：`llm/llm` 的 `LlmService`、`core/tools` 的 `ToolService`、`core/session` 的 `SessionStore`……看到 `extends Service` 就知道它会在 `ctx.<name>` 上出现。

### Fiber：生命周期与可回收副作用

Fiber 是“一个插件的运行实例”，有明确的状态：`PENDING`（待加载）、`LOADING`（加载中）、`ACTIVE`（可用）、`FAILED`（配置或依赖失败）、`UNLOADING`（正在释放）、`DISPOSED`（已释放）。状态机有两条常被忽略的规则：

- **`UNLOADING` 期间禁止新建 effect**，避免卸载过程中的清理逻辑又注册新东西，逃出卸载快照；
- **`PENDING` 和 `LOADING` 期间允许创建**，这是插件初始化能正常工作的前提。

副作用统一走 `ctx.effect()`：

源码：vendor/cordis/src/fiber.ts

```ts
/**
 * Effect body result accepted by `ctx.effect()` and plugin startup.
 *
 * Either a single disposer, a promise of one, or a (possibly async) iterable
 * yielding several — generator effects register each yielded disposer as it
 }
```

效果体可以返回一个 disposer、一个 disposer 的 Promise，或者一个逐个 yield disposer 的（可能异步的）可迭代对象。第三种最有用：长生命周期的插件可以在一个效果里按顺序注册多个清理动作，卸载时按相反顺序解开。

### Events：五种派发模式是契约

事件的派发模式写进类型系统：

源码：vendor/cordis/src/events.ts

```ts
export type DispatchMode = 'emit' | 'parallel' | 'serial' | 'bail' | 'waterfall'
```

| 模式 | 是否等待 | 顺序 | 返回值 | 短路条件 |
|---|---|---|---|---|
| `emit` | 否 | 注册顺序 | 无 | — |
| `parallel` | 是 | 并行 | 无 | — |
| `serial` | 是 | 注册顺序 | 有 | 返回非空值即 bail |
| `bail` | 否 | 注册顺序 | 有 | 首个非空值 |
| `waterfall` | 是（可异步） | 注册顺序，需显式委托 | 有 | 不调 `next()` |

### Waterfall：环绕式中间件

Waterfall 是 dsh 里用得最多、也最容易被写错的模式。每个监听器收到 `(...参数, next)`：

```text
监听器 A(messages, next)
   ├─ 可以改 messages，然后 next() 把改后的值交给下一个
   ├─ 也可以直接 return，短路整条链
   └─ 下游只看得到 A 委托之后的结果
```

三条操作规则：

- 只是观察或补充注释的监听器**必须**调 `next()`；
- 拥有决策权的策略监听器可以**故意**不调 `next()`，这就是“短路”；
- 要让自己的监听器先跑，注册时用 `prepend: true`，但只在语义上确实需要“最先”时才用。

dsh 里必须遵守的四个 waterfall：`agent/pre-step`、`agent/request`、`llm/stream`、`tools/pre-execute`/`tools/execute`/`tools/post-execute`。第5、6、7章会分别用到。

## loader：把声明变成插件树

这是理解启动过程的核心。Loader 维护一棵 `EntryTree`，负责按名字 import 插件模块、应用它们的 config、并让运行中的插件图与 entry 更新保持同步。

### Entry 的字段

| 字段 | 含义 |
|---|---|
| `id` | 稳定标识，用于解析、更新、删除 |
| `name` | Loader import 的模块标识 |
| `config` | 传给插件的配置 |
| `group` | 标记该 entry 是“组”，其 `config` 是子 entry 列表 |
| `disabled` | 停止该 entry 并阻止其启动 |
| `inject` | 为该 entry 追加必需服务或拦截配置 |

### 主要 API

| API | 作用 |
|---|---|
| `loader.create(options, parent?, position?)` | 新增并启动一个 entry |
| `loader.update(id, options, parent?, position?)` | 更新、移动、重启 |
| `loader.remove(id)` | 停止并删除 |
| `loader.resolve(id)` | 按 id 解析 entry，支持嵌套 `a:b` 形式 |
| `loader.resolveGroup(id)` | 解析根组或嵌套组 |
| `loader.await()` | 等待所有待处理的 import 与 fiber 重载 |
| `loader.locate(fiber?)` | 反向查：某个 fiber 属于哪个 entry |

### 依赖顺序为什么不需要手写

这是 Cordis 最容易让人困惑、也最省事的地方。插件声明 `inject` 之后，加载顺序由**服务可用性**驱动：服务就绪，依赖它的插件才激活。所以 `cordis.yml` 里的行顺序**不承载加载语义**——`dsh-base` 的 patch 注释直接把这一点写出来了：

```yaml
# Row order carries no load semantics (activation is service-availability
# driven); the grouping is for readers.
```

推论：**你在配置里把两行调换位置，不会改变行为**。要改行为，改的是依赖声明或配置，不是行序。

### 模块身份与热重载

Loader 保留每个 entry 的原始 import 结果（`moduleNamespace`），HMR 用它和 Node 的模块缓存做匹配，并在重载成功后更新它。这是 dsh 为了让“配置热改”可用而加的一处本地修改（见修改日志 P9）。

## include：YAML 方言与 patch 算法

`include` 做两件事：读 `.yml` 配置文件，以及对 entry 列表应用补丁。

### `!!js` 表达式

配置文件里有一类特殊标签 `!!js`，内容是一段 JavaScript 表达式，在加载时求值。dsh 对它有两个硬约束：

- 只在插件 `config` 与 entry 的 `disabled` 字段上合法；
- 其他元数据保持字面量，所以“按环境选择插件”这类需求要用覆盖层（overlay）实现，而不是在任意字段里写表达式。

`disabled` 字段的典型写法，来自 `packages/bundle/base/cordis.patch.yml`：

```yaml
- id: plugin-manager
  name: '@deepseek-ai/dsh-plugin-manager'
  disabled: !!js "!ctx.get('profileContext')"
```

意思是：只有当上下文里存在 `profileContext` 服务时才启用插件管理器。这种写法让同一个 bundle 能在不同形态下表现不同。

### patch 的语义

`applyPatches` 是理解整个配置体系的函数。它的入口先把输入深拷贝，再建立 `entries` 与 `owners` 两张表：

源码：vendor/include/src/patch.ts

```ts
export function applyPatches(data: EntryOptions[], patches: PatchOptions[] | undefined, warn: Warn = () => {}): PatchResult {
  data = structuredClone(data)
  const entries = new Map<string, EntryOptions>()
  const owners = new Map<string, EntryOwner.File | EntryOwner.Embedded>()
  ...
    const mount = (list: EntryOptions[], owner: EntryOwner.File | EntryOwner.Embedded) => {
      ...
        // earlier overrides were aimed at the entry this one replaces
        keys.delete(options.id)
```

关键行为：

1. **输入被深拷贝**，补丁不会污染原数组；
2. 每个带 `id` 的 entry 登记进 `entries`，`group` 的 `config` 递归登记子 entry；
3. 一个 entry 被后来的声明**整体替换**时，早先针对它 id 的局部覆盖全部作废（`keys.delete`）——这保证了“同一行只有最后一次写入生效”的语义干净；
4. 卸载（`unmount`）同样递归处理组。

`include` 还把上游的 `applyPatches` 以 `applyEntryPatches` 的名字导出，专门给 `dsh --dump-config` 用。这不是顺手导出，而是刻意的：**打印配置与真实加载必须用同一个算法**，否则“我看到的行”和“实际跑的行”会分叉。

### 持久化结果与失败处理

配置文件不是只读的，`include` 还负责写回（比如插件管理器装了个插件）。它有两条值得知道的失败语义：

- `flush()` 会重试待写入的改动，只要还有未保存的改动就 reject；
- `stop()` 返回同样的结果，并且**无论是否有未保存改动都会停止子树**。

这意味着卸载永远不会因为持久化失败而卡住，但失败会以错误结果返回给调用方。

## schemastery：配置校验

每个插件的 `Config` 是一个 Schemastery schema 对象。它管三件事：

1. **类型驱动**：从 schema 推出输入类型与输出类型，配置文件因此获得静态类型；
2. **运行时校验**：配置错误在加载时立即报错，位置精确到路径；
3. **默认值**：`.default()` 提供缺省。

dsh 引入的 `volatile` 概念值得单独说：标记为 volatile 的配置字段，其值是**不可变引用**，可以原地更新。Loader 在 `entry.update()` 里会比较新旧配置，对“只有 volatile 字段变了”的情况走一条不重挂载的快路径（本地修改 P8 详细记录了这条路径），并在所属 fiber 上派发 `loader/volatile-update`。

为什么需要它：像“当前模型选择”这种配置，改一次就重挂载整个插件是不可接受的。

## 其余 vendored 包

| 包 | 作用 | dsh 里的用法 |
|---|---|---|
| `cosmokit` | `deepEqual`、`defineProperty`、`Binary`、引用与不可变工具 | 配置比较、sealed 引用、二进制处理 |
| `timer` | 把 `ctx.timeout()`/`ctx.interval()`/`throttle`/`debounce` 混入上下文，返回值带 `dispose` | 所有需要可回收定时器的地方 |
| `hmr` | 监听模块文件、重载模块、失败时记录 `BuildFailure` | `boot/hmr` 在其之上做“协调模块与 profile 配置的热重载” |
| `http` | `ctx.http` 客户端服务，支持超时、header、multipart、WebSocket | Host 侧一切出站请求（飞书/钉钉/DeepSeek API 等） |
| `group` | 嵌套插件组的标记 | 与 Loader 的 `EntryGroup` 配合 |
| `element` | DOM 元素操作 | 浏览器侧 |
| `fetch-file` | `file:` URL 的 fetch 实现 | 读取本地文件走 fetch 语义时 |
| `logger-console` | 控制台日志导出 | 开发期日志 |
| `im` | 从 Satori 派生的 IM 包 | 实验性的 IM 集成 |

## 本地修改日志怎么读

`vendor/README.md` 维护一份穷尽的偏离清单。它按种类分三档：

| 前缀 | 含义 | 例子 |
|---|---|---|
| **B** | 构建类：每次同步后机械重放的打包/tsconfig/重命名 | B7 全量 `@deepseek-ai` 重作用域 |
| **U** | 上游类：钉住的上游 commit 之后合并的上游改动 | U1 Loader 跨树移动的 backport |
| **P** | 补丁类：本仓库自己拥有的源码或行为改动 | P2 Cordis fiber 生命周期加固 |

读法：**B 类可以略读**（它们只是让上游代码能在这个 monorepo 里编译与发布）；**P 类必须读**，因为那是 dsh 真正不同于上游的地方。几条与源码阅读直接相关的 P 项：

- **P2（cordis fiber 生命周期加固）**：关掉三个重入释放的缺口。effect 的 owner 列表包装在 setup 之前注册，因此从 setup 内部发起的卸载会等待 setup 与已收集的清理；同步 setup 失败会移除包装并回滚；`UNLOADING` 期间禁止建 effect。这条解释了为什么 dsh 的插件卸载看起来比上游更“保守”。
- **P7（跨 Core/Loader/Include/HMR 的配置访问）**：Core 拥有 `rawConfig`、`resolveConfig(candidate)`、`effectiveConfig` 三个访问器；Loader 只解析 entry 根，不解析组/Include 的树载体，因此嵌套的 `!!js` 表达式会等自己的注入就绪后才求值。
- **P8（volatile 配置）**：见上节。
- **P9（模块身份）**：`moduleNamespace` 字段，HMR 依赖它。
- **P14/P16（`http` 的 undici 类身份）**：Node 内置的 `FormData`/`Headers` 与 `undici` 包的不是同一个类，直接传会被强制转成字符串。这两条补丁如果不知道，会在调第三方 API 时莫名其妙地收到 `Invalid request param`。

## 什么时候该动 vendor

结论先给：**绝大多数情况下不动**。`vendor/` 是钉住的源码副本，改动需要重放同步流程，而且会在修改日志里留下永久条目。

判断标准：

- 想让框架支持一个新事件或新 Dispatch 模式 → 改 `packages/` 侧的声明合并，不动 vendor；
- 发现框架有 bug 或上游已有修复 → 走上游 backport（U 类），不是自己改；
- 确实是 dsh 独有的需求（比如 volatile 配置、配置访问器）→ 走 P 类，并在修改日志里写清退役条件。

## 这一章的落点

读完应该能回答：

- `ctx` 为什么是代理，为什么可选服务必须用 `ctx.get()`；
- 一个 `Service` 子类的构造函数如何完成注册与卸载绑定；
- 五种派发模式的区别，尤其是 waterfall 的委托语义；
- `cordis.yml` 的行顺序为什么不影响行为；
- patch 的“整体替换 + 局部覆盖作废”语义；
- `!!js` 表达式的合法位置；
- volatile 配置为什么不触发重挂载；
- `vendor/` 的 B/U/P 三类修改分别意味着什么。
