# 第2章 仓库地形图：56 个分组怎么排布

## 为什么需要一张地形图

419 个包如果按名字挨个看，是一团。但仓库其实把它们压成了 56 个分组，分组之间存在清晰的层次。先记住层次，再记分组，最后才记包。

## 包的整体形状

一个包的目录长这样（以核心会话包为例）：

```text
packages/core/session/
  package.json          包清单：名字、导出、依赖、dsh 字段
  README.md             作者维护的契约说明
  src/                  源码
  tests/                测试（包级目录，不放 src 里）
  locale/               可选：给设置页/插件面板用的本地化资源
  tsconfig.json         编译配置，extends 仓库根的 tsconfig.base.json
  tsdown.config.ts      打包配置
```

几条硬约定，读代码时会反复遇到：

- 包名统一 `@deepseek-ai/dsh-<name>`；工作区内部依赖用 `workspace:*`，对内嵌的框架包用 `workspace:~`。
- 全部 ESM（`"type": "module"`）。跨包引用用包名，包内相对引用必须写 `.ts` 后缀（以便编译后正确重写成 `.js`）。
- `src/types.ts` 只放类型，不放运行时代码。
- 测试放 `tests/`，不放在 `src/__tests__/`。
- 每个包 README 必须覆盖目的、配置、扩展点、模型体验（token 与 KV cache 影响），以及“已知限制与遗留工作”。

`package.json` 里有一个非标准字段 `dsh`，它只对两种包有意义：bundle（指向 patch 文件）与 profile（列出 bundle 列表）。看到这个字段，就知道这个包是参与“组合”而不是被 import 的。

## 分组的层次

把 56 个组按依赖方向排成五层。上层依赖下层，反向依赖基本不出现（仓库用自动生成的 `docs/module-graph.md` 门禁这件事）。

```text
第 5 层  表层应用     bundle/  boot/  host/  client/  acp/  sdk/
第 4 层  编排与交互   subagent/  team/  jobs/  workflow/  goal/  schedule/
                      preset/  plan/  todo/  guard/  compaction/  interaction/
第 3 层  能力族       llm/  shell/  subprocess/  sandbox/  ssh/  terminal/
                      fs/  lsp/  web/  skill/  mcp/  document/  ptc-runtime/
                      deliverables/  context/  connector/  browser-use/  computer-use/
第 2 层  数据面       session/  session-query/  storage/  attachment/  spill/
                      workspace/  settings/  credentials/  account/  feedback/  identity/
                      typert/  api/  extensions/
第 1 层  地基         core/  util/  telemetry/  shared-texture/  test-support/
第 0 层  框架（内置）  vendor/（不在 packages/ 下）
```

这个分层不是目录结构，是**依赖方向**。判断一个包属于哪层，看它 import 谁：只 import `util` 与 `core` 的是能力族；import 了能力族的是编排；import 了编排的是应用外壳。`experimental/` 不属于任何一层——它是横向切出来的一整块，见本章最后一节。

## 分组表

下表按源码体量排序，列出每个组的存在理由与代表包。完整包清单见第26章。

| 分组 | 包数 | 源码行 | 存在理由 | 代表包 |
|---|---|---|---|---|
| `client` | 80 | 196,669 | Web 界面的浏览器侧：启动内核、连接、资源、槽位、以及各种 UI 插件 | `web`、`modules`、`ui-slots`、`ui-chat` |
| `experimental` | 79 | 169,027 | 尚未承诺产品支持的能力，每个都有自己的状态说明 | `cua`、`im`、`forge`、`liveshare` |
| `extensions` | 6 | 31,496 | agent 运行时自我修改：活体检查插件、由模型写出的挂载/卸载 | `cordis-host-runner`、`tool-cordis` |
| `api` | 9 | 25,012 | Remote BFF 组装与 Typert RPC 网关：把 Host 能力暴露给浏览器 | `gateway`、`session-controller` |
| `session` | 23 | 23,344 | 会话数据面的全部：持久化接缝与后端、投影、格式迁移、标题、统计、遥测 | `session-persistence-jsonl`、`session-projection` |
| `llm` | 9 | 16,143 | 模型能力族：抽象服务 + 各 provider 适配器 + token 计量 | `llm`、`llm-deepseek`、`token-meter` |
| `core` | 10 | 15,701 | 产品 API 脊柱：会话、提示词、工具、agent、以及具体的循环 | `session`、`tools`、`agent-loop` |
| `boot` | 6 | 14,323 | 启动胶水：Loader 启动序列、命令行、配置编辑、HMR、插件管理 | `app-boot`、`plugin-manager` |
| `test-support` | 8 | 12,014 | 测试基础设施：testkit、回放、Loader 冒烟 | `agent-loop-testkit`、`llm-replay` |
| `typert` | 4 | 10,891 | 类型图：生成、加载、运行时注册表 | `protocol`、`generator`、`registry` |
| `subagent` | 9 | 10,457 | 子代理接缝：命名 provider 注册 + 委托工具 | `subagent`、`tool-subagent` |
| `util` | 24 | 8,555 | 零依赖小工具：品牌类型、home 路径、超时、保留策略、官方 bundle 列表 | `brand`、`home-paths`、`retention` |
| `fs` | 8 | 7,449 | 文件系统能力族：接缝、本地实现、补丁、观察策略、文件工具、搜索工具 | `fs`、`fs-local`、`tool-fs` |
| `subprocess` | 3 | 6,910 | 子进程能力族：接缝 + 本地进程树提供者 + Windows 特化 | `subprocess`、`subprocess-local` |
| `session-query` | 4 | 6,305 | 会话检索：逻辑语料、有界读取、血缘、SQLite 全文检索、导出 | `session-query`、`session-query-sqlite` |
| `connector` | 9 | 5,360 | 通过既有能力连接第三方服务的插件（飞书、钉钉、企微、Notion…） | `cli-account`、`feishu`、`upstream-skills` |
| `host` | 11 | 5,273 | Web GUI 的 Host 侧服务：Web 服务器、前端资源、鉴权、目录选择、应用启动 | `webserver`、`frontend-static` |
| `mcp` | 4 | 5,267 | 把外部 MCP 服务器暴露成原生工具 | `mcp-manager`、`mcp-client` |
| `shell` | 10 | 4,896 | Bash 能力族：执行器接缝、本地与沙箱实现、模型可见 shell 工具（含持久会话） | `shell`、`bash-local`、`tool-bash` |
| `context` | 7 | 4,565 | 模型可见的请求上下文：工作区指令、时间、文件引用、跨会话引用 | `agent-instructions`、`time-context` |
| `ptc-runtime` | 2 | 4,520 | PTC 代码执行：把工具变成程序里的函数，在沙箱 Node 里跑 | `ptc-runtime`、`ptc-runtime-node` |
| `schedule` | 2 | 4,283 | Host 拥有的定时跟进（rrule 语义） | `schedule`、`tool-schedule` |
| `web` | 5 | 3,980 | Web 能力族：搜索/抓取接缝、HTTP 抓取实现、DeepSeek 搜索、模型可见 web 工具 | `web`、`tool-web`、`web-fetch-http` |
| `sandbox` | 4 | 3,976 | 进程约束接缝：bwrap / Landlock / Seatbelt 后端 + 策略解析 | `sandbox`、`sandbox-local`、`sandbox-policy` |
| `interaction` | 6 | 3,760 | 人机协作平面：审批、权限预设、命令、提问工具 | `user-approval`、`permission-presets` |
| `sdk` | 3 | 3,314 | 进程外 SDK：JSON-RPC 协议 + TS 客户端与服务端 | `protocol`、`server`、`client` |
| `skill` | 5 | 2,946 | 技能能力族：provider 注册表、本地 provider、目录与加载工具 | `skill`、`skill-filesystem` |
| `compaction` | 5 | 2,920 | 上下文压缩：接缝 + 基础实现 + 工具结果剪枝 + 图片卸载 + 命令 | `compaction`、`compaction-basic` |
| `document` | 2 | 2,713 | Host 侧 Office 渲染/转换/重算，以及模型可见的文档工具 | `office-kit`、`tool-document` |
| `storage` | 4 | 2,634 | 非会话存储中枢：接缝 + 域对象 + JSON/SQLite 后端 | `storage`、`storage-sqlite` |
| `lsp` | 3 | 2,516 | 语言服务能力族：接缝 + 通用 stdio provider + `lsp` 工具 | `lsp`、`lsp-stdio` |
| `goal` | 4 | 2,502 | 同一会话内的目标持久化与生命周期 | `goal`、`goal-round-driver` |
| `jobs` | 3 | 2,476 | 通用后台作业运行时 + 模型可见作业控制工具 | `jobs`、`jobs-local` |
| `workflow` | 3 | 2,373 | workflow 接缝、PTC 进程引擎、模型可见 `workflow` 工具 | `workflow`、`workflow-ptc` |
| `attachment` | 2 | 2,339 | 附件身份、校验、本地内容寻址存储 | `attachment`、`attachment-local` |
| `ssh` | 5 | 2,080 | POSIX 远端连接：配对的文件系统、子进程、沙箱 provider | `ssh`、`fs-ssh`、`subprocess-ssh` |
| `terminal` | 2 | 2,063 | 持久 PTY 服务 + 本地 shell 后端 | `terminal`、`terminal-bash` |
| `credentials` | 3 | 1,956 | 凭据引用与凭据记录接缝 + 环境变量覆盖 `.env` 的 provider + 授权流程 | `credentials`、`credentials-local` |
| `account` | 2 | 1,947 | DeepSeek 账号登录与 Host 侧请求凭据 | `deepseek-account`、`deepseek-auth` |
| `acp` | 1 | 1,786 | 仅自动化用途的 Agent Client Protocol 服务端 | `acp` |
| `bundle` | 6 | 1,534 | 可安装的 profile 补丁层 | `base`、`web-app`、`sdk-minimal` |
| `deliverables` | 3 | 1,478 | 回合交付物：显式文件交付与记录的工作区变更 | `tool-present`、`workspace-changes` |
| `workspace` | 1 | 1,475 | 工作区实体 | `workspace` |
| `team` | 2 | 1,373 | 团队协调：共享任务板 + 模型可见任务工具 | `agent-team`、`tool-agent-team` |
| `spill` | 3 | 1,211 | 工具结果溢出的存储接缝与本地实现 | `spill`、`spill-policy` |
| `preset` | 3 | 1,193 | 按会话从 preset `cordis.yml` 组合 agent | `agent-preset`、`agent-preset-registry` |
| `settings` | 1 | 704 | 用户设置接缝 + 文件后端 | `settings` |
| `feedback` | 2 | 687 | 人工反馈采集与命令 | `message-feedback`、`command-feedback` |
| `plan` | 1 | 617 | 计划协作状态，直接进入与评审退出 | `plan-mode` |
| `telemetry` | 1 | 553 | 共享的 Cordis OTel 上报通道 | `otel` |
| `todo` | 1 | 493 | `todo_write` 工具与可选陈旧列表提醒 | `tool-todo` |
| `guard` | 2 | 326 | 循环卫生：重复调用提醒 + `tools/execute` 截止时间 | `repeat-tool-reminder`、`timeout-policy` |
| `shared-texture` | 1 | 176 | Host 共享纹理服务 + 客户端桥接 + 渲染桥类型 | `shared-texture` |
| `browser-use` | 1 | 65 | 独占命名的浏览器 provider 注册 | `browser-use` |
| `computer-use` | 1 | 65 | 独占命名的电脑使用 provider 注册 | `computer-use` |
| `identity` | 1 | 100 | 共享匿名身份 | `anonymous-user-id` |

统计口径：`src/` 下的 `.ts`/`.tsx` 行数，不含测试。

## 几个容易误读的地方

### 「core」不是最小集

`packages/core` 只有 10 个包，却是每个组合都要启动的脊柱。但最小可运行的组合不是 `core` 的子集，而是 `packages/bundle/sdk-minimal`——它是一棵完整的显式树，刻意不叠加 `dsh-base`。想看“一个 agent 最小需要什么”，读那个 bundle 的 patch 文件比读 core 更快。

### 「疑似重复」的包在看接缝角色

看到 `dsh-tool-bash` / `dsh-tool-fs` / `dsh-tool-subagent`，别以为是同一件事的不同实现——它们是接缝的消费者（模型可见工具），与定义侧、提供侧分开。同样，`llm-deepseek` 与 `llm-pi-ai` 是两个 provider，`llm` 才是定义。

### 只有 65 行的包也是完整的

`browser-use` 与 `computer-use` 各只有 65 行，因为它们只做一件事：注册一个“独占命名”的 provider 名字，防止同一进程里挂两个互相冲突的实现。这类包的价值不在代码量，在它占住的约束。

### `extensions` 的体量与定位不符

`extensions` 组有 3 万行、6 个包，远超一般人对“扩展”的直觉。它做的是**运行时自我修改**：让 agent 检查活着的插件树、并在运行时挂载/卸载插件。这是 dsh 里技术风险最高的一块，第23章之外会在全包索引里标出。

### `client` 为什么这么大

80 个包、近 20 万行。原因是 Web 界面不是单体，而是几十个插件：每个侧边栏、每个设置页、每种消息卡片都是独立包，注册到共享的槽位（slot）系统。第22章会解释这个架构为什么值得。

## packages 之外

| 区域 | 内容 | 何时需要 |
|---|---|---|
| `apps/cli` | `dsh` 命令行的实现，含配置模板与文档 | 想改命令行为、看 profile 模板 |
| `apps/web` | Web 前端的构建入口（依赖 `dsh web` 注入的启动数据） | 想改前端外壳 |
| `apps/desktop`、`apps/desktop-host` | Electron 桌面应用与私有 Host | 想改桌面形态 |
| `apps/desktop-publisher`、`apps/plugin-market-generator` | 发布与市场数据生成 | 发布流程 |
| `python/sdk`、`python/sdk-runtime` | Python SDK 与随包运行时（wheel 内打包 `dsh` CLI） | 用 Python 驱动 dsh |
| `native/system` | 原生插件（系统信息相关） | 想加原生能力 |
| `scripts/` | 378 个脚本：校验门、生成器、一次性工具 | 提交代码前看门禁；想理解某条规则的自动执行方式 |
| `benchmarks/` | 性能门：流式重连、会话打开、终端 IO、长会话浏览器等 | 改到性能敏感路径 |
| `snapshots/` | 关键录制回放：`session/`、`web/`、`sdk/`、`acp/` | 改到模型可见输出 |
| `vendor/` | 12 个框架包的源码副本 + 修改日志 | 读第3章 |

`scripts/` 值得单独提一句：这个仓库把大量“约定”写成了可执行的门禁。比如“每个导出的函数必须有 JSDoc 并带 `@param`/`@returns`”“Markdown 每个段落必须占一个物理行”“空 catch 必须命名错误”。读源码时遇到奇怪的写法，先猜它有一条门禁在管，通常猜对。

## 这一章的落点

读完应该能回答：

- 一个包在目录里的标准形状，以及 `dsh` 字段的两用途；
- 56 个组分别归在哪一层，判断方法是看 import 方向；
- `core` 与 `bundle` 分工（前者是被组合的零件，后者是可安装的组合）；
- 接缝三角色如何体现在包命名上；
- 哪些区域在 `packages/` 之外，各自什么时候需要看。
