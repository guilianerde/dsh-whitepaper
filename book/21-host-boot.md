# 第21章 Host 服务、启动与插件管理

## 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `boot/app-boot` | `ctx.pluginPackages`、`ctx.profileContext` | 5647 行 / 23 文件 | 把 `cordis.yml`、profile、bundle 层与 patch 层组装成可启动的 Loader 树，失败时给出可读的启动诊断 |
| `boot/cmdline` | `ctx.cmdlineArgs`、`ctx.appExit`、`ctx.appReady` | 239 行 / 1 文件 | 把启动器解析后剩下的参数、退出请求与就绪信号交给 app 自己的插件 |
| `boot/config-editor` | `ctx.configEditor` | 291 行 / 1 文件 | 把插件配置与行的增删写回 profile patch，并通过 Loader 立即生效 |
| `boot/hmr` | `ctx.hmr` | 1747 行 / 5 文件 | 用一个串行队列协调模块替换、配置重载与 profile 重组 |
| `boot/plugin-manager` | `ctx.pluginManager` | 4338 行 / 21 文件 | 当前 profile 的插件启停、bundle 安装/更新/移除，CLI、Web 与 agent 工具共用同一实现 |
| `boot/plugin-market` | `ctx.pluginMarket` | 2061 行 / 12 文件 | 读取用户配置的插件索引，为 Discover 页和 `plugin_market` 工具补上安装状态与兼容性 |
| `bundle/base` | 无（纯 patch） | 9 行 / 1 文件 | `web`、`headless`、`sdk`、`acp` 四个 profile 共用的第一层 patch |
| `bundle/web-app` | `ctx.webApp`（运行时胶水插件提供） | 428 行 / 3 文件 | 浏览器界面这一层的 patch 加运行时胶水：解析前端 dist、发布访问地址与打开浏览器 |
| `bundle/headless` | `ctx.headlessStartup` | 978 行 / 5 文件 | 一次性命令行任务的实现：跑完一个 task 打印答案再退出 |
| `bundle/sdk-app` | 无（patch + 启动 provider） | 62 行 / 1 文件 | 基于 base 的 SDK JSON-RPC stdio 应用层 |
| `bundle/sdk-minimal` | 无（完整 patch 树） | 9 行 / 1 文件 | 不依赖 base 的独立最小 SDK 组合，一棵树自带全部行 |
| `bundle/acp-app` | 无（patch + 启动 provider） | 48 行 / 1 文件 | 基于 base 的自动化 ACP stdio 应用层 |
| `host/webserver` | `ctx.webServer` | 991 行 / 2 文件 | 只做路由注册与准入的 HTTP/TLS 服务器，本身不服务任何文件 |
| `host/frontend-static` | 消费 `ctx.webServer` | 153 行 / 1 文件 | 占据 fallback 座位，把构建好的 Web shell dist 服务出去 |
| `host/authentication-token` | 注册到 `ctx.connection.authentication` | 629 行 / 3 文件 | 默认的启动令牌登录、Cookie 交换与 API 凭据签发 |
| `host/authentication-desktop` | 注册到 `ctx.connection.authentication` | 42 行 / 1 文件 | Desktop 私有通道凭据的校验，凭据不进浏览器 Cookie |
| `host/directory-picker` | `ctx.directoryPicker` | 154 行 / 2 文件 | 选目录这个能力接缝的服务定义与错误词汇 |
| `host/directory-picker-auto` | 挂载后端，间接注册 `ctx.directoryPicker` | 217 行 / 3 文件 | 启动时采样一次宿主情况，决定挂 native 还是 browse 后端 |
| `host/directory-picker-browse` | 注册 `ctx.directoryPicker` | 324 行 / 1 文件 | 应用内目录浏览后端：列一层目录、建一个子目录 |
| `host/directory-picker-native` | 注册 `ctx.directoryPicker` | 781 行 / 7 文件 | 操作系统原生选择器后端，要求操作者坐在宿主显示器前 |
| `host/open-in-app` | 消费 `ctx.webServer` | 1663 行 / 6 文件 | 探测本机可用的编辑器/Git GUI/终端，提供目录与文件的三条打开路由 |
| `host/plugin-inventory` | `pluginInventory/list`（仅 Remote） | 198 行 / 2 文件 | 当前 Loader 插件状态与 preset 组合的只读投影 |
| `host/product-telemetry-otel` | `ctx.productTelemetry` | 121 行 / 1 文件 | 把显式提交的产品事件按 OTLP/HTTP 发出去 |
| `shared-texture/shared-texture` | `ctx.sharedTexture`（Host 抽象 / Client 桥接） | 176 行 / 3 文件 | GPU 帧共享的接缝：Host 侧 abstract 服务与 Client 侧桥接 |

## 这一层解决什么问题

`dsh` 不是"一个程序 + 一组配置开关"，而是"一个启动器 + 一组可组合的 profile"。同一个 `dsh` 二进制根据 `--profile` 起出 `web`、`headless`、`sdk`、`sdk-minimal`、`acp` 五种形态，它们共享同一套核心插件，差异全部表达在 YAML 层里。

因此启动过程本身是一等公民：它要能解析层叠配置、要能在插件失败时说明是哪个插件、要能区分"必须启动的行"与"可选的行"、要能在运行中重载，还要让 Web 界面和 CLI 用同一套代码增删插件。

这一章的四组包对应四件事：`boot/` 负责"怎么启动"与"启动起来以后怎么改"，`bundle/` 负责"每层装什么"，`host/` 负责"浏览器可见的宿主服务"，`shared-texture/` 是最小的跨进程帧接缝。

## 启动序列

```text
dsh (apps/cli/bin.ts)
 └─ parseDshArgs  →  mode: profile | plugin | dump-config | dump-config-schema | exit
     └─ runProfile(apps/cli/src/profile-boot.ts)
         ├─ loadLayeredEnv('dsh')      调用目录 .env → $DSH_HOME/.env → 继承环境
         ├─ installProxyFromEnvironment / installFailLoud / 信号接管
         ├─ composeProfile(profile, patches)
         │    ├─ 读 $DSH_HOME/profiles/<name>/package.json  dsh.profile.bundles
         │    ├─ 依次解析 bundle 的 dsh.bundle.patch（一个文件或有序多个）
         │    ├─ 计算 runtime resolution（安装图 + bundle 依赖图的广度优先）
         │    └─ 展开 patch 层：base → mode bundle → profile patch → home patch → --patch
         └─ boot('dsh', <profile>/cordis.yml, readProfilePatches(...), prepare)
             ├─ ctx.provide('dshHomePath' / 'dshPath')
             ├─ ctx.plugin(Loader)
             ├─ prepare: profileContext、launch environment、PluginPackages、cmdline 三件套
             ├─ mountRootInclude: cordis:include / cordis:group 两个 Loader builtin
             ├─ loader.await()            等整棵树静止
             └─ auditStartupEntries        必需行没起来 → StartupError → dispose → exit 1

运行期再改：
  boot/hmr  watch  profile manifest / home patch / --patch  →  recomposeProfile
  boot/config-editor  edit / insert / remove                →  reconcileProfilePatches
  boot/plugin-manager  install / enable / update / remove    → 磁盘改动 + 重组 + 发布 resolution
```

图里有一条容易看漏的分工：`composeProfile` 只决定"要应用哪些 patch、用哪张模块解析表"，真正把行挂进树里的是 `mountRootInclude`。这两步之间是 `prepare` 回调的位置，`profileContext`、启动环境快照、`pluginPackages` 服务和命令行三件套都在这里提供，所以插件能用 `!!js` 读到启动参数。

## `boot/app-boot` — 启动库

- **一句话职责**：把一份 `cordis.yml` 加一串 patch 变成运行中的 Cordis 树，并把失败翻译成人能读的诊断。
- **规模**：5647 行，23 个源文件；服务是 `ctx.pluginPackages`（`PluginPackages` 类），launcher 另外 provide `ctx.profileContext`。

### 源码结构

| 文件 | 职责 |
|---|---|
| `src/index.ts`（1337 行） | 入口导出：配置路径解析、分层 .env、fail-loud、启动审计、patch 解析、config dump、`boot()`、`recomposeProfile()` |
| `src/profile-resolution/resolver.ts`（1101 行） | 在 Node 的 ESM 与 CommonJS 默认解析器上安装运行时解析表 |
| `src/profile.ts`（864 行） | profile 发现与初始化、bundle 解析、runtime resolution 构造 |
| `src/config-schema/`（projector 455 行、collect 256 行） | 不执行原生校验器，把插件 Config 的输入约束投影成 JSON Schema |
| `src/package-meta.ts`（200 行） | 不加载插件也能读到显示用的名称、描述、图标 |

### 关键机制

启动入口只有两个调用：`installFailLoud(binName, proc, release)` 先装好"崩了就写一行诊断然后退出"的护栏，然后 `boot(binName, absoluteConfigPath, patches, prepare)` 跑完整套启动。

`installFailLoud` 同时覆盖未处理的 rejection 与未捕获异常：它写一条带标签的 `util.inspect` 诊断到 stderr，在固定超时内等待 `release` 钩子（app 可以在这里把终端还回去），然后以 1 退出。它刻意不恢复失败的操作——只有抛出点知道哪些状态还完好。

`boot()` 内部把失败分成两类标签：`host preparation failed`（`prepare` 在任何配置树行挂上之前抛了）与 `plugin tree failed to load`（之后）。这两类标签的意义不同，前者说明宿主还没准备完，后者说明是行本身的问题。

`mountRootInclude` 注册 `cordis:include` 与 `cordis:group` 两个 Loader builtin。group 行给一个 provider 和它的消费者同一个 `isolate` realm，这是 preset 能把一行和它依赖的服务放在一起的原因。

必需行清单是全局且写死在库里的：`agent-loop`、`tool-registry-native`、`tool-registry-ptc`、`webserver`、`web-runtime`、`modules`、`connection`、`headless-runner`、`acp`、`sdk-jsonrpc-server`。一份 profile 里没有某个必需 id，或者必需行被显式 `disabled`，都不影响启动；只有"启用了但起不来"才致命。

启动后的判定分三档：可选行失败 → 一条带标签的警告，继续跑；必需行失败 → 处置整棵树并以非零退出；只有可选行处于 inactive → 一条警告说明"只有可选行没起来"。

`recomposeProfile(ctx, patches, binName, { requiredIds, running })` 是运行期重组的唯一入口，它把"发布运行时解析表"也包含进来：先停掉这一代不再列出的行并等它们处置完（此时包还在解析表里），再发布后继 resolution，再跑兼容性预检，再应用这一代，最后判定激活。如果在这一代应用之前就失败，被停的行会按原位放回去并重新启动。

`reconcileProfilePatches()` 是它的降级版本：只应用并判定 patch，不发布 resolution、不重试失败的 import。Config Editor 用这条路，因为改配置不该顺带动模块解析表。

成功后发出 `app-boot/config-reload`，载荷为空——监听者自己回读 Loader 条目。

### 与其他包的关系

上游是 `util/home-paths`（`$DSH_HOME` 解析）、`util/package-manifest`（profile 与 bundle 声明类型）、`util/official-bundles`（profile 模板与官方 bundle 清单）。下游是 `apps/cli` 的启动器、`boot/hmr`（重组）、`boot/config-editor`（配置写回）、`boot/plugin-manager`（包操作后的发布）。

## `boot/cmdline` — 应用自己的命令行

- **一句话职责**：让 app 插件拥有自己的 flag、`--help` 与退出行为，而不是由启动器统一解析。
- **规模**：239 行，1 个源文件；`ctx.cmdlineArgs`、`ctx.appExit`、`ctx.appReady`。

启动器只解析自己的那一段，`--profile tui --resume abc` 里交给 app 的是原样的 `['--resume', 'abc']`。`ctx.cmdlineArgs` 返回一个冻结快照，读它不消费、不改变内容；没有参数时就是空数组，而不是"缺失"。

`provideCmdline(ctx, host)` 提供三个值：参数快照、退出请求（接到启动器的 shutdown 控制器）、就绪信号。就绪信号只在 Loader 树与启动器自己的准备都成功之后才 commit。

`parseCmdline` 让 app 自己带一个 commander program 进来声明 flag 与 action；校验只发生在 action 里，action 把解析出来的值发布成一个普通服务，其它行用 `!!js ctx.webStartup.port ?? 3080` 读它。`web-app` 的 `web-startup`、`headless` 的启动 provider、`sdk-app` 与 `acp-app` 的启动 provider 都是这个模式。

`exitOnStdinEnd(ctx, label)` 把成功启动的 stdio 应用的 stdin EOF 绑到 `ctx.appExit(0)`，且从不读取或 resume stdin——这保证协议传输层能收到挂载之前就已经缓冲的字节。启动失败优先于抢先到达的 EOF。

## `boot/config-editor` — 写回 profile 配置

- **一句话职责**：把一份完整的原始配置或行的增删写进当前 profile 的 patch，并走正常的 Loader 路径立即生效。
- **规模**：291 行，1 个源文件；`ctx.configEditor`。

六个方法分工明确：`entries()` 列出可寻址的行；`configuration()` 读出每个行的继承值与显式覆盖，并标记 `inserted`；`edit()` 改一个运行中插件的配置；`editRow()` 还能改被关掉或启动失败的行；`insert()` 往 patch 末尾加一行；`remove()` 只能删掉"profile patch 自己 insert 的"那一行。

写之前先做三件事：与外部改动对账（reconcile 外部变更）、按当前文档派生候选值、拿 profile manifest 锁。文件替换是原子的。

失败语义是这条包最关键的契约：如果写进去的行起不来，文件恢复成之前的内容，Loader 也用之前的 patch 重新对账，调用方收到的是自己那次写的拒绝。也就是说配置文件永远不停在一个"起不来"的状态上。

删除时保留 YAML 注释和未被替换位置上的 `!!js` 表达式；被删掉的顶层 patch item 上方的注释（对第一个 item 来说是文件头）留在文件里。

## `boot/hmr` — 热重载

- **一句话职责**：把模块替换、Include 刷新、profile 配置变更放进同一个队列，一次只跑一个。
- **规模**：1747 行，5 个源文件；`ctx.hmr`。

### 源码结构

| 文件 | 职责 |
|---|---|
| `src/index.ts`（1143 行） | 串行队列、模块替换、profile 重组、事件 |
| `src/package-manifest.ts`（330 行） | 让 Node 缓存的 package 配置过期（ESM `ResolveCache` 与 CommonJS `_pathCache`） |
| `src/module-files.ts`（124 行） | 记录已加载模块文件的 inode、大小、mtime，用来比对磁盘 |
| `src/watch-config.ts`（109 行） | 只盯精确路径的配置文件监视器 |
| `src/error.ts`（41 行） | 重载相关的错误类型 |

### 关键机制

配置项四个：`base`（Context base URL）、`root`（模块监视根，默认 `["."]`，设成 `[]` 就只保留显式配置监视）、`ignored`（默认 `["**/node_modules", "**/.*", "cache", "data"]`）、`debounce`（默认 100ms）。

`runExclusive(operation)` 是队列本体：自动重载路径与调用方自己的变更都从这里过，嵌套事务会被拒绝。包安装与移除**不**走这个队列——它们由 Plugin Manager 自己串行。

`watchConfig(filename, refresh)` 注册一个会被 await 的配置处理器，只盯目标路径与必需的父目录。它默认 `awaitWriteFinish: true`，等 Chokidar 的 2 秒写入稳定窗口，避免它那套会丢事件的节流；把这关掉可能漏掉连续快速编辑。

`reconcileProfile(requiredIds)` 就是"重组一次"：读 profile 与 patch、与磁盘比对已加载模块、替换变了文件的插件、调用 app-boot 的 `recomposeProfile` 发布 resolution 并启动。它返回 `ProfileReconciliation`：`warnings`（没激活的行）、`pending`（要重启才生效的模块）、`restartReason`（`module-comparison` 表示连缓存都读不了，`package-moved` 表示解析表拒绝了搬家）。

替换按 ES 模块链接与每个 CommonJS 父的 `children` 追下去。模块里的插件从 ESM namespace 和 Node 已缓存的 CommonJS exports 里读出来，**不执行任何东西**，所以 Loader 之外注册的 CommonJS 插件保留自己的缓存。宿主依赖与 Loader 树之外的东西列为 pending，等重启。

HMR 自己不 import 替换代码：真正 import 的是 Loader 在那代开始时启动某个行的时候。因此被禁用、被移除、不兼容的行永远不会执行新代码。

替换失败时，HMR 撤掉部分激活的替换，恢复之前的模块与插件实现；但**不会**回滚到旧版本继续运行——失败的那个替换保持 inactive，直到文件或依赖被修好。`hmr/change` 是"这个被监视的文件没有任何模块或配置处理器"，`hmr/reload` 是"替换代码加载完了"，载荷是 `Map<Plugin, Reload>`。

### 与其他包的关系

上游 `boot/app-boot` 负责解析与优先级，HMR 只读启动器给的 `profileContext`。同级的 `boot/plugin-manager` 与 `boot/config-editor` 用它的队列；`boot/config-editor` 走的是不带 resolution 的那条重组路径。

## `boot/plugin-manager` — profile 插件与 bundle 管理

- **一句话职责**：不用手改配置就能启停单个行、选择 installed bundle、安装/更新/移除外部 bundle，且 Web、CLI 与 agent 工具是同一套实现。
- **规模**：4338 行，21 个源文件；`ctx.pluginManager`。

### 源码结构

| 文件 | 职责 |
|---|---|
| `src/index.ts`（1506 行） | 服务本体：list、inspect、install、update、remove、启停、版本豁免 |
| `src/operations.ts`（695 行） | `dsh plugin` 与运行中 manager 共用的包操作 |
| `src/types.ts`（484 行） | 对客户端公开的记录类型 |
| `src/plugin-reference.ts`（238 行） | `@[label](dsh-plugin:…)` 这种引用在模型上下文里的有界呈现 |
| `src/tools.ts`（164 行） | agent 侧的 `plugin_manager` 工具 |
| `src/install-spec.ts`（159 行） | 在 pnpm 之前先读出 spec 属于哪种形态 |

### 关键机制

**启停**只改 profile `cordis.patch.yml` 里最后一个匹配 override 的 `disabled`，没有匹配就追加一个。如果 bundle 层与剩下的 profile patch 已经给出了想要的状态，那个只含 `id` 与 `disabled` 的 override 会被删掉、也不再追加——profile patch 因此只记录"与 bundle 不同"的部分。home patch 与 `--patch` 覆盖层不参与这个比较。

**bundle 开关**改的是 `package.json` 里有序的 `dsh.profile.bundles`：关掉只取消选择，依赖留着；打开会追加到末尾，这可能改变配置优先级。

**安装**：`installBundle(spec, options)` 先判 DSH 版本兼容性（本地路径读它自己的 `package.json`，registry spec 通过 pnpm 的 lookup 读它 range 选中的版本声明的 `engines` 与 `peerDependencies`），不满足就在 pnpm 跑之前拒绝，什么都不下载、不跑构建脚本。Git 与 tarball spec 只能装完之后判，那时会恢复 manifest 与 lockfile 并重装。

GitHub 仓库在 pnpm 启动前有一次 `git ls-remote` 连接检查，受 `githubConnectionTimeoutMs`（默认 5000ms）限制；只有网络失败或超时才会中止安装，认证与传输回退交给 pnpm。语法上不认识的 HTTP(S) Git 主机（例如自建 GitLab）会先探一次能否走 SSH，受 `gitTransportTimeoutMs`（默认 5000ms）限制。

registry 是轮着问的：起点是 `options.registry`，否则是配置的 `registry`（`null` 表示 pnpm 自己配置里那个），然后按 `fallbackRegistries` 继续，直到某个 registry 不可达、超时、或明确说没有这个包/版本（镜像还没同步时就是这种）。不在配置集里的 registry 单独问，所以私有 registry 永远不会落到公共 registry。

**进度事件**：`plugin-manager/install-log` 流式给出一段 pnpm 输出；`plugin-manager/install-state` 报 `installing`（每问一个 registry 报一次）、`cancelling`、`applying`；`plugin-manager/update-state` 报更新走到哪一步；`plugin-manager/operation` 是并行的开始/结束通知；`plugin-manager/changed` 是一次 manager 操作完成后的状态变化。

**版本豁免**存在 profile 自己的 `compatibility.json`，键是精确的 `package-name@version`，值是允许的精确 DSH runtime 版本列表。它不写进 `package.json`，所以一次豁免写入不动依赖清单、不动 bundle 列表、不动 patch。升级插件或升级 DSH 都不继承许可。授予需要 `acceptRisk: true`，只在该用户明确接受可能崩溃与数据丢失之后。

**回收**：`waitForInstall(requestId)` 让丢了响应的客户端等正在跑的安装（包括不可取消的应用阶段）；`cancelInstall(requestId)` 答 `cancelled` 只在 Git 检查或 pnpm 退出**且文件已还原**之后，`too-late` 表示 bundle 已经在应用，`not-running` 表示这个 id 没在跑。

## `boot/plugin-market` — 插件索引读取

- **一句话职责**：读用户配置的插件索引、校验格式、给每个条目补上安装状态与 DSH 兼容性，并读出条目的长描述。
- **规模**：2061 行，12 个源文件；`ctx.pluginMarket`。

配置项：`indexes`（默认 `[]`，即没有配置就不发请求）、`fetchTimeoutMs`（默认 15000）、`maxBytes`（默认 128 MiB）、`cacheTtlMs`（默认 600000）、`detailMaxBytes`（默认 1 MiB）、`detailImageMaxBytes`（默认 5 MiB）。

`listIndexes()` 只列已配置的来源，不抓取；`setIndexes(urls)` 通过 settings 换掉来源且不重挂这个服务，成功后发 `plugin-market/changed`；`search(url, query)` 返回该索引的一页匹配，并发读同一个 URL 共用一次抓取；`entry(url, name)` 读单个条目；`readEntryDetail(...)` 读某个版本的 Markdown 长描述。

长描述的读取顺序固定：包 locale `meta.detail` 指定语言的 Markdown → 包的 README → 条目 `repository` 的 README；对没有 repository 的 npm 版本，用 `package.json` 里的 `repository` 在默认分支上的 README。来自其它 registry 的 npm 版本没有可读的包文件，只读条目的 `repository`。

安装本身不在这里——它走 `pluginManager.installBundle`。Plugin Market 只回答"这个版本装得装不得、用什么 spec 装"。

## `bundle/base` — 共享核心

- **一句话职责**：`web`、`headless`、`sdk`、`acp` 四个 profile 共用的第一层 patch，装的是模型适配器、工具、持久化、沙箱与审批策略、设置、凭据、遥测。
- **规模**：`src/index.ts` 只有 9 行且内容是 `export {}`；实质是 570 行的 `cordis.patch.yml`。

这个包"没有运行时代码"是设计决定，不是遗漏：`dsh.bundle.patch` 指向 `./cordis.patch.yml`，profile composer 通过这个字段解析它，模块本身不携带 API。

它的 patch 是一个 `insert` 覆盖空根：`tool-plugin-manager`（默认关）、`plugin-manager`（没有 `profileContext` 就关）、`hmr`（默认 `root: []`，即只重载配置不监视模块）、`llm`、`session`、`typert` 与 `typert-gateway`、`remote-access`、`session-title`，一直排到工具、沙箱、设置、凭据。

文件头的注释交代了这层的组织原则：**按模式不同的行不放在这里**。base 只放共享插件身份与中性默认值，每个 mode bundle 再把自己的完整配置复述一遍。这不是啰嗦：一个 patch 会替换目标行的整个 `config`，所以每个 mode bundle 必须重述它拥有的所有键。

## `bundle/web-app` — 浏览器界面层

- **一句话职责**：在 base 之上加浏览器应用：web 宿主行、传输层、浏览器插件名册，以及发布访问地址/打开浏览器的运行时胶水。
- **规模**：428 行，3 个源文件；运行时插件 provide `ctx.webApp`。

### 源码结构

| 文件 | 职责 |
|---|---|
| `src/index.ts`（265 行） | 胶水插件：解析前端 dist、计算对外公布的应用根 URL、给 shell 命令注册 bash 变量 |
| `src/startup.ts`（124 行） | `web-startup` provider：解析 `--host`、`--port`、`--tls-cert`、`--tls-key`、`--public-url`、`--trusted-host`、`--no-open`、`--help` |
| `src/public-url.ts`（39 行） | 对外根 URL 的校验与尾斜杠归一化（叶子模块，不是包 API） |

`dsh.bundle.patch` 是**五个文件**的有序列表：`cordis.patch.yml` 加 `presets/standard.patch.yml`、`ptc`、`minimal`、`cordis`。preset 是这一层的重要结构——agent 平面（每 session 选哪套 agent 组合）被移进 preset 声明，而不是挂在宿主平面上。

dist 的绝对路径不被当成用户配置：`distIndex` 是这个 bundle 通过前端包的 exports 解析出来的装配事实，部署方不该硬编码它。

运行时配置四项：`printUrl`（默认 true）、`openBrowser`（默认 true，SSH 下抑制）、`surfaceContext`（默认 true，把 `DSH_WEB_URL` 放进 agent 的 shell 环境）、`publicUrl`（未设置则用绑定地址 URL）。

就绪后的顺序是：同步的 `webserver/entry-url` 监听者各自追加一条完整条目 → WebApp 按 `label: url` 打印 → 打开第一个标了 `open: true` 的条目。没有条目就没有输出也没有打开。Token 认证插件贡献的就是它那条带令牌的 URL。

`--public-url` 只公布地址，不授予信任：浏览器可见的 authority 还必须用 `--trusted-host` 显式列出。

## `bundle/headless` — 一次性任务

- **一句话职责**：`dsh --profile headless "跑测试"` 跑完一个 task、打印最终答案、退出，不开端口。
- **规模**：978 行，5 个源文件；`ctx.headlessStartup`。

| 文件 | 职责 |
|---|---|
| `src/index.ts`（451 行） | 一次性 runner 本体 |
| `src/json-stream.ts`（334 行） | `--json` 的有界有序事件投影 |
| `src/startup.ts`（158 行） | 命令行 provider：解析位置参数、Session id、运行选项 |

task 来自位置参数，省略或为单个 `-` 时读 stdin；空的位置参数或空管道在跑任何东西之前就被拒绝。退出码 0 表示任务完成，1 表示中止或出错，失败时 stderr 打印 `dsh: <code>: <message>`。

provider 的推理增量按 `dsh: reasoning:` 标题流到 stderr，连续的增量留在同一节；provider 没给结尾换行时，runner 在后续输出之前先关掉这一节。

## `bundle/sdk-app` — SDK 应用层

- **一句话职责**：base 之上的 SDK stdio 应用：patch 挂一个零选项的命令 provider，只有它接受了调用才启动 SDK JSON-RPC server。
- **规模**：62 行，1 个源文件。

"先提供命令、后启动协议"这个顺序是刻意的：`dsh --profile sdk --help` 因此能打印帮助并退出，不占用 stdin/stdout。stdout 保留给换行分隔的 JSON-RPC 帧。

它关闭模型生成的会话标题（SDK 没有标题面），但确定性回退标题仍然持久化，不额外发一次模型请求。`DSH_MAX_TOKENS_AS_SUCCESS` 这类部署映射也在这里锚定：未设置或 JSON `true` 表示被 token 上限截断的子代理完成算作已接受，JSON `false` 表示报成错误。

## `bundle/sdk-minimal` — 独立最小树

- **一句话职责**：一个 bundle 自带完整 Cordis 树，**不**应用 `dsh-base`，给出一个小的、显式的编码 agent 运行时。
- **规模**：`src/index.ts` 9 行；`cordis.patch.yml` 179 行；不依赖 base 也不依赖 Web。

它是六个 bundle 里唯一一个不走"base + mode"堆叠的，理由写在它的 README 里：SDK 客户端要一个"小且显式"的运行时，而 base 会带进一整批它不需要的东西。

被排除的清单同样重要：Web、settings、托管凭据、遥测、文本文件工具、workspace 指令、skills、jobs、subagents 全都没有。工具面就两个：平台选定的持久 shell 与 `read_image`。

默认的权限策略是 `danger-full-access`，shell 能改进程可达的任意路径，所以 README 明确要求只在隔离 workspace 里用它。

模型选择只有一个来源：SDK 的初始化请求，它覆盖环境默认。

会话持久化用未压缩 JSONL。持久 shell 栈只挂一套：Linux/macOS 走 Bash，Windows 走 PowerShell，另一平台的行保持 `disabled`；两套都是 300 秒超时、一个 owner 作用域的终端。

`DSH_CONTEXT_WINDOW` 给适配器建议目录之外的模型兜底容量，`DSH_SYSTEM_PROMPT` 替换默认 persona。

## `bundle/acp-app` — 自动化 ACP 层

- **一句话职责**：base 之上的自动化 ACP stdio 应用，同样是"先命令 provider、后协议服务"的顺序。
- **规模**：48 行，1 个源文件。

它设置编码 agent persona 与默认模型路由，关闭模型生成的会话标题。ACP 连接关闭、SIGINT、SIGTERM 都会先把 bridge 拥有的 agent 与整棵 profile 树 drain 掉再退出。它不加任何私有方法、能力、`_meta` 或传输字段——这是它与外部 ACP 客户端兼容的前提。

## `host/webserver` — HTTP 载体

- **一句话职责**：给浏览器界面提供一个只做"路由注册 + 准入"的 HTTP（或 TLS）服务器，本身不服务任何文件。
- **规模**：991 行，2 个源文件；`ctx.webServer`。

`node:http` 服务器，一旦 `tls` 给出证书与私钥就换成 `node:https`。`/api` 桥、插件 bundle、HMR 事件流、SPA dist 全部属于注册它们的那些插件。

匹配顺序是固定的三层：整表精确匹配 → 最长前缀 → fallback。升级路由只做精确匹配，没匹配上的连接直接关闭。

`register(route)` / `registerUpgrade(route)` / `registerFallback(fallback)` 都返回 disposer。同一张表里重复路径会抛——路由模式是组合级的约定，冲突就是配错。

每条 HTTP 请求先过 `webserver/request(request, response, next)` 再到路由查找；监听者要么自己拥有响应，要么 await `next()`。匹配之后 `auth` 解析成 `anonymous`、`required`（默认）或 `deny`；`deny` 直接 403 且不发授权事件。其它策略发同步的 `webserver/authorize(request, policy)`，第一个决策胜出；没有决策时 `anonymous` 放行、`required` 返回 503。

准入失败一律带 `Cache-Control: no-store`。被准入的升级连接先过 `webserver/upgrade(req, socket, head, peer, next)`，再进注册的协议处理器；被拒的请求永远进不到这里。

索引注入是两层：`collectIndexInjections(peer)` 每次调用发一次 `webserver/index-inject`，让订阅者推入自己的行；`renderIndex(html, peer)` 把这些行渲染进 `index.html` 的 body，**之后**才按注册顺序应用原始 `tapIndex(transform)` 变换。`webserver/entry-url(baseUrl, entries)` 是同步收集完整访问地址的入口，WebApp 在就绪之后发它。

配置字段四个：`host`（必须是一个本地接口的具体 IPv4/IPv6 字面量）、`port`（0 表示让 OS 分配）、`tls`、`compression`（`'none'` 或 `'gzip'`，配 `compressionLevel` 与 `compressionThresholdBytes`）。

通配地址在**加载时**就被拒：IPv4 any、IPv6 any 以及它们的映射形式都不接受，否则等于一次性在所有接口上开端口。

`ctx.webServer.port` 读监听端口（`config.port` 为 0 时是 OS 分配的那个），`protocol` 读 `'http:'` 或 `'https:'`。插件要按传输决定 Cookie 的 `Secure` 或来源检查时，读这一个配置派生值，而不是去看 socket 或信任 forwarded header。

## `host/frontend-static` — SPA dist 服务

- **一句话职责**：占据 webserver 的 fallback 座位，把构建好的 Web shell dist 服务出去。
- **规模**：153 行，1 个源文件；配置只有一个 `distIndex`（dist 目录里 `index.html` 的绝对路径）。

根与配置的索引路径要**已认证**的 Peer 并渲染它的启动数据；其它资源不需要凭据，但仍要过 Connection 的来源检查。

`serveStatic` 把请求路径归一化后拼到 dist 根上，然后要求目标就是根本身或留在根下面。这个检查用 `sep` 而不是 `/`，因为 `resolve()` 在 Windows 上产出反斜杠路径，用 `/` 后缀会把每一条合法子路径都当成穿越。

对外可见的结果：穿越返回 403（不是错误页）；根内缺失或不是文件的目标返回空 404（所以陈旧链接是显式失败，不是静默 SPA 回退）；准入之后非 GET/HEAD 返回 405；第二次占用 fallback 座位会抛；座位没人占时 webserver 自己回 404。

除索引外的每个文件都会被浏览器重新验证：响应带 `cache-control: no-cache` 与基于字节 SHA-1 的弱 ETag，`If-None-Match` 相等时返回空 304。渲染过的索引不带缓存头。

服务出去的 HTML 在所有注入资源行之前放一个 `<base href="./">`，冻结页面被加载时所在的入口目录。同一个索引因此既能服务 origin 根，也能服务一个剥前缀的代理下的挂载。

## `host/authentication-token` — 默认令牌认证

- **一句话职责**：打开带令牌的启动 URL 换一个已签名的浏览器 Cookie，之后用这个 Cookie 继续访问。
- **规模**：629 行，3 个源文件；注册到 `ctx.connection.authentication`，不自己注册服务名。

配置只有一个 `cookieMaxAgeDays`，默认 30，是浏览器与 API Cookie 的绝对寿命。

它准备自己的签名器、通过 Connection 创建一个共享 Peer、然后向 `ctx.connection.authentication.register(provider)` 注册一个校验器：v1 Cookie 返回那个共享 Peer，v2 Cookie 解析出已校验的 id 后从它自己的 API Peer 表里取。

请求侧：带启动令牌查询的根请求由原始的令牌交换处理——成功的 `GET /` 返回 303 加 Cookie 并重定向到 `./`，凭据不对返回 401；其它路径继续交给各自的路由归属者。`GET /connect?token=…&interactions=answer|none` 是给 API 调用方的：校验令牌、通过 Connection 建一个 API Peer、返回 302 加 Mux 目的地与签名的 API Cookie。

一个 API Peer 只允许一个 `/api/remote.mux` socket：重复附着返回 409 且不撤销第一个连接；关掉那个 socket 会同步撤销凭据，然后处置 Peer，之后再用那张 Cookie 的请求一律被拒。其它升级路由（包括 Inspector CDP）既不占用这个 Peer，也不会在关闭时撤销它。

签名密钥永远是 Credentials 里的 `client-connection/browser-session` 授权记录。Cookie 名称、签名 audience、过期校验、以及由监听器决定的 `Secure` 属性沿用既有协议。

同一主机名的 Cookie 会被浏览器发到该主机名的**所有端口**，所以一次成功的根交换还会让请求携带的其它 authority 的 Cookie 过期（保留最新的 16 个签发时间的）。它只选生成形式的名称、只读签发时间而不验签——因为另一个 Harness home 用的是另一个密钥。

重载会保留这个根应用的启动令牌与仍然有效的 Cookie，同时重新创建一个插件拥有的共享 Peer。激活失败可能让应用在没有这个校验器的情况下继续运行，但绝不会让受保护路由变成无认证可达。

## `host/authentication-desktop` — 私有凭据

- **一句话职责**：Desktop 用一份内存里的私有凭据访问它的 Host，不经过浏览器令牌交换。
- **规模**：42 行，1 个源文件；配置只有一个必填的 `readSecret`。

凭据只在 Electron 主进程与它拥有的 Host 之间流动，从不进浏览器 cookie jar；渲染进程只收到普通的启动数据。所有已认证的 Desktop 请求在 Desktop 生命周期内共享 owner 访问权限。

provider 接受一个匹配它凭据的 `dsh-desktop-session` Cookie 值；重复值、畸形凭据、不匹配都会被拒。成功的 HTTP 与 WebSocket 准入复用它的已有 Peer。处置这个插件会移除 provider 注册并通过正常的 Connection 生命周期结束那个 Peer。

Token 与 Desktop 注册到同一个服务，两个 provider 互不依赖——这就是为什么接缝统一、实现可以换。

## `host/directory-picker` 系 — 选目录能力接缝

`directory-picker`（154 行，2 文件）只有服务定义：一个抽象 Cordis 服务，只有 `capability()` 一个方法，后端子类注册成 `ctx.directoryPicker`，加载第二个实现会触发 Cordis 标准的重复服务错误。

接缝刻意没有把"选择方式"当成实现细节：`capability()` 返回一个判别联合——`{ kind: 'native', pick(signal) }` 或 `{ kind: 'browse', list(path?), createDirectory(path, name) }`。消费者按 `kind` 分派；组合里没有实现的 kind 意味着 UI 隐藏这个入口，而不是失败。

`DirectoryPickerError` 的码集合是封闭的：`directory-unreadable`、`directory-exists`、`directory-create-failed`，各自带主体路径，Remote 控制器 1:1 映射成 wire 失败码。

`DirectoryEntry` 暴露绝对 `path` 和宿主拥有的 `hidden` 标志（POSIX 上按点前缀），显示策略留给客户端；客户端从不自己拼接路径段。`DirectoryListing.crumbs` 是从文件系统根到被列目录的祖先链，每个 crumb 都是跳转目标，根 crumb 用它的完整路径作为标签。

`directory-picker-browse`（324 行，1 文件）是可到处工作的后端：只列一层、按名字排序、跟随指向目录的符号链接、跳过断裂与循环链接，一次调用最多 `maxEntries` 行（默认 1000），被截断的层报 `truncated: true`。`createDirectory` 非递归——父目录不存在是真失败，不是一个该被发明的层级——且只接受单个非空路径段。

`directory-picker-native`（781 行，7 文件）要求操作者在宿主显示器前：macOS 驱动一个脚本化的 AppKit 面板（带标准 Edit 菜单），Linux 用 Zenity 加 KDialog 回退，Windows 在一个子进程里打开 `IFileOpenDialog`。取消调用方的 signal 会终止选择器进程，而不是把它留着。Linux 上 Zenity 与 KDialog 都没有时 `pick` 报可执行的错误，而不是退回"手输路径"。

`directory-picker-auto`（217 行，3 文件）在启动时采样一次并挂载匹配的后端，作为真正的 Loader 行进入内存里的根树。判定 `native` 要求四个信号同时成立：没有远程 authority 信任、只绑定 loopback、非 SSH 启动、有可服务的显示会话（darwin 与 win32 假定有；linux 要 `DISPLAY`/`WAYLAND_DISPLAY` 加 PATH 上的 zenity 或 kdialog；其它平台一律没有）。任何含糊都判 `browse`。

## `host/open-in-app` — 在已装应用里打开

- **一句话职责**：把 workspace 目录或预览文件在已安装的编辑器、Git GUI、终端、文件管理器里打开。
- **规模**：1663 行，6 个源文件。

它提供三条 `webServer` 路由：应用目录、图标、启动端点。请求要过 WebServer 准入且必须是 owner Peer，非 owner Peer 在探测应用、取图标、启动之前就拿到 403。

目录是编译期的固定表（`src/catalog.ts`），只显示宿主能验证到的条目；新装的应用要重启才出现，缺失的启动器被检测到就移除。探测与启动命令有可配置的截止时间，且不把继承的凭据传给被启动的应用。

## `host/plugin-inventory` — 只读插件投影

- **一句话职责**：让客户端调用 `pluginInventory/list` 看宿主当前装了哪些插件、按什么顺序、处于什么状态。
- **规模**：198 行，2 个源文件。

每个响应都是一次时间点快照，不能改插件，也没有历史或变更订阅。服务是 Remote-only，刻意不声明同进程的 Cordis `Context` 合并。

每行是一个非 group 的 Loader 条目：entry id、精确模块 specifier、有效启停（包括被祖先 group 关掉的情况）、当前根 Fiber 阶段。阶段是 `pending`（等加载）、`loading`（正在读）、`active`（在跑）、`failed`（fiber 拒绝）、`unloading`（正在拆），`null` 表示根本没有活的根 Fiber。结构性的 group 行被跳过。

## `host/product-telemetry-otel` — 产品事件导出

- **一句话职责**：把选定的产品使用事件按 OTLP/HTTP 发到一个 collector。
- **规模**：121 行，1 个源文件；`ctx.productTelemetry`。

事件带名字、字符串摘要、发生时间、以及标量或一层对象的属性。**挂载它本身不收集任何东西**：要由应用显式提交每个事件。投递是尽力而为，不确认仓库摄入。

Desktop 组合在 product analytics 打开时挂它，普通 Web 不挂。`serviceName` 与 `serviceVersion` 都必填，`serviceVersion` 必须命名正在跑的发布版本，schema 会拒绝缺失的版本。

## `shared-texture/shared-texture` — GPU 帧接缝

- **一句话职责**：让 Host 进程把 GPU 支持的帧交给它的呈现文档，而不把像素经 JavaScript 拷一遍。
- **规模**：176 行，3 个源文件；Host 侧 `ctx.sharedTexture` 是抽象服务，Client 侧是一个桥接插件。

三个入口分工：包根是抽象的 Host `SharedTexture` 服务（`apply` 什么都不做，Loader 挂这个包只是为了送出它的 Client 半边）；`./types` 是无 Cordis 的渲染器类型，供 preload 与 IPC 模块使用；`./client` 是 web-app 在每个 Web 文档里挂的 Client 插件。

呈现宿主子类化 `SharedTexture`、实现 `claim()`、拥有独占申领的并发控制与原生传输；Desktop Host 是这个 provider。消费者读 `ctx.get('sharedTexture')`——在不呈现共享纹理的宿主里它是 `undefined`——然后 `claim()` 拿到一组操作与一个 `release()`。

Desktop Host 另外把预装 receiver 的绝对路径提供为 `desktopFrameReceiver.path`。

## 关键签名

源码：packages/boot/app-boot/src/index.ts

```ts
export async function boot(
  binName: string,
  absoluteConfigPath: string,
  patches?: PatchOptions[],
  prepare?: (ctx: Context) => Promise<void> | void,
  bareModuleBaseUrl?: string,
): Promise<Context>
```

源码：packages/boot/hmr/src/index.ts

```ts
  async reconcileProfile(requiredIds: readonly string[] = []): Promise<ProfileReconciliation> {
    if (this.executing.getStore() !== true) throw new Error('HMR profile reconciliation must run inside runExclusive')
    const profile = this.ownerContext.get('profileContext')
    if (profile === undefined) throw new Error('HMR profile reconciliation requires profileContext')
```

源码：packages/boot/plugin-manager/src/index.ts

```ts
  installBundle(spec: string, options?: InstallBundleOptions): Promise<ChangeResult>
```

源码：packages/host/webserver/src/index.ts

```ts
  register(route: WebRoute | WebResourceRoute): () => void
  registerUpgrade(route: WebUpgradeRoute): () => void
  registerFallback(fallback: WebRoute['handler'] | WebFallback): () => void
```

源码：packages/boot/cmdline/src/index.ts

```ts
export function provideCmdline(ctx: Context, host: CmdlineHost): void {
  const snapshot: readonly string[] = Object.freeze([...host.args])
  ctx.provide('cmdlineArgs', { get: () => snapshot })
  ctx.provide('appExit', host.exit)
  if (host.ready !== undefined) ctx.provide('appReady', host.ready)
```

源码：packages/host/directory-picker/src/index.ts

```ts
export abstract class DirectoryPicker extends Service {
  constructor(ctx: Context) {
    super(ctx, 'directoryPicker')
  }
  abstract capability(): DirectoryPickerCapability
}
```

## 失败与边界行为

**配置解析失败一律 fail loud。** 根配置、必需的覆盖层缺失/不可读/畸形/含非法条目 → 停启动。空文件或只有注释的 `cordis.patch.yml` 也失败——要关掉这一层就写 `[]`。patch 指向一个不存在的条目只打印一条 stderr 警告。`--dump-config` 遇到缺的、解析不了的、非法的配置同样失败。

**可选行与必需行的差别**在整张表里贯穿。可选行 import 失败、schema 校验失败、`!!js` 求值抛、同步或异步 `apply()` 抛、注入服务不可用 → 警告并继续。必需行同样的情况 → 停启动，处置已挂载的插件并以非零退出。

**两件事无论如何都是致命的**：`apply()` 返回的 Promise 之外产生的未处理 rejection，以及任何时刻在同步回调（流 `'data'` 监听、定时器）里抛出的未捕获异常——处置整棵树并以非零退出，不恢复失败的操作，与这个行的 id 无关。

**运行期配置重载的语气不一样**：缺的、畸形的、非法的**活** patch 与覆盖层被拒，且不改变正在跑的配置；合法编辑才应用。schema 失败时，新条目保持 inactive，既有条目保留它之前的实例与配置。后来那次配置 HMR 不再重跑必需行审计，也不会回滚整个更新。

**HMR 的重载边界**：只有磁盘比较或缓存检查失败时全量等重启（`restartReason: 'module-comparison'`）；解析表拒绝搬家时是 `'package-moved'`，此时它把这一代本来要丢掉的行停掉再启动，组合保持原样。替换代码 import 或启动失败是激活失败并拒绝这次操作，旧代码不再运行。

**插件安装失败回滚**：pnpm 或 bundle 校验失败 → 把 `package.json` 与 `pnpm-lock.yaml` 恢复成 pnpm 跑之前的快照，报告安装失败（pnpm 已经下载的文件可能留着）。加了包但没声明 bundle patch 也走同一条回滚。删掉的步骤依次是：从 `dsh.profile.bundles` 移除 → 卸载运行时贡献 → `pnpm remove` → 发布解析表；失败停在那一步，已完成的改动保留。
注意一条容易踩的边界：安装**成功之后**的发布或启用失败不会撤销安装，只是报 `application: 'failed'`。pnpm 退出码 0 不等于发布成功。

**鉴权失败的分层**：来源检查失败（Host/Origin 不可信）一律 403，连匿名资源和登录路由也一样；可信但未认证地访问受保护路由是 401；没有 provider 接受凭据是 401，校验过程抛异常是 503。`required` 路由在没有授权决策时是 503 而不是 403。拒绝响应带 `Cache-Control: no-store`。

**前端资源缺失**：dist 内缺失或非文件 → 空 404（不是 SPA 回退成 HTML 再当 JS 执行）；路径穿越 → 403；fallback 座位无人占用 → webserver 自己 404；占座之后这个插件的 fiber 被处置 → 又回到 404，这就是浏览器看到的结果。前端没构建时启动直接停并给构建提示。

**TLS 与监听**：`EADDRINUSE` 这类绑定失败把插件初始化拒绝掉并带绑定诊断；不可读、空、键与证书不匹配的 TLS 材料同样拒绝初始化，**绝不回退到 HTTP**；诊断里点名配置字段与解析后的路径，但不泄露文件内容。

**请求处理异常**：HTTP 处理器或资源抛异常 → 400（响应头已发出则销毁 socket）并记一条警告，永不退出进程；升级处理器异常或升级后 socket 传输错误 → 警告并销毁那个 socket。

## 要改这里从哪下手

1. **想加一种启动形态**：不要新建 bin。加一个 `bundle/<name>` 包，`package.json` 里写 `dsh.bundle.patch`，patch 挂 mode 行，再在 `util/official-bundles` 的 profile 模板里登记。若它必须有"命令先接受、协议后启动"的顺序，照 `bundle/sdk-app` 的 `src/index.ts` 写一个零选项 provider。
2. **想改必需行清单**：在 `boot/app-boot` 里那份写死的 id 集合上加减，并同步更新 `whitepaper` 与启动矩阵测试的期望；这条清单会直接影响 Web 启动能否成功的判定。
3. **想加一条浏览器可见的宿主路由**：用 `ctx.webServer.register({ kind: 'prefix' | 'exact', path, handler | resource, auth })`，把 disposer 放进自己的 `ctx.effect`。要服务静态内容就注册 `resource(request, peer)`；不要试图改 fallback，那个座位只有一个。
4. **想加一个 profile 管理操作**：在 `boot/plugin-manager/src/operations.ts` 里加共用实现，让 `dsh plugin` 与运行中的 manager 走同一条路径，再在 `src/tools.ts` 里决定是否暴露给 agent。别在 Web 侧写第二套 pnpm 调用。
5. **想改重载的触发条件**：`boot/hmr` 的 `root`/`ignored`/`debounce` 是配置字段，但"哪些文件值得重组"的逻辑在 `reconcileProfile` 与 `module-files.ts` 的比对里；改那里同时要看 `ProfileReconciliation.restartReason` 的两种取值。
