# 第27章 附录：事件与 ctx 键速查

## 速查表的来源

两张表都取自生成物，不是手抄：

- **事件表**来自 `docs/event-producer-consumer.md` 的生成区段，那里记录了每个 harness 自有事件的派发模式、声明位置、派发者与监听者。本章只保留“事件名 + 派发模式”，需要知道谁发谁收时查原文。
- **ctx 键表**来自 `whitepaper/tools/extract-facts.mjs` 对每个包源码的静态扫描（Cordis `Context` 接口的声明合并），因此只覆盖“谁声明了这个服务键”。

## 事件的五个域

在查表之前，先按域定位。dsh 的 112 个自有事件分成五组：

| 域 | 代表 | 意义 | 落盘 |
|---|---|---|---|
| 会话事件 | `session/event` 里承载的 `turn/*`、`step/*`、`user/message` 等 | 持久事实，重启后仍在 | 是 |
| agent 事件 | `agent/*`（11 个） | 活体 Agent 的观察与拦截 | 否 |
| 能力事件 | `fs/*`、`tools/*`、`llm/*`、`system-prompt/*`、`approval/*`、`user-questions/*` | 挂在接缝上的策略与适配 | 否 |
| 宿主事件 | `webserver/*`、`plugin-manager/*`、`hmr/*`、`api-session/*` | Host 与插件管理 | 否 |
| 领域事件 | `goal/*`、`schedule/*`、`workspace/*`、`credentials/*`、`feedback/*` 等 | 各业务域的状态变更通知 | 否（域内另有持久记录） |

## ctx 键概况

<!-- BEGIN appendix-ctx-summary -->
- 声明的 `ctx` 服务键共 **166** 个。
- 其中 **6** 个键被多个包声明（意义是声明合并，通常定义侧与消费侧各一份）。
- 单包独占的键 **160** 个。

| 被多个包声明的键 | 声明者 |
|---|---|
| `remote` | api/gateway、api/remotes |
| `jobs` | api/job-controller、jobs/jobs |
| `sessions` | api/session-controller、core/session |
| `actionCards` | client/ui-action-cards、interaction/action-cards |
| `cordisInspect` | extensions/cordis-client-runner、extensions/cordis-host-runner |
| `dynamicCordisRunner` | extensions/cordis-client-runner、extensions/cordis-host-runner |
<!-- END appendix-ctx-summary -->

## 派发模式分布

| 模式 | 数量 | 含义 | 典型事件 |
|---|---|---|---|
| `emit` | 76 | 不等待，纯通知 | `session/event`、`agent/status`、`goal/changed` |
| `waterfall` | 24 | 环绕式拦截，需调 `next()` | `agent/pre-step`、`tools/execute`、`llm/stream`、`approval/request` |
| `parallel` | 9 | 并行广播，等全部完成 | `session/flush`、`feedback/committed`、`plugin-manager/operation` |
| `serial` | 2 | 顺序等待，首个 bail 停止 | `agent/created`、`agent/turn-stopping` |
| `bail` | 1 | 同步顺序，首个非空值即停 | `webserver/authorize` |

分布本身就是设计证据：绝大多数事件是纯通知（`emit`），只有一小撮承担拦截责任（`waterfall`）。这也解释了为什么“加一个监听器”通常不会影响性能，而“加一个 waterfall 监听器却不调 `next()`”会直接改变产品行为。

## 全部事件

| 事件 | 模式 |
|---|---|
| `agent/assistant-stream` | `emit` |
| `agent/created` | `serial` |
| `agent/disposed` | `emit` |
| `agent/error` | `emit` |
| `agent/inbox/claimed` | `emit` |
| `agent/inbox/discarded` | `emit` |
| `agent/inbox/inserted` | `emit` |
| `agent/pre-step` | `waterfall` |
| `agent/request-error` | `waterfall` |
| `agent/status` | `emit` |
| `agent/turn-stopping` | `serial` |
| `im/activity` | `emit` |
| `im/before-send` | `waterfall` |
| `im/button` | `emit` |
| `im/check` | `emit` |
| `im/message` | `waterfall` |
| `im/reaction` | `emit` |
| `im/select` | `emit` |
| `im/session/created` | `emit` |
| `im/session/reset` | `emit` |
| `im/stored` | `emit` |
| `cordis/dynamic-package` | `emit` |
| `cordis/dynamic-retract` | `emit` |
| `cordis/inspect-query` | `emit` |
| `cordis/inspect-query-resolved` | `emit` |
| `cordis/request-run` | `emit` |
| `cordis/request-run-resolved` | `emit` |
| `tools/change` | `emit` |
| `tools/execute` | `waterfall` |
| `tools/post-execute` | `waterfall` |
| `tools/pre-execute` | `waterfall` |
| `tools/ptc-dispatch-log` | `waterfall` |
| `tools/result` | `emit` |
| `workflow/agent-end` | `emit` |
| `workflow/agent-start` | `emit` |
| `workflow/end` | `emit` |
| `workflow/log` | `emit` |
| `workflow/phase` | `emit` |
| `workflow/start` | `emit` |
| `api-session/activity` | `emit` |
| `api-session/added` | `emit` |
| `api-session/error` | `emit` |
| `api-session/removed` | `emit` |
| `api-session/status` | `emit` |
| `plugin-manager/changed` | `emit` |
| `plugin-manager/install-log` | `emit` |
| `plugin-manager/install-state` | `emit` |
| `plugin-manager/operation` | `parallel` |
| `plugin-manager/update-state` | `emit` |
| `webserver/authorize` | `bail` |
| `webserver/entry-url` | `emit` |
| `webserver/index-inject` | `emit` |
| `webserver/request` | `waterfall` |
| `webserver/upgrade` | `waterfall` |
| `fs/delete-intent` | `waterfall` |
| `fs/edit-intent` | `waterfall` |
| `fs/observed` | `emit` |
| `fs/write-intent` | `waterfall` |
| `session/created` | `emit` |
| `session/disposed` | `emit` |
| `session/event` | `emit` |
| `session/flush` | `parallel` |
| `subagent/end` | `emit` |
| `subagent/provider-added` | `emit` |
| `subagent/provider-removed` | `emit` |
| `subagent/start` | `emit` |
| `workspace/session-activity` | `waterfall` |
| `workspace/session-archived` | `parallel` |
| `workspace/session-stop` | `parallel` |
| `workspace/session-unarchiving` | `parallel` |
| `deepseek-account/model-sign-in-required` | `emit` |
| `deepseek-account/session-expired` | `emit` |
| `deepseek-account/signed-out` | `emit` |
| `llm/adapters-updated` | `emit` |
| `llm/models-updated` | `emit` |
| `llm/stream` | `waterfall` |
| `credentials/record-updated` | `emit` |
| `credentials/reference-updated` | `emit` |
| `forge/providers-changed` | `parallel` |
| `forge/review-changed` | `parallel` |
| `goal/activation-changed` | `emit` |
| `goal/changed` | `emit` |
| `hmr/change` | `emit` |
| `hmr/reload` | `emit` |
| `schedule/changed` | `emit` |
| `schedule/resolve-agent` | `waterfall` |
| `system-prompt/assemble` | `waterfall` |
| `system-prompt/change` | `emit` |
| `timeline/installation` | `emit` |
| `timeline/priority` | `emit` |
| `agent-loop/config-start-failed` | `emit` |
| `agent-preset/selected` | `emit` |
| `app-boot/config-reload` | `emit` |
| `approval/request` | `waterfall` |
| `authorization/settled` | `emit` |
| `commands/change` | `emit` |
| `compaction/summary-error` | `waterfall` |
| `connection/request` | `waterfall` |
| `domain/changed` | `emit` |
| `environments/change` | `emit` |
| `feedback/committed` | `parallel` |
| `llm-pi-ai/request-headers` | `waterfall` |
| `mcp-manager/status` | `parallel` |
| `permission-presets/catalog-changed` | `emit` |
| `plugin-market/changed` | `emit` |
| `session-telemetry/record` | `waterfall` |
| `settings/document-updated` | `emit` |
| `skills/change` | `emit` |
| `user-questions/request` | `waterfall` |
| `web/providers-changed` | `emit` |
| `working-directory/access` | `waterfall` |
| `worktree/cleanup` | `emit` |

## 全部 ctx 服务键

`ctx.<key>` 是服务在上下文里的名字。下表列出每个键由哪些包声明（多个包说明做了声明合并，通常是定义侧 + 消费侧）。

| ctx key | 声明该键的包 |
|---|---|
| `accountSignIn` | client/ui-settings-account |
| `accountUi` | client/ui-settings-account |
| `actionCards` | client/ui-action-cards<br>interaction/action-cards |
| `agentDefaultModel` | core/agent-default-model |
| `agentLoop` | core/agent-loop |
| `agentPresets` | preset/agent-preset-registry |
| `agentTeams` | team/agent-team |
| `agents` | core/agent |
| `approval` | interaction/user-approval |
| `attachments` | attachment/attachment |
| `authorization` | credentials/authorization |
| `browserUse` | browser-use/browser-use |
| `chatFileMentions` | client/ui-chat |
| `claudeCodeMods` | experimental/claude-code-mods |
| `cliAccounts` | connector/cli-account |
| `clientModules` | client/modules |
| `commandUi` | client/ui-commands |
| `commands` | interaction/commands |
| `compaction` | compaction/compaction |
| `computerUse` | computer-use/computer-use |
| `config` | client/config |
| `configEditor` | boot/config-editor |
| `configForms` | client/ui-settings |
| `connection` | client/connection |
| `connectorAccounts` | client/ui-connector-account |
| `connectors` | experimental/client-ui-connectors |
| `conversation` | client/ui-conversation |
| `cordisInspect` | extensions/cordis-client-runner<br>extensions/cordis-host-runner |
| `cotTranslation` | experimental/client-ui-cot-translation |
| `credentials` | credentials/credentials |
| `credentialsController` | api/settings-controller |
| `cuaAccess` | experimental/cua |
| `cuaPrograms` | experimental/cua |
| `deepseekAccount` | account/deepseek-account |
| `deepseekAuth` | account/deepseek-auth |
| `deepseekChatImport` | experimental/deepseek-chat-import |
| `deepseekLlmApiExtensions` | llm/deepseek-llm-api-extensions |
| `desktopFrameReceiver` | shared-texture/shared-texture |
| `directoryPicker` | host/directory-picker |
| `directoryPickerController` | api/workspace-controller |
| `documentPreviews` | client/ui-sidebar-documentpreview |
| `dynamicCordisRunner` | extensions/cordis-client-runner<br>extensions/cordis-host-runner |
| `environments` | experimental/environment |
| `feedbackUi` | client/ui-message-feedback |
| `fileDrag` | client/ui-file-drag |
| `fileReferences` | context/file-reference |
| `fileUpload` | client/file-upload |
| `fileUploads` | client/file-upload |
| `forge` | experimental/forge |
| `forgeChanges` | experimental/client-ui-forge |
| `forgePanel` | experimental/client-ui-forge |
| `forgeSession` | experimental/forge-session |
| `frameForwarding` | experimental/frame-forwarding |
| `fs` | fs/fs |
| `goals` | goal/goal |
| `headlessStartup` | bundle/headless |
| `hmr` | boot/hmr |
| `im` | experimental/im |
| `inputTriggers` | client/ui-input-trigger |
| `inspector` | experimental/inspector |
| `jobController` | api/job-controller |
| `jobs` | api/job-controller<br>jobs/jobs |
| `layout` | client/ui-layout |
| `liveshareShares` | experimental/liveshare |
| `llm` | llm/llm |
| `locale` | client/locale |
| `lsp` | lsp/lsp |
| `mcpAccounts` | mcp/mcp-account |
| `mcpClientHost` | mcp/mcp-client |
| `mcpManager` | mcp/mcp-manager |
| `mcpResources` | mcp/mcp-resources |
| `messageFeedback` | feedback/message-feedback |
| `modelDirectories` | client/ui-model-selection |
| `modules` | client/modules |
| `officeKit` | document/office-kit |
| `otel` | telemetry/otel |
| `permissionPresets` | interaction/permission-presets |
| `piAiProviders` | llm/llm-pi-ai |
| `planMode` | plan/plan-mode |
| `pluginChanges` | client/ui-plugin-manager |
| `pluginManager` | boot/plugin-manager |
| `pluginMarket` | boot/plugin-market |
| `pluginPackages` | boot/app-boot |
| `pluginRecommendations` | extensions/plugin-recommendations |
| `pluginRegistryProbe` | client/ui-plugin-manager |
| `productAnalytics` | client/product-analytics |
| `productTelemetry` | host/product-telemetry-otel |
| `profileContext` | boot/app-boot |
| `ptcRuntime` | ptc-runtime/ptc-runtime |
| `readAloud` | experimental/read-aloud |
| `remote` | api/gateway<br>api/remotes |
| `remoteAccess` | api/remote-access |
| `remoteConnection` | client/remote-connection |
| `resources` | client/resources |
| `sandbox` | sandbox/sandbox |
| `sandboxPolicy` | sandbox/sandbox-policy |
| `schedule` | schedule/schedule |
| `scriptRealms` | client/script-realm |
| `sessionController` | api/session-controller |
| `sessionFeedback` | feedback/command-feedback |
| `sessionFileReferences` | api/session-controller |
| `sessionLogDeepSeek` | session/session-log-deepseek |
| `sessionLogDownload` | session-query/session-log-export |
| `sessionPersistence` | session/session-persistence |
| `sessionProjectionCache` | session/session-projection-cache |
| `sessionProjections` | session/session-projection |
| `sessionQuery` | session-query/session-query |
| `sessionReferenceResolver` | context/session-reference |
| `sessionSkillCatalog` | api/session-controller |
| `sessionStatus` | client/ui-session-status |
| `sessionTelemetry` | session/session-telemetry |
| `sessionTitle` | session/session-title |
| `sessions` | api/session-controller<br>core/session |
| `settings` | settings/settings |
| `settingsController` | api/settings-controller |
| `settingsSchema` | client/ui-settings |
| `sharedTexture` | shared-texture/shared-texture |
| `shell` | shell/shell |
| `shellEnv` | shell/shell-env |
| `shortcuts` | client/shortcuts |
| `sidebarRight` | client/ui-sidebar-right |
| `sidebarRightTabs` | client/ui-sidebar-right |
| `skills` | skill/skill |
| `slots` | client/ui-renderer |
| `speechController` | experimental/api-speech-to-text |
| `speechToText` | experimental/speech-to-text |
| `spillStore` | spill/spill |
| `ssh` | ssh/ssh |
| `storage` | storage/storage |
| `storageDomain` | storage/storage-domain |
| `subagentModelSelection` | subagent/tool-subagent |
| `subagents` | subagent/subagent |
| `subprocess` | subprocess/subprocess |
| `systemPrompt` | core/system-prompt |
| `terminalController` | api/terminal-controller |
| `terminals` | terminal/terminal |
| `textToSpeech` | experimental/text-to-speech |
| `theme` | client/ui-theme |
| `timeline` | experimental/timeline |
| `tokenMeter` | llm/token-meter |
| `toolResultPruner` | compaction/compaction-tool-result-pruner |
| `tools` | core/tools |
| `translator` | experimental/translator |
| `typert` | typert/protocol |
| `typertGateway` | api/gateway |
| `uiConversation` | client/ui-conversation |
| `uiRenderer` | client/ui-renderer |
| `uiResponsive` | client/ui-responsive |
| `uiSession` | client/ui-session |
| `uiWorkspace` | client/ui-workspace |
| `upstreamSkills` | connector/upstream-skills |
| `userQuestionPanels` | client/ui-tool |
| `userQuestions` | interaction/user-questions |
| `web` | web/web |
| `webApp` | bundle/web-app |
| `webServer` | host/webserver |
| `webTerminals` | api/terminal-controller |
| `webhookRuntime` | experimental/webhook |
| `workflowEngine` | workflow/workflow |
| `workingDirectory` | session/working-directory |
| `workspaceChanges` | deliverables/workspace-changes |
| `workspaceController` | api/workspace-controller |
| `workspaceFiles` | api/workspace-files |
| `workspaceRegistry` | workspace/workspace |
| `workspaces` | api/workspace-controller |
| `worktrees` | experimental/worktree |

## 常见查询示例

| 我想知道 | 查哪里 |
|---|---|
| 谁发出了 `agent/pre-step` | 事件表找到模式后，回 `docs/event-producer-consumer.md` 看 Dispatchers 列 |
| 某个工具的执行经过哪些拦截 | 查 `tools/pre-execute`、`tools/execute`、`tools/post-execute` 三个 waterfall 的监听者列表 |
| 某个服务键属于哪个包 | 上面的 ctx 表 |
| 某个包的配置字段 | `docs/config-catalog.md`，按插件名检索 |
| 某个包依赖谁、被谁依赖 | `docs/module-graph.md` |
| 某个能力有哪三件套 | `docs/capability-seams.md` |
| 某个工具对模型说了什么 | `docs/tool-catalog.md` |
| 某个持久化事件有哪些字段 | `docs/persistence-catalog.md` |

## 两张表的边界

- 事件表只覆盖 harness **自有**事件（本仓库声明的），不含第三方插件或 Cordis 框架自身的事件；
- ctx 表只覆盖**静态声明**的服务键，不含运行时通过 `ctx.get('name')` 读取的可选服务，也不含客户端侧的槽位键（那是另一套机制，见第22章）；
- 两张表都会随源码漂移，重新生成的方式在第0章与第26章说明。
