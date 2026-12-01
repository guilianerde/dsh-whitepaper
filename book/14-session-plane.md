# 第14章 会话持久化与投影

第4章讲过 `core/session`：会话是内存里一条只增不改的 `SessionEvent` 日志，是整个 harness 的事实来源。进程一退，这条日志就没了。`session/` 组的职责只有一句：把这条日志变成磁盘上可恢复的历史，并把"从历史里折出来的当前值"（标题、统计、待办、工作目录）交付给客户端。

这一章按数据流向拆开这条链路：事件怎么落盘（接缝 → 后端 → 代际文件），旧文件怎么读回当前格式（相邻迁移链），落盘之后怎么折出可展示的值（投影与缓存），以及为了让"崩溃不丢一次请求、不丢一次工具副作用"而存在的 checkpoint 策略。

## 本章覆盖的包

`session/` 组共 23 个包。源码行数取自 `whitepaper/artifacts/source-facts.json`，`ctx` key 为空的包是非插件库或注册型插件。

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `session/session-persistence` | `ctx.sessionPersistence` | 659 | 定义持久化接缝：服务方法 + 每会话句柄的全部读写语义 |
| `session/session-persistence-jsonl` | 注册在 `ctx.sessionPersistence` | 5,218 | 出厂后端：每会话一份不可变代际 JSONL 文件，可选 Zstandard |
| `session/session-persistence-sqlite` | 注册在 `ctx.sessionPersistence` | 3,788 | 另一后端：一事件一行存进 SQLite，可被 SQL 查询、可导入既有 JSONL |
| `session/session-checkpoint-policy` | 无（监听三处 seam） | 83 | 在模型请求、顶层工具副作用、步边界之前强制落盘 |
| `session/session-projection` | `ctx.sessionProjections` | 1,031 | 投影注册表：把已提交事件折成整块当前值 |
| `session/session-projection-cache` | `ctx.sessionProjectionCache` | 579 | 把投影检查点持久化，让冷读跳过整条日志 |
| `session/session-format` | 无（纯库，机器抽取的 `entry`/`event`/`header`/`values` 是类型名） | 945 | 相邻迁移链的机制库：编解码分派、逐行恢复、文件名 |
| `session/session-format-catalog` | 无 | 150 | 构建期生成的静态编解码与迁移目录 |
| `session/session-format-v0-to-v1` | 无 | 2,879 | 冻结的 v0 解码器 + 到 v1 的恒等迁移（含历史归一化） |
| `session/session-format-v1-to-v2` | 无 | 1,256 | 冻结的 v1 解码器 + 把 Assistant 流嵌进消息的 v2 迁移 |
| `session/session-format-v2-to-v3` | 无 | 815 | 系统提示升格为消息、PTC 改名、信封规范化的 V3 迁移 |
| `session/session-format-v3-to-v4` | 无 | 1,717 | 工具结果升格为 tool 角色 + 消息来源改名 + 父目录补齐的 V4 迁移 |
| `session/session-title` | `ctx.sessionTitle` | 1,025 | 日志承载的标题服务：确定性兜底 + 一个可选生成 provider |
| `session/session-title-llm` | 无 | 291 | 标题生成 provider 共用的受限执行模块 |
| `session/session-title-first-prompt-llm` | 注册在 `ctx.sessionTitle` | 166 | 用首条合格人类消息生成标题的 provider |
| `session/session-stats` | 注册在 `ctx.sessionProjections` | 299 | 整条日志的轮次/步数与墙钟时间投影 `sessionStats` |
| `session/session-turn-outline` | 注册在 `ctx.sessionProjections` | 229 | 整条日志的轮次提纲投影 `turnOutline` |
| `session/session-telemetry` | `ctx.sessionTelemetry` | 479 | 上报接缝：按序捕获会话事件、脱敏、交给后端 |
| `session/session-telemetry-otel` | 注册在 `ctx.sessionTelemetry` | 661 | 经 OpenTelemetry logs 上报的后端（`FEEDBACK_ONLY` 或 `DISABLED`） |
| `session/session-log-deepseek` | `ctx.sessionLogDeepSeek` | 417 | 把增量日志作为可选请求字段随官方 DeepSeek 请求上传 |
| `session/working-directory` | `ctx.workingDirectory` | 319 | 每个会话的生效执行目录及其用户上下文 |
| `session/tool-session-control` | 无（提供 `session_send_message`） | 130 | 让 Agent 给另一个普通会话留言并拿回执 |
| `session/message-quotes` | 无（客户端插件） | 208 | 选中文本的引用控件与 Markdown 引用块渲染 |

`ctx` 一列出现"注册在 X"表示该包不自建服务，而是向已有服务注册贡献；`session-format` 系列的 `entry/event/header/values` 是机器抽取误把类型成员当成了 ctx key，源码里没有对应服务，读的时候不要据此注入。

## 落盘与恢复：两条路径一张图

理解这一章最快的方式，是把"写"和"读"当成两条不相交的路：写路径上只有一个写句柄，读路径上永远不需要写权（除了 resume 要修一段收尾）。

```text
写路径：append → 接缝 → 后端 → 代际文件

  Session.append / agent-loop
      │  seq 连续递增
      ▼
  session/event（同步广播；观察者抛错只记日志，不影响已提交的 append）
      │  后端按 session id 路由到该会话的写句柄
      ▼
  SessionHandle.write 的写后窗（固定批窗口，超时只起一次 append）
      │  窗口到期 / session/flush / session/disposed / close()
      ▼
  SessionPersistence.append ──► 具体后端
      │                          ├─ JSONL：代际文件 session.vN.jsonl[.zstd]
      │                          └─ SQLite：segments 元数据 + events 行
      ▼
  flush() 持久化屏障 ──► fsync（JSONL）/ 事务提交（SQLite）= 崩溃后仍可见

读路径：resume 与冷读

  ctx.agents.resume({ resumeSessionId })
      │  open(id, 'write')，独占写权
      ▼
  选最高代际 ── 是历史代际？
      │            └─► 静态 catalog 逐行 decode → 相邻迁移链 → 当前逻辑事件
      │                 （read 打开不发布后继；write 打开才独占发布）
      ▼
  handle.read(offset, length) ──► 有效连续前缀（撕裂物理尾部永不返回）
      │
      ▼
  interruptedTurnClosers：补齐缺失的 tool/result、未闭合的 step/end、合成的
  turn/end{ kind: 'interrupted' } → 通过同一个句柄 append → 再发布 Session

  冷读（session-query）：open(id, 'read') → 同样的迁移（内存中，不发布）
  → 同样的收尾只在内存里补齐，一个字节都不写回
```

## `session/session-persistence` — 持久化接缝

- **一句话职责**：定义"会话日志怎么被存"的服务契约，自身不含任何存储实现。
- **规模**：659 行，5 个源文件；`ctx.sessionPersistence`。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/index.ts` | 插件入口：抽象 `SessionPersistence` 服务与快照/创建选项类型 |
| `src/handle.ts` | `SessionHandle` 契约：read/append/flush/close 的语义与跨句柄新鲜度 |
| `src/storage-contract.ts` | 共享校验：版本闸门、失败即拒绝的事件词表、批物化、seq 连续性 |
| `src/errors.ts` | 稳定的句柄/所有权失败与格式拒绝 |
| `src/revision.ts` | 品牌化的不透明 revision 令牌 |

这个包刻意"薄"：它是一个接缝，不是一个后端框架。它只导出抽象服务、句柄契约、消费者要 `catch` 的稳定错误类、纯校验助手和 revision 类型。句柄类、写序、单写者记账、活事件路由、拆卸全部属于各后端——所以 JSONL 和 SQLite 各自有 5000 行和 3800 行，因为没有实现机制跨过包边界。

**写句柄所有权**是这一章的中心概念。所有读写都经过 `SessionHandle`，服务上没有"按 id 追加"或"按 id 装载"的方法。`create` 与 `open(id, 'write')` 在进程内取得单写者所有权，第二个写打开会被 `SessionAlreadyOwnedError` 拒绝；读句柄不取所有权，可以在别人持有写权时工作。句柄只有一种类型，读句柄上的写操作是运行时拒绝（`SessionReadOnlyError`），不是类型上拆成两种。每个已关闭句柄上的操作都拒绝 `SessionHandleClosedError`。

源码：`packages/session/session-persistence/src/handle.ts`

```ts
read(offset?: number, length?: number, options?: SessionHandleReadOptions): Promise<SessionHandleReadResult>
append(events: readonly SessionEvent[], options?: SessionHandleAppendOptions): Promise<void>
flush(options?: SessionHandleFlushOptions): Promise<void>
close(): Promise<void>
```

四个方法的承诺强弱差别很大，这是初读最容易看错的地方：

- `read` 返回的是"合法前缀片段"，撕裂的物理尾部永远不会出现；同一句柄上后一次读不会看到比前一次更旧的状态；写句柄能读到自己的成功 append。
- `append` 只承诺"被接受、有序、在本后端实例上立即可见"，不承诺扛崩溃。后端可以在 append 背后缓冲或攒批。
- `flush` 是唯一的持久化屏障：解析即代表所有已确认的 append 已持久、会话已为其他进程物化。空会话在这里才变得"可被列出"。
- `close` 是唯一拆卸，幂等、不可取消；写句柄在 close 里补完待持久化内容并释放所有权。

配套的类型还有 `SessionPersistenceSnapshot`（`header` + `revision` + 可选 `formatStatus`/`eventCount`/`sizeBytes`/`location`）和 `SessionLocation`（后端解析出的每会话产物路径，只用于诊断与导出，不构成读授权）。`stat`/`list` 不读日志正文：列会话只读 header 加身份校验过的投影缓存提示，所以缓存升级或格式升级都不会让启动变成正文扫描。

`revision` 是一个只在本服务实例 + 会话 id 组合内可比的变更令牌：相等可以当成"没变"，不等则什么也不承诺，写权更替不会改变它。它专门给派生读模型做缓存键，不参与 open/read/resume。

**失败与边界**：几个边界必须记住。第一，接缝的所有权只在单个后端实例内保证，跨进程互斥由各后端自己承担——JSONL 加了内核文件锁，SQLite 有自己的租约，第三方后端必须给出等价保证或者要求部署层面禁止并发写。第二，后端插件在会话活着时热重载会让这些写者响亮地失败：新实例服务不了旧实例发出的句柄，没有任何"悄悄接管"的路径。第三，只有被句柄取得的会话才会持久化——单纯 `ctx.sessions.create` 加 `session/flush` 什么都不会存，生产上取得句柄的地点是 agent-loop 的发布点。第四，`list()` 不分页、不过滤，也没有删除/保留 API。

## `session/session-persistence-jsonl` — 出厂后端

- **一句话职责**：每个会话一份只增不改的日志文件，默认若干带校验和的 Zstandard 帧拼接。
- **规模**：5,218 行，13 个源文件；注册到 `ctx.sessionPersistence`。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/storage.ts` | `JsonlSessionHandle`、路由缓冲、单写者记账、监听器、拆卸 |
| `src/format.ts` | 日志路径推导、header 编码、当前记录扫描 |
| `src/generation.ts` | 单遍历史恢复、有界分段编码、源 revision 复核、独占发布后继 |
| `src/migration-verifier.ts` | 迁移产物的 Worker 线程校验与并发代际校验 |
| `src/zstd.ts` | Zstandard 帧压缩、解码、帧扫描 |
| `src/index.ts` | `Config`、后端服务类、文件存储原语 |

配置只有三项：`root`（必填，没有默认值，避免进程 cwd 变化导致日志散落）、`compression`（`zstd` 或 `none`）、`listConcurrency`（列目录/读 header/stat 的并发上限，默认 3）。活跃事件的批窗口**不是**配置项，它是接缝写在每个写句柄里的内部调度策略。

磁盘布局是理解代际概念的最直接材料：

```text
<root>/
  --<normalized-cwd>--/          # 可读的项目目录（无 cwd 时为 _no-cwd/）
    <encoded-id>/                # 会话自有目录，id 被单射转义成一个安全路径段
      session.jsonl.zstd         # v0（唯一不带 .vN 的代际）
      session.v1.jsonl.zstd
      session.v2.jsonl.zstd
      session.v3.jsonl.zstd
      session.v4.jsonl.zstd      # 当前写入代际
      session.jsonl              # compression: 'none' 时的同名裸文本版本
      session.vN.jsonl           # 之后每代都按 vN 递增
```

代际规则由 `session/session-format` 的纯函数定义，写入和读取都调它，所以白皮书里只说一次：

源码：`packages/session/session-format/src/filename.ts`

```ts
export function sessionFormatLogFilename(version: number): string {
  const generation = sessionFormatVersion(version, 'Session log generation version')
  return generation === 0 ? 'session.jsonl' : `session.v${generation}.jsonl`
}
```

运行时永远选数值最高的规范代际；已提交代际的文件路径**永不**改名、替换或删除。这一点直接决定了很多后续行为：升级不会原地改文件，而是"在旁边发一代新的"。

**物化与崩溃语义**。`create(header)` 什么都不写，直接返回写句柄；第一次 `append` 才通过无覆盖发布写出 header 帧加第一批并 fsync，所以"创建了但没有任何 append"的会话在磁盘上不留痕迹——除非调用方主动 `flush()`，那会发布一个只有 header 的帧。后续每批要么追加若干文本行，要么追加一个压缩帧，并在解析前 fsync；捕获到写或同步失败时，文件长度回滚到之前的值。

崩溃恢复的分层很清楚：完整行/帧里的记录全部保留，包括崩在中间的回合；**不完整的最后一行**直接丢弃；**撕裂的最后一个 Zstandard 帧**只贡献其中能完整解出的 JSONL 记录，写句柄在第一次新批之前先把撕裂字节截断、把这些恢复出来的记录重新持久化。已提交的完整帧里的校验和、解压或结构失败一律按损坏处理。也就是说：持久化从不替你"修补语义"，它只保证物理上不返回撕裂的尾部。

**读取与迁移**。`open` 选最高代际。当前格式走快路径；历史格式则由 catalog 解码并迁移一次，校验当前逻辑结果。读打开用完即弃、不发布后继；写打开则复用按 revision 键的准备结果，或者自己重做一遍，然后在同目录写临时文件、用 Worker 线程校验、复核源 revision、再独占发布当前后继，源文件保持字节不变。准备完成之后源文件被动过（revision 变化），这次写打开会被拒绝，但已经返回给读者的逻辑历史不会被替换。

**失败与边界**。这里值得单独列出的有几条：

- 迁移只支持目录里登记过的链，并且保持配置的编码；改变压缩方式需要另起一个 root，保留的前代不构成自动回退或降级。
- 一个 root 属于一种编码：启动扫描和定向查找会拒绝另一种后缀的代际。
- 一个会话一个活写者：进程内由写句柄的声明互斥，跨实例/跨进程由内核锁（POSIX 上是非阻塞 `flock(2)` 作用于 `session.lock`，Windows 上是同名内核信号量，无文件系统足迹）。崩溃持有者的锁随进程消失，会话立即可写；活但卡死的持有者会让写者一直阻塞到它的进程退出。
- POSIX 上的首次物化依赖硬链接（`link()`），这样同 id 竞争会失败而不是覆盖已提交的日志；Windows 走不替换的 write-through 改名。
- 压缩文件不能直接按行读；需要外部按行消费时，要在写新 root 之前选 `compression: 'none'`。

## `session/session-persistence-sqlite` — 事件行后端

- **一句话职责**：把会话事件按"一事件一行"存进 SQLite，顺带产出可被 SQL 查询的派生表，并能在首次打开时导入既有 JSONL。
- **规模**：3,788 行，21 个源文件；注册到 `ctx.sessionPersistence`。
- **源码结构**：

| 文件 | 职责 |
|---|---|
| `src/sqlite.ts` | 数据库、Segment 访问、句柄与持久化 |
| `src/derive.ts` | 派生表：`Derivation` 接口、随事件写入、从事件重建 |
| `src/persistence.ts` | 服务路由与对既有 JSONL 的接管 |
| `src/migration.ts` | 导入时序、所有权交接与取消 |
| `src/migrations/index.ts` | 打开数据库时的有序升级步骤与拒绝 |
| `src/cold.ts` | 整会话 Zstandard level-12 JSONL 归档的发布与校验 |

配置字段是 `root`、`compression`、`listConcurrency`、`recovery`（`replace` 或 `report`）、`coldAfterDays`（默认 30，`0` 关闭归档）。数据库落在 `<root>/.segments/sessions.sqlite`；应用侧的调用方仍然只用 `ctx.sessionPersistence` 和会话句柄，不寻址 Segment。

物理模型的三层是读这个包的关键：`sessions` 表存 header JSON 并把字段做成生成列；`segments` 记录每个 Segment 的父 Segment 和 `base_seq`（它在父里的切点）；`events` 一事件一行，主键是 `(segment_id, seq)`，其中 `seq` 是**会话**序列号。`segment_paths` 用触发器在插入时填好"每个 Segment 的自身与各祖先在本历史里的排他上界"，于是读取与视图都不需要递归。frok 会话因此可以共享父的持久前缀，视图也能把共享解开成完整历史。

派生表（`llm_calls`、`tool_calls`、`tool_results`、`compactions`）加对应 `session_*` 视图，是"用 SQL 问事件"的入口。它们只被写、从不会被后端读取；每个 `Derivation` 声明自己的表、读哪些事件类型、以及一个纯函数。表落后于事件时靠 `derivations` 里记录的 `event_no` 追赶；表缺失、版本不符、或者被加到一个已有事件的库里时，会被丢弃并在打开后按有界事务从事件重建。单行派生失败只跳过那一行，不会让 append 失败。

```sql
SELECT tool, count(*) AS calls, sum(is_error) AS errors FROM session_tools WHERE session_id = ? GROUP BY tool;
SELECT sum(input_tokens), sum(output_tokens) FROM session_llm_calls WHERE session_id = ?;
```

**冷归档**。`coldAfterDays` 为正时，数据库打开后起一个后台遍历，之后每小时一次。判据取"会话创建时间、最后事件时间、被跟踪的打开时间"三者最新值。有共享 SQLite fork 历史的、被搁置了不可读事件的、没有事件的、以及 JSONL 超过 256 MiB 的会话保持内联。归档把每个会话写成一个 Zstandard level-12 的 JSONL 帧，放在 `<root>/.segments/sessions.sqlite.cold/`，数据库里保留元数据、事件信封（`codec` 254、空 `data`）和既有派生行。读或写打开都会在返回句柄前把负载恢复到 SQLite；`stat()`、`list()` 和对信封/派生表的 SQL 查询不触发恢复。归档缺失或损坏会拒绝打开，而不是退回更旧的 JSONL 历史。

**SQLite 锁与升级**。Journal-mode 的锁竞争在 5 秒 busy 预算内重试，持久竞争和其它失败会报出来；打开时撞上另一个进程的写锁（例如正在跑的升级）会阻塞满 5 秒再以 `SESSION_STORAGE_LOCKED` 失败——SQLite 在进程退出时放锁，所以熬过超时的锁属于一个活着的写者，换掉它的文件只会让那个写者往没人读的字节里追加。升级步骤在打开事务内逐级推进，失败则文件原样不动，并以 `SESSION_STORAGE_UPGRADE` 拒绝这次打开（直到重启才会重试）。外来数据库、比本版本新的版本、或缺少当前表的数据库以 `SESSION_STORAGE_FORMAT` 拒绝。WAL 在 schema 发布之前就打开，避免并发读者挡住首次模式切换。

**失败与边界**：多个写者编码批次排在一起时会共享一个事务，每批有自己的 savepoint——批内失败只拒那一批，但结束整个事务的错误会拒掉整组。提交或回滚结果未知时，这个 provider 直到重启前都不可用。另外，从旧帧布局升级时，无法解码的事件会被记日志并原样拷进 `frames_set_aside`，同时用一行 `storage/unreadable` 占位，于是"读这个会话仍然在同样的地方失败"，但其它会话照常升级。

## 代际与迁移链

`session/session-format` 是机制，`session/session-format-catalog` 是清单，四个 `*-to-*` 包各管一条相邻边。这个分工是刻意的：链的形状由构建产物固定，运行时插件注册不进来，所以一个 profile 无法通过加插件来改变历史解释。

- `session/session-format`（945 行）：`createSessionFormatCatalog` 接收每代编解码、当前记录编码器、每对相邻版本一条迁移、以及当前产物/头部恢复器。`readHeader()` 只看头就分出 `current` / `migration-required` / `unsupported` / `malformed`；正文读者建一个 restore，逐行 `decodeRow()`，最后 `finish()`。构造期就校验"唯一、无缺口、相邻"的顺序。`recovery` 选严格或可恢复尾部；`validation: 'current'` 跑全套当前校验，`validation: 'transformed'` 在历史迁移之后跑已发布的当前校验、已经当前的输入只跑编解码的物理校验。可恢复解码返回被接受的逻辑前缀：可以丢掉一行坏行及其未提交后缀，但后面若解出一个 `turn/end`，原本的问题就变成致命。
- `session/session-format-catalog`（150 行）：`src/generated.ts` 是编解码与边顺序的静态所有者；`src/current.ts` 把最终 header、信封、消息、surface、seed、当前请求头的校验委托给已安装的 Session 语义。低层构造器在任何人开始读之前就拒绝重复编解码、重复边、缺口和超出当前版本的条目。它在 `dsh-session` 上的 peer 依赖提供当前事件词表和当前恢复规则，历史边的校验器则被冻结。
- `session/session-format-v0-to-v1`（2,879 行）：冻结的 v0/v1 物理 header、紧凑行、source-event range 解码，外加一条"只改版本号 + 有限历史归一化"的边（`steering/message` → `user/message`、`compact/*` → `compaction/*`、去掉 `turn/start.trigger`、退役的 `turn/end` 原因、为历史消息补确定 id 等）。
- `session/session-format-v1-to-v2`（1,256 行）：会改事件基数的边。成功的 `assistant/message` 必须引用它完整的尝试，迁移把这些顶层 `assistant/chunk` 移出并把精确计时流嵌到那条消息里；没有归主的尝试变成一条 log-only 的 `assistant/attempt`。剩下的幸存事件被**密集重排**，所有声明过的同会话序列引用一并重写。v2 物理 header 要求 `isSeeded` 且不存数字切点，切点由最后一个 `session/end-seed { inherited: true }` 推导。
- `session/session-format-v2-to-v3`（815 行）：不是恒等迁移。第一个 `step/start` 之后立刻补一条空的 `system/message` 头；每个 `request/header` 里 `data.header.system` 的字符串与当前提示词精确比较，变化时在该请求头前插入一条系统消息并替换受保护的头。它还做 `agentPreset: 'code'` → `'ptc'`、`tool/code-dispatch*` → `tool/ptc-dispatch*`、插件署名 `tools-code-mode` → `tools-ptc` 的精确改名，最后把信封替换 `{ op: 'replace', start, end }` 规范化为 `{ op: 'replace', startSeq, endSeq }`，并去掉 `header` 里的 `tools: []` 与 `adapterDefaults: {}`。
- `session/session-format-v3-to-v4`（1,717 行）：把 source 表示为 `user` 角色的 `tool/result` 消息升格为 `role: 'tool'` 的扁平方形（`toolCallId` 提到消息上、`content` 去掉 `tool-result` 包装），把未知内容标签命名空间化为 `plugin:<原始名>`，按精确表把插件来源改写成 `kind`，并在有证据时关闭被打断的回合、补上缺失的父目录事实。它要求显式的子会话证据：`createStage()` 在没有绑定 `childFacts` 时拒绝，空数组表示"明确声明没有子会话"。

**发布规则**（这是"只增不改"在实现里的落地）：后端在返回句柄之前完成历史解码与迁移；读打开不发布，写打开才独占发布最终代际，源路径、字节和 inode 全部不变；更"新"的代际即使还有可读的旧代际也一律拒绝（提示升级 harness）；当前格式恢复会保留已安装扩展和带 `ignorable: true` 的未知事件，而 v0/v1/v2 的历史迁移连 ignorable 的未知类型也拒绝。

## 投影：`session/session-projection` 与它的三个使用者

- **一句话职责**：把已提交事件折成"整块当前值"，让客户端不必重放日志。
- **规模**：1,031 行，2 个源文件；`ctx.sessionProjections`。
- **源码结构**：`src/index.ts` 是注册表、快照与检查点机制（958 行）；`src/types.ts` 是可合并扩展的 `SessionProjectionMap` 类型表加摘要排除标记（73 行）。

一个投影单元由 `ProjectionDefinition` 描述：`key`、`stateSchema`、`init(header, inheritedEventCount)`、同步的 `apply(state, event)`、可选的 `wire`（`viewSchema` + `view(state)` + `summary`）、以及用于检查点失效的 `stateVersion`。

源码：`packages/session/session-projection/src/index.ts`

```ts
init(header: SessionHeader, inheritedEventCount: SessionLogOffset): NoInfer<S>
apply(state: NoInfer<S>, event: SessionEvent): NoInfer<S>
wire?: {
  viewSchema: ZodType<SessionProjectionViewValue<SessionProjectionMap[K]>>
  view(state: NoInfer<S>): SessionProjectionViewValue<SessionProjectionMap[K]>
  summary?: boolean
}
```

**投影折叠与缓存失效**是这一节的正文。注册表只订阅一次 `session/event`，每条已提交事件按注册顺序过每个单元的 `apply`（急切驱动）。这里有两道 `Object.is` 闸门，第一道在状态引用上（不关心的事件必须返回同一个状态引用，否则下游白干），第二道在 `wire.view` 的原始结果上（实时驱动保留前后两个原始视图，引用没变就不发布）。`apply` 必须同步；一个"不小心 async"的视图会返回 Promise，然后被 `wire.viewSchema.parse` 拒绝。

客户端读 `snapshot(session, keys?)`，返回 `{ asOfSeq, values }`——`asOfSeq` 是这条一致切点，所以载体必须在同一 tick 内把它和自己的页切片一起读。`onChanged(listener)` 每个变化的单元一次回调；`onEventChanged(listener)` 每条改变了客户端可见视图的事件一次回调，带上每个变化单元的 `{ key, val }` 和致因 seq；一条不改变任何可见视图的事件不会产生事件级回调。

**会话摘要**是"除被标记之外的全部客户端视图"：`SessionProjectionMap` 条目带 `SessionProjectionSummaryExcluded<T>` 标记、且注册时声明 `wire.summary: false` 的键被排除。当前被标记的键是 `turnOutline`、`sessionStats`、`todos`、`imageLimits`、`contextPressure`、`contextBreakdown`。`summaryKeys()` 从实时注册推导，同一个实例内稳定，直到注册表变化；把它传给既有的按键读取（`snapshot(session, keys)`、`viewCheckpoint(rows, keys)`、`cachedSnapshot(header, keys)`），这些方法把集合当成"已经选好了"，因此没有单独的摘要读取面、没有每次读的拷贝、也没有第二份集合定义。

**检查点**：`checkpoint(session)` 为每个单元返回一行分离的 `(key → {ver, seq, val})`。`restoreFloor` 把尾部读锚定在最低可用水位之下一格，这样"日志变短了"能被发现；`restore` 在存储后缀之上重新折叠持久化的行，丢弃 `ver` 不匹配的、或者声称包含了存储末尾之后事件的行。检查点水位用 `SessionSeqCursor`（空日志为 `-1`），重放起点用 `SessionLogOffset`，两者不混用。

三个使用者把投影变成产品可见的东西：

| 包 | 单元/服务 | 要点 |
|---|---|---|
| `session/session-projection-cache` | `ctx.sessionProjectionCache` | 把 `checkpoint()` 的行持久化到 `session_projcache` 域的 per-record 布局；三个强制写入点是会话创建、`turn/end`、会话处置，中间由 `writeEveryEvents` 与 `writeIntervalMs` 节流 |
| `session/session-stats` | `sessionStats` | 八个总量：`turns`、`steps`、`llmMs`、`toolMs`、`ttftMs`/`ttftSteps`、`decodeMs`/`decodeTokens`；以 `step/end` 为计数单位，因为 agent-loop 在 `finally` 里恰好追加一条 |
| `session/session-turn-outline` | `turnOutline` | 每条目 `{ turn, seq, prompt, response }`；`turn/start` 才是锚点（它的 seq 是"把窗口翻回这一轮"的装载目标），prompt 上限 50 字符、response 上限 120 字符，response 在 `turn/end` 才提交 |

**缓存的失效规则**值得单独讲清，因为"日志在前、缓存跟在后"是这里唯一的排序承诺：一次实时检查点会先把这个会话的缓冲事件持久化，缓存行才落盘，所以崩溃最多让缓存落后于日志，永远不会超前。读与写共享域的内存状态，每个单元的写链只在持久化成功后才改内存。每条带版本戳的记录必须同时匹配实时单元 schema 和生命周期身份（`formatVersion`、`createdAt`、`cwd`、`isSeeded`）；折叠面（`hydratePrepared`、`coldSnapshot`、检查点写入）还要求精确的 `inheritedEventCount`，所以"用另一个格式代际或用另一个 fork 切点折出来的行"绝不能给调用方做种子。格式版本在 `compatibleVersions` 里的记录仍可被结构读取以便当前检查点覆盖，但缺失或过旧的 `formatVersion` 永远不匹配当前会话，因此不能做水合种子。唯一跨格式边的例外是 `cachedPredecessorTitle(meta)`：标题文本在相邻边上不变，所以结构上被接受的**前代**记录可以只暴露一个当前版本兼容的 `title` 行。仍然过不了 schema 的记录按域策略挪成 `<id>.json.bak.<stamp>` 并记日志，由下一次检查点重建。

## 标题：`session/session-title` 与两个 LLM provider

- **一句话职责**：给每个会话一个客户端可见的标题，来源三选一（确定性兜底、可选 provider、用户显式改名），最新者胜。
- **规模**：1,025 行，4 个源文件；`ctx.sessionTitle`。
- **源码结构**：`src/index.ts`（853 行）是服务本体（配置、折叠、兜底调度、provider 注册表、并发、`title` 投影单元）；`src/normalize.ts` 做文本清洗与 UTF-8 安全截断；`src/types.ts` 是 `title` 投影键声明的唯一归宿；`src/client.ts` 是客户端入口。

三个上限全是必填、没有默认值：`fallbackMaxWords`、`fallbackMaxBytes`（不得超过 `maxTitleBytes`）、`maxTitleBytes`。

源码：`packages/session/session-title/src/index.ts`

```ts
get(session: Session): SessionTitleSnapshot | undefined
rename(session: Session, title: string): SessionTitleSnapshot
refresh(session: Session, signal?: AbortSignal): Promise<SessionTitleSnapshot | undefined>
register(provider: SessionTitleProvider): () => Promise<void>
```

**标题异步生成**的要点，是它绝不阻塞主请求：每次被接受的修订都是一条 `session/title` 事件（log-only，不进 surface、不进 `deriveMessages()`、不进系统提示、不进请求前缀），所以标题和任何其它会话事件一样撑过重放、恢复与分页。自动生成只对"新鲜、无父、且还没有标题"的会话运行：首条合格人类消息到达时先建兜底，再起一次辅助请求总结那条消息；后续提示、显式改名、以及继承来的 fork 历史都不会再触发一次自动调用。

调度与并发由服务拥有：每会话的工作状态跟踪一个修订计数、一个在飞的兜底、以及待处理和活跃的 provider 工作。更新的用户消息、provider 卸载、会话处置或显式 `refresh()` 都会通过 `AbortController` 中止旧工作；一个 provider、修订、会话或 signal 已经过期的完成结果不能追加。provider 只在"被标记的 loop 构造请求的精确路由与已记录的 `request/header` 匹配之后"才启动，而未变的活跃路由会直接启动待处理的自动生成，不再追加新的 header 事件。`rename()` 会钉住会话：后续用户消息不再调度自动修订，`refresh()` 是有意的解钉。

一条关键约束：**同时只能有一个 provider 注册**，第二次注册会抛错，直到第一个 provider 的处置开始——这样替换者可以在旧 provider 排空时启用，而旧 provider 的迟到结果永远不会提交。两个出厂 provider 共用执行模块：

- `session/session-title-llm`（291 行）：把 provider 准备好的 `{ system, input, messageSeqs, selectReasoningEffort }` 在一致的控制下执行一次。它负责路由解析（`provider`/`model` 必须成对给出，否则沿用当前会话已记录 `request/header` 的路由）、`maxInputBytes` / `maxOutputTokens` / `timeoutMs` 的界、贯穿整个流式过程的调用方取消、把精确的模型可见请求记成 `session/title-llm-request`、以及流装配。它在记录或派发之前先测量**最终**输入字节数，超界是拒绝而不是截断；超时与取消在流消费中和完成后都会复查，所以一个迟到但成功的返回也不能被接受。
- `session/session-title-first-prompt-llm`（166 行）：`first-prompt` 节奏的 provider，注册自己的 `targetWords`/`targetCjkCharacters` 与共享执行控制。它自己拥有系统指令、JSON 框架和输出解析，只把执行控制交给上面那个模块。自动失败保留兜底，只有显式 `refresh()` 会重试；fork 永远不自动重命名。

## checkpoint 策略：`session/session-checkpoint-policy`

- **一句话职责**：把"模型请求、顶层工具副作用、已完成的步"在下一个动作之前变成持久的。
- **规模**：83 行，1 个源文件；无 `ctx` key——它是纯监听型组合，自己没有状态。

它同时挂在三个 seam 上，全部通过 `ctx.sessions.flush(session)` 这一个入口触发：

源码：`packages/session/session-checkpoint-policy/src/index.ts`

```ts
ctx.on('llm/stream', (options, next): AsyncIterable<StreamChunk> => {
  if (options.sessionId === undefined) return next()
  const session = ctx.sessions.get(options.sessionId)
  return session === undefined ? next() : afterCheckpoint(ctx, session, next)
})
ctx.on('tools/execute', async (exec, next): Promise<ToolExecutionResult> => {
  if (exec.agent === undefined || exec.parent !== undefined) return next()
  await ctx.sessions.flush(exec.agent.session)
  if (exec.signal.aborted) return abortedBeforeDispatchResult()
  return next()
})
```

三条屏障各自的含义：

1. `llm/stream` 包装在**下游流构造之前**，所以崩在响应之前不可能重放一次未持久化的请求。
2. `tools/execute` 包装在 pre-execute 策略与守卫**之后**，所以被记录的调用在任何外部副作用之前已经持久；嵌套工具派发复用外层调用的检查点（`exec.parent !== undefined` 直接 `next()`）。
3. `agent/pre-step` 在派生下一个请求之前，把上一个步提交的响应与有序工具结果整批落盘。

**失败与边界**是 fail-closed 的：检查点被拒时，模型适配器或顶层工具体**不会**运行；步边界的拒绝让回合在另一个请求开始之前就失败。如果在工具检查点的 flush 还在等进行中遭遇取消，包装返回规范的 `ABORTED_BEFORE_DISPATCH` 结果，并且永不进入工具体。并发的工具检查点通过同一道屏障串行，因此不可能产生重复的序列号。

它**不**承诺的东西也要说清楚：它记录的是"已派发"的意图，不是"副作用已完成"；活跃模型尝试内部的瞬态 Assistant 帧仍可能随硬崩丢失（它们还没到 `assistant/message` 或 `assistant/attempt` 的持久结算点）；一个已持久但没有结果的调用无法证明副作用是否完成，所以恢复记录的是"未知结果"（`TOOL_OUTCOME_UNKNOWN`），而不是自动重试。

## 工作目录：`session/working-directory`

- **一句话职责**：拥有每个会话的生效执行目录，以及它的用户上下文变化。
- **规模**：319 行，3 个源文件；`ctx.workingDirectory`。
- **源码结构**：`src/index.ts`（272 行）是服务；`src/error.ts` 是 `WorkingDirectoryError` 的三个码；`src/types.ts` 只放出投影键声明。

不可变的 header 标识的是"原始项目"；`workspace-root/change` 记录每一次由 Host 发起的目录移动。二者分工明确，所以"项目归属"不会因为一次 `cd` 而漂移。

源码：`packages/session/working-directory/src/index.ts`

```ts
get(session: Session): string
ensure(agent: Agent, signal?: AbortSignal): Promise<string>
set(agent: Agent, path: string, signal?: AbortSignal): Promise<string>
```

`get` 是**唯一**的目录读：相对路径从它解析，它也是会话 checkout 之后一切操作的 workspace 根。`ensure` 校验当前目录，目录消失时把会话恢复到原始项目；`set` 校验并记录一次 Host 选定的移动（worktree 创建、forge 面板、SDK 请求）。模型没有可以移动目录的工具。

这条链上有几个细节值得注意：目录校验与发布都经 `working-directory/access` 这个 waterfall 委托出去，所以"正在被删除的目录"的所有者可以把 `ensure` 和 `set` 持在该目录里直到操作结算；监听器只等"请求路径或当前路径"上的操作，并尊重请求的 `signal`，其余情况立刻 `next()`，一次拒绝就让那次访问失败且记录的目录不变（没有回退）。每次变更按会话串行、经文件系统 provider 校验、检查取消与 Agent 生命周期、提交事件、再排队一条用户上下文通知；如果提交之后排队通知失败，操作返回已提交的目录并记一条警告，下一个请求或恢复仍会拿到必需的目录上下文。提示词装配在发布它那份必需上下文贡献之前也会校验当前目录。

**失败与边界**：`WORKING_DIRECTORY_INVALID`（空或畸形路径）、`WORKING_DIRECTORY_NOT_FOUND`（请求变更指向不存在的目录）、`WORKING_DIRECTORY_UNAVAILABLE`（当前目录与原始项目都不存在，或服务已处置）。最严的一条是：两者都不可用时，提示词装配会拒绝每一个模型回合，包括纯聊天回合——服务不会替你选或重建一个仓库。另外，折叠会忽略旧版本写入的 `working-directory/change` 事件（现在没有任何写入者），所以"模型曾经改过目录"的老日志恢复后仍然回到原始项目。

## 其余包

| 包 | 讲解 |
|---|---|
| `session/session-log-deepseek` | 拥有 `dsh_session_log` 请求字段、两个 subagent 请求头，以及持久事件 `session-log-deepseek/delivery-accepted`。它折叠该会话在**同一格式代际**上的最大已接受水位，快照 `Session.events`，发送水位之后最长的、能装进 `maxBytes`（默认 8 MiB）的连续段；重启或 HMR 时从持久日志重建这个折叠。适配器在 HTTP 2xx 之后、消费 SSE 正文之前调用 `accept()`，追加带 `throughSeq` 与 `sessionFormatVersion` 的接受事件。传输失败、非 2xx、以及序列化失败后不带扩展字段发出的请求都不追加接受记录，于是后续请求会重发那段不确定区间。并发交付可能乱序被接受，折叠最大匹配 `throughSeq` 才不会回退游标。崩溃方向是**至少一次**：不确定性产生重复，绝不跳号。单个事件本身就超过上限时，请求省略该字段、每个阻塞事件记一次警告、水位停在该事件之前。 |
| `session/session-telemetry` | 上报接缝。后端实现三个成员：`emit(record)` 必须是非阻塞入队（它同步跑在会话事件路径上），可选 `flush()` 是回合结束后的提示，`shutdown()` 排空队列。捕获有两种模式：`live` 跟随事件追加、在挂载时重放已经活着的会话、记录生命周期标记；`on-demand` 只在后端通过 `captureSession(session, throughSeq?)` 请求某个前缀时读规范日志。每条规范事件映射成一条账本记录，`assistant/message` 与 `assistant/attempt` 带上完整的嵌入流。每条出站记录都过 `sessionTelemetry/record` waterfall，包本身**不带任何规则**——没挂监听器时记录原样离开进程，抛错的监听器让那一条记录失败即丢弃（fail-closed）。脱敏只作用于出站副本，规范日志永不被重写。交接游标的语义是"已交出不等于已投递"。 |
| `session/session-telemetry-otel` | 上面接缝的出厂后端，通过 OTel logs 通道上报。`FEEDBACK_ONLY`（默认）下，文字反馈、评分创建/编辑、备注编辑与撤回会通过那条规范反馈事件释放未交出的前缀，之后记录等下一次显式反馈；`DISABLED` 不构造协调器、provider、processor 或 exporter，一条记录也不离开进程。`FULL` 是拒绝而不是别名。继承来的父反馈不为子会话授权，子会话需要有自己的新反馈；它被授权的那个前缀则包含继承上下文。`maxRequestBytes` 默认 4,000,000（只能降），`shutdownTimeoutMillis` 默认 3,000，`recordFormat` 为 `per-event`（默认）或 `per-batch`（受 `maxBatchEvents` 128 / `maxBatchBytes` 1 MiB / `batchDelayMillis` 1000 约束）。关机排空到超时，过期则丢弃剩余队列并阻止后续发送。 |
| `session/tool-session-control` | 提供 `session_send_message`，让 Web 组合里的 Agent 按 id 给另一个**普通**会话留言。它从运行时取发起方，模型无法自选发送者身份；检查 Workspace 注册表的归档列表、在调用方 signal 的竞争下等待 Session 控制器激活、再复查取消与归档，然后用 `agent-message` 来源调用目标会话的 `steer()`，消息前缀是 `Session <发起会话 id> sent a message: `（区别于 subagent 树内的 `Agent <name> sent a message: `）。成功回执 `{"message_id":"..."}` 只确认"目标 inbox 以转向输入接受了这条消息"，不代表收件方运行或回复了。稳定失败码：`SESSION_MESSAGE_SELF`、`SESSION_MESSAGE_ARCHIVED`、`SESSION_MESSAGE_SUBAGENT_OWNED`，其它控制器失败原样透出（如 `session/not-found`、`session/writer-held`）。它从不自动重试。 |
| `session/message-quotes` | 客户端插件，不算数据面，但属于本组：它在 Client 侧用 `ctx.uiConversation.interactions` 注册选中文本动作，用 UserText 规则渲染引用。选中文本以普通 Markdown 引用块进入 composer（每行一个 `> ` 前缀），消息本身不保留引用元数据或内容索引。识别只覆盖被显式标记、缩进不超过三个空格的行，不实现 Markdown 惰性续行或围栏代码块解析。 |

## 失败与边界行为

这一章的错误情形集中在五个地方，把它们放在一起看比散落在各包更好记。

**崩溃中断尾的修复属于读者，不属于存储。**一条崩在中间的日志以一个打开的 `turn/start` 结尾、没有 `turn/end`。持久化**不**截断也不修补它——单个回合可以很大，那些事件在崩溃前已经持久追加。它只返回物理上有效的连续日志；唯一被丢掉的是永不解析的那次 append 的撕裂物理碎片，而且从撕裂的 Zstandard 帧里恢复出来的完整记录会在写句柄第一次新 append 之前被重新持久化。语义修复由 resume 完成：读句柄算出 `interruptedTurnClosers`（缺失的工具错误、任何打开的 `step/end`、以及合成 `turn/end { reason: { kind: 'interrupted' } }`），通过同一个句柄作为普通批次追加，然后才发布 Session。`interrupted` 是唯一一个 loop 自己永远不发出的 `TurnEndReason`。修复因此只在写所有权下发生：一个活会话的写句柄被它的生命周期所有者持有，所以并发 `open(id, 'write')` 会以 `SessionAlreadyOwnedError` 拒绝，而不是把修复和一个活回合赛跑。

**flush 屏障的语义要按调用点读。**`session/event` 是同步通知，不阻塞生产者；第一个待处理事件启动一个固定长度的批窗口，后来的事件加入但不重置它的截止时间；到期才起一次持久 append，在此期间被接纳的事件形成下一批。`session/flush` 取消等待并排空到静止，所以 loop 把它当作"下一个普通回合之前的顺序与错误观察点"。一次被拒的后台写会保序保留它的事件、暂停自动路径、并记日志；下一个显式 flush 会重试并向调用方响亮地拒绝。`session/disposed` 做同样的最终排空并关闭句柄，而 `close()` 自己会把路由缓冲通过仍然打开的存储排空，所以后端拆卸的关闭清扫一个字节都不丢。

**迁移失败与格式拒绝是两回事。**一个构建无法忠实解释的日志以 `SessionFormatUnsupportedError` 拒绝，与被损坏的 `SessionPersistenceCorruptionError` 分开——前者什么都没坏。`stat`/`list` 分类最高规范代际并在不读、不改正文的前提下翻译受支持的历史头部；历史的 `open` 共用一次按会话的迁移准备，返回当前逻辑值并保持每个源路径、字节和 inode 不变。JSONL provider 从那份内存结果返回读句柄且不发布；写打开在复用准备结果期间持有它的单写者声明与文件租约，独占发布最终当前代际，然后才返回可写句柄。一个未来版本即使还有可读的旧代际也会拒绝。历史 v0/v1/v2 迁移连标记为 ignorable 的未知类型也拒绝。

**损坏文件的边界是"区分撕裂与真损坏"。**撕裂的尾部属于从未解析的 append，所以可恢复；已提交完整帧里的校验和、解压或结构失败是损坏。当前代际的扫描器在可恢复尾部处理之前先跑当前编解码所有者的结构准入检查：退役的必需 PTC 标签和 `request/header.header.system` 即使在更早的坏行之后也拒绝整个文件，恢复永远不会把它们当作普通损坏尾部截掉。

**SQLite 锁与不可读事件。**打开时撞上另一个进程的写锁（例如正在升级）会阻塞满 5 秒 busy 超时再以 `SESSION_STORAGE_LOCKED` 失败，所有平台一致；锁在进程退出时释放，所以熬过超时的锁属于一个活写者——关掉那个进程再打开，不要替换文件。`recovery: 'replace'` 把受损数据库挪到一边并起一个空库（字节仍可读），`report` 则拒绝并把 root 留给人工修复；锁从来不算"损坏"，总是被报告。升级写入的 `storage/unreadable` 占位行（`codec` 255、`type: 'storage/unreadable'`、空 `data` blob）保持 Segment 的事件计数，读那个会话仍然按存储损坏失败，但其它会话全部正常升级。

## 要改这里从哪下手

1. **换存储介质**：不要动 `session/session-persistence`。它是接缝，只承诺五个服务和四个句柄方法。新后端的起点是 `session/session-persistence/README.md` 的 "The invariants every backend honors" 与 `tests/` 下的两个共享套件 `runPersistenceContract`、`runLiveWritePathContract`；先把这两个套件跑过，再接自己的句柄类、写序和拆卸。
2. **改写入性能**：批窗口不是配置项，改动点在 JSONL 的 `src/storage.ts`（写后窗与单飞排空）与 `session-checkpoint-policy`（什么时候强制 flush）。降低 flush 频率会直接削弱"崩在工具副作用之前不丢调用"的保证，动它之前先确认三个屏障的语义没被破坏。
3. **加一个格式代际**：按 `docs/session-format-status.md` 的口径，代码里唯一手写当前版本号的地方是 `packages/core/session/src/types.ts` 的 `SESSION_FORMAT_VERSION`；目录顺序由 `scripts/gen-session-format-catalog.ts` 生成，`session/session-format-catalog/src/generated.ts` 是它的静态产物。新增一代意味着一个新的 `vN-to-vN+1` 包加一条相邻边，已发布的代际路径永不改名；同时要更新 `docs/persistence-catalog.md` 这类生成产物，否则文档门会红。
4. **加一个投影单元**：从 `session/session-projection` 的 `ProjectionDefinition` 入手，先按 `dsh-session-projection` 技能确认 `apply` 同步、无趣事件返回同一引用、`wire.view` 对象引用复用这三条；然后决定要不要给 `stateVersion` 升版。如果你的值要进会话列表行，注意默认会被 `wire.summary` 带上——只有当它随整条日志增长（像 `turnOutline`）或列表行不渲染它（像 `sessionStats`）时，才声明 `summary: false` 并给 `SessionProjectionMap` 条目加排除标记。
5. **改标题行为**：服务在 `session/session-title/src/index.ts`（调度、取代、接受），生成策略在 provider。想换生成策略就写一个新的 provider 并在 `generate()` 里调 `executeSessionTitleLlm`；不要改 `session-title-llm` 的界（`maxInputBytes` 是拒绝而不是截断，这一条是有意的）。想改兜底规则就改 `src/normalize.ts`，但注意 UTF-8 截断不得切开码点。
