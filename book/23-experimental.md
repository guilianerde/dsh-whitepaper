# 第23章 实验性能力全景

## 这个组为什么单独成章

`packages/experimental` 有 79 个包、约 169,000 行源码——比 `core`、`llm`、`shell` 加起来还多。它们不在任何能力族里，而是横向切出的一整块：**公开可安装、但产品不承诺支持**的能力。

仓库对“实验性”有一个明确定义，值得原样理解：

> 实验性意味着完整的公开能力仍在评估中，不构成产品支持承诺。它的行为或 API 可能变化，能力可能被撤回；但工程、安全、文档、测试与已发布数据的义务仍然适用。

三个词容易混，必须分清：

| 词 | 含义 | 与成熟度关系 |
|---|---|---|
| Experimental | 整个公开契约处于评估中 | 就是“不承诺” |
| Optional | 用户显式选择才启用 | 无关成熟度 |
| Official | 项目维护并在插件页列出 | 无关成熟度 |

也就是说，一个包可以同时是 Official 与 Experimental：它出现在插件页里，但不承诺 API 稳定。反过来，一个非实验性的产品包也可能默认不安装。

**升级路径**：要离开这个组，需要具名产品角色、文档化的公开行为与限制、当前消费者、发布内容、测试证据，然后把包移到产品组并同步更新受影响的消费者。

## 包的分簇

79 个包按主题分簇，下表逐簇列出全部成员（这是本章的“全包覆盖”保证）。

### 语音与翻译（14）

| 包 | 行数 | 职责 |
|---|---|---|
| `speech-to-text` | 468 | 命名的语音识别 provider 注册表，`ctx.speechToText` |
| `speech-to-text-sensevoice` | 922 | 本地 SenseVoice ONNX 推理，托管 sherpa-onnx 进程 |
| `speech-to-text-deepseek` | 372 | 走 DeepSeek `/v1/tools/asr` 的识别 |
| `api-speech-to-text` | 137 | 给浏览器客户端的已鉴权临时转写 Remote |
| `client-ui-voice-input` | 2,178 | 麦克风采集与带保护机制的草稿插入 |
| `text-to-speech` | 337 | 命名的语音合成 provider 注册表 |
| `text-to-speech-deepseek` | 337 | 走 DeepSeek `/v1/tools/tts` 的合成 |
| `read-aloud` | 622 | 按段落节奏朗读助手回复 |
| `client-ui-read-aloud` | 1,051 | 消息操作栏里的“朗读”入口 |
| `translator` | 825 | 匿名 Google / Bing 文本翻译，带可复用的会话结果 |
| `client-ui-cot-translation` | 765 | 展开的推理内容的机器翻译与原文字控制 |
| `cot-translation-bundle` | 2 | 默认关闭的推理翻译组合 |
| `voice-input-bundle` | 2 | 语音输入组合（DeepSeek 云端识别） |
| `read-aloud-bundle` | 2 | 朗读组合 |

注意那批只有 2 行的 `*-bundle`：它们不是实现，只是一个 patch 文件，把若干行组织成一个可安装单元。第21章讲过 bundle 的分层，这里是它在实验区的应用。

### 浏览器使用（4）

| 包 | 行数 | 职责 |
|---|---|---|
| `browser-use-runtime` | 502 | 会话拥有的浏览器资源生命周期与 MCP 集成 |
| `browser-use-playwright-mcp` | 51 | 通过 `@playwright/mcp` 提供每会话 Chromium 工具 |
| `browser-use-chrome-devtools-mcp` | 43 | 通过 `chrome-devtools-mcp` 提供同一能力 |
| `browser-use-stagehand-native` | 738 | Stagehand 浏览器工具，模型单独配置 |

前两个只有几十行，因为它们只负责“注册一个 provider 名字并给出 MCP 启动参数”，真正的生命周期在 `browser-use-runtime`。这是接缝设计的典型：**provider 可以极薄，因为共用运行时很厚**。

### 电脑使用（7）

| 包 | 行数 | 职责 |
|---|---|---|
| `cua` | 4,530 | 共享的电脑使用应用对象、授权、带日志的工具执行，`ctx.cuaAccess`/`ctx.cuaPrograms` |
| `cua-macos` | 763 | macOS 原生 provider |
| `cua-windows` | 774 | Windows C# 实现 |
| `cua-mcp` | 586 | 把电脑使用暴露为 MCP stdio 服务器（`cua_run_code`） |
| `cua-bundle` | 2 | 可选的 macOS/Windows 电脑使用组合 |
| `computer-use-cua-driver-mcp` | 72 | 通过已安装的 Cua Driver MCP 可执行文件 |
| `computer-use-cua-driver-native` | 183 | 内嵌 Cua Driver 原生 npm SDK |

`cua-mcp` 很有意思：它把 dsh 自己的电脑使用能力**反向包装成 MCP 服务器**，让其他 agent harness 也能用。这是接缝可组合性的一个例子——同一能力既能被本产品的模型调用，也能被外部客户端调用。

### IM 集成（3）

| 包 | 行数 | 职责 |
|---|---|---|
| `im` | 6,876 | 平台中立的 IM 宿主：接入、消息存储、`im/message` waterfall、托管会话、发送漏斗、输出渲染 |
| `im-session-commands` | 600 | 在 `im/message` waterfall 头部处理斜杠命令 |
| `im-bundle` | 2 | 把飞书/Lark 聊天接到一个共享 agent 会话 |

`im` 是实验区里单体最大的非 UI 包之一。它的设计要点是把“平台”抽象掉：飞书/企微/钉钉各自只是接入适配器，消息模型与会话托管是共享的。第12章的 `connector` 组走的是另一条路线（复用既有 CLI 能力），两者并存。

### 变更请求与代码托管（7）

| 包 | 行数 | 职责 |
|---|---|---|
| `forge` | 2,160 | provider 中立的变更请求注册表，共享状态轮询，`ctx.forge` |
| `forge-github` | 3,574 | GitHub provider，通过 Host 上的 `gh` 读取 |
| `forge-gitlab` | 3,853 | GitLab provider，通过 `glab` 读写 |
| `forge-session` | 1,354 | 把变更请求绑定到创建/推送/跟踪它的会话，`ctx.forgeSession` |
| `client-ui-forge` | 28,898 | 会话面板的变更请求条目 + 新建会话的 worktree 选项 |
| `forge-bundle` | 2 | 变更请求面板组合 |
| `webhook-github` | 286 | 签名的 GitHub webhook 入口 |

`client-ui-forge` 有 2.9 万行，是实验区最大的包。原因是它同时承担面板渲染、worktree 工作流和 Host Remote，按“一个能力一个包”的切法它其实该拆，但作为一个实验能力，拆开的成本高于收益。

### Hook 桥接（6）

| 包 | 行数 | 职责 |
|---|---|---|
| `hook-protocol` | 759 | 共享的 Claude Code / Codex hook 线协议：匹配器引擎、stdin/exit-code/stdout 编解码、多 hook 合并、`hook/*` 事件 |
| `hooks-claude-code` | 492 | 在 dsh 的拦截接缝上运行 Claude Code 的 hooks.json |
| `hooks-codex` | 418 | 同上，跑 Codex 的 hook 配置 |
| `claude-code-mods` | 3,818 | 加载 Claude Code mods（hooks 模块）并跑它们的 hook 链，`ctx.claudeCodeMods` |
| `client-ui-claude-code-mods` | 359 | 提示词上方的 mod 树，把按钮按下发回桥接层 |
| `webhook` | 457 | fire-and-forget webhook 规则运行时，创建工作区会话，`ctx.webhookRuntime` |

这一簇的思路是**兼容既有生态**：Claude Code 和 Codex 已经有用户写的 hook 脚本，dsh 不要求他们重写，而是把 hook 线协议实现一遍，让那些脚本能在 dsh 的拦截点上跑。

### 会话增强（6）

| 包 | 行数 | 职责 |
|---|---|---|
| `timeline` | 10,570 | 在长会话里用任务树、实时进度条、定时报告替换 Todo，`ctx.timeline` |
| `tool-session-query` | 1,414 | 工作区授权的模型侧会话历史搜索/追踪/事件读取 |
| `session-search` | 2 | 给 agent 搜索与读取本工作区早期会话的工具 |
| `session-title-all-prompts-llm` | 175 | 用“全部用户消息”生成标题的 provider |
| `session-titles-bundle` | 2 | 随新的人类提示刷新标题 |
| `session-inspector` | 3,218 | 虚拟化的会话日志与实时 Chat 组/节点检查器 |

`timeline` 的 1 万行值得注意：它不是简单的 UI 插件，而是一整套任务树状态机 + 进度上报 + 报告生成。第17章的 `todo` 是它的产品化轻量替代。

### 检查与调试（3）

| 包 | 行数 | 职责 |
|---|---|---|
| `inspector` | 16,314 | 跨 realm 的 CDP 中枢，用于 Host 调试与 Client Runtime 检查，`ctx.inspector` |
| `inspector-profile` | 3 | 可选 Web bundle，打开原始会话日志与 Chat 节点检查 |
| `frame-forwarding` | 2,463 | 原生帧转发：可转移通道，生产者进程通过 Desktop 共享纹理呈现帧，`ctx.frameForwarding` |

`inspector` 的 1.6 万行是全仓最大的非 UI 包之一。它把 Chrome DevTools Protocol 用成了跨进程调试总线——这是理解 dsh 桌面/Web 调试能力的关键包，但只在实验区。

### 共享与协作（4）

| 包 | 行数 | 职责 |
|---|---|---|
| `liveshare` | 21,063 | 可选 LiveShare host bundle：通过独立 Relay 以 view 或受限 write 层共享会话 |
| `liveshare-protocol` | 1,173 | 共享线帧与身份契约 |
| `client-ui-sidechat` | 404 | 在当前位置把对话分叉成侧对话，开在右侧栏 |
| `sandbox-policy-git` | 221 | 给在链接的 Git worktree 里工作的会话授权其仓库 `.git` 目录 |

`liveshare` 2.1 万行，是实验区第二大包。它把“会话”变成可远程观看/可受限写入的对象，代价是要处理共享会话里“外部驱动的回合”这一整套约束（第18章的审批与权限在共享语境下会失效，必须单独设计）。

### Git worktree（2）

| 包 | 行数 | 职责 |
|---|---|---|
| `worktree` | 1,445 | 创建具名 Git worktree 并切换调用会话的工作目录，`ctx.worktrees` |
| `tool-worktree` | 86 | 模型侧工具：创建并进入新 worktree |

### 环境（4）

| 包 | 行数 | 职责 |
|---|---|---|
| `environment` | 2,145 | 在 provider 管理的执行进程里跑工具自有函数，并回调 Host 处理器，`ctx.environments` |
| `environment-local` | 91 | 本地 provider，用受管的 Node 进程 |
| `environment-ssh` | 670 | OpenSSH 传输，严格 host-key 校验 |
| `environment-ssh-config` | 379 | 从 OpenSSH 配置别名贡献执行环境 |

这是第10章“远端执行世界”的另一条实现路线：不走 `ctx.subprocess` provider 替换，而是走 `ctx.environments`——把**函数**送过去执行，需要时回调 Host。两种方案的区别是：provider 替换搬的是整个执行世界，environment 搬的是单个函数调用。

### 终端（3）

| 包 | 行数 | 职责 |
|---|---|---|
| `tool-terminal` | 623 | 六个模型可见的持久 PTY 工具，带 owner 隔离与后台作业集成 |
| `terminal-panel` | 755 | Web 侧边栏里的 agent 终端 + 用户终端的只读访问 |
| `terminal-bundle` | 2 | 终端组合 |

### 模型与代理（4）

| 包 | 行数 | 职责 |
|---|---|---|
| `llm-mock` | 56 | 无密钥的 mock 模型路由，固定回复 |
| `auto-review` | 876 | Auto 权限预设下的逐工具 LLM 授权审查 |
| `subagent-oar` | 456 | 通过 OAR 运行时的实验性一次性子代理 |
| `tool-subagent-oar` | 103 | 把独立任务委托给配置好的外部子代理 provider |

`llm-mock` 只有 56 行，却在测试体系里扮演关键角色：第24章讲的无密钥快照回放，很多用例靠它提供确定性的模型输出。

### 其他（6）

| 包 | 行数 | 职责 |
|---|---|---|
| `deepseek-chat-import` | 2,927 | 把 DeepSeek 网页版聊天导出导入成工作区里的会话 |
| `client-ui-connectors` | 2,675 | 插件页的 Connectors 标签页，管理官方连接器与自定义 MCP |
| `client-ui-stats` | 6,546 | 按回合/按步骤的上下文、耗时、缓存、工具成本表格 |
| `client-ui-office-frame-forwarding` | 5,161 | 桌面端只读 Office 原生预览 |
| `office-frame-forwarding-bundle` | 2 | 上面那个的组合，默认关闭 |
| `plugin-market-bundle` | 2 | 自定义插件索引：浏览并安装第三方 bundle |
| `skill-badge` + `badge-skill-bundle` | 62 | 给文档/PR 加“powered by dsh”徽章 |
| `webworker-runtime` + `webworker-packer` | 16,244 | 浏览器内的 harness 运行时：内存 VFS、模块转换与加载器、postMessage 隧道 |
| `ralph-bundle` + `tool-ralph` | 527 | 用新鲜 agent 跑显式请求的重复任务 |
| `session-inspector` | 3,218 | 见“检查与调试” |

`webworker-runtime` 是实验区技术上最激进的一块：把整个 harness 运行时搬进浏览器 WebWorker，用内存 VFS 和自建模块加载器。它也是仓库里唯一明确**不是应用启动器**的运行时（第24章的入口点门禁把它单独分类）。

## 代表包的实现要点

下面挑七个有代表性的展开，其余以上表为准。

### `cua`：共享应用对象 + 授权 + 带日志执行

`cua` 是电脑使用能力的中枢，两个 `ctx` 键：`ctx.cuaAccess` 与 `ctx.cuaPrograms`。

```text
模型调用电脑使用工具
  → ctx.cuaAccess 判定：这个会话/应用有没有授权
  → ctx.cuaPrograms 提供平台实现（macOS / Windows）
  → 执行动作并记录日志（可回放、可审计）
```

设计上把“能不能做”和“怎么做”分成两个服务：授权是跨平台一致的策略层，程序对象是平台相关的实现层。这样加一个平台只需要实现 `cuaPrograms`，不需要重做授权。

### `im`：把平台抽象掉的 IM 宿主

```text
飞书/企微/钉钉消息
  → 平台适配器（只负责收发与格式转换）
  → im/message waterfall（可拦截、可改写）
  → 托管的共享会话（一个 IM 频道绑一个会话）
  → 发送漏斗（限流、分片、失败重试）
  → 平台渲染
```

`im-session-commands` 挂在 waterfall 最前面，所以 `/` 开头的消息在进入模型之前就被处理掉——这与第18章的 `ctx.commands` 是同一套思路，但作用在 IM 通道上。

### `hook-protocol`：把别人的 hook 协议实现一遍

```text
dsh 的拦截点（tools/pre-execute、agent/pre-step 等）
  → hook 桥接层
  → 匹配器引擎判定该 hook 是否命中
  → 编码成 Claude Code / Codex 的 stdin JSON 或 exit code
  → 启动用户的 hook 脚本
  → 解析它的 stdout / exit code
  → 翻译回 dsh 的决策（放行 / 阻断 / 修改）
```

`hook-protocol` 只做协议，不含任何具体桥接；`hooks-claude-code` 与 `hooks-codex` 各自负责“读哪种配置文件、怎么启动进程”。这个切法让加第三种 hook 生态只需要多一个桥接包。

### `auto-review`：把“要不要批准”交给模型

`auto-review` 是 Auto 权限预设的审查后端。它在每次原生或 PTC 内部工具调用之前，用**当前 agent 自己的 provider 与 model** 评估这次待执行的动作：

```text
模型发起一个工具调用
  → permission-presets 判定当前是 Auto 模式
  → auto-review 调当前 agent 的模型，做一次授权评审
        允许 → 该调用以 Full access 执行
        拒绝 → 退回给用户，走审批请求
```

三条必须知道的性质，来自它自己的 README：

- 审查发生在**执行之前**，不是事后；
- 它可能放过危险操作、也可能否掉有用工作，还会**额外消耗 token**；
- 出厂默认关闭；默认 Web 仍保留三种权限模式，直到用户从插件页显式打开。

这个包的存在说明一件事：审批不一定由人回答。dsh 把“谁来做这个决定”设计成可替换的，人、规则、模型都可以是 answerer。

### `liveshare`：共享一个会话，以及共享带来的新约束

`liveshare` 2.1 万行，做的是把一条会话通过独立的 Relay 服务器共享给同事：所有者在浏览器界面里选择“只能看”或“受限写”，并可以独立地允许或禁止分叉。

```text
所有者 Host ──(出站网关)──▶ Liveshare 服务器 ──▶ 观看者浏览器
   ▲                                              │
   └──────────── 观看者的请求（鉴权后）───────────┘
```

它在设计上最值得注意的是**约束的层级**：

| 约束 | 由谁执行 |
|---|---|
| 观看者能不能看 | 所有者 Host 强制 |
| 能不能写、写到什么程度 | 所有者 Host 强制，分 `view` 与受限 `write` 两档 |
| 能不能分叉 | 独立的开关 |
| 能不能传附件 | 跟随共享本身：看得见的会话就能传文件 |
| 观看者身份 | Relay 服务器负责鉴权与传输 |

一个直接的后果：第18章讲的那套“审批由会话内的 answerer 处理”在共享语境下会失效——观看者不是会话主人。所以 `liveshare` 必须自己定义“外部驱动的回合”允许发生什么，这也是它体积大的原因。

### `forge`：把代码托管的差异压成一个接口

`forge` 用 provider-neutral 的方式处理 pull request 与 merge request：provider 把远端与变更请求 URL 映射成中立引用，按 head 分支找变更请求，批量读状态，读 diff 与文件，读写 review thread，按请求标记 draft ready 或合并。

它的设计要点有三条，读源码时值得对照：

1. **一个 provider 服务一个 forge 家族**，用 `label` 与 `changeRequestNoun` 命名（`pull-request` 还是 `merge-request`）；为同一家族注册第二个 provider、或注册到已被占用的 host，直接抛错。
2. **同一变更请求的观察者共享一个轮询循环**，轮询节奏跟随 check、可合并性与生命周期状态——所以 N 个面板不会打 N 倍请求。
3. **注册是可回收效果**，disposer 带 `replace()`：配置变了的 provider 可以同步替换，替换期间没有读者会发现“这个家族没有 provider”。

失败语义写得很细：`markReady`/`merge` 返回 `unauthenticated`、`stale`（head 已前进）、`failed`、`unknown` 四类结果；`unknown` 意味着操作**可能已经生效**，必须在主机上核实再重试。这类“未知即不可重试”的语义是全仓错误处理原则的一个典型样本。

### `inspector`：跨 realm 的调试中枢

`inspector` 有 1.6 万行，用 Chrome DevTools Protocol 做跨进程调试：Host 侧把它当调试总线，客户端侧暴露运行时检查面。

它的价值不在产品功能，而在**排障能力**：当一个问题只在真实浏览器 + 真实 Host 的组合里出现时，常规单测和快照都看不见，只有 CDP 能看到真实的 DOM、事件与网络。

代价也明确：它是全仓最大的非 UI 包之一，且只承诺实验性支持——因为 CDP 本身是 Chrome 的实现细节。

### `webworker-runtime`：把 harness 搬进浏览器

`webworker-runtime`（1.48 万行）与 `webworker-packer`（1,452 行）合起来做一件事：在浏览器 Worker 里跑一个完整的 harness 运行时。它自己实现了内存 VFS、模块转换与加载器、postMessage 隧道。

```text
页面
 └─ Worker
     ├─ 内存 VFS（由 webworker-packer 在构建期打出的基础镜像 + 有序数据覆盖层）
     ├─ 自建模块转换与加载器
     ├─ postMessage 隧道（与页面往返）
     └─ harness 服务（fs、state、exporter）
```

它的 `ctx` 键是 `exporter`、`fs`、`state`——注意这里的 `fs` 是**内存 VFS**，不是宿主文件系统。这也解释了为什么它被明确排除在“应用启动器”之外：它不是一个 Node 应用，而是一段浏览器运行时。

### `hook-protocol` 之后再补一句：三类风险之外

前面把实验区风险分成四类（外部服务、平台相关、改变产品边界、实验性架构）。还有一类值得单独记：**依赖被测对象的内部细节**。`inspector` 依赖 CDP，`claude-code-mods` 依赖 Claude Code 的 hook 文件格式，`hooks-codex` 依赖 Codex 的同一类格式。上游一改，这些包就得跟着改，因此它们永远无法进产品组。

## 实验区的风险模型

实验区不是“什么都往里塞”。从这些包可以看到三类典型风险，也解释了它们为什么不能进产品组：

| 风险类型 | 例子 | 为什么难承诺 |
|---|---|---|
| 依赖外部商业服务 | `forge-github`、`forge-gitlab`、各种 speech/text provider | 外部 API 变更会直接破坏能力 |
| 平台相关 | `cua-macos`、`cua-windows`、Office 预览 | 只在特定操作系统可用，测试矩阵爆炸 |
| 改变产品边界 | `liveshare`、`webhook`、`im` | 涉及安全边界、多用户、外部驱动回合等全新约束 |
| 实验性架构 | `webworker-runtime`、`inspector` | 技术路线本身还在验证 |

## 这一章的落点

读完应该能回答：

- Experimental / Optional / Official 三个词各自意味着什么，为什么可以重叠；
- 一个实验能力升级到产品组需要满足哪些条件；
- 79 个包分成哪十几簇，每簇解决什么问题；
- 为什么 `browser-use-playwright-mcp` 只有 51 行而 `browser-use-runtime` 有 502 行；
- `environment` 与 `subprocess` 两种“远端执行”方案的区别；
- 实验区的三类典型风险。

注意：本章只给全景与代表实现。每个实验包都有自己的状态说明与限制，真正要启用某个能力时，应当读该包 README 的“Known Limitations and Deferred Work”一节。
