# 白皮书完整目录规划

> 供各章节作者对齐边界使用。文件名即章节文件；标题即该章 H1。括号内是本章必须覆盖的包（`group/dir`）；标 **重点** 的包需要展开讲，其余可以表格 + 简评。

## 第一部分 总览与方法

- `00-preface.md` **第0章 写在前面：这本书怎么读**（无包）
  覆盖：仓库一句话定位、四层目录观（vendor/packages/apps/python-native/scripts）、源码统计事实、阅读路线图（按角色分三条路线）、术语约定、本书与官方 docs 的分工。

- `01-architecture.md` **第1章 全局架构：从配置到一次模型请求**（跨包，不逐包）
  覆盖：Cordis 五个概念、profile/bundle/patch 分层、dsh-base 组合树、一次 turn 的完整时序（文字 + ASCII）、四类事件域（session/agent/capability）、扩展点总表、桌面与 Web 的入口差异。

- `02-repo-tour.md` **第2章 仓库地形图：39 个分组怎么排布**（所有分组各一句）
  覆盖：packages 56 个 group 的职责表、分组之间的依赖层次（底层 util → core → capability → app → ui）、apps/python/native/scripts/benchmarks/vendor 各自定位、包命名与 workspace 约定。

- `03-cordis.md` **第3章 Cordis 插件框架：dsh 的地基**（vendor/ 全部，重点 cordis 核心）
  覆盖：vendor 目录逐包讲解（cordis、loader、include、hmr、http、webserver、schemastery 等）、Service 定义与 inject、Context、effect 回收、五种事件派发模式、waterfall 语义、Loader 配置插值、rescope 与本地修改。

## 第二部分 核心脊梁

- `04-core-session.md` **第4章 会话日志与会话服务**（core/session、core/scope、session/session-projection 简介）
  重点包：`core/session`。覆盖：SessionEvent 信封、surface 折叠、deriveMessages、fork/resume、序列号类型、消息投影、所有权与只读实例。

- `05-core-prompt-tools.md` **第5章 提示词装配与工具系统**（core/system-prompt、core/tools、core/tool-registry-native、core/tool-registry-ptc、core/agent-tool-presentation）
  重点包：`core/system-prompt`、`core/tools`。覆盖：section/variable/waterfall 装配、systemUpdates 增量提交、tool registry 与 pipeline 九个阶段、batch 并发与 exclusive barrier、JSON Schema DSL、presentation 词汇。

- `06-core-agent.md` **第6章 Agent 与 AgentLoop**（core/agent、core/agent-loop、core/agent-default-model）
  重点包：`core/agent`、`core/agent-loop`。覆盖：AgentHandle 所有权、inbox 两种边界、turn/step 状态机、请求头、取消与失败恢复、runtime context、assistant stream 帧。

## 第三部分 模型与上下文

- `07-llm.md` **第7章 模型层与流式协议**（llm/ 全部 9 个包）
  重点包：`llm/llm`、`llm/llm-deepseek`、`llm/llm-pi-ai`、`llm/token-meter`。覆盖：Message/ContentBlock/StreamChunk 词汇、adapter 接缝、prepareCall、重试策略、DeepSeek 两种认证、pi-ai 适配、token 计量。

- `08-context.md` **第8章 模型可见的上下文**（context/ 7 个、session/message-quotes、skill 的上下文侧、experimental/timeline 可选提及）
  重点包：`context/agent-instructions`、`context/time-context`、`context/file-reference`、`context/session-reference`、`context/harness-dev-context`、`context/tmux-context`。覆盖：AGENTS.md 注入、时间与 tmux 运行时上下文、引用文法、注入而不唤醒的语义。

## 第四部分 执行与工具能力

- `09-shell-subprocess.md` **第9章 Shell、子进程与终端**（shell/ 10、subprocess/ 3、terminal/ 2）
  重点包：`shell/shell`、`shell/bash-local`、`shell/bash-sandbox`、`shell/tool-bash`、`shell/tool-bash-persistent`、`subprocess/subprocess`、`terminal/terminal`。覆盖：request/spec 两段式、流式输出与截断、持久 shell 会话、PTY、Windows 路径。

- `10-sandbox-ssh.md` **第10章 沙箱、SSH 与远程执行世界**（sandbox/ 4、ssh/ 5）
  重点包：`sandbox/sandbox`、`sandbox/sandbox-local`、`sandbox/sandbox-policy`、`ssh/ssh`、`ssh/fs-ssh`、`ssh/subprocess-ssh`。覆盖：进程约束三后端、策略决策、host-key 校验、把 fs/subprocess/sandbox 三个 provider 一起搬到远端。

- `11-fs-lsp.md` **第11章 文件系统与语言服务**（fs/ 8、lsp/ 3）
  重点包：`fs/fs`、`fs/fs-local`、`fs/fs-patch`、`fs/tool-fs`、`fs/tool-fs-search`、`fs/tool-str-replace-editor`、`lsp/lsp`、`lsp/lsp-stdio`、`lsp/tool-lsp`。覆盖：路径与观察策略、补丁格式、ripgrep 搜索、编辑器工具、LSP 生命周期。

- `12-web-skill-mcp.md` **第12章 外部信息与外部工具**（web/ 5、skill/ 5、mcp/ 4、connector/ 9、document/ 2）
  重点包：`web/web`、`web/tool-web`、`web/web-fetch-http`、`web/web-search-deepseek`、`skill/skill`、`skill/skill-filesystem`、`mcp/mcp-client`、`mcp/mcp-manager`、`document/office-kit`。覆盖：搜索/抓取 provider、技能目录与按需加载、MCP 工具桥接、第三方连接器如何复用既有能力、Office 渲染。

- `13-ptc-workflow.md` **第13章 PTC 代码执行与 workflow**（ptc-runtime/ 2、workflow/ 3、experimental/webworker-runtime 可选）
  重点包：`ptc-runtime/ptc-runtime`、`ptc-runtime/ptc-runtime-node`、`workflow/workflow`、`workflow/tool-workflow`、`workflow/workflow-ptc`。覆盖：把工具变成程序里的函数、执行沙箱、workflow 脚本编排、子代理 fan-out。

## 第五部分 会话数据面

- `14-session-plane.md` **第14章 会话持久化与投影**（session/ 23 里除 message-quotes 外全部）
  重点包：`session/session-persistence`、`session/session-persistence-jsonl`、`session/session-persistence-sqlite`、`session/session-projection`、`session/session-format`、`session/working-directory`、迁移链 v0→v4。覆盖：持久化接缝、代际文件命名、格式迁移、投影注册、缓存、标题生成、统计、checkpoint 策略。

- `15-session-query-storage.md` **第15章 检索、存储与附件**（session-query/ 4、storage/ 4、attachment/ 2、spill/ 3、workspace/ 1、deliverables/ 3）
  重点包：`session-query/session-query`、`session-query/session-query-sqlite`、`storage/storage`、`attachment/attachment-local`、`spill/spill-policy`、`deliverables/workspace-changes`。覆盖：全文检索、导出、非会话存储、内容寻址附件、输出溢出、工作区变更记录。

## 第六部分 代理与编排

- `16-subagent-team.md` **第16章 子代理、团队与后台任务**（subagent/ 9、team/ 2、jobs/ 3、experimental/ralph 系列可选）
  重点包：`subagent/subagent`、`subagent/tool-subagent`、`subagent/subagent-fork-in-process`、`subagent/subagent-spawn-in-process`、`team/agent-team`、`jobs/jobs`、`jobs/jobs-local`。覆盖：provider 注册、递归深度与并发、树成员关系、任务板、后台作业生命周期。

- `17-goal-schedule-plan.md` **第17章 长程自治：goal、schedule、plan、todo、guard、compaction**（goal/ 4、schedule/ 2、plan/ 1、todo/ 1、guard/ 2、compaction/ 5、preset/ 3）
  重点包：`goal/goal`、`goal/goal-round-driver`、`compaction/compaction-basic`、`compaction/compaction-tool-result-pruner`、`preset/agent-preset`。覆盖：目标轮次与激活、定时提醒、计划模式、待办提醒、循环防护、压缩策略与预算、会话级 agent 组合。

## 第七部分 人机交互与安全

- `18-interaction.md` **第18章 人机交互面**（interaction/ 6、account/ 2、credentials/ 3、settings/ 1、feedback/ 2、identity/ 1）
  重点包：`interaction/user-approval`、`interaction/permission-presets`、`interaction/tool-ask-user`、`interaction/commands`、`credentials/credentials`、`credentials/credentials-local`、`account/deepseek-account`。覆盖：审批流水线、权限预设、命令面板、凭据引用与解析、登录、设置存储。

## 第八部分 通信与界面

- `19-typert-api.md` **第19章 Typert 类型图与 Remote API**（typert/ 4、api/ 9）
  重点包：`typert/protocol`、`typert/generator`、`typert/registry`、`api/gateway`、`api/session-controller`、`api/remotes`、`api/remote-access`。覆盖：类型图生成、服务方法如何变成 RPC、Host/Client 双侧、鉴权与访问分级、流式事件通道。

- `20-sdk-acp.md` **第20章 对外接口：SDK 与 ACP**（sdk/ 3、acp/ 1）
  重点包：`sdk/protocol`、`sdk/server`、`sdk/client`、`acp/acp`。覆盖：JSON-RPC 协议、进程生命周期、事件投影、ACP 自动化服务器。

- `21-host-boot.md` **第21章 Host 服务、启动与插件管理**（host/ 11、boot/ 6、bundle/ 6、shared-texture/ 1）
  重点包：`boot/app-boot`、`boot/plugin-manager`、`boot/hmr`、`host/webserver`、`host/frontend-static`、`bundle/base`、`bundle/web-app`、`bundle/sdk-minimal`。覆盖：Loader 启动序列、profile/patch 展开、插件增删、Web 服务器与静态资源、bundle 分层。

- `22-client.md` **第22章 Web 客户端**（client/ 80）
  覆盖：`client/web` boot kernel、modules、connection、resources、store、ui-slots/renderer、ui-conversation/chat、ui-tool/trajectory、sidebar 系、settings 系、其他 70 个 ui 包（表格逐个点名一句话）。重点展开 8–10 个，其余表格覆盖。

## 第九部分 扩展与实验

- `23-experimental.md` **第23章 实验性能力全景**（experimental/ 79）
  覆盖：实验状态政策、按主题分簇（浏览器/电脑使用、IM、forge、liveshare、inspector、语音、worktree、hook 协议、Ralph…），每包一句话 + 代表包展开 3–4 个。

## 第十部分 仓库其余部分与学习路径

- `24-other-areas.md` **第24章 仓库的其他部分：apps、python、native、scripts、benchmarks**（无 packages 包）
  覆盖：apps/cli|web|desktop|desktop-host|desktop-publisher、python SDK 与 runtime、native addon、scripts 378 个校验脚本的分类、benchmarks 性能门、snapshots 回放。

- `25-learning-path.md` **第25章 学习路线与动手练习**（无包）
  覆盖：三条阅读路线、按需检索源码的方法（事件名→文件、ctx key→服务）、10 个渐进练习、常见困惑问答、如何 safe 地改一个插件。

- `26-appendix-index.md` **第26章 附录：全包索引**（419 个包逐个一行）
  覆盖：按分组列出每个包的 `包名 | ctx key | 源码行数 | 职责`，并附全书章节定位。

- `27-appendix-events.md` **第27章 附录：事件与 ctx key 速查**（无包）
  覆盖：session 事件族、agent 事件族、capability 事件族、全部 ctx 服务键、关键配置文件（cordis.yml、profile、settings）速查。
