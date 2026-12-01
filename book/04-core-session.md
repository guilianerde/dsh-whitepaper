# 第4章 会话日志与会话服务

## 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `core/session` | `ctx.sessions` | 3776（12 文件） | 只追加的事件日志、内存会话存储，以及从日志派生的模型消息历史 |
| `core/scope` | 无（零依赖库） | 471（2 文件） | 给每个 agent 或分组一份隔离的注册集合，并提供作用域路由的事件载体 |
| `session/session-projection` | `ctx.sessionProjections` | 1031（2 文件） | 把日志派生的会话状态注册成折叠单元，向载体提供整值快照 |

表里 `core/scope` 没有 ctx key 是事实：它是零依赖库，被 `core/session`、`core/tools`、`core/system-prompt` 当作依赖引用，自己不注册服务。`session/session-projection` 在本章只讲它和会话的接缝模型，持久化与缓存细节属于第14章。

机器抽取的包事实里，`core/session` 的 `ctxKeys` 还列了 `nodes` 和 `provider`。核对源码后这两个不是服务名：`nodes` 是 `SessionSurface` 的字段，`provider` 是 `RequestContext` 的字段。该包真正注册的服务只有 `SessionStore` 一个，键名 `sessions`。

### `core/session` 的源码结构

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/index.ts` | 1221 | 插件入口：`Session` 类、`SessionStore` 服务、fork、flush |
| `src/surface.ts` | 777 | 表面折叠、replace 校验、`deriveEventMessage`；浏览器安全（无 `node:` 导入） |
| `src/types.ts` | 586 | `SessionEventMap`、`SessionEvent`、`SessionHeader`、序号类型；只有类型与常量 |
| `src/validation.ts` | 570 | 构造与 `validateSessionLog` 共用的日志校验、header 构造 |
| `src/repair.ts` | 211 | 未答 tool call 的恢复与尾部修复，被崩溃恢复和 fork 共用 |
| `src/seq-ranges.ts` | 73 | `sourceEventSeqs` 落盘时的无损区间编码 |
| `src/known-event-types.ts` | 93 | 本构建认识的事件名集合，由脚本生成，不可手改 |

其余文件都小：`request-header.ts`（请求头折叠）、`tool-history.ts`（工具历史折叠）、`preparation.ts`（未发布会话的所有权）、`fork.ts` 与 `fork-error.ts`。

## 为什么要有会话日志

DSH 有一条贯穿全局的规则：**模型可见即已记录**。任何进入模型请求的东西，都必须能从会话记录里重建；反过来，没记进日志的东西不许直接出现在请求里。

事件溯源是满足这条规则的唯一省事做法：`Session` 就是一个只增不减的类型化事件数组，模型历史、开具的 tool call、压缩摘要、请求头、标题、统计、持久化全都从这条流派生。派生而不是另存的状态，意味着只有一份权威数据，不存在"日志和内存状态不一致"这类 bug。

代价也明确：写入路径必须同步完成校验，坏事件在 append 当场失败，而不是拖到某个后端 flush 时才炸；派生结果是缓存，必须知道什么时候失效。

## `SessionEvent` 信封

日志里每个条目都套同一个信封：判别字段 `type`、单调递增的 `seq`、毫秒时间戳 `time`、载荷 `data`，外加条件字段。

`SessionEvent` 是一个按 `type` 判别的联合类型，不是 `type` 与 `data` 两个独立联合，所以 `switch (event.type)` 能同时收窄 `data`。这决定了它必须用声明合并扩展：插件通过 `declare module` 往 `SessionEventMap` 里加自己的事件，因此对 `SessionEvent` 做 `switch` 时**不能**用 `assertNever` 收尾，只能处理已知分支并落到 `default`。

信封上有两个条件字段，只在五种"产消息"事件类型上存在：`surfaceOp`（这条事件怎么进入有序表面）和 `sourceEventSeqs`（它派生自哪些更早的事件）。日志事件（turn/step 边界、失败的 attempt、插件记录）在类型层面就把这两个字段设成 `never`，编译器直接拒绝。

`ignorable` 是兼容性开关：缺省表示"必需"。读取方遇到不认识的 `type` 且没有这个标记时，必须拒绝重建整个会话，而不是静默跳过——一个不认识的必需事件可能改变后续所有事件的解释方式。

源码：packages/core/session/src/types.ts

```ts
export type SurfaceOp =
  | 'append'
  | { op: 'replace'; startSeq: SessionSeq; endSeq: SessionSeq }
```

源码：packages/core/session/src/types.ts

```ts
export type SurfaceIntent<T extends SurfaceEventType = SurfaceEventType> = {
  surfaceOp: SurfaceOp
} & (T extends 'assistant/message' ? {
  sourceEventSeqs?: never
} : {
  sourceEventSeqs?: SessionSeq[]
})
```

这里要区分两类"事件"，很多读者会混：`SessionEventMap` 的成员是**日志事件**，写进磁盘；`ctx.sessions` 派发的 `session/created`、`session/disposed`、`session/event`、`session/flush` 是 **Cordis 事件**，只在进程内通知监听器。`whitepaper/artifacts/source-facts.json` 里 `core/session` 的 `events` 字段列出的四十多个名字（`tool/call`、`compaction/summary`、`goal/change`……）全是前者，不是服务事件。

## 会话的物化与所有权

`Session` 是普通类，不是 Service；`ctx.sessions` 指向的是 `SessionStore`。这个分工的原因是会话需要一个"由谁拥有"的明确答案：谁创建，谁负责回收。

构造有两条路径。`Session.create()` 用于借来的种子（回放、恢复前的草稿），先深拷贝事件和 header 再校验；`Session.fromRestore()` 用于独立拥有或已深冻结的值，校验并就地冻结 header，但不拷贝事件。两者都不发出 `session/event`。

第三条路径才是生产路径，由 store 主持，分三步：`prepare()` 构造但不入库；`enter()` 装通信钩子并入表；`announce()` 发出 `session/created`。拆成三步是为了回滚安全：`create()` 把 `enter` 的 detach 作为生成器 effect 先去 yield，再调用 `announce`，这样 `session/created` 的监听器抛异常时，已 yield 的 disposer 会把这次附着整体撤掉，而不是泄漏一个没有公告的 store 条目。

`enter()` 之后、`announce()` 完成之前，会话是只读的。`publicationEntry()` 在每次写之前检查三件事：条目存在（独立会话在 store 之外写会被拒）、`announcement === 'complete'`、以及没有正在发布的另一个 append。

条目状态机放在一个私有 `WeakMap` 里（`pending` / `dispatching` / `complete` / `failed`），字段包括 `appending` 和 `detachRequested`。派发期间请求 detach 会被推迟，等同步派发退栈后才真正移除并发 `session/disposed`。这解释了为什么在一个 `session/created` 监听器里销毁自己是安全的。

## append：一次提交里做完校验与冻结

一次 append 的顺序固定，且每一步都在"日志改变之前"完成：

1. `publicationEntry()` —— 拒绝只读实例，且**在读取载荷字段之前**就拒绝；
2. `snapshotAppend()` —— 用一次迭代式 `snapshotJsonValue()` 同时读取、校验、复制每个嵌套值；
3. 再读一次 `publicationEntry()` —— 因为载荷里的 getter 可能已经在第 2 步把会话 detach 掉了；
4. `createAppendEvent()` —— `deepFreeze({type, seq, time, data, ...surface})` 并跑 `validateSessionEventData()`；
5. `commit()` —— 先让 surface 折叠这个候选（只校验，不改状态），再 `log.push`，append 此刻才提交；
6. 通知 `session/event` 的监听器，逐个 containment。

第 2 步用"一遍读一遍校验一遍拷贝"而不是读两遍，是为了对付有状态的 getter：同一个属性不能给校验返回一个值、给存储返回另一个值。非无损 JSON 在这里就被拒：BigInt、函数、symbol、undefined、`-0`、非有限数、循环引用、稀疏数组，以及 Map/Set/Date/类实例这类特殊对象。

`validateSessionEventData()` 只做事件本地的字段一致性检查，不校验引用历史：`request/header` 禁止 `header.system`，并拒绝空的 `tools: []` 和空的 `adapterDefaults: {}`（这些字段应当整体省略，而不是写成空值）；`tool/result` 带 `data.error` 时消息必须 `isError === true`；`developer/message` 必须与 `developer` 角色同时出现，`tool-addition` / `tool-removal` 块只允许出现在 `developer` 角色里，且只有存在 addition 时才必须带 `headerSeq`。

数组形式的 `append(inputs)` 走另一条保证：先把每个成员快照化，再用 `prepareBatch()` 在一个**隔离的折叠状态**上验证整批（包括 replace 与投影），全部通过后才 `log.push` 全体、一次性提交折叠、再按顺序逐条发布。观察者读到的永远是完整的一组，`session.seq` 和 `session.surface` 已经包含全部成员。

```text
append(type, data, opts)
  │
  ├─ publicationEntry()     条目存在？announcement 完成？没有并发发布？
  ├─ snapshotAppend()       snapshotJsonValue(data) / snapshotJsonValue({ surfaceOp, sourceEventSeqs })
  ├─ publicationEntry()     载荷 getter 可能已 detach，重读
  ├─ createAppendEvent()    deepFreeze + validateSessionEventData
  └─ commit()
       ├─ surfaceManager.validateNext(event)   折叠候选，不落库
       ├─ log.push(event)                        seq = log.length 生效，提交点
       └─ session/event 逐监听器派发           监听器失败只记日志，不回滚
```

提交后监听器失败不回滚，是刻意的：`session/event` 是 fire-and-forget 的观察流，持久化插件在自己的缓冲里负责耐久性。日志一旦增长，这次 append 就是事实。

## surface：有序投影与 replace

模型历史不是"日志里所有消息事件"，而是"当前表面（surface）上的节点"。表面是叠加在日志之上的派生视图。

只有五种事件类型能上表面：`system/message`、`developer/message`、`user/message`、`assistant/message`、`tool/result`。这五种在 append 时**必须**带 `surfaceOp`；其它类型带上就会抛错。

`surfaceOp` 只有两种：`'append'` 加到尾部；`{ op: 'replace', startSeq, endSeq }` 用新节点替换当前表面上一段闭区间的节点。replace 的形状被严格限定为恰好三个键，`startSeq` 和 `endSeq` 必须能在**当前**表面节点列表里找到，而且 `startSeq` 的位置不能晚于 `endSeq`。

replace 还有三条附加约束：

- `sourceEventSeqs` 必须覆盖全部被遮蔽的节点，且只能引用更早的事件、非空、不重复；
- `tool/result` 的替换只能改 `content`，其余字段（含 `meta`、`error`）必须与原来逐字段相等——比对时把 `content` 置空再深比较；
- 表面节点 0 如果是一条 `system/message`（系统提示词），只允许另一个 `system/message` 替换且必须恰好覆盖这一个节点；更靠后的 system 节点可以被压缩等操作遮蔽。

为什么 `isAppendSurfaceEvent` 和 `isReplacementSurfaceEvent` 两个谓词要单独存在：模型表面会故意遮蔽被替换的区间，而人类看的转录不能跟着消失。转录读的是 append-origin 事件，替换副本只对模型可见。

折叠状态用两个单调计数器表达失效：`replaceGeneration` 每次提交 replace 就 +1，`contentGeneration` 在 replace 和插件消息投影都 +1。缓存层只需要比较后者就知道要不要整体重算。

源码：packages/core/session/src/surface.ts

```ts
switch (event.type) {
  case 'user/message': {
    return event.data
  }
  case 'system/message':
  case 'developer/message':
  case 'assistant/message': {
    if (event.data.message.content.length === 0) return null
    return event.data.message
  }
  case 'tool/result': {
    return event.data.message
  }
  default:
    return null
}
```

上面是 `deriveEventMessage()` 的判别分支：`default` 返回 null 而不是断言不可能，因为联合类型可扩展。空 content 的 system、developer、assistant 节点不产生消息——空 assistant 消息可能只是记录了一次 max-tokens 的用量，不能注入一个没有内容的轮次。

## deriveMessages：增量派生

`Session.deriveMessages()` 是模型历史的唯一出口。它维护三个字段：已派生的 `Message[]`、已处理的表面节点数、以及构建时的 `contentGeneration`。

`contentGeneration` 变了就整体清空重建，否则只处理新出现的节点，所以纯尾部增长是 O(新增节点)。每次调用返回一个**新数组**，但数组里的 `Message` 对象是共享且深冻结的：调用方拿到后不能改，也不会因为后续 append 而看到一个"变长"的旧数组。

## 消息投影注册

有的插件事件要改变**已存在**消息的内容，比如把图片换成一个引用标记。这类事件通过声明合并里的事件注释 `@messageProjection` 标注，再由包所有者调用 `ctx.sessions.registerMessageProjection(definition)` 注册一个纯定义。

`Session` 在接收这类事件之前调用定义，拿到"按原事件序号索引的消息更新"，缓存为不可变值；投影只改派生的内容，不动已记录的事件，也不改变节点归属或消息身份。同一个事件类型重复注册会抛错。

读日志的离线路径（`foldSurface(events, projections)` 与 `deriveEventMessage(event, projectedMessages)`）必须显式传入同一批定义；缺一个就拒绝 append 或 restore。反过来，如果某个定义被卸载而它此前已被使用，缓存读取会抛错，提示用拥有它的插件恢复会话。

## fork 与尾部修复

`ctx.sessions.fork(source, boundary?, childSessionId?)` 复制源会话中一段**含端点**的前缀。`buildForkSeed()` 在复制段之后追加一条 `session/end-seed { inherited: true }`，再用 `openTurnClosers(prefix, { kind: 'forked' })` 关闭未闭合的尾部：为未答的 tool call 合成错误结果，补一个未闭合的 `step/end`，再补一条原因为 `forked` 的 `turn/end`。

已经闭合的 step 和 turn 原样保留，包括历史上本来就缺结果的 tool call——修复只处理开口的尾巴。

合成结果有两个固定错误码：`TOOL_NOT_STARTED`（前缀里连 `tool/call` 都没有）和 `TOOL_OUTCOME_UNKNOWN`（有 `tool/call` 没有 `tool/result`）。同一条码在崩溃恢复（`interrupted`）与 fork（`forked`）两种场景下文案不同，因为后者必须说明"父会话可能在分叉点之后执行过它"。

`inheritedEventCount` 只计被复制的前缀长度，不含标记和 closer；`isSeeded` 只表达"存在 fork 继承的历史"，位置整数留在进程内字段里。fork 不记录 `parentSession`，所以子代理与旁支对话用 `origin` 分类，而不是靠 `parentSession` 是否存在。

拒绝 fork 会抛 `SessionForkError`，code 有四种：`SESSION_NOT_FOUND`、`SESSION_NOT_LIVE`（传入的 Session 对象不是 store 里那个活实例）、`SESSION_ALREADY_EXISTS`、`INVALID_BOUNDARY`。

## 序号类型与范围编码

日志位置有两种数值语义，都有 branded 类型。`SessionSeq` 指向一条**已存在**的事件，或者用作含端点的水位；`SessionLogOffset` 指向空隙、前缀长度或读取边界，可以等于事件数。另有 `SessionSeqCursor`（多出 `-1` 表示"还没有事件"）和 `OptionalSessionSeq`（用 `null` 表达缺失是数据本身）。

两个构造函数只接受非负安全整数并拒绝 `-0`；brand 在运行时消失，所以磁盘 JSON 和线上传输仍然是普通数字。

`sourceEventSeqs` 落盘前会用 `encodeSeqRanges()` 把长度 ≥3 的连续段压缩成 `[start, end]` 区间对，读取时 `decodeSeqRanges()` 展开并校验严格递增。这是为了控制 JSONL 的体积，不是语义变化。

## 请求头与路由元数据

除了消息，日志里还记两类"请求信封"事实，它们不产消息但决定请求长什么样。

`request/header` 存的是非历史部分的**完整权威快照**：调用配置、adapter 默认值、装配后的工具 schema。它的 `reason` 有四种（`initial`、`resume`、`change`、`series`）。显式的消息序列开始、表面替换、或插件消息投影会写一条 `series` 快照（信封没变时）；如果同时信封也变了，就用 `startsSeries: true`。同一序列内的后续 step、重试和普通轮次继承最近一次快照。`foldRequestHeader(events)` 就是"选最新一条"。注意渲染出来的系统提示词**不在**这里，它是 `system/message` 表面节点。

`request/context` 是另一类：只在 provider、model、容量或 `systemPromptUpdate` 模式发生变化时才追加，记录的是实际发出那次调用时的已解析路由，而不是用来给装配做决定的输入。

`Session` 对两者都做增量折叠：`requestHeader()` 与 `requestContext()` 各自记录"已消费到哪个 seq"，每次只折叠新增事件，结果深冻结后按引用暴露——消费方就地改会让后续比较全部失去意义，所以改动会抛错。

同级还有 `toolHistory()`：把已提交的 `request/header` 与 `developer/message` 折叠成"当前活跃工具定义 + 历史上的增删"，用于请求投影。它同样只消费未见事件，并返回不可变快照。

## 读取日志的三个入口

`session.seq` 是日志长度，不需要物化数组；`session.snapshotEvents(fromSeq?, toSeqExclusive?)` 取半开区间的冻结快照，完整当前快照会缓存到下一次 append 为止；`session.eventAt(seq)` 按序号读一条。

后三个（`eventAt`、`snapshotEvents`、`ownEvents`）在源码里标了 `@deprecated`：现存逻辑可以暂时不迁移，但新的生产调用被禁止。只想要长度的地方改用 `seq`；需要遍历的地方走事件流或投影。

## `ctx.sessions` 的服务面

`SessionStore` 的方法不多，按用途分三组。

生命周期组：`create(id?, options?)` 一步完成 prepare + enter + announce；`prepare()` / `enter()` / `announce()` 是拆开的三个原语，给需要把会话生命周期折进自己那个复合 effect 的调用方（agent 工厂就这么做，否则 fiber 卸载时发布钩子会先于驱动器的收尾事件被拆掉，那些事件就丢了）。`get(id)` 与 `list()` 读活跃会话，`list()` 按创建顺序返回一个新数组。

持久化组只有一个：`flush(session)`。它是**唯一**的 flush 入口——carrier 由 store 拥有，调用方不该自己去 `ctx.parallel('session/flush', …)`。它并发跑所有监听器，等全部 settle 后抛第一个失败，返回布尔表示是否有监听器参与。

另外两个面向扩展的接缝：`registerMessageProjection(projection)` 注册消息投影定义（重复类型抛错，返回 fiber 所有的 disposer）；包根导出的 `appendPluginRecord(session, type, data)` 允许 `packages/experimental/` 下的包写一条带 `ignorable: true` 的插件记录，`pluginRecordOf(event)` 把它读回来。仓库有 `verify-plugin-record-callers` 门禁，其它生产代码调用会被拒。

构造函数里还会向 `typert` 注册一个 `session` lookup：`resolve: sessionId => this.get(sessionId)`。这是 Remote API 层能把线上传来的 `sessionId` 还原成活对象的接点，第19章会用到。

## 与相邻包的关系

上游依赖：`dsh-brand`（`SessionId`、`brandString`）、`dsh-llm`（`Message` / `ContentBlock` / `ToolSchema` 词汇）、`dsh-util-values`（`snapshotJsonValue`、`deepFreeze`、`assertNever`）、`dsh-scope`（`scopeOf` / `scopeTarget` / `Scoped`）。

下游使用者：`agent-loop` 是主要写入者（turn/step 边界、assistant 消息、tool call/result）；`session-persistence-*` 订阅 `session/event` 并在 `session/flush` 上做耐久屏障；`system-prompt` 通过 `ctx.sessionProjections` 从日志折叠已提交段落；`tools` 在 `ToolStep` 与批次里用 `SessionSeq` 关联 call/result。

持久化本身**不在这个包里**。README 说得很直白：会话默认只在内存里，耐久性由订阅事件流的持久化插件提供；一个不经过 agent 生命周期就发布的会话什么都不会持久化。

## `core/scope` — scoped 注册原语

`core/scope` 只有两个源文件：`src/index.ts`（204 行，身份、载体、父子链）和 `src/store.ts`（267 行，层与条目容器），合计 471 行，无 ctx key。

它解决的问题是：一个进程里同时跑很多 agent，插件的注册需要"只对这个 agent 可见，并且随这个 agent 一起回收"。注册上下文决定可见性与生命周期这两件事，而且必须是同一个答案——通过某个 scope 注册的东西，不能在一个 scope 里可见却被另一个 scope 拆掉。

源码：packages/core/scope/src/index.ts

```ts
export function createScope(ctx: Context, key: ScopeKey, options?: CreateScopeOptions): Scope
export function scopeOf(ctx: Context): ScopeKey | undefined
export function scopeTarget<T extends object>(base: T, key: ScopeKey | undefined): Scoped<T>
```

一个 key 的父子关系同时支撑两个方向：**注册视图向下继承**（子 scope 看到祖先的层），**事件准入向上继承**（带祖先标签的监听器能收到派发到后代 key 的事件）。反向都不成立。绑定只允许一次，重复绑定抛错，且每次连边都做环检测；`scopeChainOf()` 返回由近及远的 `[key, parent, …]`。

`scopeTarget(base, key)` 生成一个只承载路由状态的接收器：它保留 base 原有的 `Context.filter`，未打标签的监听器照收，打了标签的只在标签等于派发 key 或它的祖先时收。`{ global: true }` 的监听器绕过过滤。`Scoped<T>` 是个品牌，强制作用域事件的 `this` 必须是载体，用裸 subject 派发是编译错误。

`ScopedLayers`、`NamedEntries`、`AnonymousEntries` 是给注册表作者用的容器：读操作从不创建层，`merge()` 沿 scope 链物化按插入顺序的命名遮蔽，`effect()` 让可见性与所有权来自同一个上下文。一个 scoped 层只有在整个聚合为空时才被回收。

它与会话的直接关系在 `SessionStore.enter()`：`scopeTarget(session, scopeOf(this.ctx))` 生成的 carrier 被存进条目，之后 `session/event`、`session/created`、`session/disposed`、`session/flush` 都用它派发。因此 agent 级监听器只会收到通过该 agent 上下文进入的会话的事件。

## `session/session-projection` 的接缝模型

这里只讲模型，细节留给第14章。

`ctx.sessionProjections` 提供的是"一个可扩展的投影类型表 + 一个驱动注册表"。领域插件为每个状态键贡献一个 `ProjectionDefinition`：`key`、`stateVersion`、状态 schema、`init(header, inheritedEventCount)`、同步折叠 `apply(state, event)`，以及可选的 `wire`（把宿主状态投影成客户端视图）。

有一条承重规则：**携带状态的日志事件必须写完整的事后状态，不能写增量**。这样每个单元的转移都只做整值替换，服务出去的每个值都自描述。

`apply` 必须是同步的，且对与本单元无关的事件返回**同一个引用**——引用不变就等于零下游工作；注册表用 `Object.is` 比对相邻的 `wire.view` 结果来决定是否发布变更。

注册返回 `ProjectionHandle`，同步读 `stateOf(session)`，`dispose()` 释放。载体侧用 `snapshot(session)` 取一致的视图切面，用 `onChanged` / `onEventChanged` 订阅变更。

在本章范围内，只需要记住它给上层提供了什么：`dsh-system-prompt` 在 `Service.init` 里 `await ctx.sessionProjections.register(sectionAdmissionsDefinition)`，把"已提交的系统段落"做成一个投影单元，于是系统提示词的增量提交不依赖内存里的可变状态，而是从日志折叠出来。第5章会用到这个结论。

## 失败与边界行为

| 失败点 | 实际行为 | 由谁负责 |
|---|---|---|
| 载荷含非无损 JSON（BigInt、循环、`-0`、Map 等） | append 当场抛错，日志、派生状态、事件流都不变 | `snapshotJsonValue` |
| 在 store 之外 append 已进入 store 的会话 | 抛 `cannot append outside a SessionStore` | `Session.publicationEntry` |
| `session/created` 未完成就 append | 抛 `cannot append before session/created completes` | 同上 |
| append 期间再次 append（同步监听器重入） | 抛 `cannot reenter while another append is being published` | 同上 |
| replace 端点不在当前表面 / 顺序颠倒 / 漏掉被遮蔽节点 | 拒绝提交，错误信息点名缺失的序号 | `surface.ts` |
| 缺少已声明事件类型的消息投影定义 | append 与 restore 都拒绝 | `planSurfaceEvent` |
| 投影定义在使用后被卸载 | 缓存读取抛错，要求带拥有者插件恢复 | `SurfaceManager._assertProjections` |
| 日志含不认识的必需事件类型 | 读取方拒绝重建会话 | `KNOWN_SESSION_EVENT_TYPES` + `ignorable` |
| fork 边界越界或非连续 | `SessionForkError('INVALID_BOUNDARY')` | `SessionStore._forkBoundary` |
| `session/flush` 有监听器失败 | 等全部 settle 后抛第一个失败；返回布尔表示是否有监听器参与 | `SessionStore.flush` |
| `session/event` / `session/disposed` 监听器抛错 | 记录 warning，不回滚、不阻断后续监听器 | `invokeContainedSessionObservers` |

`session/created` 是唯一会**否决**创建的边界：同步抛出会回滚已 yield 的 detach 并发出配对的 `session/disposed`；异步 rejection 只记日志，因为它已经晚到，无法回溯撤销这次同步公告。

## 要改这里从哪下手

**新增一种日志事件。** 在 `packages/core/session/src/types.ts` 的 `SessionEventMap` 上用声明合并加入该事件与载荷类型。如果它会产生消息，把它加入 `SurfaceEventType`，append 时必须给 `surfaceOp`；如果它修改已有消息内容，用 `@messageProjection` 标注并注册定义；如果它只是诊断记录，保持无 surface 字段并视情况设 `ignorable: true`。`KNOWN_SESSION_EVENT_TYPES` 由 `scripts/gen-persistence-catalog.ts` 生成，不要手改。

**改 surface 的折叠规则。** 目标是 `src/surface.ts`：新增校验写在 `planSurfaceEvent`，状态转移写在 `applySurfacePlan`。注意任何改变"哪些节点可见"的规则都会同时影响 `deriveMessages` 缓存失效与 KV 前缀复用，改完必须同时检查 `replaceGeneration` / `contentGeneration` 的递增点。

**加持久化。** 不需要动 `Session`。订阅 `session/event` 缓冲写入，在 `session/flush` 上做耐久屏障；损坏日志的恢复逻辑参考 `src/repair.ts` 的 `openTurnClosers` 与两种 `cause` 的文案约定。

**改会话所有权或创建流程。** 入口是 `SessionStore.prepare` / `enter` / `announce` 与 `Session.publicationEntry`。改这里等于改生命周期顺序：任何让 `enter` 与 `announce` 之间出现可写窗口的改动，都会破坏"未公告不可写"这条不变量。

**让注册只对某个 agent 生效。** 不要自己写过滤逻辑，用 `core/scope` 的 `createScope` + `scopeTarget`；注册表容器用 `ScopedLayers`，事件用 `scopeTarget(this, agent)` 派发。
