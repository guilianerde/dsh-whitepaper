# 第11章 文件系统与语言服务

文件读写和代码导航是两类不同的问题：前者是「字节怎么落地」，后者是「语言服务器怎么回答」。它们被拆成两个互不依赖的可选能力族：`fs/` 提供 `ctx.fs`（文件系统接缝），`lsp/` 提供 `ctx.lsp`（语言服务接缝）。两者都不在 agent loop 的脊梁上：没有挂载 provider 时，模型就看不到对应工具，agent loop 本身照常运行。

读这一章要抓住一个共同结构：每个能力族都按「Service Definition（契约）/ Service Provider（实现）/ Consumer（模型可见工具）」三段拆包。第 11 章里，`fs/fs` 和 `lsp/lsp` 是契约，`fs-local`、`fs-sandbox`、`lsp-stdio` 是实现，`tool-fs`、`tool-fs-search`、`tool-lsp` 是消费者。换 provider 不动工具，换工具不动 provider —— 这是全章最值得记住的一句话。

## 11.1 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `fs/fs` | `ctx.fs` | 685 | 文件系统接缝的抽象 Service Definition：目标身份、文本/字节读、带版本守卫的原子变更，以及 `fs/*` 策略事件 |
| `fs/fs-local` | 注册到 `ctx.fs` | 1424 | 真机磁盘实现：realpath 身份、per-target 互斥锁、原子发布 |
| `fs/fs-sandbox` | 注册到 `ctx.fs` | 278 | 继承 fs-local，按每次调用的 sandbox 模式给写/改/删/移加围栏，读不设限 |
| `fs/fs-patch` | 无（纯库） | 350 | Codex 风格补丁的解析与按 hunk 应用，不碰任何文件系统 |
| `fs/fs-observation-policy` | 无（监听 `fs/*`） | 170 | 「先读后写」策略插件：记录观察状态，把 `fs/*` 意图交给 provider 的守卫 |
| `fs/tool-fs` | 注册到 `ctx.tools` | 2462 | 模型可见的 `read`/`read_image`/`write`/`edit`/`apply_patch` 及其执行器 |
| `fs/tool-fs-search` | 注册到 `ctx.tools` | 1543 | 模型可见的 `glob`/`grep`，靠打包的 ripgrep 二进制做进程级搜索 |
| `fs/tool-str-replace-editor` | 注册到 `ctx.tools` | 537 | 独立编辑器工具 `str_replace_editor`：`view`/`create`/`str_replace`/`insert` |
| `lsp/lsp` | `ctx.lsp` | 320 | 语言服务接缝：按扩展名选 provider，四种归一化只读查询，以及 `LspError` |
| `lsp/lsp-stdio` | 注册到 `ctx.lsp` | 1757 | 通用 stdio 语言服务器 provider：按工作区起进程、瞬态开关文档、串行化查询 |
| `lsp/tool-lsp` | 注册到 `ctx.tools` | 439 | 模型可见的 `lsp` 工具：一基 UTF-16 光标坐标、结果限量渲染 |

一个容易误读的地方：`tool-fs` 与 `tool-fs-search` 是两个独立包，不是「文件工具」和「它的搜索补丁」。搜索没有被塞进 `ctx.fs`，理由写在 `packages/fs/README.md`：搜索是 ripgrep 的进程工作流，如果把它写成 provider 方法，每个文件系统后端（本地、沙箱、SSH、远端）都得实现一套搜索 API。因此 `ctx.fs` 故意没有 `search` 方法。

## 11.2 数据流：工具、目标与 provider

```text
模型可见工具                                      所在包
read / write / edit / apply_patch / read_image   tool-fs
glob / grep                                      tool-fs-search
view / create / str_replace / insert             tool-str-replace-editor
        |
        |  1. ctx.fs.resolve(path, { cwd })  ->  FsTarget
        v
FsTarget { targetKey: 不透明品牌串; displayPath: 给人看的路径 }
        |
        |  2. 变更前: ctx.waterfall('fs/write-intent' | 'fs/edit-intent' | 'fs/delete-intent')
        |     -> guard（FsWriteIntent 或 { version }），无监听者时落到无条件变更
        |  3. 变更成功后: ctx.emit('fs/observed', target, observation, actor)
        v
ctx.fs —— FileSystem 抽象类（Service Definition，packages/fs/fs/src/index.ts）
        |
        |  部署挂载且仅挂载一个 provider
        +--> fs-local    真机磁盘: realpath 身份 + per-target FIFO 锁 + 原子 rename 发布
        +--> fs-sandbox  包住 fs-local: 每次调用按 SandboxExecutionPolicy 判定是否拦下
```

这条链上有三处刻意保持「不认识模型」的边界。`FsTarget` 不含模型概念；`fs/*` 事件的 actor 是一个不透明的 `object`；策略插件不导入工具包，工具包也不导入策略包。结果是：拆掉策略插件，工具照旧工作，只是退回无条件的写和改。

## 11.3 `fs/fs` —— 接缝契约

`ctx.fs` 的全部内容在 `packages/fs/fs/src/index.ts` 与 `src/types.ts`，规模很小但约束很多。最值得先理解的是目标身份：

```ts
// 源码：packages/fs/fs/src/types.ts
interface FsTarget {
  /** Opaque key for stale guards and target lookup. */
  targetKey: FsTargetKey
  /**
   * Path for model/UI-facing output. May be a local absolute path,
   * workspace-relative path, or remote URI depending on the backend.
   */
  displayPath: string
}
```

`targetKey` 被打上 `Branded<'FsTargetKey'>`，`displayPath` 则是纯展示品。这条规则的实际后果是：消费者可以打印 `displayPath`，但绝不能解析 `targetKey` 去猜「它是不是本地绝对路径」。本地后端用 realpath 当 key，远端后端可能用 workspace URI 或文件 id —— 契约允许它们不同。同理，`FsVersion` 是可选中守卫使用的「新鲜度令牌」，消费者只能把它原样传回，不能解释其构成。

跨能力协作也不通过解析目标身份完成，而是通过 provider 的四个坐标方法：`processPath(target)` 给出子进程能打开的规范绝对路径；`processPathFromHostPath(hostPath)` 在两端确实是同一个文件时做映射；`fileUrl(target)` 给出 provider 平台上的 `file:` URI；`contains(parent, child)` 做规范化包含判断。基线 provider 的 `processPathFromHostPath` 直接返回 `undefined`，只有宿主型或显式共享的后端才覆写它。

元数据面有两级。`stat(target)` 返回 `FsInfo`，`type` 是 `'file' | 'directory' | 'other'`，`size` 让文本消费者在不动手试探的情况下决定走 `readText` 还是 `streamText`；`undefined` 表示目标不存在。`lstat(path)` 是路径级、不跟随最后一段符号链接的探针，它能报 `'symlink'`，所以有信任边界要求的调用方可以先 `lstat` 再 `resolve`，在跟随链接之前拒绝仓库自带的软链。之所以把 `lstat` 设计成「吃路径」而不是「吃 target」，是因为 `resolve` 的语义就是跟随链接以取得稳定身份。

读接口按「要不要解码」分三层。`readText` 整文件解码为字符串；`streamText` 流式解码同一套语义，跨 chunk 的 UTF-8 拼接和二进制拒绝都由后端负责，策略层永远碰不到裸字节；`readBytes(target, signal, maxBytes)` 不做解码也不做二进制拒绝，但**强制**要求完整内容的字节上限，超限报 `FS_TOO_LARGE` 而不是悄悄截断 —— 上限放在接缝上，任何后端都无法缓冲无界文件。`readByteRange(target, { offset, length })` 换个做法：它的界限是窗口而不是整个文件，后端最多多传 `length` 字节，因此调用方对 `length` 的约束就是防无界缓冲的手段。

写接口分文本与字节两路。`writeText` 存 UTF-8 文本并保留一份 LF 归一化的 diff 基（`before`/`after`），供上层生成上下文 diff；`writeBytes` 原样存字节，不解码、不归一化换行、也没有 diff 基 —— 它存在的意义是让消费者把自己已经持有的内容（下载的附件、渲染出的文档）物化进执行世界。后端的实现如果无法存任意字节，就保留基线的 `FS_IO_ERROR` 并说明缺失的能力，而不是降级成文本写。

关键签名（节选，均来自 `packages/fs/fs/src/index.ts`）：

```ts
// 源码：packages/fs/fs/src/index.ts
abstract resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget>
abstract processPath(target: FsTarget): string
abstract fileUrl(target: FsTarget): string
abstract contains(parent: FsTarget, child: FsTarget): boolean
abstract stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined>
abstract lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined>
abstract readText(target: FsTarget, signal?: AbortSignal): Promise<string>
abstract readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array>
abstract writeText(target: FsTarget, content: string, expected?: FsWriteIntent, signal?: AbortSignal, sandboxPolicy?: SandboxExecutionPolicy): Promise<FsWriteOutcome>
```

守卫是「可选参数」而非「第三种模式」。`FsWriteIntent` 是闭合联合，只有 `{ kind: 'createIfAbsent' }` 与 `{ kind: 'replaceIfVersion', version }` 两臂；「不加守卫」用**省略** `expected` 表达。`createIfAbsent` 在目标已存在时报 `FS_NOT_OBSERVED`，并且由于发布本身必须是无替换的，连「探测之后才出现的并发创建者」也会被拒绝；`replaceIfVersion` 只在目标存在且版本匹配时替换，否则报 `FS_STALE_VERSION`。`editText` 的守卫是 `{ version }`，它在做字面匹配**之前**校验版本，所以过期编辑报的是 `FS_STALE_VERSION` 而不是一次误导性的「找不到匹配」。

`editText` 留在接缝上而不是拆成「读一次再写一次」，理由很实际：版本校验、字面匹配和原子重写必须共享同一个临界区，否则错误归属会含糊，两个并发编辑也无法保证「一个成功、另一个报 stale」。远端后端完全可以把 `editText` 实现成一次原生的 compare-and-edit。

`patchText` 接在同一个临界区后面：锁内对 LF 归一化文本跑 `applyHunks`，不匹配报 `FS_PATCH_MISMATCH` 并带上补丁 hunk 行号与失败阶段，缺失或过期目标报 `FS_STALE_VERSION`。`deleteFile` 返回被删内容的 LF 基（不可用、二进制或超限时为 `null`）。`moveFile` 是本章唯一一件**两段效果**而非事务的操作：按字典序锁住两个目标，可选地对源文本打补丁，发布目的地，再删除源 —— 目的地已发布而源删除失败时结果是 `sourceDeleted: false` 加 `FsMoveSourceFailure`，不回滚。两个目标 key 相同报 `FS_SAME_TARGET`。取消只在目的地落盘之前被检查，一旦开始提交，provider 会把两段效果走完并如实报告。

`watch(target, changed, signal)` 观察一个文件或一个目录的直接子项，就绪后 resolve 出一个异步 close 函数，调用方必须 await 它；`signal` 只取消初始化，对已就绪的 watcher 无效。不支持观察的 provider 直接拒绝，不做轮询兜底。

接缝上没有任何超时。`packages/fs/README.md` 与 `docs/subsystems/filesystem.md` 都写明了理由：`read`/`write`/`edit` 不带 `timeoutMs`，provider 契约也不设 deadline。本地系统调用最多只能「尽力可中止」，一个截止时间无法迫使进行中的 `fsync`/`rename` 停下，那样写出来的 `timeoutMs` 就是接缝兑现不了的承诺。取消仍然通过工具执行信号传播，在系统调用边界尽力中止。对比之下，`glob`/`grep` 是进程型工作，它们的 `timeoutMs` 由超时策略包真实执行，因为 kill 一个进程确实能终止工作。

### `fs/*` 事件

`dsh-fs` 声明四个事件，供变更消费者与观察策略共用：

| 事件 | 模式 | 作用 |
|---|---|---|
| `fs/write-intent` | waterfall | 为下一次 `writeText` 决定守卫；返回 intent 的监听者独占决策 |
| `fs/edit-intent` | waterfall | 为字面编辑、补丁、移动源决定守卫 |
| `fs/delete-intent` | waterfall | 为删除源决定守卫 |
| `fs/observed` | emit | 记录一次权威观察（present 带版本，或 confirmed absent） |

三个 intent 都是**单槽决策**：工具用默认 thunk（返回 `undefined`，即裸 provider 的无条件行为）派发，某个监听者完全决策且不调用 `next()`。槽位按注册顺序先到先得，因此「策略插件占住这个槽」是部署约定，不是事件强制的不变量；分层权限、审计、沙箱拦截应该挂在 `tools/execute` 上，而不是挤进这个槽。

`fs/observed` 的合同更严格：它是 fire-and-forget 的 `ctx.emit`，监听者**必须**是同步的、只做记录的。工具不对这个 emit 做保护，一个抛异常的监听者可以把一次读错误换成别的错误，或者在变更已经成功之后把工具结果标成 `isError`。

### 错误分类

`FsErrorCode` 是一个稳定的闭合字符串集合，由 `FS_ERROR_CODES` 定义，`FsError extends HarnessError` 携带它。工具注册表会把 `{ name, code }` 保留在错误结果上，所以重试层、权限层和 UI 都能按 code 分支，不必解析 message。

```ts
// 源码：packages/fs/fs/src/types.ts
export const FS_ERROR_CODES = [
  'FS_NOT_FOUND', 'FS_NOT_DIRECTORY', 'FS_NOT_TEXT', 'FS_NOT_REGULAR_FILE',
  'FS_TOO_LARGE', 'FS_PERMISSION_DENIED', 'FS_SANDBOX_DENIED', 'FS_IO_ERROR',
  'FS_STALE_VERSION', 'FS_NOT_OBSERVED', 'FS_AMBIGUOUS_EDIT', 'FS_EDIT_NOT_FOUND',
  'FS_ABORTED', 'FS_PATCH_MISMATCH', 'FS_SAME_TARGET', 'FS_ALREADY_EXISTS',
] as const
```

这些 code 的分工在 `docs/subsystems/filesystem.md` 里有逐条解释，第 11.14 节把它们整理成一张表。这里先记住两条容易混的：`FS_SANDBOX_DENIED` 是**策略层**拒绝（沙箱后端按模式判定），`FS_PERMISSION_DENIED` 是**内核**拒绝（errno `EACCES`/`EPERM`）；前者说明模式不允许，后者说明宿主权限不允许，后续动作完全不同。

## 11.4 `fs/fs-local` —— 真机磁盘后端

`fs-local` 是 1424 行的实现，其中 `src/fsio.ts`（875 行）是不依赖 Cordis 的裸 I/O，`src/index.ts`（415 行）只做薄接线，`src/win32.ts`（134 行）处理 Windows 下原子替换时的 DACL 保留。这种「raw I/O 独立、单测覆盖」的切法是刻意的：`fsio.ts` 可以脱离 Cordis 上下文被测试。

它建立在三个决定之上。

第一，**realpath 身份**。`targetKey` 就是文件的 realpath，因此两条路径经符号链接到达同一个文件时共享同一身份，写操作落在链接目标上而保留链接本身。注意这与「拒绝软链源」并不冲突：需要拒绝时调用方先 `lstat` 再 `resolve`。

第二，**原子发布**。写操作在目标旁边的私有 staging 目录里创建独占临时文件，写入、`fsync`、再 rename 发布。已存在文件的 mode 会被保留，Windows 上的 DACL 在替换后依然有效。守卫式创建（`createIfAbsent`）改用硬链接发布，这样永远不会覆盖并发创建者，而是把对方报成 `FS_NOT_OBSERVED`。

第三，**单一变更临界区**。每个目标一条 FIFO 锁，把「读 → 校验守卫 → 写」串起来。并发写和并发编辑因此有确定顺序：一个赢，其余看到新版本后按 stale 拒绝，而不是互相覆盖。

配置面只有两条：`cwd` 是相对路径的解析基准（默认 `process.cwd()`），`diffBasisMaxBytes`（默认 10 MiB）是覆盖写 diff 每一侧的 UTF-8 字节上限，超过就返回 `before: null`。`cwd` 是解析默认值，**不是**围栏：绝对路径和 `..` 都能逃出它。围栏是 `fs-sandbox` 或 `tools/execute` 权限插件的工作。

路径解析还有两个细节值得知道。请求路径是 `~` 或以 `~/` 开头（Windows 上还有 `~\`）时从宿主用户的 home 开始，`~user`、后续的 `~` 段和目录项名字都保持字面；相对基准锚定在 provider 进程的工作目录，而展示路径保持绝对。在 POSIX 上，解析先按文件系统语义走再词法归一，所以 `symlink/..` 到达的是链接目标的父目录，即使最终文件尚不存在也一样。

编辑与写入只差中间一步：编辑先探测、先校验版本守卫（这保证了 stale 编辑不会退化成「没匹配」），再读文件、对 LF 归一化文本做字面替换、恢复主换行风格、重新发布 —— 全在同一条 per-target 锁内。补丁与移动的文本内部同样 LF 化再按源风格还原，而返回的结果文本一律 LF。

`fs-local` 的 errno 归类共用 `dsh-fs` 的 `fsErrorFromErrno`：`ENOENT`/`ENOTDIR` → `FS_NOT_FOUND`，`EACCES`/`EPERM` → `FS_PERMISSION_DENIED`，`EISDIR`（需要文件的位置）→ `FS_NOT_REGULAR_FILE`，其余 → `FS_IO_ERROR`，原始 Node 错误挂在 `cause` 上。没有 errno code 的抛值属于缺陷，原样往上抛。

几条限制会直接影响使用直觉。`editText` 会把整个文件连同编辑副本放进内存，流式只存在于读路径；`writeText` 在次限覆盖时仍可能保留接近 `diffBasisMaxBytes` 的旧文本作上下文基；二进制检测**不对称** —— 读只采样前 8192 字节找 NUL，编辑扫全缓冲，所以后段含 NUL 的文件能读但改不了；per-target 锁只在进程内有效，别的进程的替换写入只有被可选版本守卫观测到元数据变化才会被抓住；守卫式创建依赖硬链接，不支持硬链接发布的文件系统会保留缺失目标并报 `FS_IO_ERROR`。

## 11.5 `fs/fs-sandbox` —— 模式围栏

`fs-sandbox` 只有 278 行，因为它继承 `fs-local`，只加一道围栏：`src/index.ts`（202 行）覆写六个变更方法，`src/containment.ts`（76 行）做祖先包含判断。

围栏覆盖 `writeText`、`writeBytes`、`editText`、`patchText`、`deleteFile`、`moveFile`。`moveFile` 在任一效果发生之前同时检查源和目的地，所以被拒时两个文件都不动。有效模式取自调用 Session 的覆写或升级授权，都没有时落到部署默认值：`read-only` 用 `FS_SANDBOX_DENIED` 拒绝一切变更；`workspace-write` 只允许目标规范化后落在工作区根、显式追加的可写根或平台临时区（`/tmp`、`os.tmpdir()`）之内；`danger-full-access` 直接放行。

它的实现选择值得单独讲。每次变更在解析出 per-call 策略后，会**紧接着重新规范化**目标，再要求它落在某一可写根之下 —— 也就是说，被变更的是重新算出来的那个目标，因此「工具解析之后软链祖先被换掉」这种情况会被抓住。可写根集合来自单一的 `writableRoots` 函数，与 Seatbelt 配置授予的是同一套，这样文件围栏与 bash runner 不会漂移成两个不同的根。

威胁模型是明确的：这是可信代码对模型可控路径做的一次策略检查，不是内核边界。残余的 resolve-to-syscall TOCTOU 被「写入前就地重新规范化」收窄但没有消除，这个取舍在包 README 里写明；真正的内核级隔离仍是 `ctx.shell` 的职责。拒绝是结构化的 `FsError`，不是从 stderr 反推 —— 进程内的围栏确切知道自己拒绝了什么。

它有一个部署前提：需要 `ctx.sandboxPolicy`。工具用它解析每个 Session 的策略，后端用它处理无 agent 的调用；没有这个服务，围栏不生效。

## 11.6 `fs/fs-observation-policy` —— 先读后写策略

这个包 170 行，`src/index.ts` 141 行、`src/types.ts` 29 行，注册**没有**服务。它只监听四个 `fs/*` 事件，因此删掉它不会在服务注入边界上打断工具。

它的状态是一个 `WeakMap<owner, Map<targetKey, FsObservation>>`，持有三态：没有条目 = 未见过；`{ kind: 'absent' }` = 一次读或 `str_replace_editor` 的 `view`/`str_replace`/`insert` 元数据未命中确认了不存在；`{ kind: 'present', version }` = 某次读、写或编辑观测到了那个版本。owner 从事件 actor 推导（正常是 `exec.agent.session`），作为不透明对象当 WeakMap 键，插件从不读它的任何字段。

决策映射是本章最该记住的一张表：

| 操作 | 未见过 | 已确认不存在 | 存在（带版本） |
|---|---|---|---|
| `write`（`fs/write-intent`） | `createIfAbsent` | `createIfAbsent` | `replaceIfVersion` |
| `edit`（`fs/edit-intent`） | `FS_NOT_OBSERVED` | `FS_NOT_FOUND` | 用观测版本作守卫 |
| `delete`（`fs/delete-intent`） | `FS_NOT_OBSERVED` | `FS_NOT_FOUND` | 用观测版本作守卫 |
| 补丁 / 移动源 | 同 `edit` | 同 `edit` | 同 `edit` |
| 移动目的地 | 同 `write` | 同 `write` | 同 `write` |

这张表解释了一个容易被当成 bug 的行为：读一个**不存在**的路径是有效的授权，它让后续 `write` 走守卫式创建，从而能安全地重建一个被外部删掉的目标，同时仍然挡住并发创建者。而「确认不存在」永远不授权编辑。

插件自己不碰文件系统：它只把记录的状态翻译成 provider 的可选守卫，实际的新鲜度校验由 provider 在锁内完成。因为 intent 槽是单槽先到先得的，这个插件应当是该槽的第一个决定者；分层拦截应该挂在 `tools/execute`。

生命周期很短：观察状态在插件卸载时整体丢弃（HMR 安全），也从不持久化 —— 恢复的 Session 从零开始，必须重新读文件才能通过守卫写。

它的四条限制值得提前知道。第一，观察状态不随 Session 恢复；第二，**没有 agent session 的 actor 永远无法满足这个策略** —— 它们的编辑报 `FS_NOT_OBSERVED`，它们的写一律解析为 `createIfAbsent`，所以非 agent 调用方无法通过这道门覆盖已有文件；第三，直接调 `ctx.fs` 的读**不**发 `fs/observed`，绕过 `read` 工具读过的文件仍然算未见过；第四，授权凭的是版本新鲜度而不是视图完整度 —— 任何窗口读都能授权对「未变更文件」的整文件覆盖，这比「必须看全」的规则刻意宽松。

## 11.7 `fs/fs-patch` —— 补丁解析与应用

`fs-patch` 是唯一纯函数的包（`parse.ts` 175 行、`apply.ts` 116 行、`types.ts` 54 行），不依赖 Session，也不做文件系统访问。它对齐 OpenAI Codex `rust-v0.158.0` 的语法与匹配规则，并在 README 里把差异写清楚。

```ts
// 源码：packages/fs/fs-patch/src/parse.ts 与 src/apply.ts
export function parsePatch(patch: string): PatchOperation[]
export function applyHunks(before: string, hunks: readonly PatchHunk[]): ApplyHunksResult
```

`parsePatch` 把完整补丁文本解析成有序的 `PatchOperation`（`add`/`delete`/`update`，`update` 可带 `moveTo`）。操作与 hunk 里只有可 JSON 序列化的值，路径保持未解析字符串，重复路径按输入顺序保留。语法错误抛 `PatchParseError`，带一基的 `lineNumber` 和一句可整改的 `reason`；位置计数包含原始输入里的前导空行和 heredoc 包裹。

`applyHunks` 返回 `{ ok: true, after }` 或 `{ ok: false, failure }`，不改动入参。失败记录是 `HunkApplyFailure`：hunk 在补丁输入里的行号、失败阶段（`'context'` 或 `'oldLines'`）、顺序搜索游标 `searchStart`、以及原始未匹配模式。**返回而不是抛出**是刻意的：调用方要能跨多个文件操作收集全部匹配失败，而不是在第一个失败处中断。

匹配有四次渐进扫描：精确、双侧去尾随空白、双侧全去空白、再把去空白后的 Unicode 标点映射到 ASCII。每一遍都先搜完所有候选再进下一遍。这解释了为什么模型手写的补丁在「空白差不多但引号是全角」时还能匹配上。`@@ text` 锚点从游标开始找第一个匹配，再在其后搜旧行；EOF hunk 只在 `lineCount - patternLength` 处搜，不回退到更早的匹配 —— README 明确说这与参考实现搜索函数注释不符，但这是被钉住的行为。

一个与所有权有关的差异：DSH 的 provider 自己保留换行风格，所以匹配器只见 LF 归一化后的文本，`PreserveLineEndings` 没有实现。CR 是普通字符，调用方必须先归一化 CRLF、事后还原风格。匹配失败返回结构化数据而不是 Codex 那种带路径的错误，文件识别和面向用户的诊断留给调用方。

## 11.8 `fs/tool-fs` —— 读、写、编辑与补丁

2462 行，21 个源文件，是本章最大的包。它的定位可以用一句话概括：**工具是执行器，策略是事件门**。工具不注入任何策略服务、不检查任何缓存；每次变更向单槽 intent 要一个守卫，每次成功之后才发 `fs/observed`。

| 源文件 | 行数 | 职责 |
|---|---|---|
| `src/read.ts` | 207 | `read` 执行器：一次 stat、流式决策、窗口构造、观察 |
| `src/read-image.ts` | 393 | `read_image` 执行器：路线与媒体类型门、受限字节、附件落库 |
| `src/write.ts` | 149 | `write` 执行器：intent 瀑布、原子写、观察 |
| `src/edit.ts` | 166 | `edit` 执行器：intent 瀑布、字面编辑、观察 |
| `src/patch/preflight.ts` | 157 | 在任何写之前模拟前序成功，收集观察/类型/文本/hunk 失败 |
| `src/patch/execute.ts` | 121 | 重新取守卫、顺序提交、记录实际效果、归类不确定失败 |
| `src/read-render.ts` | 264 | 不依赖 Cordis 的窗口构造与信封格式化 |

四个常规工具共享同一条流程形状：用调用 Session 的 cwd 解析路径，跑对应的门，恰好做一次 provider 操作，成功后才发 `fs/observed`。`read` 与 `read_image` 付一次 stat 用于类型与大小分流；`write` 与 `edit` 一次都不做，因为守卫来自 intent 槽，而 provider 会在锁内重新校验。

`read` 的输出形状是被钉住的：`<path><resolvedPath></path>`、换行、`<type>file</type>`、换行、`<content>` 里每行 `<行号>: <文本>`、一个空行、一条 footer、`</content>`。footer 恰好是三种之一：`(Output capped. Showing lines <start>-<end>. Use offset=<next> to continue.)`、`(Showing lines <start>-<end> of <total>. Use offset=<next> to continue.)`、`(End of file - total <total> lines)`。过长的行以 `... (line truncated to <max> chars)` 结束。读取窗口同时受三个配置约束：`readLimit`（默认且上限 2000 行）、`readMaxLineLength`（默认 2000 字符）、`readMaxBytes`（默认 51200 字节，超出后窗口以受限 footer 结束）。字节上限达到之后仍然继续扫描但不保留更多行，这样 `totalLines` 保持精确 —— 这是「footer 里的总数可信」的实现原因。

这里没有 `full`/`partial` 视图之分。README 与 subsystem 文档都强调：授权凭的是新鲜度，`read` 直接把 stat 拿到的版本作为 present 观察发出，于是一个窗口读就能授权后续对「未变更文件」的写或编辑。这一点已在 11.6 节列为策略限制，不必当成缺陷 —— 它是一个明确记录的选择。

`apply_patch` 是本章唯一有「阶段」概念的工具（不是事件名，是它自己报告里的 `phase` 字段）。流程是：先用 `parsePatch` 解析，再用 `plan` 把 Session 相对路径解析成目标并保留指向同一规范目标的多个有序操作，然后 `preflight` 对所有操作按模拟状态检查一遍，最后 `execute` 逐条重新取守卫并提交。任何 preflight 拒绝就阻止**所有**写入，被拒的那个操作不产生模拟效果。沙箱包含性**不**在 preflight 里模拟：provider 在每次提交时决定，和 `write`/`edit` 一样，所以被拒的操作会让补丁停下而先前的操作留在磁盘上。

提交报告的语义很细：语法与 preflight 拒绝设 `isError: true`，且在磁盘变化之前就抛；一旦开始提交，工具返回 `isError: false` 的值，即使失败或结果不确定也一样，这样已知的部分效果能带着 diff 元数据进入 Session 呈现。唯一例外是提交期间被取消的调用 —— 它拿到工具注册表统一的 abort 结果，已完成的变更仍能从 Review 里看到。每条操作保留序号、kind、展示路径、补丁行号、状态（`completed`/`failed`/`unknown`/`skipped`）、诊断和已知变更。Session 存渲染结果加 `meta.diffs` 与 `meta.stopped`；创建与 `write` 一样不存 diff；删除和移动源只在 provider 返回受限基时存一条删除 diff，且 `newText: ''`（`FileDiff.newText` 不能是 null）。

不确定性的规则值得单独记：提交以 `FS_IO_ERROR` 拒绝后，执行器对每个受影响目标重新 `stat` 比对版本 —— 没变是已知失败，变了或比对失败则标 `unknown` 且不为它记录观察或变更。`FS_ABORTED` 永远是 `unknown`，因为被取消的远端请求拒绝时 provider 可能仍在写。执行在第一个失败或未知提交处停止。

`read_image` 有两道门：附件存储必须挂载（否则工具根本不注册），执行时还要求精确路由到的模型声明图片输入（否则拒绝，让纯文本路线的持久历史里不出现图片块）。它自己做的那类拒绝用 `ImageInputError`，code 是闭合的 `MODEL_DOES_NOT_SUPPORT_IMAGES` 或 `IMAGE_UNSUPPORTED_FORMAT`；来自附件存储的拒绝保留其 `name` 与 `code`（`INVALID_IMAGE`、`IMAGE_TYPE_MISMATCH`、`IMAGE_DIMENSION_TOO_LARGE` 等）。一个实用细节：无扩展名的路径（包括归一化后的附件对象路径）靠文件签名识别，并且归一化时可能先降采样，所以模型不必自己先生成缩略图。

错误文案是模型可见合同的一部分，因此被钉住。`FS_NOT_OBSERVED` 统一归一化成 `cannot modify "<path>": file has not been read — read the file, then retry`，无论拒绝来自策略还是 provider；`FS_STALE_VERSION` 保留 provider 的理由并追加 `— re-read the file, then retry`。重读确认不存在之后，`edit` 报 `FS_NOT_FOUND` 而不是重复 stale 建议，而 `write` 走守卫式创建。

`tool-fs` 的配置开关默认全开：`read`、`readImage`、`write`、`edit` 都是 `true`，`applyPatch` 默认跟随 `edit` 的解析值 —— 所以保留 `edit` 的组合自动也有 `apply_patch`；`applyPatch: true` 可以在没有 `edit` 时保留它，`false` 可以只砍掉它。注意一个反直觉点：把 `read` 关掉并**不**放松策略 —— `write` 仍能创建文件，成功的写或编辑仍会记录版本；已有但未观测的文件依然受保护，需要另一个读取方发 `fs/observed` 才能让它变成已观测。

在 `fs-sandbox` 之下，`write`/`edit`/`apply_patch` 会额外声明 `sandbox_permissions` 与 `justification`。这里的规则很细：`sandbox_permissions` 省略或与本次调用有效模式相同时，`justification` 可以省略、为空或纯空白，不会请求审批；换成另一个模式则要求非空理由，且加宽需要审批；**收窄是空操作** —— 沙箱从不收窄调用，因此变更按有效模式执行且不审批；只给非空理由不给模式则被拒绝。这些例外不绕过观察检查，也不绕过文件系统拒绝。

## 11.9 `fs/tool-fs-search` —— ripgrep 搜索

1543 行，`search-core.ts`（385）、`glob.ts`（382）、`grep.ts`（366）、`presentation.ts`（212）、`index.ts`（161）。工具无条件注册，因为搜索不依赖任何 provider。

设计判断在 README 里说得很直白：本地工作区发现天然是进程型的 `rg` 工作流，把搜索放进 `ctx.fs` 会迫使每个文件系统后端长出一套搜索 API。所以这里的分工是：子进程接缝负责 spawn、进程树终止、环境清洗、受限输出采集；本包负责 schema、参数校验、argv 构造、解析、保留、格式化结果溢出和超时声明。工具从不暴露后台任务 —— 调用只在 `rg` 退出、被协作超时终止、被中止或失败之后返回。

`glob` 返回路径，隐藏文件和被忽略文件都包含，但排除 VCS 元数据；结果按修改时间排序，最多 100 条。没有 `/` 的模式按 basename 在任意深度匹配，所以 `*` 和 `*.ts` 都搜整棵树；带分隔符才锚定层级。`grep` 用 ripgrep 正则搜内容，按文件分组返回 `Line N: <预览>`，最多 250 条匹配。`include` 是**一个**正向 glob：省略或恰好为空表示不过滤，纯空白、逗号列表和否定值都在入口就被拒。

一个值得单独看的优化：没有显式 `path` 时，对于 `packages/core/src/*.ts` 这类「每个目录段都是 VCS 元数据之外的普通相对名」的模式，`glob` 会加一组有序的 ripgrep glob 去剪掉无关子树，最后再套原始文件模式。加进去的参数上限 8 KiB，超过就退回原始遍历。搜索根、路径分隔符、软链处理、匹配和修改时间排序都不变；同名目录在别处也可能被遍历到，但只有原始模式能放行文件。

「两级预算、两种产物」是这里的核心机制。原始 stdout 和 stderr 是内部传输细节，工具总是把完整结果收进内存，只有内联页受限。当一次调用产生超过内联上限的逻辑结果时，一次尽力而为的 spill 会把完整格式化预览写进 spill 存储，页面带上它的定位符；而完整值根本不会进入模型上下文的派发则跳过 spill。spill 缺失或失败时保留内联页并说明完整结果没能保存 —— 这从不构成错误。

超时是真实可执行的：`timeoutMs` 默认 30000，通过 `exec.signal` 落实；`graceMs` 默认 3000 是子进程接缝在 `timeoutMs` 之后授予的终止升级宽限。这套参数之所以与 `read`/`write` 不同，正是因为这里的截止时间能杀掉进程。

失败有四个包自有 code：`SEARCH_INVALID_PATTERN`（ripgrep 拒绝了正则或 glob）、`SEARCH_FAILED`（启动失败、目标不可访问、信号 kill、或 `--json` 输出畸形）、`SEARCH_RAW_OUTPUT_OVERFLOW`（原始输出超过 `rawOutputMaxBytes`，默认 20000000）、`SEARCH_ABORTED`（协作超时或调用方取消）。退出码 0 是成功有结果，退出码 1 是成功的空搜索 —— 这个区分很关键，把「没找到」当成失败会让模型不停重试。

配置里的 `sampleOverCapGlobResults` 是必填项且没有默认值：超上限的 `glob` 页要么按搜索根下的一级条目轮转采样，要么保留修改时间序的头部，这个排序合同必须由部署显式选择。即使开启采样，spill 产物里始终保存完整的修改时间序列表。它还有一个部署要求：Node 部署从 `@vscode/ripgrep` 平台包拿到二进制；Python SDK wheel 把目标平台原生二进制复制成单文件运行时旁边的 `-rg` sidecar。任何载体都不需要宿主装 `rg`。

## 11.10 `fs/tool-str-replace-editor` —— 独立编辑器

537 行，整个工具（schema、命令分派、视图渲染）都在 `src/index.ts` 里。它提供一个 Claude Code 风格的单一工具，命令词是 `view`/`create`/`str_replace`/`insert`，路径必须是绝对路径。

`view` 返回一基编号的文件内容（保留 tab，所以展示出来的文本仍然可以作为字面替换输入），或者两层深的目录列表（省略隐藏项、依赖目录和 Python 缓存）；`create` 建新文件并拒绝覆盖已存在的文件；`str_replace` 要求唯一字面匹配，错误用公开的 `old_str` 词汇报；`insert` 按选定的零基插入边界插入，不额外加尾随换行。

它和 `tool-fs` 的关系是「另一种模型面」，不是替代实现：两者都通过 `ctx.fs` 变更，都遵同一个策略插件和沙箱围栏。差别在于命令词汇与路径规则，以及 `str_replace` **故意**没有 `replace_all` 参数 —— 零匹配或多匹配一律拒绝，让模型显式提供足够上下文。

一个实现细节值得注意：当没有策略插件提供守卫时，`str_replace` 和 `insert` 会自己重读文件，并用观测到的版本作为 compare-and-swap 的基。这是「策略插件可选」这条设计在工具侧的必要补偿。另外，`view`/`str_replace`/`insert` 的元数据未命中会在返回 `FS_NOT_FOUND` 之前记录一次确认不存在，于是后续 `create` 能通过守卫式创建恢复一个被外部删掉的路径；而「不存在」永远不授权 `str_replace` 或 `insert`。

`create` 命中已存在路径报 `FS_ALREADY_EXISTS`（注意不是 `FS_NOT_OBSERVED`），因为这是创建型命令遇到已存在目标的语义。相对路径被拒并给出提示，schema 表达不了的参数错误抛 `ToolArgsError`（`INVALID_ARGS`）。

## 11.11 `lsp/lsp` —— 语言服务接缝

320 行的接缝包，`src/index.ts` 169 行、`src/types.ts` 130 行、`src/brand.ts` 21 行。它只做两件事：注册 provider，按扩展名选 provider 并跑一次查询。

四个操作是闭合联合：`goToDefinition`、`findReferences`、`goToImplementation`、`hover`。加第五个操作是跨接缝、provider、工具的编译强制变更 —— 这正是「闭合」的意义。符号列表和调用层级不在其中，因为它们需要不同的 schema；重命名、code action、格式化这类变更操作也不在，因为它们需要独立的工具加上预览、权限和写入策略。

坐标是零基 UTF-16，与协议一致；一基的约定归模型可见工具所有，进出各转换一次。`findReferences` 总是包含声明，这条由 provider 内部强制，调用方拿不到开关 —— 于是影响面分析不会漏掉定义处。

请求的每个字段都是必填：`workspaceRoot` 由调用方给，`languageId` 来自 provider 的注册（不来自请求），超时和结果上限由消费者拥有。因此这里没有 `resolve()` 这一步，也没有需要实现方默认化的字段。provider 收到的是请求加派生出的 `languageId`，后者只用于同步瞬态文档，从不参与选择。

```ts
// 源码：packages/lsp/lsp/src/types.ts
interface LspProvider {
  readonly id: LspProviderId
  readonly extensionToLanguage: Readonly<Record<string, string>>
  query(request: LspProviderQuery, signal?: AbortSignal): Promise<LspQueryResult>
}
```

注册是原子的：`registerProvider` 在校验和冲突检查全部通过之后才动注册表，「无效或冲突的注册什么都不发布」，它的 disposer 一次性释放 id 和所有扩展名预留。选择按文件最终扩展名做，统一归一成小写前导点形式，所以注册顺序、HMR 顺序都不影响路由。没有匹配就抛 `LSP_UNAVAILABLE`。

结果同样是闭合判别联合：三个导航操作归一成 `locations`，`hover` 归一成内容或 `null`。消费者对 `kind` 做穷尽 switch，加一个新臂就让编译失败直到被处理。`locations` 那一臂还带 `resolvedWorkspaceUri` —— provider 对请求工作区根的规范 `file:` URI。调用方要相对化位置 URI 时必须用它，而不能拿宿主平台路径规则去处理一个可能含符号链接的请求根，因为执行平台可能和调用方不同。

## 11.12 `lsp/lsp-stdio` —— stdio provider 与会话生命周期

1757 行，是 `lsp/` 组里最大的包。`src/instance.ts`（349）管一个服务器进程，`src/connection.ts`（375）是 JSON-RPC 端点，`src/framing.ts`（116）做 `Content-Length` 分帧，`src/host.ts`（140）做工作区规范化与受限源读取，`src/translate.ts`（257）做能力检查与结果归一。

它的一般化程度是刻意的：本包**不是**语言服务器目录，部署自己配置命令与扩展名映射，preset 放在 `cordis.yml` 覆盖层里而不是这个包里。它也不安装服务器、不提供沙箱 —— 服务器进程拿到的是已挂载执行世界的文件系统与进程权限。

一次查询的完整生命周期决定了这个包的大部分设计。

第一，**先读后起进程**。源文件在工作区队列里先被解析、做包含检查、做字节上限检查，之后才可能有进程被创建。这样排队中的查询轮到它时看到的是当时的字节，而一个非法源不会留下一个空转进程。

第二，**每个规范工作区一个池化进程**。实例以 `(server id, canonical workspace target)` 单飞，懒启动。所以第一个匹配查询会为该工作区起一个服务器并留着复用。

第三，**瞬态开关文档**。每次查询都走 `didOpen`（版本 1，全文）→ 请求 → `didClose`。这条选择的收益很直接：服务器永远看到当前字节，第一个版本不需要 `didChange`，因此不需要内容缓存或文档 LRU。代价是每查询三次往返，并由「每个服务器与工作区的查询串行」来摊销 —— 同一服务器同一工作区的查询一次一个，不同工作区可并行。

第四，**有界拆除**。优雅 `shutdown`/`exit` 通过子进程 provider 的受管范围终止流程升级；静止是通过 await 整个范围确认的，而不是用终止请求的结果来推断。

第五，**传输失败重试一次**。如果池化进程在读只读查询之前或期间失败，provider 会在 await 销毁后用一个全新进程重试该查询一次。注意这仅对只读查询成立 —— `lsp` 的全部操作都是只读的，所以这条规则能覆盖整个工具面。

初始化握手也有细节：客户端广告 UTF-16 位置、工作区文件夹与配置、markdown/plaintext hover、定义与实现的 link 支持，不做动态注册；服务器返回的能力才是权威。服务器省略 `positionEncoding` 默认 `utf-16`，给了别的值查询就失败并报 `LSP_UNSUPPORTED_ENCODING`。客户端能用静态配置回答 `workspace/configuration`，接受生命周期记账请求，但**拒绝** `workspace/applyEdit` —— 它从不应用编辑，也从不运行命令。

安全边界写得很清楚：这个 provider 信任自己配置的服务器，不加围栏。它在服务器启动之前就拒绝缺失、非目录、非普通文件、非 UTF-8、超限、或规范化后落工作区之外的查询源（最后一类报 `LSP_FILE_OUTSIDE_WORKSPACE`）。结果位置可以指向工作区之外，但外部路径永远不会变成查询源。挂载的文件系统和子进程 provider 必须属于同一个执行世界 —— 混搭是非法组合。

一个运维上的缺口值得记住：`initialize.processId` 传 `null`（另一台机器或另一个 PID 命名空间不该监视 harness），所以服务器只靠服务卸载时的优雅关闭清理；被 `SIGKILL` 的 harness 会把语言服务器留到它们自己退出为止。

## 11.13 `lsp/tool-lsp` —— 模型可见的导航工具

439 行，`src/index.ts` 246 行、`src/render.ts` 193 行。它只做消费者：运行时只注入 `tools`、`lsp`、`systemPrompt`，不导入任何 provider，只把 `exec.signal` 传给接缝。

schema 极简：`operation`、`file_path`、`line`、`character`。`line` 与 `character` 是正的一基 UTF-16 光标坐标；位置不在符号上可能返回空结果。provider 选择、language id、工作区根、上限、超时和可执行文件全部在模型输入之外。

它把接缝的闭合联合**原样透传**（`{ kind: 'locations', locations, resolvedWorkspaceUri }` 或 `{ kind: 'hover', hover }`），这样原生渲染器可以直接检查每个拿到的位置与零基范围。渲染时 `renderUri` 对着 provider 的规范工作区 URI 解析 `file:` URI：在工作区内就相对化，在外面就按 URI 派生绝对路径，畸形或非 `file:` 则原样输出 —— 从不把宿主平台路径规则套到 Session cwd 上。

两个上限按顺序生效：先用 `maxLocations`（默认 100）限制条目数，再用 `maxResultChars`（默认 16000）限制完整渲染文本，省略标记和截断标记都算在这个字符上限之内。这些上限只影响呈现，不影响规范结果值。`timeoutMs` 默认 60000，覆盖完整的排队 open/query/close 生命周期，由超时策略包执行，且从不发给模型。

失败路由：未知操作、空白 `file_path`、非正整数坐标在查询之前抛 `ToolArgsError`（`INVALID_ARGS`）；非 agent 调用在查询之前报 `LSP_WORKSPACE_REQUIRED`；没有 provider 处理扩展名报 `LSP_UNAVAILABLE`；畸形负载报 `LSP_MALFORMED_RESPONSE`。所有 provider 失败都以 error 工具结果到达模型，并保留 `name` 与 `code`。

它的系统提示词是一段独立的 guidance（第一方顺序 2200），把 LSP 定位成精确度补足：普通导航继续用 search/read，只有在文本匹配含糊、或改动前需要精确的定义/实现/引用时才用它。`findReferences` 总是包含声明这一点也写在这段话里，因为模型需要知道它才能正确做影响面分析。

## 11.14 失败与边界行为

先给 fs 的完整错误分类与触发归属。这张表是把 `docs/subsystems/filesystem.md` 的分类整理成可查形式，code 本身以 `FS_ERROR_CODES` 为准。

| code | 谁产生 | 含义 | 调用方该怎么做 |
|---|---|---|---|
| `FS_NOT_FOUND` | provider | 目标不存在（`ENOENT`/`ENOTDIR`） | 换路径或走创建 |
| `FS_NOT_DIRECTORY` | provider | 需要目录的位置不是目录 | 检查目标类型 |
| `FS_NOT_TEXT` | provider | 内容不是 UTF-8 文本 | 改用字节读或换工具 |
| `FS_NOT_REGULAR_FILE` | provider | 需要普通文件却是目录/特殊文件（`EISDIR`） | 检查目标类型 |
| `FS_TOO_LARGE` | provider | 超过必需的内容上限，或源超过 LSP 的 `maxDocumentBytes` | 缩小请求或提上限 |
| `FS_PERMISSION_DENIED` | provider | 内核拒绝（`EACCES`/`EPERM`） | 修宿主权限，别改模式 |
| `FS_SANDBOX_DENIED` | 沙箱后端 | 策略层模式围栏拒绝 | 按提示在同轮申请更宽模式 |
| `FS_IO_ERROR` | provider | 其他后端 I/O 失败 | 视为未知结果，先 `stat` 核对 |
| `FS_STALE_VERSION` | provider | 版本已不等于观测版本 | 重读后重试 |
| `FS_NOT_OBSERVED` | 策略 / 守卫创建 | 没有先前观测记录，或 `createIfAbsent` 命中已存在文件 | 先读文件再重试 |
| `FS_AMBIGUOUS_EDIT` | provider | 字面匹配不唯一 | 加上下文或改用 `replace_all` |
| `FS_EDIT_NOT_FOUND` | provider | 字面匹配不到 | 重读确认内容 |
| `FS_ABORTED` | provider | 调用被取消 | 结果可能不确定，先核对 |
| `FS_PATCH_MISMATCH` | provider | 某个 hunk 在提交内匹配失败 | 按补丁行号与阶段修正 |
| `FS_SAME_TARGET` | provider | 移动的源与目的地是同一身份 | 换目的地 |
| `FS_ALREADY_EXISTS` | 工具 | 创建型命令遇到已存在目标 | 另一路径或改为编辑 |

**路径越界**分三种，不能用同一个错误解释。`fs-local` 的 `cwd` 越界是允许的：它是解析默认值，绝对路径和 `..` 都能出去，所以「越界」在这个后端里根本不是一个错误类别。`fs-sandbox` 的越界是 `FS_SANDBOX_DENIED`：目标重新规范化后不落在任可写根下，且这是策略判定，不是内核判定 —— 模型看到的是 `[sandbox: file access denied under <mode> mode]` 加同轮升级提示。`lsp-stdio` 的越界是 `LSP_FILE_OUTSIDE_WORKSPACE`：查询源规范化后落在规范工作区之外，在服务器启动之前就被拒。三种各有各的修复路径，混着处理会得到错误的动作。

**二进制文件**在三个位置各有一套规则。`read` 只处理 UTF-8 文本文件，目录目标是 `FS_NOT_REGULAR_FILE`；`read_image` 只接受 PNG/JPEG/WebP/GIF，且扩展名声明与文件签名要一致，扩展名声明错的会被拒并给出改名建议，只有无扩展名才靠签名识别。文本侧的不对称在 `fs-local` 上表现为「读只看前 8192 字节找 NUL，编辑扫全缓冲」—— 于是存在「能读不能改」的文件，`edit` 会得到文本相关的拒绝而不是 `FS_NOT_FOUND`。删除是唯一接受二进制普通文件的操作，对它返回 `before: null`。

**补丁的边界**在两个层次上。语法与 preflight 拒绝没有副作用，且在磁盘变化前抛出。提交开始之后，失败不回滚：先前的成功和已发布的目的地留在磁盘上，`unknown` 的结果要求先重读受影响文件再重试。补丁不模拟沙箱包含性，所以一次被沙箱拒绝的操作会停下补丁并保留前序操作。如果模型需要「要么全成要么全不成」，应该改用单次 `editText` 或先做一次 preflight 级别的 `write` 检查，而不是期待补丁提供事务。

**LSP 的边界**集中在会话层。传输失败（`LSP_SPAWN_FAILED`、`LSP_SERVER_EXITED`、`LSP_PROTOCOL_ERROR`、`LSP_MESSAGE_TOO_LARGE`）只在失败进程能干净拆除时对只读查询重试一次。服务器缺乏某个操作、或缺乏瞬态开关文档的同步能力，报 `LSP_UNSUPPORTED_OPERATION` 而不是降级 — 这就解释了为什么有些服务器「看起来支持 hover」却在这个 provider 下一律失败。被硬杀的 harness 会遗留语言服务器进程。跨服务器、跨语言的完整性没有任何承诺：结果可能因为索引尚未就绪而为空或部分为空。

## 11.15 要改这里从哪下手

**要新增一个文件系统后端**（远端、虚拟、内存）：从 `packages/fs/fs/src/index.ts` 的抽象类出发，实现 `resolve`、`processPath`、`fileUrl`、`contains`、`stat`/`lstat`、两个文本读、两个字节读、`listDir`、`writeText`/`writeBytes`/`editText`/`patchText`/`deleteFile`/`moveFile`，再按需覆写 `processPathFromHostPath` 与 `watch`。不要去改工具：`tool-fs` 与 `tool-fs-search` 只通过 `ctx.fs` 工作，换后端不该改动它们；也不要指望工具帮你做窗口或策略，`FileReadOutcome` 的窗口属于工具。如果后端要的是围栏而不是新的执行世界，正确做法是像 `fs-sandbox` 一样继承 `fs-local` 只覆写变更方法，并复用同一个 `writableRoots` 口径，避免与 bash runner 漂移。

**要改「先读后写」的规则**：改 `packages/fs/fs-observation-policy/src/index.ts` 的决策映射，而不是改工具里的判断。工具刻意不检查策略状态；一旦你在工具里加一条「没读过就拒绝」，这条规则就只在 `tool-fs` 生效，`str_replace_editor` 会绕过它。反过来，如果希望把规则扩展到新的变更方法，正确做法是让该方法也派发对应的 intent 事件。

**要改搜索行为**：`glob` 的剪枝与采样在 `packages/fs/tool-fs-search/src/glob.ts`，`grep` 的 `--json` 解析与预览保留在 `src/grep.ts`，两者共享的 spawn、`SEARCH_*` 错误、spill 交接与 workdir 相对显示在 `src/search-core.ts`。分页、大小写模式开关、其他输出模式都在这个包之外，属于延后项；加它们要先想清楚 schema 与上限的相互作用。

**要加语言服务器或换服务器**：先改配置（`lsp-stdio` 的 `servers` 记录），只有在确实需要新的语义能力时才动 `lsp/lsp` 的闭合联合 —— 那是跨三个包的编译强制变更。想让同一扩展名被多个 provider 竞争，当前的原子注册不允许，README 指出的方向是加一个部署配置的选择器层，而不是把 provider 选择塞进模型输入。

## 11.16 与相邻章节的关系

`fs` 与 `sandbox` 的关系在第 10 章展开：`fs-sandbox` 依赖 `ctx.sandboxPolicy`，且它的可写根与 Seatbelt 配置同源，这是两章共享的约束。`fs` 与第 15 章的关系在「非会话存储」和「附件」上：`writeBytes` 是消费者把已持有内容物化进执行世界的通道，而 `read_image` 把结果落进附件存储。`lsp` 与第 5 章的关系在工具注册表：`tool-lsp` 只是一个普通 Consumer，它的 schema 与 guidance 归工具系统所有，`lsp` provider 换成什么都不会改变模型看到的东西。
