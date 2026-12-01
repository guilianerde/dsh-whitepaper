# 第24章 仓库的其他部分：apps、python、native、scripts、benchmarks

## 这一章讲什么

前面 20 多章都在 `packages/` 里。但 `packages/` 只是仓库的一半——419 个包解决“agent 怎么工作”，剩下的部分解决“它怎么被启动、被分发、被守住质量”。这一章逐个走完 `packages/` 之外的六个区域：

| 区域 | 内容 | 源码规模 |
|---|---|---|
| `apps/cli` | `dsh` 命令行 | 9 个源文件、约 1,082 行 |
| `apps/web` | 浏览器前端构建入口 | Vite 工程 |
| `apps/desktop` + `apps/desktop-host` | Electron 桌面应用与私有 Host | 独立工程 |
| `apps/desktop-publisher` + `apps/plugin-market-generator` | 发布与市场数据 | 工具型工程 |
| `python/sdk` + `python/sdk-runtime` | Python SDK 与随包运行时 | Python 工程 |
| `native/system` | 原生插件（Landlock 与 flock） | Rust/C 工程 |
| `scripts/` | 378 个校验与生成脚本 | 门禁体系 |
| `benchmarks/` | 性能门 | 9 条用户路径 |
| `snapshots/` | 录制回放基线 | 2,304 个文件 |

## apps/cli：唯一受支持的应用启动器

这是整个仓库最“薄”但最关键的一块。源码只有 9 个文件：

| 文件 | 职责 |
|---|---|
| `src/bin.ts` | 进程入口，只加载被选中的 runner |
| `src/args.ts` | 命令行语法解析 |
| `src/profile-boot.ts` | 加载 profile、叠加 patch、启动 Loader |
| `src/dump-config.ts` | 打印组合后的配置树 |
| `src/dump-config-schema.ts` | 打印配置的 JSON Schema |
| `src/plugin.ts` | `dsh plugin` 子命令，转发给 pnpm |
| `src/startup-diagnostics.ts` | 启动期诊断 |
| `src/process-shutdown.ts` | 优雅关闭 |
| `src/sdk-source.cordis.patch.yml` | SDK 源码启动的补丁层 |

README 里有一句定义性的话：**`dsh` 是唯一受支持的 Node 应用启动器**。这不是自夸，是被门禁强制执行的规则——仓库里 `scripts/verify-application-entrypoints.ts` 会把每个包的 `bin`、可执行源码、根 demo、以及根目录的 `start:web`/`dev:web` 脚本归入明确分类，并拒绝任何绕过 `dsh` 的 Node 应用路径。

### 入口模式

| 命令 | 作用 |
|---|---|
| `dsh <name>` / `dsh --profile <name>` | 启动 `$DSH_HOME/profiles/<name>` 下的具名 profile |
| `dsh --profile <name> --from-default-profile <template>` | 用出厂模板重建一个自定义 profile 再启动 |
| `dsh --profile headless "job"` | 跑一次性任务，打印最终答案后退出 |
| `dsh --profile sdk` | 走 JSON-RPC stdio 服务 SDK 客户端 |
| `dsh --profile sdk-minimal` | 同上，但用独立精简树 |
| `dsh --profile acp` | 走 ACP stdio 服务自动化客户端 |
| `dsh web` | 启动 Web profile |
| `dsh plugin --profile <name> <pnpm args>` | 在 profile 目录里转发 pnpm 管理插件 |

启动器只解析自己的 flag，**第一个它不认识的 token 开始属于应用**。这条规则让 `dsh --profile web --port 8080` 里的 `--port` 正确落到 Web 应用，而不是被启动器吃掉。应用侧通过 `dsh-cmdline` 拿到一份共享的不可变快照来解析自己的参数。

### 为什么 `desktop` 被保留

CLI 会拒绝启动或 dump 名为 `desktop` 的 profile，因为这个名字归 Electron 所有。桌面版有自己的运行时与包管理，与 npm CLI 共享产品数据但分开管理包、激活和锁文件。这类“名字保留”是产品边界，不是技术限制。

## apps/web：不是独立应用

这一点必须说清：**`apps/web` 的 Vite 入口只构建外壳，它不是可独立运行的应用**。因为只有 `dsh web` 会注入 `window.__DSH_BOOT__`——那份启动数据里有模块表、注入项、路由信息。直接跑 Vite 得到的是一个空壳。

它的作用是：构建前端产物，供 `host/frontend-static` 服务分发给浏览器。

## 桌面应用

```text
Electron 启动
  → 起私有的 Desktop Host（Electron Node 模式）
      → 调用共享的 CLI profile runner（dsh --profile desktop）
      → 起完整的 Web 应用
  → 窗口立刻装载打包好的 Web 资源
  → 等启动注入（boot injections）到达
  → 在同一个 document 里激活客户端插件
```

这条链上有四个容易忽略的设计点：

1. **窗口不受后端就绪阻塞**。打包资源先渲染，插件后激活；与浏览器形态“先 HTML 再 `__DSH_BOOT__`”是同一条思路，用户看不到白屏。
2. **进程通道只承载四类消息**：启动注入、就绪信号、致命错误、关闭通知。业务数据一律走第19章的 Remote，不走 IPC——避免出现两套通信机制。
3. **包管理隔离**。桌面用自带的 bundled pnpm 跑插件事务；npm CLI 与桌面共享产品数据，但包、激活状态与 lockfile 各自独立。这也是 `desktop` 这个名字必须保留给 Electron 的原因。
4. **端口与 profile 都有归属**。监听端口默认由操作系统分配、profile 配置可覆盖；`$DSH_HOME/profiles/desktop` 归桌面独占，CLI 会拒绝启动这个 profile。

两个应用目录的分工也体现在体量上：`apps/desktop-host` 只有 946 行，因为它不实现业务，只做“起进程、传注入、报错误、关干净”；真正重的是 `apps/desktop` 的窗口层（92 个源文件、约 1.28 万行），窗口控件、菜单、系统集成、更新检查、崩溃上报都在那里。`apps/desktop-publisher` 负责发布打包，`apps/plugin-market-generator` 生成插件市场数据（对应第21章的 `boot/plugin-market`）。

## python：两个包，一套 CLI

| 目录 | 分发包 | 作用 |
|---|---|---|
| `python/sdk` | `deepseek-harness-sdk` | 高层 turns API + 低层 JSON-RPC 客户端 |
| `python/sdk-runtime` | `deepseek-harness-runtime-bin` | 打包好的 `dsh` CLI 可执行文件与原生 sidecar |

关键行为：

- SDK 默认启动**同版本**的 bundled `dsh --profile sdk` 运行时，除非调用方显式选了别的 `dsh` 或 profile；
- 每次启动都要求显式指定 Harness home，**Python 从不静默读 `~/.dsh`**；
- 运行时 wheel 把同一份 `dsh` 命令打包成平台相关的 `deepseek-harness-sdk-runtime-<platform>-<arch>`；
- 同一个运行时还打包了 `dsh web` 和它的前端资源，供单独 CLI 使用。

这解释了为什么 Python 侧没有“另一套 agent 实现”：它复用完全相同的 CLI 与 profile 体系，只是换了通信层（newline-delimited JSON-RPC over stdio）。

## native/system：原生能力

`native/system` 是 Rust/C 侧的原生插件工作区，负责：

- **Landlock launcher**：Linux 上的沙箱后端之一（第10章的 `sandbox-local` 会用到它）；
- **POSIX flock 绑定**：文件锁，用于跨进程互斥（profile 写锁等场景）。

它属于根 pnpm workspace 与 lockfile，所以原生契约改动可以和消费方改动一起落地、一起测试。发布走独立的 native 版本，入口包把各平台包声明为 npm optional dependencies，npm 只会安装匹配当前 OS/CPU 的那个。

## scripts：378 个脚本构成的门禁体系

这是这个仓库最有特色、也最容易被新人忽略的部分。它把大量“团队约定”变成了**可执行检查**。

按前缀分类：

| 类别 | 数量 | 例子 |
|---|---|---|
| `verify-*` | 91 | `verify-md-wrap`、`verify-export-jsdoc`、`verify-type-equiv`、`verify-application-entrypoints` |
| `gen-*` | 29 | `gen-module-graph`、`gen-config-catalog`、`gen-tool-catalog`、`gen-session-format-catalog` |
| `.spec.ts` | 180 | 脚本自身的测试 |
| `persistence-*` | 24 | 持久化格式的迁移与兼容检查 |
| `cordis-*` | 16 | 框架层行为验证 |
| `translation-*` | 11 | 文档双语配对检查 |
| `build-*` | 11 | 构建产物校验 |

### 生成物与门禁的配对

仓库里大量“参考文档”是生成的，而且每个生成器都有一个 `.spec.ts` 守着：

```text
源码  ──gen-config-catalog──▶  docs/config-catalog.md   （300 KB）
      ──gen-module-graph───▶  docs/module-graph.md     （156 KB）
      ──gen-tool-catalog───▶  docs/tool-catalog.md     （120 KB）
      ──gen-persistence-catalog▶ docs/persistence-catalog.md（380 KB）
```

这些文件**不许手改**。CI 会重新生成并比对：一旦发现手改，门禁失败。这条机制让“文档和源码不同步”从一个协作问题变成了一个构建错误。

### 几条值得知道的检查

| 检查 | 管什么 |
|---|---|
| `verify-md-wrap` | Markdown 每个段落必须占一个物理行（编辑器软换行） |
| `verify-export-jsdoc` | 每个导出必须有 JSDoc，函数导出还要带 `@param`/`@returns` |
| `verify-type-equiv` | 文档里粘贴的类型定义必须与源码一致 |
| `verify-doc-budgets` | 常驻文档有字数上限 |
| `verify-empty-catch` | 空 `catch` 必须命名错误并说明原因，且 `try` 只能有一条语句 |
| `verify-application-entrypoints` | 只有 `dsh` 能启动 Node 应用 |
| `verify-cordis-config` | 裸插件名必须出现在解析清单的依赖里 |

读源码时遇到“这个写法为什么要这么别扭”，第一反应应该是去 `scripts/` 里找一条相应的检查。

## benchmarks：性能门

`benchmarks/` 不镜像包结构，而是**按用户路径组织**，一条路径一个目录：

| 目录 | 测的用户路径 |
|---|---|
| `active-stream-reconnect` | 活动流重连 |
| `agent-continuation` | agent 续跑 |
| `conversation-fold` | 会话折叠 |
| `long-session-browser` | 长会话下的浏览器 |
| `rightbar-drag-browser` | 右侧栏拖拽 |
| `session-corpus` | 会话语料 |
| `session-open` | 打开会话 |
| `terminal-io` | 终端 IO |

它的规矩很硬，值得摘几条，因为读源码时需要知道“为什么这段代码看起来为性能做了额外设计”：

- **合成输入必须来自评审过的常量**，禁止使用录制的会话、用户材料、环境仓库或网络服务；
- 进程级墙钟与内存采样必须在**全新的子进程**里跑，用私有 `mkdtemp` 根目录；
- 每个预算终点都要通过 `recordTimings` 记录，并附上“它测什么、影响哪个用户场景”的说明；
- 失败会自动端到端重跑一次——一次慢测量不会立刻判死，真回归会两次都失败；
- 环境变量不得覆盖性能预算。

## snapshots：录制回放基线

| 目录 | 文件数 | 内容 |
|---|---|---|
| `snapshots/session/` | 1,470 | 会话驱动的用例 |
| `snapshots/sdk/` | 323 | SDK 输出投影 |
| `snapshots/web/` | 447 | Web 侧输出 |
| `snapshots/acp/` | 64 | ACP 协议输出 |

顶层 `snapshots/` 归“会话驱动用例”所有，其他期望输出放各自的 owner 本地。回放是**无密钥**的——它录下真实模型交互再重放，所以 CI 不需要 API key 也能验证模型可见行为。

这条机制的直接后果：**任何改变模型可见输出的改动都必须更新快照，并在同一个 PR 里更新 TypeScript 与 Python 两个 SDK 的期望输出**。README 里明确写了 `pnpm run test` 覆盖不到这两者。

## website：文档站

`website/` 是 VitePress 工程，把 `docs/` 投影成站点。它的构建同时也是**死链检查**。仓库里 `pnpm run website:build` 因此有两重作用。

## docs：生成物优先

最后收一句 `docs/` 的用法，因为很多章都会引用它：

| 文件 | 体量 | 手写还是生成 |
|---|---|---|
| `docs/architecture.md` | 19 KB | 手写 |
| `docs/glossary.md` | 7 KB | 手写 |
| `docs/capability-seams.md` | 83 KB | 生成 |
| `docs/module-graph.md` | 157 KB | 生成 |
| `docs/config-catalog.md` | 300 KB | 生成 |
| `docs/persistence-catalog.md` | 380 KB | 生成 |
| `docs/tool-catalog.md` | 120 KB | 生成 |
| `docs/subsystems/*.md` | 每页 1 个子系统 | 手写 + 生成区段 |

规律：**小而关键的用手写，大而全的用生成**。本书各章引用前者讲道理，需要精确定位时引用后者。

## 这一章的落点

读完应该能回答：

- 为什么 `apps/web` 不能独立运行；
- 桌面应用的进程拓扑与“reserved profile”的意义；
- Python SDK 为什么没有自己的 agent 实现；
- `scripts/` 里 91 个 `verify-*` 在守什么，为什么生成物不许手改；
- 性能门为什么按用户路径而非包结构组织；
- 快照回放为什么是无密钥的，以及它对新改动提出了什么要求。
