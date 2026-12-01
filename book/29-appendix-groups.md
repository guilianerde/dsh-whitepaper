# 第29章 附录：分组总览与全仓速览

## 这张表补什么

第26章的索引按**包**组织（419 行），第27章按**事件与服务键**组织。这一章按**分组**组织，回答三个在开始读源码时最常问的问题：

1. 全仓到底有哪些能力族，各有多大？
2. 每个分组用一句话说是干什么的？
3. 我要找的那个能力，属于哪个分组、哪一章？

数字口径与第26章一致：`src/` 下的 TypeScript 行数，不含测试。合计 419 个包、648,791 行。

## 全部 56 个分组

| 分组 | 包数 | 源码行 | 一句话职责 |
|---|---|---|---|
| `account` | 2 | 1,947 | 登录与请求凭据：API key 与账号登录两条路径 |
| `acp` | 1 | 1,786 | 自动化协议服务端（JSON-RPC stdio） |
| `api` | 9 | 25,012 | Remote BFF：把 Host 能力按方法暴露给浏览器 |
| `attachment` | 2 | 2,339 | 内容寻址的附件存储 |
| `boot` | 6 | 14,323 | 启动胶水与插件管理 |
| `browser-use` | 1 | 65 | 浏览器 provider 的独占命名注册 |
| `bundle` | 6 | 1,534 | 可安装的 profile 补丁层 |
| `client` | 80 | 196,669 | Web 界面的浏览器侧插件 |
| `compaction` | 5 | 2,920 | 上下文压缩 |
| `computer-use` | 1 | 65 | 电脑使用 provider 的独占命名注册 |
| `connector` | 9 | 5,360 | 第三方服务连接器（CLI/技能/MCP） |
| `context` | 7 | 4,565 | 模型可见的请求上下文 |
| `core` | 10 | 15,701 | 脊柱：会话、提示词、工具、Agent、循环 |
| `credentials` | 3 | 1,956 | 凭据引用与授权流程 |
| `deliverables` | 3 | 1,478 | 回合交付物与工作区变更 |
| `document` | 2 | 2,713 | Office 渲染、转换、重算 |
| `experimental` | 79 | 169,027 | 尚未承诺产品支持的能力 |
| `extensions` | 6 | 31,496 | 运行时自我修改（模型挂载插件） |
| `feedback` | 2 | 687 | 人工反馈 |
| `fs` | 8 | 7,449 | 文件系统接缝与文件工具 |
| `goal` | 4 | 2,502 | 同会话目标与轮次驱动 |
| `guard` | 2 | 326 | 循环卫生：重复调用提醒与超时 |
| `host` | 11 | 5,273 | Web GUI 的 Host 侧服务 |
| `identity` | 1 | 100 | 匿名安装身份 |
| `interaction` | 6 | 3,760 | 审批、命令、提问 |
| `jobs` | 3 | 2,476 | 后台作业 |
| `llm` | 9 | 16,143 | 模型接缝与各 provider 适配器 |
| `lsp` | 3 | 2,516 | 语言服务接缝与 LSP 工具 |
| `mcp` | 4 | 5,267 | 外部 MCP 服务器桥接 |
| `plan` | 1 | 617 | 计划模式 |
| `preset` | 3 | 1,193 | 按会话组合 agent |
| `ptc-runtime` | 2 | 4,520 | PTC 代码执行运行时 |
| `sandbox` | 4 | 3,976 | 进程约束（bwrap/Landlock/Seatbelt） |
| `schedule` | 2 | 4,283 | 定时跟进 |
| `sdk` | 3 | 3,314 | 进程外 JSON-RPC SDK |
| `session` | 23 | 23,344 | 会话持久化、投影、格式迁移 |
| `session-query` | 4 | 6,305 | 会话检索与导出 |
| `settings` | 1 | 704 | 用户设置 |
| `shared-texture` | 1 | 176 | Host/Client 共享纹理桥 |
| `shell` | 10 | 4,896 | Bash 执行器与模型可见 shell 工具 |
| `skill` | 5 | 2,946 | 技能目录与按需加载 |
| `spill` | 3 | 1,211 | 工具结果溢出存储 |
| `ssh` | 5 | 2,080 | 远端执行世界（fs/subprocess/sandbox 三 provider） |
| `storage` | 4 | 2,634 | 非会话存储 |
| `subagent` | 9 | 10,457 | 子代理 provider 注册与委派工具 |
| `subprocess` | 3 | 6,910 | 子进程接缝与本地进程树 |
| `team` | 2 | 1,373 | 共享任务板 |
| `telemetry` | 1 | 553 | Cordis OTel 通道 |
| `terminal` | 2 | 2,063 | 持久 PTY |
| `test-support` | 8 | 12,014 | 测试基础设施（回放、testkit） |
| `todo` | 1 | 493 | todo_write 工具 |
| `typert` | 4 | 10,891 | 类型图与 RPC 描述符 |
| `util` | 24 | 8,555 | 零业务语义的机制原语 |
| `web` | 5 | 3,980 | 搜索与抓取接缝 |
| `workflow` | 3 | 2,373 | workflow 脚本编排 |
| `workspace` | 1 | 1,475 | 工作区实体 |

## 三张横向视图

上表是纵向的（按分组）。下面三张表按另外三个维度切，用来快速回答“这个东西归谁”。

### 按角色分类：定义 / 实现 / 消费者

接缝的三件套在命名上高度规律，可以据此快速定位：

| 角色 | 命名特征 | 例子 |
|---|---|---|
| Service Definition（定义） | 与能力同名，通常是 `abstract class ... Service` | `fs/fs`、`llm/llm`、`shell/shell`、`sandbox/sandbox`、`web/web`、`skills/skill` |
| Service Provider（实现） | 带实现名后缀：`local`、`sandbox`、`ssh`、`sqlite`、`jsonl`、`deepseek`、`pi-ai` | `fs/fs-local`、`session/session-persistence-jsonl`、`llm/llm-deepseek` |
| Consumer（消费者） | 带 `tool-` 前缀，或注册到 `ctx.commands` | `fs/tool-fs`、`shell/tool-bash`、`web/tool-web`、`goal/command-goal` |

例外同样有规律：一个包可以同时占多个角色（`attachment-local` 是实现，`attachment` 是定义；`user-approval` 同时拥有定义与实现），也可以在单一角色内拆成多个包（`fs-patch`、`fs-observation-policy` 都是 `ctx.fs` 之上的策略包，不是提供者）。

### 按层分类：谁依赖谁

| 层 | 分组 | 判据 |
|---|---|---|
| 框架 | `vendor/`（不在 `packages/` 内） | 提供 `Context`、`Service`、`Loader` |
| 地基 | `core`、`util`、`telemetry`、`shared-texture`、`test-support` | 只依赖框架与 `util` |
| 能力族 | `llm`、`shell`、`subprocess`、`sandbox`、`ssh`、`terminal`、`fs`、`lsp`、`web`、`skill`、`mcp`、`document`、`ptc-runtime`、`context`、`connector` | 提供可替换能力 |
| 数据面 | `session`、`session-query`、`storage`、`attachment`、`spill`、`workspace`、`settings`、`credentials`、`account`、`feedback`、`identity`、`typert`、`api`、`extensions` | 存储与传输 |
| 编排 | `subagent`、`team`、`jobs`、`workflow`、`goal`、`schedule`、`preset`、`plan`、`todo`、`guard`、`compaction`、`interaction`、`deliverables` | 组合能力、施加策略 |
| 应用 | `bundle`、`boot`、`host`、`client`、`sdk`、`acp` | 组装成可运行形态 |

### 按读者关心度分类

不是所有分组都需要读一遍。按“读它能不能改变你对产品的理解”排序：

| 档 | 分组 | 说明 |
|---|---|---|
| 必读 | `core`、`llm`、`session`、`tools` 相关、`client` 的 `web`/`modules`/`ui-slots`、`boot`、`bundle` | 决定产品如何运行 |
| 按需 | `shell`、`fs`、`sandbox`、`ssh`、`web`、`skill`、`mcp`、`subagent`、`compaction`、`goal`、`schedule`、`typert`、`api` | 决定某一类能力如何工作 |
| 参考 | `util`、`test-support`、`telemetry`、`identity`、`shared-texture`、`guard`、`todo`、`feedback`、`plan` | 遇到再查 |
| 选读 | `experimental`、`extensions`、`connector`、`document`、`deliverables`、`spill`、`browser-use`、`computer-use` | 用到哪个读哪个 |

## 全仓最常见的五个反直觉事实

这一节收束全书，列出读者最容易先入为主、但源码实际不同的事情：

1. **没有主入口**。启动是一条链：`dsh` → profile → bundle patch → Loader → 插件树。想“找到 main 函数”会一直找不到。
2. **配置顺序不影响行为**。插件激活由服务可用性驱动（第3章），YAML 的行序只为可读性。
3. **事件大多数是通知**。112 个自有事件里 76 个是 `emit`，只有 24 个 `waterfall` 承担拦截责任（第27章）。真正改变行为的监听器是少数。
4. **状态只有一份权威**。会话日志是唯一事实来源，视图全靠投影折出来；任何“又存了一份”的设计都会被评审拒绝（第14章）。
5. **模型可见即已记录**。任何进入模型请求的东西都必须能从日志重建，这条规则同时解释了快照回放为什么能无密钥运行（第24章）。

## 用法

- 想宏观了解：读这一章的三张横向视图。
- 想精确定位某个包：回第26章的全包索引。
- 想查某个事件或 `ctx` 键：回第27章。

这一章与第26、27章一起构成全书的检索层：正文讲“为什么”，三张附录保证“查得到”。
