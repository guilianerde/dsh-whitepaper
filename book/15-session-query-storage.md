# 第15章 检索、存储、附件、溢出与交付物

第14章结束时，会话日志已经是磁盘上一份可恢复的历史。这一章处理它的下游：怎么**读回去**（检索、导出），怎么存**不属于会话的东西**（域对象），怎么处理**放不进上下文的字节**（附件、溢出），以及一轮结束时怎么**说出交付了什么**（交付物与工作区变更）。

这七个包组共享一个结构特征：它们都不产生模型可见的提示词或会话事件（除了少数 log-only 事件），而是围绕"已经存在的字节与元数据"提供读取、索引、存储和呈现。

## 本章覆盖的包

源码行数取自 `whitepaper/artifacts/source-facts.json`。`deliverables` 组的实际目录是 `packages/deliverables/{tool-present,workspace-changes,deliverable-file-references}`。

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `session-query/session-query` | `ctx.sessionQuery` | 2,285 | 会话查询服务契约：精确读、过滤、关系追踪，外加两个抽象检索方法 |
| `session-query/session-query-sqlite` | 注册在 `ctx.sessionQuery` | 1,782 | 具体后端：独立的 SQLite FTS5 全文索引与游标分页 |
| `session-query/session-log-export` | `ctx.sessionLogDownload`（浏览器侧） | 2,015 | Web 侧会话 ZIP 导出与 Markdown 抄录 |
| `session-query/tool-session-list` | 无（提供 `list_workspace`/`list_session`） | 223 | 只读、分页的 Workspace 与会话元数据工具 |
| `storage/storage` | `ctx.storage` | 364 | 存储枢纽：命名后端注册表 + 已挂载的数据形态 |
| `storage/storage-domain` | `ctx.storageDomain` | 910 | 域数据形态：在存储后端之上做带 schema 校验、发变更事件的 KV 域 |
| `storage/storage-json` | 注册后端 `json` | 844 | JSON 文件后端，`single` 与 `per-record` 两种布局 |
| `storage/storage-sqlite` | 注册后端 `sqlite` | 516 | SQLite 后端：一个单元一张 STRICT 表，一记录一数据行 |
| `attachment/attachment` | `ctx.attachments` | 717 | 不可变内容寻址附件的存储接缝（图片归一化 + 文件逐字节） |
| `attachment/attachment-local` | 注册在 `ctx.attachments` | 1,622 | 本机内容寻址实现，落在 `<DSH_HOME>/attachments/v1` |
| `spill/spill` | `ctx.spillStore` | 138 | 溢出存储接缝：只有一个 `saveText`，返回定位符与取回提示 |
| `spill/spill-local` | 注册在 `ctx.spillStore` | 727 | 本地文件系统实现：会话私有的、不可预测的文件名 |
| `spill/spill-policy` | 无（挂两处 tool 事件） | 346 | 按共享 token 预算保留超限工具结果的首尾 + 完整结果路径 |
| `workspace/workspace` | `ctx.workspaceRegistry` | 1,475 | 工作区实体注册表：持久项目列表与经校验的会话归属 |
| `deliverables/tool-present` | 无（提供 `present`） | 127 | 把会话文件系统里可访问的既有文件声明为交付物 |
| `deliverables/workspace-changes` | `ctx.workspaceChanges` | 1,320 | 用 git 工作树快照 + 整文件捕获，按回合记录改了哪些文件并逐文件对比 |
| `deliverables/deliverable-file-references` | 无（系统提示段） | 31 | 给 Web 与 SDK agent 一段共享的文件链接与交付说明 |

## 一图看两条数据流

这一章有两条互不相交的主干：左边是"读出"，右边是"放进去再拿出来"。

```text
读出：查询 / 导出

  ctx.sessions（活会话，优先）
        │  +  ctx.sessionPersistence（其余；stat/list 只给 header）
        ▼
  SessionCorpus（活优先语料）
        │  冲突的不可变 header → SESSION_QUERY_SOURCE_CONFLICT
        ▼
  ctx.sessionQuery ── 精确读：listSessions / readSession / readSurface /
        │             listEvents / readEvent / filterSessions / filterEvents
        │             追踪：traceSession / traceEvent
        │
        ├─ 冷读：open(id,'read') → 迁移 → 内存里补 interruptedTurnClosers
        │        （一个字节都不写回）；按 stat().revision 缓存恰一个冷会话
        │
        └─ 抽象方法（只这两个由后端实现）
              ├─ searchSessions（跨会话）
              └─ searchEvents（单会话内）
                    ▼
             session-query-sqlite：独立 FTS5 库 + 协调事务 + 代际游标

  导出：Session Header 菜单 / `/export`
        ├─ Markdown 抄录 ── readSession 快照 → 纯函数 formatter → 剪贴板
        └─ ZIP 下载 ── HEAD 预检 → Host 路由（活会话先 flush）→
                      handle 读日志 + 附件读 → 有界流式 ZIP

放入再取出：附件 / 溢出 / 交付物

  用户附加图片或文件
        │  admitPromptContent / admitEncodedFile / saveFile / saveFileStream
        ▼
  ctx.attachments ──► attachment-local
        │              <DSH_HOME>/attachments/v1/objects/<digest前缀>/<sha256>
        │              同字节去重 = 一个对象 = 一个 sha256: id
        └─► 会话事件只记引用与元数据（绝不写宿主路径/base64/浏览器 URL）

  工具返回超大结果
        ▼
  tools/post-execute（spill-policy 前置监听器）
        │  按共享预算保留有序首尾 → 每图整留或整弃
        ▼
  ctx.spillStore.saveText(...) ──► spill-local
        │                          <root>/session-<hash>/<随机前缀>-<安全名>
        └─► 模型看到：首尾预览 + “Omitted N bytes. Full formatted result
                        stored at: <path> …”（附件字节不进这个文件）

  回合结束
        ├─ present ──► 校验路径是常规文件 ──► deliverables/presented（log-only）
        └─ workspace-changes ── turn/start 基线快照 → 逐文件捕获 →
                                agent/turn-stopping 结束快照 → diff-tree
                                ──► workspace/changes{turn}（log-only）
                                    + Host 内存里的 summary 与逐文件 diff
```

## 会话查询：`session-query/session-query`

- **一句话职责**：给应用代码一个统一的 `ctx.sessionQuery`，用于列出、过滤、读取、检索会话历史，看有界的事件上下文，追踪会话与事件关系。
- **规模**：2,285 行，13 个源文件；`ctx.sessionQuery`。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | 服务定义：抽象 `SessionQueryEngine`、具体读操作、配置校验 |
| `src/corpus.ts` | 活优先语料解析、可选持久化绑定、批量投影 |
| `src/observation.ts` | 活优先点观察 + 按 revision 键的有界 prepared 缓存 |
| `src/types.ts` | 公开记录、过滤、请求与分页类型 |
| `src/cold-read.ts` | 基于句柄的冷日志读 + 内存里的打断修复 |
| `src/tracing.ts` | 一次性的会话谱系与事件关系追踪 |
| `src/filters.ts` | provider 无关的谓词与字面文本扫描 |

这个包**从不单独挂载**：它由具体后端（出厂是 `session-query-sqlite`）提供实现。它的设计可以概括为一句"一个分离、三条承诺"：

- **活优先的逻辑语料**：每次读取解析出一个一致的观察——活的 `ctx.sessions` 赢，可选的 `ctx.sessionPersistence` 补其余，冲突的不可变 header 直接失败而不是合并。
- **分离的返回值**：所有返回的 header、事件、记录都是克隆；不暴露活状态，也不保留订阅。
- **精确读在本地实现，检索抽象出去**：读、过滤、追踪在这里实现一次；两个全文检索方法是后端唯一拥有的抽象面。
- **一条规范 surface 折叠**：`listEvents`、`readSurface`、`traceEvent` 用同一个 `dsh-session` 折叠校验整条日志，所以检索与追踪和模型历史推导结论一致。

源码：`packages/session-query/session-query/src/index.ts`

```ts
abstract searchSessions(
  request: SessionSearchRequest,
  exec?: SessionSearchExecContext,
): Promise<SessionSearchPage<SessionSearchHit>>
abstract searchEvents(
  request: SessionEventSearchRequest,
  exec?: SessionSearchExecContext,
): Promise<SessionEventSearchPage>
```

**逻辑记录与有界读取**是这一节的正文，两者要在同一段里讲清楚，因为它们互相解释。

所谓"逻辑记录"，是指读出来的东西带着**来源可用性**，而不是假装只有一个来源。`SessionRecord` 同时给出 `live` 与 `persisted` 两个布尔和一个可选的 `formatStatus`；`SessionLogSnapshot`、`SessionSurfaceSnapshot` 都带 `inheritedEventCount`，让调用方不靠"从日志里猜"就能区分继承与自有事件。`SessionEventSurface` 用 `'current' | 'shadowed' | 'log-only'` 三值分类，这个分类与模型历史推导用的是同一套 `foldSurface()` 转换。

有界读取有三层边界。第一层是**窗口**：`readEvent(request)` 返回一条完整事件加上它周围的原始日志窗口，`before`/`after` 受 `readWindowMax`（默认 50）限制，超界是 `SESSION_QUERY_INVALID_FILTER`。第二层是**观测缓存**：`observeSession` 不走列表预检，活观察把切点固定在当前日志长度、第一次读才物化 `events`，所以只要 header、只要游标、只要投影的消费者永远不拷贝日志；冷路径先 `stat`，再查自己的有界缓存（键是持久化实例 + `stat` 的 revision），revision 没变就复用恢复出来的未发布 Session、不重读日志，变了或换了后端实例就经句柄重载并替换条目。缓存容量是 `preparedSessionCacheSize`（默认 5），LRU 淘汰，被活跃观察租约钉住的条目不淘汰，读取中途变成活会话的会重试活路径。第三层是**并发**：`persistedReadConcurrency`（默认 4）限制一次批量标题读里的持久化读。

冷读的修复语义与第14章一致，只是写法不同：一条崩在中间的冷日志在内存里用 `interruptedTurnClosers` 配平，**持久化侧一个字节都不改**。冷 `SessionObservation` 会报告 `persistedEventCount`，把存储前缀和内存里的修复分开；活观察省略这个字段，因为活日志没有读时修复。

`readSession` 通过 `Session.create` 重放日志，从而复用 resume 的校验。过滤器的语义要知道：数组之间 AND，同一子句里的列表值 OR，空列表匹配零条，范围闭区间；畸形范围或封闭联合的未知值以 `SESSION_QUERY_INVALID_FILTER` 失败。`text` 子句是**字面子串扫描**（大小写不敏感、空白灵活），不是全文检索——需要排序召回时用后端提供的两个检索方法。

**失败与边界**：所有失败都带稳定的 `SessionQueryError.code`。会碰到的是 `SESSION_QUERY_SESSION_NOT_FOUND`（id 不存在）、`SESSION_QUERY_SOURCE_CONFLICT`（同一会话的活与持久观察在不可变 header 上不一致）、`SESSION_QUERY_PERSISTENCE_FAILED`（挂载的持久化不可读）、`SESSION_QUERY_CORRUPT_SESSION`（持久记录过不了 Session 校验，或活/准备观察的投影计算失败）、`SESSION_QUERY_INVALID_SURFACE`（装载的日志破坏 surface 契约）。投影失败保留原始错误为 `cause`。一条重要的隔离：指向已知活会话的读**永不**咨询持久化，所以一个坏掉的后端无法让当前内存历史变得不可读。

## 全文检索：`session-query/session-query-sqlite`

- **一句话职责**：在独立派生库里建 SQLite FTS5 索引，为"跨会话"和"单会话内"两种检索提供排序与游标分页。
- **规模**：1,782 行，3 个源文件；注册到 `ctx.sessionQuery`。
- **源码结构**：`src/index.ts`（1,132 行）是配置、`openAt` 生命周期、串行化协调、查询执行与游标；`src/query.ts`（477 行）是请求规范化、参数化谓词、片段、谓词与绑定预算；`src/schema.ts`（173 行）是数据库 schema、应用 id 归属、原地重置、仅属主可读的文件创建。

配置里最能影响行为的是 `openAt`：`startup` 在激活时打开，`first-search` 把 SQLite 模块推迟到第一次检索（于是 SQLite 的实验性警告也推迟，且非法数据库在那次检索失败而不是在服务激活时失败），`never` 关闭全文检索但继承的精确读仍然可用。其余是 `path`（必填的独立索引路径或 `:memory:`）、`journalMode`、`defaultLimit` 20、`maxLimit` 100、`snippetChars` 240。

**索引与动源分离**是它最重要的结构决定：FTS 行活在一个专用的、可丢弃的数据库里，会话持久化的数据库**永不**在这里打开。持久化的 FTS 行跨重启存活；活会话用连接局部的 TEMP 表遮蔽同一会话的持久基表，活的所有者脱离后基表重新显现。两种表都用数值 `seed_length` 保留精确的继承切点——重建出来的 header 只暴露 `isSeeded`，切点参与活指纹与持久源 revision 的比较。

每次检索是一次串行观察：列持久化快照 → 逐会话比对 revision 与已索引行 → 只经读句柄读新增或变化的日志（在内存里配平被打断的最后一轮，绝不写回）→ 抽取语义文档 → 在一个事务里提交协调 → 再执行查询。重复查询与未变的重新打开什么都不读；换库、或者观测到新增、变化、删除、被外部修复的源，会在下一次稳定观察时协调。源或事务失败则什么都不提交，下一次检索重试。

查询文本是**一个字面短语**：trim、空白归一化，然后整体引用进一个 FTS5 短语，所以引号、`OR`、`NEAR`、`*` 都只是数据、不是可执行语法；索引前文档里保留的高亮标记也会被剥掉。排序是确定性的：先看真实的高亮匹配段数量，再并列短文档，然后按事件时间、会话 id、seq 破并列。游标是不透明的 `SessionSearchCursor`，绑定到精确的规范化请求；相关语料一变游标就过期（`SESSION_QUERY_STALE_CURSOR`），会话内的游标能撑过无关会话的变化，跨会话的不能。

**失败与边界**：`SESSION_QUERY_SEARCH_DISABLED`（`openAt: never`）、`SESSION_QUERY_INDEX_FAILED`（索引打不开或无法协调）、`SESSION_QUERY_SESSION_NOT_FOUND`、`SESSION_QUERY_STALE_CURSOR`（语料在两页之间变了，要重试整个检索）、`SESSION_QUERY_INVALID_CURSOR`（游标不属于这次请求）。超出编译后谓词预算（跨会话合计 14 个、会话内 13 个）或 SQLite 可移植的 32,766 绑定上限的请求，在准备语句之前就以 `SESSION_QUERY_INVALID_FILTER` 失败。取消在同步的 SQLite 调用之间被尊重；已经在 JavaScript 线程上执行的语句无法中断。另外两点：`unicode61` 分词器匹配 token 与短语，**不**匹配任意子串（`AI` 不会命中 token `BRAID`，需要字面扫描时用 `filterEvents()` 的 `text` 子句）；索引路径在一个进程里只能有一个所有者，指向会话持久化数据库会被拒绝。

## 导出：`session-query/session-log-export`

- **一句话职责**：让 Web 界面把一个会话的完整历史导出成可复制的 Markdown 或可下载的 ZIP。
- **规模**：2,015 行，10 个源文件；`ctx.sessionLogDownload`（浏览器侧）。
- **源码结构**：Host 半侧是 `src/index.ts`（`/export` 命令 + 精确的 `GET`/`HEAD /api/session.export` 与 `/api/session.markdown` Fetch 路由）、`src/archive.ts`（有界 ZIP 流）、`src/markdown.ts`（Markdown 渲染）；浏览器半侧是 `src/client/index.ts`（下载与抄录控制器 + UI，并观察 `command/executed`，所以只有提交命令的那个浏览器开始下载）。

这是个双面包，值得分开看。**ZIP 一侧**的路由是特性自有的精确 Fetch 贡献；Connection 负责 Host/Origin 与浏览器会话检查并桥接流式 `Response`，本包自己负责查询校验、活会话 flush、基于句柄的日志读与附件读、ZIP 生成与 HTTP 状态语义。ZIP 里装该会话、它的 subagent（`origin: 'subagent'`）以及附件；side 会话和保留了父 id 的普通 fork 属于别的对话，**不**包含在内。每条逻辑日志在归档里用当前代际的规范文件名（v0 是 `session.jsonl`，否则 `session.vN.jsonl`），子会话目录下同样如此。图片放 `media/<attachmentId>.<ext>`，通用文件放 `files/<digest-prefix>/<digest>/<name>`，并且字节按有界分块读写压缩，导出大文件不会整体缓存在内存里。一个后端读不到的引用（对象被删、会话命名了从未存在字节的文件卡、后端判为非法）会被略过并记进 `attachments-missing.txt`，附上归档路径与原因，其余归档照常下载。

**Markdown 一侧**走 `ctx.sessionQuery.readSession` 拿到完整活优先逻辑日志，再把事件交给一个纯函数 formatter；它另外单独问 `ctx.get('sessionPersistence')?.stat` 拿可选产物路径。这是一次分离的导出观察：不创建 Agent、不保留 Session、不写任何会话数据。产物路径以 `Session file:` 动态围栏文本块原样出现在标题之后，没有就整块省略。结构性标签（`Assistant`、`Tool`、附件占位符）刻意保持英文，原文消息文本不变。

抄录的形态规则值得记住：开头是最新的日志承载标题；人类用户消息按时间顺序成为引用块；最终 assistant 回复保持普通 Markdown；同一轮里更早的 assistant 评论与工具活动被折叠到该轮最终回复之前的可折叠 `<details>` 段里。如果一个回合最后一条已提交 assistant 消息带工具调用，那这一轮就没有最终回复，全部活动保持折叠。只导出 append 类消息事件；未闭合的 assistant 代码围栏在消息边界处补闭合，四空格或制表符缩进的代码保留缩进。推理块、system 与 developer 消息、来源 kind 不是 `user` 的注入式用户角色上下文、请求头与上下文、运行时记录都被省略。因为读的是已提交原始日志，压缩时发生的 surface 替换不会抹掉更早的消息，fork 继承来的历史也只出现一次。

**失败与边界**：对话框在 ZIP 流开始之前就失败（例如端点不可达或配置错误）时显示准备错误；后代会话读失败、或附件读失败（缺对象之外的失败）由浏览器的下载管理器在浏览器接受 GET 之后报告，不是对话框。Markdown 准备失败弹一个"请重试会话读取"的 toast，剪贴板写失败弹另一个"检查剪贴板权限"的 toast；两者都不会为部分或缺失的抄录报成功。剪贴板是浏览器全局的唯一目的地，所以这个插件实例一次只跑一个抄录；挂起期间的第二次请求加入那次操作并保留第一次点击的会话。操作系统剪贴板一旦接受了写入，就无法回滚。

## 非会话存储：`storage/storage`、`storage-domain`、`storage-json`、`storage-sqlite`

- **一句话职责**：给宿主代码一个持久、带 schema 校验的非会话数据层，以"枢纽 + 后端 + 域形态"三段式组成。
- **规模**：364 / 910 / 844 / 516 行，分别 4 / 5 / 5 / 3 个源文件；`ctx.storage`、`ctx.storageDomain`，两个后端分别注册名为 `json` 与 `sqlite`。
- **源码结构**：

| 包 | 关键文件 | 职责 |
|---|---|---|
| `storage/storage` | `src/backend.ts`（168 行） | 后端契约：facet、unit、`UNIT_NAME_RE` |
| | `src/registry.ts`（62 行） | 名字 → 后端表与注册 disposer |
| `storage/storage-domain` | `src/spec.ts`（163 行） | `defineDomain`、`domainTable`、描述符投影 |
| | `src/domain.ts`（409 行） | 打开后的域运行时：写链、表与全局句柄、关闭 |
| `storage/storage-json` | `src/per-record-unit.ts`（379 行） | 目录树即权威的一记录一文档 |
| | `src/single-unit.ts`（161 行）、`src/atomic.ts`（57 行） | 整单元内存权威 + 原子发布 |
| `storage/storage-sqlite` | `src/unit.ts`（215 行） | 语句复用、JSON 值解析、关闭 |
| | `src/schema.ts`（119 行） | 打开序列、物理布局版本、元数据表 |

**枢纽不碰 IO**。`ctx.storage` 只有两张表：名字 → 后端，以及形态名 → facility。后端包注册自己的介质所有者，形态包挂载自己的 facility，两者不需要知道对方的细节。多个后端可以并排挂着，哪个后端服务哪个域是**域形态的配置**（它的路由表），绝不是枢纽范围的二选一。注册与挂载都是 effect：`register()` 和 `mount()` 返回 disposer，处置只移除那一份贡献，不关闭后端（由拥有的插件在注销后关闭）。激活不会与注册赛跑，因为每个后端插件还会发布一个只用于生命周期的服务键，形态 provider 注入这些键，于是域形态只在所有配置的后端注册完成之后才激活。

**后端契约**只有两个成员和一个 facet：`StorageBackend` 有可选的 `kv`（唯一的 facet）和 `close()`；`KvFacet.open(descriptor)` 打开一个 unit。打开一个 unit 会创建它（物化可以推迟到第一次写，但 `loadAll` 必须立刻能给出空形状）。带整单元版本戳的后端会拒绝 `descriptor.version` 与 `compatibleVersions` 之外的已存版本（`version-mismatch`）；文档型的 per-record 布局把不被接受的文档读成"缺失"。无法解析为该单元的介质以 `malformed-medium` 拒绝。同名 unit 未关闭就二次打开是调用方 bug，会拒绝。

源码：`packages/storage/storage/src/backend.ts`

```ts
export interface StorageBackend {
  readonly kv?: KvFacet
  close(): Promise<void>
}
export interface KvFacet {
  open(descriptor: KvUnitDescriptor): Promise<KvUnit>
}
```

`KvUnit` 的注释里写死了三条边界，读的时候别漏：**这一层不序列化并发写**（写序是调用方的责任，域层每个 unit 一条写链），整文档与行存储调用在介质上是原子的，而 per-record 批在解析之前被打断**可能部分应用**；解析后的写是持久的，per-record 删除在 POSIX 上会同步目录变更才解析；`close` 之后的任何调用以 `closed` 拒绝。

**域对象**这一层是"内存权威、介质是持久投影"：读从已校验的内存状态同步返回；每次写排进该域唯一的一条写链，先持久化、再改内存、最后发 `domain/changed`。被拒的后端写不会发布域变更；`unknown-state` 拒绝会把读与后续写隔离到 close 为止。`put`、`delete`、`deleteMany`、`update`、`global.set` 都排在这条链上，`update` 的变换在它自己的链位置执行，所以并发更新不会交错。记录是普通不可变数据——返回的就是存的那些对象，不能就地改。

`DomainFacility.open(spec)` 的顺序是严格的，任何一步失败都让整个调用失败：名字已经打开或仍在关闭（`already-open`）→ 解析路由（`backend-not-found`）→ 要求 `kv` facet（`facet-unsupported`）→ 打开 unit（后端错误透出）→ 加载并校验每条存储记录与全局（`invalid-record`）→ 构造域。

源码：`packages/storage/storage-domain/src/spec.ts`

```ts
const workspaceSpec = defineDomain({
  name: 'workspace',
  version: 1,
  tables: { workspaces: domainTable(workspaceRecordSchema) },
})
```

`defineDomain` 在拥有的包的模块加载期就失败即拒绝：名字不合法、版本不是非负整数、全局 schema 接受 `null`。记录 schema 用 zod，所以 `z.infer` 不会重复定义消费者类型；插件的 `Config` 仍然是 schemastery。

**两个后端的差异在于"谁是权威"**。`storage-json` 的 `single` 布局让内存权威：每次写改内存、序列化整状态、原子替换 `<unit>.json`；序列化失败会恢复所有受影响的内存值，不确定的 IO 结果要求重开而不是从这个快照继续。`per-record` 布局让目录树权威：每次 put/delete 只改一个 `<unit>/<table>/<key>.json`，`loadAll()` 重读树；批删除先把文档改名移出可读集合，POSIX 上同步目录，再 unlink 暂存副本。键必须匹配 `[a-zA-Z0-9_-]+`，不安全的键在任何文件操作之前就被拒绝。`storage-sqlite` 是"一记录一行"：每个 unit 表变成物理 STRICT 表 `u_<unit>_<table>(key TEXT PRIMARY KEY, value TEXT)`，`value` 存记录的 JSON 文本，全局单例放在共享的 `unit_globals` 表；更新一个键只替换一行数据，推进单元版本戳也只更新元数据。物理布局版本放在 `PRAGMA user_version` 里并要求精确匹配（域兼容性**不**迁移数据库布局）。

**失败与边界**：域失败码是 `already-open`、`facet-unsupported`、`invalid-record`（会指名表与键）、`missing-key`（对不存在记录做 `update`）、`closed`；后端失败如 `version-mismatch` 原样透出。`storage-json` 的 per-record 批在解析前被打断可能部分应用；一次无法恢复其可读或持久状态的批以 `unknown-state` 拒绝，之后除 `close()` 外每个操作都拒绝。`storage-sqlite` 的批删除用一个事务（必要时含版本更新），SQLite 成功回滚就数据与版本戳都不变，`BEGIN` 失败让批未应用并在同一句柄上允许重试；如果回滚本身失败，就留一个 `unknown-state` `StorageError`、cause 是包含两个失败的 `AggregateError`，事务结果未知——关掉后端与域、新建后端先看清存的什么再决定是否重试。`node:sqlite` 是同步驱动，每次写调用都会阻塞 JavaScript 线程。

## 内容寻址附件：`attachment/attachment` 与 `attachment-local`

- **一句话职责**：把图片与任意文件变成不可变的、内容寻址的引用，让会话事件只携带引用与元数据。
- **规模**：717 / 1,622 行，分别 6 / 9 个源文件；`ctx.attachments`。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `attachment/src/index.ts`（293 行） | 抽象 `AttachmentStore` 服务与再导出 |
| `attachment/src/types.ts`（171 行） | 持久词表：引用、上限、上传与存储负载 |
| `attachment/src/admission.ts`（74 行） | 规范 base64 强制与编码上传的存储委托 |
| `attachment-local/src/store.ts`（457 行） | 内容寻址的写与校验读：暂存、硬链接发布、fsync 链、摘要校验 |
| `attachment-local/src/request-image.ts`（253 行） | 路由专用的请求变换、缓存身份、单飞 |
| `attachment-local/src/file-store.ts`（183 行） | 逐字节流式文件写、校验流式读、安全文件名 |

接缝的设计决定可以逐条读：**先归一化再持久化，然后才是事件**——每个源在整批按序发布之前就被准备和校验，所以会话日志永远不会引用一次部分完成或失败的归一化；**不可变且与保留策略无关**——对象发布后不可变，恢复与会话 fork 可能共享它们，所以引用感知的垃圾回收被推迟而不是绑定到某个会话的删除；**读时校验**——读拿提供的引用去校验不可变对象，不咨询 Session；**角色中立的图片块**——`dsh-llm` 的 `ImageBlock` 携带 `ImageAttachmentRef`，provider 适配器在路由选定的目标尺寸与字节目标上把它解析成确定性的请求版本；**按错误码路由**——`AttachmentError` 继承依赖自由的 `dsh-error` 的 `HarnessError`，工具结果保留它的 `name` 与 `code`，消费者用跨重复安装也能匹配的 `isAttachmentError` 并按 `code` 路由。

服务家族的公开面按入口分：宿主提示词消费者调 `admitPromptContent()`（持久化编码后的图片、原样通过引用、并把每张图计入单消息图片数与聚合字节上限）；编码型协议适配器调 `admitEncodedFile()`（先校验规范 base64）；通用文件调用方按"已有字节"选 `saveFile`、按"有界异步字节源"选 `saveFileStream`，两者返回同一种持久引用。

源码：`packages/attachment/attachment/src/index.ts`

```ts
saveFile(input: SaveFileAttachment): Promise<FileAttachmentRef>
saveFileStream(input: SaveFileStreamAttachment): Promise<FileAttachmentRef>
async *readFileStream(ref: FileAttachmentRef, signal?: AbortSignal): AsyncIterable<Uint8Array>
fileHostPath(ref: FileAttachmentRef): string | undefined
```

**本机实现的对象布局与 fsync 链**值得单独记：对象的落点是 `<DSH_HOME>/attachments/v1/objects/<sha256-前缀>/<sha256>`，同字节去重成一个对象和一个 `sha256:` id。在第一次写之前，进程会把 home 的每一级祖先目录一路同步到文件系统根一次——这样"另一个进程创建了但还没同步的目录"绝不会被误当成安全边界。然后写路径在 `v1/tmp` 暂存字节、同步临时文件、用独占硬链接原子发布、再同步发布目录（Windows 上交由文件系统元数据日志负责条目持久性）。所以**一次 save 解析之后，它报告的引用就是持久的**：仅有一个已同步的文件不够，因为它的目录条目可能从没落到存储。

通用文件的字节有唯一规范对象 `<DSH_HOME>/attachments/v1/file-objects/<digest-prefix>/<digest>`；每条引用路径 `<DSH_HOME>/attachments/v1/files/<digest-prefix>/<digest>/<name>` 是指向它的只读硬链接，所以同字节不同名不会重复占用磁盘。`readFileStream` 按有界分块读引用路径，并在消费者成功结束之前校验完整摘要与记录字节数。

图片路径是**归一化一次、按路由投影**：准入持久化一份 provider 无关的归一化附件，请求投影派生确定性变体而不重写持久历史。归一化应用 EXIF 方向、去掉元数据与色彩配置、保留透明度，在 2048×2048 的总像素预算和 8192 长边之下缩放；带 alpha 用 WebP、不透明用 JPEG，共享 85/75/60 的质量阶梯，候选全都超过字节目标时保留最小的那个。请求版本落在 `<DSH_HOME>/cache/attachments/request-images/`，缓存身份包含附件 id、变换版本、目标尺寸、两个字节上限、缩放控制与固定编码器设置；清掉这个缓存不伤持久附件，后续读取会重新生成。并发调用方共享一次变换与一次缓存写，只有当没有等待者时取消才会停掉共享工作。

**附件校验**这条边界必须写清：图片读收到完整引用（规范 `sha256:` id），在存储树里派生对象路径、校验完整摘要、探测图片头；实际格式、字节长度、宽度、高度都必须与提供的引用一致。返回的引用保留可选的 `name` 与 `originalDimensions` 作为**调用方提供的展示信息**，这两个字段不拿文件校验。读既不咨询会话历史也不重新施加准入上限——**上限是写时策略**：以后收紧上限永远不会让已经准入的历史变得不可读。缺对象或校验失败让读拒绝。

**失败与边界**：附加时可能被拒的情形是格式不支持、超过字节/像素/单边上限、或者字节与声明的类型不符；任何一张图被拒，整条消息失败，什么都不发布。之后的读失败发生在"存储的图片被删除或损坏"时。请求图片成功的结果总满足 `ImageRequestTarget.maxImageBytes`；即使 1×1 都装不下硬上限时以 `IMAGE_REQUEST_TOO_LARGE` 失败。`ATTACHMENT_FILES_UNSUPPORTED` 与 `ATTACHMENT_PROJECTION_UNSUPPORTED` 是未实现对应能力的后端给出的默认拒绝。存储从不自动删除——没有垃圾回收，也没有引用模型。

## 工具结果溢出：`spill/spill`、`spill-local`、`spill-policy`

- **一句话职责**：把放不进上下文的完整工具结果存成可检索的文件，模型只看有界预览加一条取回提示。
- **规模**：138 / 727 / 346 行，分别 2 / 3 / 4 个源文件；`ctx.spillStore`。
- **源码结构**：`spill/src/index.ts` 只有抽象 `SpillStore.saveText`；`spill/src/types.ts` 是 `SaveTextSpill`、`SpillRef`、品牌化 `SpillLocator`、`SpillOwner`、`SpillSource`；`spill-local/src/store.ts`（131 行）是无 Cordis 依赖的存储机制，`spill-local/src/cleanup.ts`（431 行）是一次性年龄清扫，`spill-local/src/index.ts`（165 行）是服务与生命周期；`spill-policy/src/retention.ts`（104 行）是纯的有序首尾保留函数，`spill-policy/src/notice.ts`（59 行）是浏览器安全的提示格式与识别。

接缝刻意只有一个方法。它没有保留策略、没有结果替换、没有取回或检索 API——那些属于别的包。`SaveTextSpill` 把存储归属与来源描述分开，`SpillSource` 接受工具来源 `{ kind: 'tool', toolName, callId, label }` 或 `{ kind: 'session-reference', sessionId, label }`；来源描述与所有者命名空间都不授予读权限。

源码：`packages/spill/spill/src/types.ts`

```ts
export interface SpillRef {
  locator: SpillLocator
  bytes: number
  retrievalHint: string
}
```

三个字段的用法在注释里定死了：`locator` 是后端产出的不透明、面向模型的句柄（对本地后端就是文件路径，也可能是 URI 或其它键）；`bytes` 是写入的精确 UTF-8 字节数；`retrievalHint` 是消费者展示给模型的指导——本地后端给的是 "Use read with offset/limit, or grep this path to search within it."。消费者**渲染**定位符加提示，永不解析定位符本身。

归属按会话分组：fork 出来的会话从种子日志继承既有定位符而不拷贝、不重新归属；fork 之后的新溢出用子会话 id。会话引用产物归属于**接收上下文的目标会话**，不是被引用的源会话。`suggestedName` 只是提示——后端把它消毒成一个安全路径段，绝不当作路径信任。

**溢出上限这一侧**是 `spill-policy` 的全部内容。它挂在 `tools/post-execute`（前置监听器，先委托再对已接受的内容做有界化）和 `tools/ptc-dispatch-log`（共用同一个助手）。文本与图片在 post-execute 策略接受结果之后**共享**同一个 `maxInlineTokens` 预算，省略这个字段就关闭保留。超限结果保持原始顺序：两端各拿"扣掉省略提示之后剩余预算"的一半；文本可以被切开，而每张图整留或整弃，落在被省略区间里的图片一并省略。一次成功的替换留在配置的 token 估计之内，形如：

```text
<保留的首尾预览>

(Omitted N bytes. Full formatted result stored at: /…/session-…/…-web_fetch.txt. Use read with offset/limit, or grep this path to search within it.)
```

提示里还会报告被省略的图片张数。没有任何预览能放下时允许"只有提示"的结果；如果提示本身超过上限，原始内容保持可见。完整结果文件保留所有被接受的文本，并在每个图片位置留一个附件路径，所以模型可以先 `read` 再 `read_image`；**附件字节不会复制进这个文件**，本地附件对象独立于溢出清理存活。

哪些结果会被处理：策略接受 text/image 序列；预算内的结果、`read`、被阻断的决定、值替换和其它块类型原样通过；纯文本的嵌套结果只在它们的日志副本里被有界化。在策略之前由 provider 或工具施加的上限在这里无法恢复。PTC 程序拿到完整规范值；带图片的子结果在转发给模型之前被有界化，每张图都被省略时模型仍收到保留的文本与恢复提示；派发日志用的是同一份保留后内容，而纯文本子调用记（含 `read`）是异步有界化的，不阻塞程序值。

**失败与边界**：`saveText` 只在真实存储失败时拒绝（权限、空间不足、后端不可用）；调用方决定怎么降级。出厂策略把拒绝当尽力而为——记一条警告、保留原始内联结果，所以一次溢出失败绝不会把成功的工具调用变成错误，也不会把内容藏起来。策略侧的其它尽力而为失败同理：缺所有者或溢出后端、存储失败、缺路由图片计价、或拿不到执行世界的图片路径，都记警告并保留原始内容；策略从不拿一个读不到的路径去替换图片。负数、小数或非安全整数的预算在**插件加载时**失败，而不是污染每次调用的行为。

**本地后端的安全边界**是 `spill-local` 的正文：原则是"溢出的产物必须私有且不可重定向"。根目录私有（0700），会话目录是稳定哈希，叶子名是不可预测的随机前缀加消毒后的建议名，写入是 `open(path, 'wx', 0o600)`——**对任何已存在路径（包括符号链接）都失败**，所以预先放好的目标无法重定向它。`encodeSegment` 把 `[A-Za-z0-9._-]` 之外的每个字符（连 `~` 本身）转义成 `~XXXX` 形式，使映射在所有 JS 字符串上是单射：分隔符、`../`、NUL、绝对路径都无法逃出一个段，整段的 `.`/`..` 也被转义。启动后的一次尽力清扫扫描配置的根和历史默认根，删修改时间严格早于截止值的常规文件、清空会话目录、只移除空的历史默认根；它解析文件系统身份、从不跟随或删除符号链接、跳过无关条目，POSIX 上只接受当前用户拥有、组与其他不可写、且受祖先路径保护免于替换的根与会话目录（`/tmp` 这类可写且带 sticky 位的临时目录例外）。长活进程要到重启才再扫。

## 工作区：`workspace/workspace`

- **一句话职责**：维护一份有序、持久的项目目录列表和每个目录里跑过的会话。
- **规模**：1,475 行，5 个源文件；`ctx.workspaceRegistry`。
- **源码结构**：`src/index.ts`（940 行）是注册表服务、header 索引、历史引导、操作串行化；`src/entity.ts`（235 行）是 `Workspace` 与它唯一的 `mutate` 写路径；`src/spec.ts`（84 行）是域声明（版本 2）；`src/paths.ts`（57 行）是 `realpath` 唯一性规范。

它同时是 `storage-domain` 的第一个消费者，所以读它之前先读完上面那节域对象。持久形状是 `workspace` 域（版本 2）：`workspaces` 表按 `WorkspaceId` 键控，外加一个全局状态持有 `workspaceIds`（权威显示顺序）、`archivedSessionIds`、`pinnedSessionIds`、可选的 `defaultWorkspaceId`、以及可选的 `pendingMutation` 标记。

**唯一性规范只有一条**：`fs.realpath`。路径按规范化后存储，所以指向已拥有目录的符号链接会撞车，唯一性就是规范路径的字符串相等。归属从"记账"开始：header 索引校验有序的 `sessionIds`，缺目录的候选保留它们的记账，其它非法候选在读取时被过滤、在下一次变更时被剪掉；`getSessionHeaders()` 按同一顺序返回被索引的 header，**不做持久化 IO**。引导与归属校验只读 `SessionHeader` 字段，从不装载事件正文。

几条容易踩的边界：一个会话只能属于一个项目；新会话必须有能解析到项目目录的已记录目录；已经记账的会话在它被记录的完整路径缺失时（包括悬空符号链接）保留项目与顺序；缺 header、记录路径非法、已存在但不匹配的目录、以及 ENOENT 之外的失败仍然被排除。删除项目时**目录、文件与会话历史都不动**，那些会话变成未分组；同一个目录再加回来会起一个**全新**项目，没有旧会话。隐藏会话时如果它有在跑的工作（自己的回合、运行中的 subagent、后台作业、活跃提醒），注册表拒绝并列出在跑的东西；要求先停的调用方会按用户自己的停止动作把它停掉，然后再隐藏。

**两个写操作的显式标记**是它最重要的崩溃恢复机制：创建与删除在记录/顺序可能分叉之前先持久化 `pendingMutation` 标记，于是启动时能正好完成被打断的操作，而无标记的分叉以损坏响亮地失败。创建或删除的第二次写失败时，缓存与先前的顺序会回滚；操作与其回滚都失败时，持久标记仍指名被打断的操作，下一次启动完成或回滚它。已提交的删除即使标记清理失败也仍报成功，下一次启动幂等地清掉标记。

归档准入在它声明的两个 Host 事件上是能力接缝：`workspace/session-activity`（waterfall）问组合里的 provider "这个会话还有什么在跑"，`workspace/session-stop`（并行）请它们停；`archiveSession(sessionId, { stopActivity: true })` 跳过活动检查、写归档、再派发停止事件，于是持久的归档集合已经为停止触发的每次唤醒把关。`workspace/session-archived` 允许在持久归档与停止请求之后做后续工作，它在注册表的写队列内部派发，所以监听器只登记工作就返回；`workspace/session-unarchiving` 让那些 provider 在归档标志被移除之前取消或结算后续工作。注册表**不**携带 Git 清理策略。

## 交付物：`deliverables/tool-present`、`workspace-changes`、`deliverable-file-references`

- **一句话职责**：说清一轮结束时"哪些文件是交付物"和"哪些文件被改了"。
- **规模**：127 / 1,320 / 31 行，分别 2 / 8 / 1 个源文件；`ctx.workspaceChanges` 由中间那个提供，另两个分别是工具和系统提示段。
- **源码结构**：`tool-present/src/index.ts`（110 行）+ `types.ts`（17 行，纯类型出口）；`workspace-changes/src/recorder.ts`（423 行）+ `git.ts`（279 行）+ `index.ts`（192 行）+ `compare.ts`（66 行）+ `numstat.ts`（52 行）；`deliverable-file-references/src/index.ts`。

**`present`** 只记录路径与可选描述，不拷贝文件内容。它把相对路径解析到会话工作目录、把绝对路径原样接受，路径经配置的文件系统 provider 校验并检查常规文件元数据（不读内容）。成功的结果在最终 `tools/result` 通知时追加 `deliverables/presented`（含嵌套调用）；后来外层程序失败不会撤销已完成的声明，被阻断的结果什么都不发布。缺失文件、目录、末尾符号链接、被 provider 拒绝的路径分别以 `FsError`（`FS_NOT_FOUND`、`FS_NOT_REGULAR_FILE`、`FS_PERMISSION_DENIED` 等）失败；空路径或文件数超出 1 到 `maxFiles`（默认 8）报 `ToolArgsError`（`INVALID_ARGS`）；没有 agent 会话或没有打开的回合报 `ToolContextUnavailableError`（`TOOL_CONTEXT_UNAVAILABLE`）。沙箱私有 `/tmp` 里的文件必须先写到会话文件系统能访问的地方。

**工作区变更**是这一章最重的机制，需要按"快照 + 捕获 + 对比"三段读。

第一段是 git 快照。每个会话一个 `TurnRecorder` 串行化它的 git 工作。`turn/start` 排队基线：`rev-parse` 每个会话只定位一次仓库，并创建该会话的临时对象目录；然后用一个从仓库索引播种的临时索引做 `add --all --ignore-errors` 与 `write-tree` 得到树 id（不可读文件被跳过，git 的退出码 1 表示被接受）。每个回合持有自己的状态对象，所以一个被打断的回合仍在跑的记录会在下一回合开始时保留那一回合的文件。每条命令都以 `GIT_OBJECT_DIRECTORY` 指向临时目录、`GIT_ALTERNATE_OBJECT_DIRECTORIES` 指向仓库对象运行，于是已提交内容从仓库读、新对象永不落到那里——**仓库的索引、对象、工作树与 refs 全程不动**，用户先前未提交的改动绝不会进到摘要里。每个 `tools/pre-execute` 在工具运行之前等这条队列，所以任何变更都不可能先于它的基线。

第二段是整文件捕获，覆盖 git 不管的路径。`write`、`edit`、会变更的 `str_replace_editor` 调用解析出目标并取得变更守卫之后，记录器在变更之前把那个确切文件拷进会话临时目录（每回合每路径一次），回合结束时再拷一次；副本按字节的 SHA-1 命名，所以同内容只存一次。这一步不需要 git。文件系统的 `fs/write-intent`、`fs/edit-intent`、`fs/delete-intent` 三个 waterfall 委托守卫决定、然后排队并等待对已解析目标的捕获完成，才允许变更；`tool/result` 只是标记"这一回合有结果要记"。`agent/turn-stopping` 在回合内部记录：第二次快照、两次树之间的 `diff-tree -r -M --numstat`、在工作树内对被捕获路径做 `check-ignore`、对每个未被覆盖的路径做第二次拷贝与逐行比较、追加事件、并把摘要连同每个列出文件的两种内容来源（快照树里的路径或副本）记在事件的 seq 下。`turn/end` 只在上次记录尝试之后又有工具结果结算时才再记一次，这覆盖了中止、失败与被转向的回合而不会重复失败的尝试。

第三段是**逐文件对比**。`ctx.workspaceChanges.summary(sessionId, seq)` 返回那个 seq 的事件宣布的摘要，会话处置后或本 Host 进程从未记录过时返回 undefined；`diff(sessionId, seq, index, signal)` 比较该索引列出的文件的回合起、止内容：三行上下文的 hunk，来自两棵快照树或两份副本；一侧被 git 报为二进制或含 NUL 字节时是 `binary`；一侧大于 `maxFileBytes` 时是 `oversized`；逐行比较跑过 `diffTimeoutMs`（默认 100）就退化成"一个 hunk 替换全部行"并标记 `coarse`。仓库发现与显示路径跟随回合开始时的目录，文件捕获跟随操作解析出的目标——即使会话中途换了目录。每个文件带一个持久的 `path`（在目录内是相对路径，在外是绝对路径）和一个用于排序与标签的 `display`。

配置的六个界都参与"溢出上限"这层语义：`timeoutMs` 3000（单条 git 命令超时就放弃该回合记录）、`outputMaxBytes` 8388608（单条命令保留的 git 输出，超过就放弃）、`maxFiles` 500（一个摘要携带的文件数，`total` 仍报完整计数）、`maxFileBytes` 2097152（可被捕获或在对比中从快照读取的文件大小，更大的文件没有对比、围绕文件工具编辑捕获的还会被列出来但没有行数）、`diffTimeoutMs` 100。子模块与嵌套仓库作为 gitlink 记录，内部变更不出现；`/tmp` 或平台临时目录下的文件除非在仓库内否则排除；末尾换行缺失的差异算未变，而 git 仍会数那一行。

**`deliverable-file-references`** 只有 31 行，但它解释了这套交付物词汇怎么进到模型：它把 `ui:deliverable-file-references` 注册在共享的 `DELIVERABLE_FILE_REFERENCES` 顺序上，给 Web 与 SDK 会话一段**完全相同**的固定系统提示段落，要求用绝对路径的 Markdown 链接与图片目标（这样早前回复里的引用会在会话工作目录变化之后仍指向同一个文件）。它不实现渲染、文件访问或 `present`：宿主仍然负责这三样。

**失败与边界**：`workspace-changes` 里，一条失败的步骤会放弃该回合的记录并记警告，下一回合重新开始。快照写入走私有索引进一个会话拥有的临时对象目录，仓库自带的对象库作为只读 alternate 挂上；会话处置与插件处置中止排队工作、忘掉摘要、删掉临时目录。没有仓库或没有 git（macOS 上只有 `/usr/bin/git` 开发工具桩也算没有）时，只列文件工具编辑，工作目录充当工作区，shell 编辑缺席——这一点只记一次日志。两个仍会写进仓库自身 git 目录的 git 特性要记住：`core.splitIndex` 会写 `sharedindex.*`，git-lfs 会对变更文件跑 clean filter 并把对象存到 `.git/lfs`。最容易被忽略的边界是：摘要、快照树与捕获副本**只存在于该会话在这个 Host 进程里的生命周期**，Host 重启后重开的对话，其早前回合既没有卡片也没有对比——这是既定行为，不是缺陷。另外，一次对比会把列出的文件完整文本发给客户端（包括被忽略文件、工作目录之上的仓库文件、工作区外的文件），摘要路由只发路径、行数与回合开始目录；必须把这些内容留在 Host 上的部署要把这个插件组合出去。

## 失败与边界行为

把这一章的错误情形按"谁能修"归类，比按包归类更容易记住。

**能自愈的：缓存过期与索引落后。**`session-query` 的冷读缓存按 `stat().revision` 键控，revision 变了就重载并替换条目；`session-query-sqlite` 每次检索做一次串行协调，只读新增或变化的日志，源或事务失败就什么都不提交、下一次重试；`session-projection-cache` 的写失败只记警告、保持缓存陈旧、下一次写入自愈。这几处的共同前提是"日志是权威、派生物是投影"——所以派生物永远可以重建，代价只是重算。

**必须人工介入的：未知结果与不可读数据。**`storage-domain` 与 `storage-sqlite` 的 `unknown-state` 会隔离读与写直到关闭并重开，因为事务结果未知；`session-persistence-sqlite` 的提交或回滚结果未知让 provider 直到重启都不可用；`SESSION_STORAGE_LOCKED` 熬过 5 秒 busy 超时的锁属于活写者，必须关掉那个进程而不是替换文件；升级写入的 `storage/unreadable` 占位行让读那个会话按损坏失败，而不是悄悄跳过。判断标准是"能不能证明结果"，不能证明就必须停下来让人看。

**刻意保留、不清理的：**附件存储从不自动删除，也没有引用模型（恢复与 fork 会话可能共享对象，所以任何保留策略都要先有一个考虑会话谱系的引用模型）；溢出的本地文件只在启动时的一次性清扫里按年龄删；会话持久化没有删除或保留 API；投影缓存记录按会话累积，没有淘汰面。这些是当前策略而不是待办清单，改动前要先有产品级的保留需求。

**会被上限拒绝而不是截断的：**`maxInputBytes` 对标题输入是拒绝，不是截断；附件对超限图片是整条消息失败，不是降级；`present` 对超出 `maxFiles` 是 `INVALID_ARGS`；`workspace-changes` 对超过 `maxFileBytes` 的文件列出但不给行数与对比（并明确标记 `oversized`），对超过 `outputMaxBytes` 的 git 输出放弃该回合记录。这些地方"拒绝"比"部分完成"安全：部分完成会让人以为看到的是全部。

**按声明边界拒绝而不是猜的：**`session-query` 的冲突 header、`session-query-sqlite` 的索引库归属（拒绝别人拥有的文件、拒绝会话持久化数据库、只对已识别的派生 schema 原地重置）、`spill-local` 的符号链接与属主检查、`attachment-local` 的摘要与尺寸校验，都属于"拿不准就拒绝，并且指名原因"。写这类代码时的默认姿势应当跟它们一致。

## 要改这里从哪下手

1. **加一种检索方式**：`ctx.sessionQuery` 上除 `searchSessions`/`searchEvents` 之外的操作都是具体读，改它们等于改所有后端的行为，先确认这是你要的。只加检索维度的话，动 `session-query-sqlite/src/query.ts` 的规范化与参数化谓词，并注意两个预算（14 / 13 个谓词、32,766 个绑定）与游标的代际语义；`sessions-query` 的 `filters.ts` 是另一条路（provider 无关的字面扫描）。
2. **加一个非会话存储消费者**：从 `storage-domain/src/spec.ts` 的 `defineDomain` 开始，声明名字、版本、表和记录 schema，然后按 `storage/README.md` 的顺序挂 `storage` + 一个后端 + `storage-domain`（`backend` 指定默认路由、`routes` 按域名覆盖）。注意三条：域版本与 `compatibleVersions` 由你担保（旧记录缺的字段要声明为可选）；`per-record` 布局的键受 `[a-zA-Z0-9_-]+` 限制；写链只保证顺序，不保证跨域事务。
3. **改附件准入策略**：上限是**写时策略**，改动点全在 `attachment-local` 的 `Config`（`maxImageBytes`、`maxImagesPerMessage`、`maxMessageImageBytes`、`maxImagePixels`、`maxImageDimension`、归一化的三个界、`imageCompressionConcurrency`、`requestImageMinShrinkFactor`、`requestImageByteHeadroom`）。收紧永远不会伤历史，放宽会让旧文件的读取语义不变（读不重新施加准入）。新的归一化或编码路径要守住两条：内容寻址不动、fsync 链在 save 解析之前完成。
4. **改溢出的取舍规则**：预算与"首尾各一半"的选择是 `spill-policy` 的公开契约，`maxInlineTokens` 省略即关闭。要改分配方式就动 `src/retention.ts` 的纯函数（它只按代价选有序内容），但注意 `src/notice.ts` 的提示文本在与历史兼容的识别上被共享使用——`hasSpillNotice` 同时识别只有字节数的旧提示和带整图张数的新提示，改格式会让旧日志里的提示不再被识别。
5. **改回合变更的记录范围**：`workspace-changes` 的覆盖面由三件事决定——snapshot 覆盖（git 工作树）、intent 捕获覆盖（文件工具的写/编辑/删除/移动）、以及 `maxFileBytes`/`maxFiles`/`outputMaxBytes` 三个上限。要让 shell 编辑在无仓库目录里也出现，需要的是一个能替代缺失 `.gitignore` 的影子仓库（README 把它记为推迟项），而不是放宽捕获——放宽捕获只会让"未知是否变化"的文件变成"声称没变"。
6. **换导出格式**：Markdown 那一侧有一个纯函数 `formatSessionMarkdown(events, sourcePath?)` 可用：它只读已有的 `session/title` 事件、返回以恰好一个换行结尾的 Markdown、不做 IO、不改动事件。ZIP 那一侧的容器与文件名规则（`session[.vN].jsonl`、`media/`、`files/`、`attachments-missing.txt`）是与代际命名绑定的，改它要同时改 `session-format/src/filename.ts` 的规范名。
