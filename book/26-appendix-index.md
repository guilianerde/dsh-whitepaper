# 第26章 附录：全包索引

## 索引说明

这张表把 `packages/` 下全部 419 个包逐个列出：包目录、npm 包名、它声明的 `ctx` 服务键、`src/` 源码行数、官方一句话职责。同一组内的包按目录名排序。

使用方式：先查下面的分组总览定位到组，再到“本书讲解位置”列找到该组的章节；想按包查时，直接在下文按分组排布的全包表中检索包目录或 `ctx` 键。标 `—` 的 ctx key 表示该包不注册服务（通常是 provider、消费者、补丁层或纯类型包）。

## 分组与章节对照

<!-- BEGIN appendix-overview -->
| 分组 | 包数 | 总源码行 | 本书讲解位置 |
|---|---|---|---|
| `account/` | 2 | 1947 | 第18章 |
| `acp/` | 1 | 1786 | 第20章 |
| `api/` | 9 | 25012 | 第19章 |
| `attachment/` | 2 | 2339 | 第15章 |
| `boot/` | 6 | 14323 | 第21章 |
| `browser-use/` | 1 | 65 | 第23章 |
| `bundle/` | 6 | 1534 | 第21章 |
| `client/` | 80 | 196669 | 第22章 |
| `compaction/` | 5 | 2920 | 第17章 |
| `computer-use/` | 1 | 65 | 第23章 |
| `connector/` | 9 | 5360 | 第12章 |
| `context/` | 7 | 4565 | 第8章 |
| `core/` | 10 | 15701 | 第4–6章 |
| `credentials/` | 3 | 1956 | 第18章 |
| `deliverables/` | 3 | 1478 | 第15章 |
| `document/` | 2 | 2713 | 第12章 |
| `experimental/` | 79 | 169027 | 第23章 |
| `extensions/` | 6 | 31496 | 第28章 |
| `feedback/` | 2 | 687 | 第18章 |
| `fs/` | 8 | 7449 | 第11章 |
| `goal/` | 4 | 2502 | 第17章 |
| `guard/` | 2 | 326 | 第17章 |
| `host/` | 11 | 5273 | 第21章 |
| `identity/` | 1 | 100 | 第28章 |
| `interaction/` | 6 | 3760 | 第18章 |
| `jobs/` | 3 | 2476 | 第16章 |
| `llm/` | 9 | 16143 | 第7章 |
| `lsp/` | 3 | 2516 | 第11章 |
| `mcp/` | 4 | 5267 | 第12章 |
| `plan/` | 1 | 617 | 第17章 |
| `preset/` | 3 | 1193 | 第17章 |
| `ptc-runtime/` | 2 | 4520 | 第13章 |
| `sandbox/` | 4 | 3976 | 第10章 |
| `schedule/` | 2 | 4283 | 第17章 |
| `sdk/` | 3 | 3314 | 第20章 |
| `session/` | 23 | 23344 | 第14章 |
| `session-query/` | 4 | 6305 | 第15章 |
| `settings/` | 1 | 704 | 第18章 |
| `shared-texture/` | 1 | 176 | 第28章 |
| `shell/` | 10 | 4896 | 第9章 |
| `skill/` | 5 | 2946 | 第12章 |
| `spill/` | 3 | 1211 | 第15章 |
| `ssh/` | 5 | 2080 | 第10章 |
| `storage/` | 4 | 2634 | 第15章 |
| `subagent/` | 9 | 10457 | 第16章 |
| `subprocess/` | 3 | 6910 | 第9章 |
| `team/` | 2 | 1373 | 第16章 |
| `telemetry/` | 1 | 553 | 第28章 |
| `terminal/` | 2 | 2063 | 第9章 |
| `test-support/` | 8 | 12014 | 第28章 |
| `todo/` | 1 | 493 | 第17章 |
| `typert/` | 4 | 10891 | 第19章 |
| `util/` | 24 | 8555 | 第28章 |
| `web/` | 5 | 3980 | 第12章 |
| `workflow/` | 3 | 2373 | 第13章 |
| `workspace/` | 1 | 1475 | 第15章 |
<!-- END appendix-overview -->

## 全部包

<!-- BEGIN appendix-detail -->
### account/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `deepseek-account` | `@deepseek-ai/dsh-deepseek-account` | deepseekAccount | 1575 | Sign in to DeepSeek and manage account credentials and notifications |
| `deepseek-auth` | `@deepseek-ai/dsh-deepseek-auth` | deepseekAuth | 372 | DeepSeek request authentication (ctx.deepseekAuth): choose between the API key and the account sign-in for one |

### acp/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `acp` | `@deepseek-ai/dsh-acp` | — | 1786 | Automation-only Agent Client Protocol server for driving DeepSeek Harness agents over JSON-RPC stdio |

### api/ — 9 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `gateway` | `@deepseek-ai/dsh-api-gateway` | remote, typertGateway | 5739 | Typert Remote Host dispatcher and Client API endpoint |
| `job-controller` | `@deepseek-ai/dsh-api-job-controller` | jobController, jobs | 997 | Job Remote observation stream and the reference-counted client job-output service |
| `remote-access` | `@deepseek-ai/dsh-api-remote-access` | remoteAccess | 1073 | Method-level Remote access control for non-owner Peers and the per-Peer access snapshot |
| `remotes` | `@deepseek-ai/dsh-api-remotes` | remote | 479 | Remote BFF assembly for application-selected Host capabilities |
| `session-controller` | `@deepseek-ai/dsh-api-session-controller` | sessionController, sessionFileReferences, sessionSkillCatalog, sessions | 9729 | Session Remote commands, cold reads, and live control transport |
| `settings-controller` | `@deepseek-ai/dsh-api-settings-controller` | credentialsController, settingsController | 461 | Remote owner for the configuration surfaces over the settings-domain seams |
| `terminal-controller` | `@deepseek-ai/dsh-api-terminal-controller` | terminalController, webTerminals | 2857 | Session-owned interactive terminals with shell discovery, screen recovery and typed Remote control |
| `workspace-controller` | `@deepseek-ai/dsh-api-workspace-controller` | directoryPickerController, workspaceController, workspaces | 1963 | Workspace Remote commands and reconnect-safe state transport |
| `workspace-files` | `@deepseek-ai/dsh-api-workspace-files` | workspaceFiles | 1714 | Workspace file service and Client resource provider: bounded reads, directory listing, and live metadata over  |

### attachment/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `attachment` | `@deepseek-ai/dsh-attachment` | attachments | 717 | Durable immutable attachment storage seam for the DeepSeek Harness |
| `attachment-local` | `@deepseek-ai/dsh-attachment-local` | — | 1622 | Private content-addressed DSH_HOME attachment storage |

### boot/ — 6 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `app-boot` | `@deepseek-ai/dsh-app-boot` | pluginPackages, profileContext | 5647 | Shared boot glue for the app bins: .env loading, fail-loud Loader guards, snapshot-aware config resolution, an |
| `cmdline` | `@deepseek-ai/dsh-cmdline` | — | 239 | Immutable command-line handoff from a dsh launcher to any app plugin that injects cmdlineArgs |
| `config-editor` | `@deepseek-ai/dsh-config-editor` | configEditor | 291 | Persist plugin configuration through profile patches and Loader reconciliation |
| `hmr` | `@deepseek-ai/dsh-hmr` | hmr | 1747 | Coordinated module and profile configuration hot reload |
| `plugin-manager` | `@deepseek-ai/dsh-plugin-manager` | pluginManager | 4338 | Current-profile plugin and bundle management shared by dsh CLI, Web and agent tools |
| `plugin-market` | `@deepseek-ai/dsh-plugin-market` | pluginMarket | 2061 | Configured plugin market indexes for the Web Discover page and the plugin_market agent tool |

### browser-use/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `browser-use` | `@deepseek-ai/dsh-browser-use` | browserUse | 65 | Exclusive named browser-use provider registration |

### bundle/ — 6 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `acp-app` | `@deepseek-ai/dsh-acp-app` | — | 48 | The dsh ACP profile bundle: automation-only JSON-RPC stdio and process lifecycle over dsh-base |
| `base` | `@deepseek-ai/dsh-base` | — | 9 | The shared dsh core as a profile bundle: the first patch layer of base-backed profiles, inserting core rows ov |
| `headless` | `@deepseek-ai/dsh-headless` | headlessStartup | 978 | The dsh one-shot bundle: a direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer |
| `sdk-app` | `@deepseek-ai/dsh-sdk-app` | — | 62 | The dsh SDK profile bundle: stdio JSON-RPC serving and process lifecycle over dsh-base |
| `sdk-minimal` | `@deepseek-ai/dsh-sdk-minimal` | — | 9 | The standalone minimal SDK profile bundle: JSON-RPC, one DeepSeek adapter, persistent shell, and JSONL session |
| `web-app` | `@deepseek-ai/dsh-web-app` | webApp | 428 | The dsh browser-surface bundle: the web patch layer over dsh-base plus the runtime glue plugin (frontend dist  |

### client/ — 80 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `config` | `@deepseek-ai/dsh-client-config` | config | 59 | Types of browser-synced plugin configuration |
| `connection` | `@deepseek-ai/dsh-client-connection` | connection | 2312 | Authenticated RPC transport and generation lifecycle |
| `file-upload` | `@deepseek-ai/dsh-client-file-upload` | fileUpload, fileUploads | 975 | Agent-scoped browser file upload, streaming intake, and staged receipt service |
| `hmr` | `@deepseek-ai/dsh-client-hmr` | — | 387 | Web client graph and rebuilt-bundle delivery over an authenticated Remote stream |
| `locale` | `@deepseek-ai/dsh-client-locale` | locale | 1280 | Locale plugin: Host-backed preference, extensible language catalog, browser fallback, and typed built-in dicti |
| `modules` | `@deepseek-ai/dsh-client-modules` | clientModules, modules | 3886 | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, |
| `product-analytics` | `@deepseek-ai/dsh-client-product-analytics` | productAnalytics | 495 | Desktop product event collection and authenticated Host reporting |
| `remote-connection` | `@deepseek-ai/dsh-client-remote-connection` | remoteConnection | 3370 | QR login, private login links, and owner-approved browser pairing |
| `resources` | `@deepseek-ai/dsh-client-resources` | resources | 371 | Unified client resource model: protocol-registered providers turn URL addresses into live values, consumed thr |
| `script-realm` | `@deepseek-ai/dsh-client-script-realm` | scriptRealms | 143 | Direct-reference script environments and Cordis-owned provider registration |
| `script-realm-iframe` | `@deepseek-ai/dsh-client-script-realm-iframe` | — | 189 | Optional iframe ScriptRealm provider |
| `shortcuts` | `@deepseek-ai/dsh-client-shortcuts` | shortcuts | 1255 | Application keyboard command registry and physical-key routing |
| `store` | `@deepseek-ai/dsh-client-store` | — | 427 | React-free observable and snapshot-store contracts with the shared Zustand/Immer engine |
| `ui-account-notifications` | `@deepseek-ai/dsh-client-ui-account-notifications` | — | 583 | Display account notifications and refresh localized content |
| `ui-action-cards` | `@deepseek-ai/dsh-client-ui-action-cards` | actionCards | 501 | Action cards below completed answers: the shared card frame, kind bodies and the layer that hides the answer b |
| `ui-agent-preset` | `@deepseek-ai/dsh-client-ui-agent-preset` | — | 2509 | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `ui-agent-team` | `@deepseek-ai/dsh-client-ui-agent-team` | — | 895 | Web shared task board for a subagent tree |
| `ui-approval` | `@deepseek-ai/dsh-client-ui-approval` | — | 653 | Approval composer takeover over the scoped Remote Event waterfall |
| `ui-attachment` | `@deepseek-ai/dsh-client-ui-attachment` | — | 957 | Dynamic attachment presentation plugin for conversation input, message-image, and trajectory image slots |
| `ui-brand-official` | `@deepseek-ai/dsh-client-ui-brand-official` | — | 462 | Official DeepSeek Harness brand artwork and click-triggered home background |
| `ui-chat` | `@deepseek-ai/dsh-client-ui-chat` | chatFileMentions | 17355 | Chat Conversation target, node definitions, renderers, and details surface |
| `ui-commands` | `@deepseek-ai/dsh-client-ui-commands` | commandUi | 1855 | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `ui-connector-account` | `@deepseek-ai/dsh-client-ui-connector-account` | connectorAccounts | 960 | Connector account surfaces: the Host registry CLI app plugins and MCP connectors register their accounts with, |
| `ui-context-menu` | `@deepseek-ai/dsh-client-ui-context-menu` | — | 817 | Typed, plugin-extensible context menus with captured targets and shared Web presentation |
| `ui-conversation` | `@deepseek-ai/dsh-client-ui-conversation` | conversation, uiConversation | 18636 | Target-neutral Conversation assembly, shell, composer, queue, and view navigation |
| `ui-creation-recommendations` | `@deepseek-ai/dsh-client-ui-creation-recommendations` | — | 603 | Body of the personalized page card: location choice, creation progress, Undo and Restore |
| `ui-deliverables` | `@deepseek-ai/dsh-client-ui-deliverables` | — | 2649 | Changed-files card with per-file comparison tabs, delivery cards, and clickable final-response file references |
| `ui-directory-picker-browse` | `@deepseek-ai/dsh-client-ui-directory-picker-browse` | — | 1300 | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creatio |
| `ui-directory-picker-native` | `@deepseek-ai/dsh-client-ui-directory-picker-native` | — | 121 | Native directory-picker surface: the renderless workspace directory-flow occupant driving the local Desktop or |
| `ui-dockkit` | `@deepseek-ai/dsh-client-ui-dockkit` | — | 4594 | Docking layout kit: split-tree engine with invertible operations, and the React components that render and dri |
| `ui-entry-customization` | `@deepseek-ai/dsh-client-ui-entry-customization` | — | 231 | Customize plugin entries in the left sidebar, conversation views, and right sidebar, and quickly create new pl |
| `ui-file-actions` | `@deepseek-ai/dsh-client-ui-file-actions` | — | 424 | Original-file saving and image clipboard actions for Web and Desktop |
| `ui-file-drag` | `@deepseek-ai/dsh-client-ui-file-drag` | fileDrag | 274 | Application-owned file drag transfers and localized failure feedback |
| `ui-goal` | `@deepseek-ai/dsh-client-ui-goal` | — | 874 | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `ui-input-trigger` | `@deepseek-ai/dsh-client-ui-input-trigger` | inputTriggers | 1853 | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `ui-jobs` | `@deepseek-ai/dsh-client-ui-jobs` | — | 1035 | Session panel background-job list with on-demand streaming record panels |
| `ui-layout` | `@deepseek-ai/dsh-client-ui-layout` | layout | 1113 | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `ui-message-feedback` | `@deepseek-ai/dsh-client-ui-message-feedback` | feedbackUi | 1185 | The Web feedback surface: per-message Like/Dislike in the assistant-message action strip and the feedback dial |
| `ui-model-selection` | `@deepseek-ai/dsh-client-ui-model-selection` | modelDirectories | 1708 | Model selection over the shared model catalog, Session projection, and session.selectModel |
| `ui-open-in-app` | `@deepseek-ai/dsh-client-ui-open-in-app` | — | 1589 | Session application submenus and native opening controls for directories and previewed files |
| `ui-permission-presets` | `@deepseek-ai/dsh-client-ui-permission-presets` | — | 1275 | Permission surfaces: a new-session default in General settings and a current-session /permission popup over th |
| `ui-plan` | `@deepseek-ai/dsh-client-ui-plan` | — | 783 | Plan mode controls, persistent transcript plan cards, and sidebar Markdown previews |
| `ui-plugin-manager` | `@deepseek-ai/dsh-client-ui-plugin-manager` | pluginChanges, pluginRegistryProbe | 8160 | Plugin management for the dsh web client: the sidebar Plugins panel installs, enables, disables, retries, and  |
| `ui-plugin-market` | `@deepseek-ai/dsh-client-ui-plugin-market` | — | 2209 | Discover tab of the dsh web Plugins page: browse configured plugin market indexes and install their bundles |
| `ui-plugin-recommendations` | `@deepseek-ai/dsh-client-ui-plugin-recommendations` | — | 535 | Official plugin card body with catalog text and enabling |
| `ui-primitives` | `@deepseek-ai/dsh-client-ui-primitives` | — | 14325 | Pure React atoms for the dsh web UI: controls, icons, markdown, and JSON inspectors (zero cordis) |
| `ui-reference` | `@deepseek-ai/dsh-client-ui-reference` | — | 871 | Unified Web @file and @session reference source |
| `ui-renderer` | `@deepseek-ai/dsh-client-ui-renderer` | slots, uiRenderer | 3296 | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `ui-responsive` | `@deepseek-ai/dsh-client-ui-responsive` | uiResponsive | 77 | Window media-query answers and mobile-device detection for every Web Client Slot component |
| `ui-schedule` | `@deepseek-ai/dsh-client-ui-schedule` | — | 8413 | Host task management page and Session reminder catalog |
| `ui-secret-mask` | `@deepseek-ai/dsh-client-ui-secret-mask` | — | 914 | Web display masking for recognized credentials in sent user text |
| `ui-session` | `@deepseek-ai/dsh-client-ui-session` | uiSession | 674 | Session Controller adapter for React and session-scoped slots |
| `ui-session-panel` | `@deepseek-ai/dsh-client-ui-session-panel` | — | 1308 | Floating Session panel opened from the Session header, composed of sections that plugins register |
| `ui-session-status` | `@deepseek-ai/dsh-client-ui-session-status` | sessionStatus | 739 | Client Session status table over Host reading records: running state, the effective pending interaction, and r |
| `ui-settings` | `@deepseek-ai/dsh-client-ui-settings` | configForms, settingsSchema | 1122 | Settings domain base plugin: shared configuration forms and the canonical settings slot-type contract |
| `ui-settings-account` | `@deepseek-ai/dsh-client-ui-settings-account` | accountSignIn, accountUi | 3065 | Manage DeepSeek login and open Platform billing pages |
| `ui-settings-agent-loop` | `@deepseek-ai/dsh-client-ui-settings-agent-loop` | — | 314 | Settings page of the agent loop on the dsh web client's Plugins page: the parallel tool-call cap of the agent- |
| `ui-settings-general` | `@deepseek-ai/dsh-client-ui-settings-general` | — | 2340 | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome conten |
| `ui-settings-models` | `@deepseek-ai/dsh-client-ui-settings-models` | — | 6818 | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `ui-settings-session-log` | `@deepseek-ai/dsh-client-ui-settings-session-log` | — | 212 | General settings control for Session-log upload with DeepSeek API requests |
| `ui-settings-shell` | `@deepseek-ai/dsh-client-ui-settings-shell` | — | 352 | Settings page of the shell executor on the dsh web client's Plugins page: the command timeout and the per-stre |
| `ui-settings-subagent` | `@deepseek-ai/dsh-client-ui-settings-subagent` | — | 1350 | Settings page of Subagent delegation on the dsh web client's Plugins page: recursion depth, parallel capacity, |
| `ui-settings-web-search` | `@deepseek-ai/dsh-client-ui-settings-web-search` | — | 1466 | Settings page for web search and fetch on the dsh web client's Plugins page: the Search and Fetch provider men |
| `ui-shortcuts` | `@deepseek-ai/dsh-client-ui-shortcuts` | — | 886 | Keyboard shortcut reference, recording, and local preference editing |
| `ui-sidebar` | `@deepseek-ai/dsh-client-ui-sidebar` | — | 1289 | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `ui-sidebar-browser` | `@deepseek-ai/dsh-client-ui-sidebar-browser` | — | 1814 | Sandboxed Web browser tabs for the right Sidebar |
| `ui-sidebar-documentpreview` | `@deepseek-ai/dsh-client-ui-sidebar-documentpreview` | documentPreviews | 6483 | Extensible Sidebar previews for Office documents, spreadsheets, Markdown, code, images, PDF, HTML, and plain t |
| `ui-sidebar-files` | `@deepseek-ai/dsh-client-ui-sidebar-files` | — | 4058 | The workspace files page and one workspace directory tree per pane beside docked and floating file previews, l |
| `ui-sidebar-right` | `@deepseek-ai/dsh-client-ui-sidebar-right` | sidebarRight, sidebarRightTabs | 4770 | Right Sidebar: the docking surface's session-bound state, its panel and header expand control, and the navigat |
| `ui-sidebar-terminal` | `@deepseek-ai/dsh-client-ui-sidebar-terminal` | — | 1006 | Interactive shell tabs for the right Sidebar |
| `ui-skill` | `@deepseek-ai/dsh-client-ui-skill` | — | 616 | Web skill references and the dedicated skill tool row |
| `ui-slots` | `@deepseek-ai/dsh-client-ui-slots` | — | 2057 | Slot registry pure core: typed ordinary Slots and reusable Component Factories, derived props, Store seats, an |
| `ui-subagent` | `@deepseek-ai/dsh-client-ui-subagent` | — | 2083 | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `ui-theme` | `@deepseek-ai/dsh-client-ui-theme` | theme | 1690 | Theme plugin: Host bootstrap for the pre-plugin palette; ThemeRuntime for light/dark/system state and icon rep |
| `ui-tool` | `@deepseek-ai/dsh-client-ui-tool` | userQuestionPanels | 5526 | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `ui-trajectory` | `@deepseek-ai/dsh-client-ui-trajectory` | — | 11306 | Trajectory event ledger and timing overview with live tool-result inspection |
| `ui-user-questions` | `@deepseek-ai/dsh-client-ui-user-questions` | — | 2510 | Web ask_user_question composer takeover and plan-review presentation UI |
| `ui-workflow-run` | `@deepseek-ai/dsh-client-ui-workflow-run` | — | 921 | Durable workflow-run Conversation Node and nested member disclosure for dsh web |
| `ui-workspace` | `@deepseek-ai/dsh-client-ui-workspace` | uiWorkspace | 7240 | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |
| `web` | `@deepseek-ai/dsh-client-web` | — | 911 | Web boot kernel: static module table, Cordis loader, framework-free boot page, and UI-renderer handoff |

### compaction/ — 5 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `command-compact` | `@deepseek-ai/dsh-command-compact` | — | 109 | Human-facing slash command for explicit session compaction |
| `compaction` | `@deepseek-ai/dsh-compaction` | compaction | 505 | Abstract compaction service seam (ctx.compaction) for the DeepSeek Harness |
| `compaction-basic` | `@deepseek-ai/dsh-compaction-basic` | — | 1806 | Token-meter-driven compaction policy and LLM summarization backend for the DeepSeek Harness |
| `compaction-image-offload` | `@deepseek-ai/dsh-compaction-image-offload` | — | 197 | Durable image offload for image-capable routes: replace over-budget request images with placeholders and retry |
| `compaction-tool-result-pruner` | `@deepseek-ai/dsh-compaction-tool-result-pruner` | toolResultPruner | 303 | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |

### computer-use/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `computer-use` | `@deepseek-ai/dsh-computer-use` | computerUse | 65 | Exclusive named computer-use provider registration |

### connector/ — 9 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `cli-account` | `@deepseek-ai/dsh-cli-account` | cliAccounts | 886 | Host Service of CLI app plugins: each plugin registers its third-party CLI and account, and the Service gives  |
| `dingtalk` | `@deepseek-ai/dsh-dingtalk` | — | 1006 | DingTalk plugin: the official dws CLI with its skills, and sign-in from the Plugins page |
| `feishu` | `@deepseek-ai/dsh-feishu` | — | 981 | Feishu plugin: the official lark-cli with its embedded skills, and account connection from the Plugins page |
| `linear` | `@deepseek-ai/dsh-linear` | — | 234 | Linear plugin: Linear's hosted MCP server, authorized through the shared MCP manager |
| `notion` | `@deepseek-ai/dsh-notion` | — | 232 | Notion plugin: Notion's hosted MCP server, authorized through the shared MCP manager |
| `tencent-docs` | `@deepseek-ai/dsh-tencent-docs` | — | 235 | Tencent Docs plugin: Tencent Docs' hosted MCP server, authorized through the shared MCP manager |
| `tencent-meeting` | `@deepseek-ai/dsh-tencent-meeting` | — | 663 | Tencent Meeting plugin: the official tmeet with its skill, and account connection from the Plugins page |
| `upstream-skills` | `@deepseek-ai/dsh-upstream-skills` | upstreamSkills | 514 | Host Service of CLI app plugins: each plugin registers its entry skill and a pinned directory of the vendor's  |
| `wecom` | `@deepseek-ai/dsh-wecom` | — | 609 | WeCom plugin: the official wecom-cli with its skills, and authorization from the Plugins page |

### context/ — 7 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `agent-instructions` | `@deepseek-ai/dsh-agent-instructions` | — | 2114 | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| `file-reference` | `@deepseek-ai/dsh-file-reference` | fileReferences | 112 | File-reference discovery contract and shared @file grammar |
| `file-reference-local` | `@deepseek-ai/dsh-file-reference-local` | — | 523 | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| `harness-dev-context` | `@deepseek-ai/dsh-harness-dev-context` | — | 173 | Model context naming the DeepSeek Harness checkout and Web GUI URL without letting either change the system pr |
| `session-reference` | `@deepseek-ai/dsh-session-reference` | sessionReferenceResolver | 1012 | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| `time-context` | `@deepseek-ai/dsh-time-context` | — | 359 | Durable per-step context with the current time and elapsed time |
| `tmux-context` | `@deepseek-ai/dsh-tmux-context` | — | 272 | Opt-in durable per-step context with this agent's tmux pane and window location |

### core/ — 10 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `agent` | `@deepseek-ai/dsh-agent` | agents | 1831 | Agent interface, registry, initiator scope, and event vocabulary for the DeepSeek Harness |
| `agent-default-model` | `@deepseek-ai/dsh-agent-default-model` | agentDefaultModel | 98 | Default model selection shared by Agent entry points |
| `agent-loop` | `@deepseek-ai/dsh-agent-loop` | agentLoop | 2130 | The concrete agent loop plugin for the DeepSeek Harness |
| `agent-tool-presentation` | `@deepseek-ai/dsh-agent-tool-presentation` | — | 54 | Deprecated tool presentation selector; use dsh-tool-registry-native or dsh-tool-registry-ptc directly |
| `scope` | `@deepseek-ai/dsh-scope` | — | 471 | Scoped-context registration primitive (scope tags, scope-filtered event dispatch) for the DeepSeek Harness |
| `session` | `@deepseek-ai/dsh-session` | sessions | 3776 | Event-sourced session store for the DeepSeek Harness |
| `system-prompt` | `@deepseek-ai/dsh-system-prompt` | systemPrompt | 1133 | System prompt assembly registry for the DeepSeek Harness |
| `tool-registry-native` | `@deepseek-ai/dsh-tool-registry-native` | — | 20 | Native tool registry plugin |
| `tool-registry-ptc` | `@deepseek-ai/dsh-tool-registry-ptc` | — | 1733 | PTC program execution, tool bindings, and generated SDK prompts |
| `tools` | `@deepseek-ai/dsh-tools` | tools | 4455 | Tool registry and execution pipeline for the DeepSeek Harness |

### credentials/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `authorization` | `@deepseek-ai/dsh-authorization` | authorization | 541 | Authorization seam (ctx.authorization): plugin-owned flows that obtain a credential through a conversation wit |
| `credentials` | `@deepseek-ai/dsh-credentials` | credentials | 485 | Abstract credential seam (ctx.credentials): settings carry references to secrets, providers own the values |
| `credentials-local` | `@deepseek-ai/dsh-credentials-local` | — | 930 | File-backed credentials provider ($DSH_HOME/.env under the live process environment) for the DeepSeek Harness |

### deliverables/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `deliverable-file-references` | `@deepseek-ai/dsh-deliverable-file-references` | — | 31 | Shared model guidance for file links and deliverables across DeepSeek Harness hosts |
| `tool-present` | `@deepseek-ai/dsh-tool-present` | — | 127 | Explicit workspace file delivery declarations for the DeepSeek Harness |
| `workspace-changes` | `@deepseek-ai/dsh-workspace-changes` | workspaceChanges | 1320 | Per-turn workspace file changes recorded from git working-tree snapshots and whole-file captures, with per-fil |

### document/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `office-kit` | `@deepseek-ai/dsh-office-kit` | officeKit | 1922 | Shared Office rendering, conversion, and recalculation with bounded queues and caching |
| `tool-document` | `@deepseek-ai/dsh-tool-document` | — | 791 | Model-facing Office tools for rendering, converting, and recalculating documents |

### experimental/ — 79 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `api-speech-to-text` | `@deepseek-ai/dsh-experimental-api-speech-to-text` | speechController | 137 | Authenticated experimental speech transcription for browser clients |
| `auto-review` | `@deepseek-ai/dsh-experimental-auto-review` | — | 876 | Per-tool LLM authorization review for the DeepSeek Harness Auto permission preset |
| `badge-skill-bundle` | `@deepseek-ai/dsh-experimental-badge-skill-bundle` | — | 2 | Let agents add a “powered by dsh” badge to documents, pull requests, and other outputs. |
| `browser-use-chrome-devtools-mcp` | `@deepseek-ai/dsh-experimental-browser-use-chrome-devtools-mcp` | — | 43 | Experimental per-Session Chromium browser tools through chrome-devtools-mcp |
| `browser-use-playwright-mcp` | `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp` | — | 51 | Experimental per-Session Chromium browser tools through @playwright/mcp |
| `browser-use-runtime` | `@deepseek-ai/dsh-experimental-browser-use-runtime` | — | 502 | Session-owned browser resource lifecycles and MCP integration for experimental providers |
| `browser-use-stagehand-native` | `@deepseek-ai/dsh-experimental-browser-use-stagehand-native` | — | 738 | Experimental Stagehand browser tools with separately configured native models |
| `claude-code-mods` | `@deepseek-ai/dsh-experimental-claude-code-mods` | claudeCodeMods | 3818 | Experimental bridge: load Claude Code mods (hooks modules) and run their hook chains on DeepSeek Harness exten |
| `client-ui-claude-code-mods` | `@deepseek-ai/dsh-experimental-client-ui-claude-code-mods` | — | 359 | Web band above the prompt for Claude Code mods: draws each session's mod tree and sends button presses back to |
| `client-ui-connectors` | `@deepseek-ai/dsh-client-ui-connectors` | connectors | 2675 | Plugins page tab that lists, installs, and opens the official connectors and manages custom MCP servers |
| `client-ui-cot-translation` | `@deepseek-ai/dsh-experimental-client-ui-cot-translation` | cotTranslation | 765 | Optional machine translation of expanded reasoning, preserving original Session text |
| `client-ui-forge` | `@deepseek-ai/dsh-experimental-client-ui-forge` | forgeChanges, forgePanel | 28898 | Session panel entries for a Session's change requests, with a worktree option for new Sessions and its Host Re |
| `client-ui-office-frame-forwarding` | `@deepseek-ai/dsh-client-ui-office-frame-forwarding` | — | 5161 | Experimental Desktop Office native read-only preview |
| `client-ui-read-aloud` | `@deepseek-ai/dsh-client-ui-read-aloud` | — | 1051 | Read assistant replies aloud from the message action row |
| `client-ui-sidechat` | `@deepseek-ai/dsh-client-ui-sidechat` | — | 404 | Branch the conversation at its current point into a side conversation that opens in the right Sidebar |
| `client-ui-stats` | `@deepseek-ai/dsh-experimental-client-ui-stats` | — | 6546 | Per-turn and per-step context, timing, cache, and tool-cost table contributed as an experimental conversation  |
| `client-ui-voice-input` | `@deepseek-ai/dsh-experimental-client-ui-voice-input` | — | 2178 | Record speech and insert editable text into the conversation draft |
| `computer-use-cua-driver-mcp` | `@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp` | — | 72 | Experimental computer use through an installed Cua Driver MCP executable |
| `computer-use-cua-driver-native` | `@deepseek-ai/dsh-experimental-computer-use-cua-driver-native` | — | 183 | Experimental computer-use provider embedding the Cua Driver native npm SDK |
| `cot-translation-bundle` | `@deepseek-ai/dsh-experimental-cot-translation-bundle` | — | 2 | Experimental machine translation of expanded reasoning |
| `cua` | `@deepseek-ai/dsh-cua` | cuaAccess, cuaPrograms | 4530 | Shared Computer Use application objects, authorization, and logged tool execution |
| `cua-bundle` | `@deepseek-ai/dsh-cua-bundle` | — | 2 | Optional Computer Use for macOS and Windows |
| `cua-macos` | `@deepseek-ai/dsh-cua-macos` | — | 763 | macOS native provider for shared Computer Use application and window objects |
| `cua-mcp` | `@deepseek-ai/dsh-cua-mcp` | — | 586 | Computer Use as an MCP stdio server: a dsh profile bundle that exposes cua_run_code to external agent harnesse |
| `cua-windows` | `@deepseek-ai/dsh-cua-windows` | — | 774 | Windows C# computer use through shared application and window objects |
| `deepseek-chat-import` | `@deepseek-ai/dsh-deepseek-chat-import` | deepseekChatImport | 2927 | Import DeepSeek chat exports as stored Sessions in a chosen Workspace |
| `environment` | `@deepseek-ai/dsh-environment` | environments | 2145 | Runs tool-owned functions in provider-managed execution processes, with calls back to host handlers |
| `environment-local` | `@deepseek-ai/dsh-environment-local` | — | 91 | Local execution environment provider using a managed Node process |
| `environment-ssh` | `@deepseek-ai/dsh-environment-ssh` | — | 670 | OpenSSH transport for the execution environment, with strict host-key checking |
| `environment-ssh-config` | `@deepseek-ai/dsh-environment-ssh-config` | — | 379 | Execution environments contributed from OpenSSH configuration aliases |
| `forge` | `@deepseek-ai/dsh-experimental-forge` | forge | 2160 | Provider-neutral change request registry with shared status polling |
| `forge-bundle` | `@deepseek-ai/dsh-experimental-forge-bundle` | — | 2 | Experimental change request panel and worktree option for Sessions in Git repositories |
| `forge-github` | `@deepseek-ai/dsh-experimental-forge-github` | — | 3574 | GitHub provider for the experimental forge registry, read through the GitHub CLI on the host |
| `forge-gitlab` | `@deepseek-ai/dsh-forge-gitlab` | — | 3853 | GitLab provider for the experimental forge registry, read and written through the GitLab CLI on the host |
| `forge-session` | `@deepseek-ai/dsh-experimental-forge-session` | forgeSession | 1354 | Binds change requests to the Session that created, pushed, or tracked them |
| `frame-forwarding` | `@deepseek-ai/dsh-frame-forwarding` | frameForwarding | 2463 | Experimental native frame forwarding: transferable channels whose producer processes present frames through De |
| `hook-protocol` | `@deepseek-ai/dsh-hook-protocol` | — | 759 | Shared Claude Code / Codex hook wire protocol: matcher engine, stdin/exit-code/stdout codec, multi-hook merge, |
| `hooks-claude-code` | `@deepseek-ai/dsh-hooks-claude-code` | — | 492 | Bridge plugin: run a Claude Code hooks.json / settings hook config on the DeepSeek Harness interception seams |
| `hooks-codex` | `@deepseek-ai/dsh-hooks-codex` | — | 418 | Bridge plugin: run a Codex hooks.json hook config on the DeepSeek Harness interception seams |
| `im` | `@deepseek-ai/dsh-im` | im | 6876 | Platform-neutral IM host: intake, message store, im/message waterfall, hosted sessions, send funnel and output |
| `im-bundle` | `@deepseek-ai/dsh-im-bundle` | — | 2 | Connect Feishu/Lark chats to one shared agent session. |
| `im-session-commands` | `@deepseek-ai/dsh-im-session-commands` | — | 600 | Slash-command handling at the head of the dsh-im message waterfall |
| `inspector` | `@deepseek-ai/dsh-experimental-inspector` | inspector | 16314 | Experimental cross-realm CDP hub for Host debugging and Client Runtime inspection |
| `inspector-profile` | `@deepseek-ai/dsh-experimental-inspector-profile` | — | 3 | Optional Web bundle for raw Session logs and Chat node inspection |
| `liveshare` | `@deepseek-ai/dsh-experimental-liveshare` | liveshareShares | 21063 | Opt-in LiveShare host bundle: share a Session through a separate Relay at the view or bounded-write tier, with |
| `liveshare-protocol` | `@deepseek-ai/dsh-experimental-liveshare-protocol` | — | 1173 | Liveshare wire frames and the identity contract shared by the owner bundle and the Relay |
| `llm-mock` | `@deepseek-ai/dsh-llm-mock` | — | 56 | Keyless mock model route that answers every call with fixed text |
| `office-frame-forwarding-bundle` | `@deepseek-ai/dsh-office-frame-forwarding-bundle` | — | 2 | Experimental native read-only Office preview; disabled by default, renders only in Desktop |
| `plugin-market-bundle` | `@deepseek-ai/dsh-experimental-plugin-market-bundle` | — | 2 | Experimental custom plugin indexes: a Discover tab that browses and installs bundles from plugin indexes |
| `ralph-bundle` | `@deepseek-ai/dsh-experimental-ralph-bundle` | — | 2 | Run explicitly requested repeated work with fresh agents. |
| `read-aloud` | `@deepseek-ai/dsh-read-aloud` | readAloud | 622 | Experimental paced read-aloud of assistant replies for browser clients |
| `read-aloud-bundle` | `@deepseek-ai/dsh-read-aloud-bundle` | — | 2 | Experimental read-aloud of assistant replies with DeepSeek cloud speech synthesis |
| `sandbox-policy-git` | `@deepseek-ai/dsh-sandbox-policy-git` | — | 221 | Grants a Session that works in a linked Git worktree write access to its repository's Git directory |
| `session-inspector` | `@deepseek-ai/dsh-experimental-session-inspector` | — | 3218 | Experimental virtualized Session log and live Chat group/node inspectors |
| `session-search` | `@deepseek-ai/dsh-experimental-session-search` | — | 2 | Give agents tools to search and read earlier sessions from the current workspace. |
| `session-title-all-prompts-llm` | `@deepseek-ai/dsh-session-title-all-prompts-llm` | — | 175 | All-user-messages LLM provider plugin for DeepSeek Harness session titles |
| `session-titles-bundle` | `@deepseek-ai/dsh-experimental-session-titles-bundle` | — | 2 | Refresh session titles as new human prompts arrive. |
| `skill-badge` | `@deepseek-ai/dsh-skill-badge` | — | 60 | Bundled dsh badge skill provider for DeepSeek Harness |
| `speech-to-text` | `@deepseek-ai/dsh-experimental-speech-to-text` | speechToText | 468 | Experimental speech recognition with independently selectable providers |
| `speech-to-text-deepseek` | `@deepseek-ai/dsh-speech-to-text-deepseek` | — | 372 | DeepSeek speech recognition through the /v1/tools/asr API, authenticated by the DeepSeek account or API key |
| `speech-to-text-sensevoice` | `@deepseek-ai/dsh-experimental-speech-to-text-sensevoice` | — | 922 | Local SenseVoice ONNX transcription with a managed sherpa-onnx process |
| `subagent-oar` | `@deepseek-ai/dsh-experimental-subagent-oar` | — | 456 | Experimental one-shot subagents through OAR runtimes |
| `terminal-bundle` | `@deepseek-ai/dsh-experimental-terminal-bundle` | — | 2 | Let the agent run long-lived commands in terminals you can watch in the sidebar. |
| `terminal-panel` | `@deepseek-ai/dsh-terminal-panel` | — | 755 | Persistent Agent terminals shown in the Web sidebar, plus read-only access to the user's terminals |
| `text-to-speech` | `@deepseek-ai/dsh-text-to-speech` | textToSpeech | 337 | Experimental speech synthesis with independently registered providers |
| `text-to-speech-deepseek` | `@deepseek-ai/dsh-text-to-speech-deepseek` | — | 337 | DeepSeek speech synthesis through the /v1/tools/tts API, authenticated by the DeepSeek account or API key |
| `timeline` | `@deepseek-ai/dsh-timeline` | timeline | 10570 | Replace Todo in long-running sessions with task trees, a live progress bar, and timed reports |
| `tool-ralph` | `@deepseek-ai/dsh-tool-ralph` | — | 525 | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| `tool-session-query` | `@deepseek-ai/dsh-tool-session-query` | — | 1414 | Workspace-authorized model-facing session history search, trace, and event read tools |
| `tool-subagent-oar` | `@deepseek-ai/dsh-experimental-tool-subagent-oar` | — | 103 | Delegate standalone tasks to configured external subagent providers |
| `tool-terminal` | `@deepseek-ai/dsh-tool-terminal` | — | 623 | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |
| `tool-worktree` | `@deepseek-ai/dsh-experimental-tool-worktree` | — | 86 | Model tool that creates and enters a new Git worktree |
| `translator` | `@deepseek-ai/dsh-experimental-translator` | translator | 825 | Machine translation with reusable Session results |
| `voice-input-bundle` | `@deepseek-ai/dsh-experimental-voice-input-bundle` | — | 2 | Experimental voice input with DeepSeek cloud recognition through a DeepSeek account or API key, and optional l |
| `webhook` | `@deepseek-ai/dsh-webhook` | webhookRuntime | 457 | Fire-and-forget webhook rule runtime that creates Workspace-backed DeepSeek Harness Sessions |
| `webhook-github` | `@deepseek-ai/dsh-webhook-github` | — | 286 | Signed GitHub HTTP webhook adapter for the DeepSeek Harness webhook runtime |
| `webworker-packer` | `@deepseek-ai/dsh-experimental-webworker-packer` | — | 1452 | Build-time packer for the browser runtime's base VFS image and ordered data-overlay archives |
| `webworker-runtime` | `@deepseek-ai/dsh-experimental-webworker-runtime` | — | 14792 | Browser-only harness runtime: in-memory VFS, module transform and loader, postMessage tunnel, and the dedicate |
| `worktree` | `@deepseek-ai/dsh-experimental-worktree` | worktrees | 1445 | Creates a named Git worktree and changes the calling Session working directory |

### extensions/ — 6 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `cordis-client-runner` | `@deepseek-ai/dsh-cordis-client-runner` | cordisInspect, dynamicCordisRunner | 11426 | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and l |
| `cordis-host-runner` | `@deepseek-ai/dsh-cordis-host-runner` | cordisInspect, dynamicCordisRunner | 16990 | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted d |
| `creation-recommendations` | `@deepseek-ai/dsh-creation-recommendations` | — | 543 | Create persistent removable interface plugins from explicit conversation needs |
| `plugin-recommendations` | `@deepseek-ai/dsh-plugin-recommendations` | pluginRecommendations | 453 | Official plugin suggestions with explicit user activation and persistent conversation decisions |
| `tool-cordis` | `@deepseek-ai/dsh-tool-cordis` | — | 72 | Read-only runtime API inspection for Harness plugin development |
| `ui-cordis` | `@deepseek-ai/dsh-client-ui-cordis` | — | 2012 | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |

### feedback/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `command-feedback` | `@deepseek-ai/dsh-command-feedback` | sessionFeedback | 197 | Log-only session feedback: the record event, the sessionFeedback Host Remote, and the human-facing slash comma |
| `message-feedback` | `@deepseek-ai/dsh-message-feedback` | messageFeedback | 490 | Canonical Session-log ratings and notes for finalized assistant messages |

### fs/ — 8 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `fs` | `@deepseek-ai/dsh-fs` | fs | 685 | Abstract filesystem capability seam (ctx.fs) for the DeepSeek Harness — vocabulary types, the FileSystem servi |
| `fs-local` | `@deepseek-ai/dsh-fs-local` | — | 1424 | Local-filesystem implementation of the DeepSeek Harness filesystem seam (ctx.fs) |
| `fs-observation-policy` | `@deepseek-ai/dsh-fs-observation-policy` | — | 170 | File-context policy plugin for the DeepSeek Harness — observed-state, read-before-edit, and version-guarded wr |
| `fs-patch` | `@deepseek-ai/dsh-fs-patch` | — | 350 | Pure Codex-style patch parser and LF text updater with structured match failures |
| `fs-sandbox` | `@deepseek-ai/dsh-fs-sandbox` | — | 278 | Sandbox-enforcing implementation of the DeepSeek Harness filesystem seam: fences write/edit by the per-call sa |
| `tool-fs` | `@deepseek-ai/dsh-tool-fs` | — | 2462 | Model-facing filesystem tools (read, write, edit) over the DeepSeek Harness filesystem seam (ctx.fs) |
| `tool-fs-search` | `@deepseek-ai/dsh-tool-fs-search` | — | 1543 | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| `tool-str-replace-editor` | `@deepseek-ai/dsh-tool-str-replace-editor` | — | 537 | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |

### goal/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `command-goal` | `@deepseek-ai/dsh-command-goal` | — | 200 | Human-facing slash command for persisted same-session goals |
| `goal` | `@deepseek-ai/dsh-goal` | goals | 1309 | Event-sourced same-session goal state and lifecycle service for the DeepSeek Harness |
| `goal-round-driver` | `@deepseek-ai/dsh-goal-round-driver` | — | 510 | Race-fenced same-session goal-round driver |
| `tool-goal` | `@deepseek-ai/dsh-tool-goal` | — | 483 | Model-facing same-session goal tools with execution-time authority checks |

### guard/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `repeat-tool-reminder` | `@deepseek-ai/dsh-repeat-tool-reminder` | — | 245 | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| `timeout-policy` | `@deepseek-ai/dsh-tool-call-timeout-policy` | — | 81 | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOO |

### host/ — 11 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `authentication-desktop` | `@deepseek-ai/dsh-host-authentication-desktop` | — | 42 | Desktop private-channel authentication provider |
| `authentication-token` | `@deepseek-ai/dsh-host-authentication-token` | — | 629 | Default token authentication provider and HTTP cookie exchange |
| `directory-picker` | `@deepseek-ai/dsh-host-directory-picker` | directoryPicker | 154 | Abstract workspace-directory picking seam (ctx.directoryPicker) for the DeepSeek Harness web GUI host |
| `directory-picker-auto` | `@deepseek-ai/dsh-host-directory-picker-auto` | — | 217 | Adaptive chooser of the directory-picker seam: resolves the host situation at boot and mounts the native or br |
| `directory-picker-browse` | `@deepseek-ai/dsh-host-directory-picker-browse` | — | 324 | In-app browsing backend of the directory-picker seam (listing/creation primitives over the host filesystem) |
| `directory-picker-native` | `@deepseek-ai/dsh-host-directory-picker-native` | — | 781 | Native-OS-chooser backend of the directory-picker seam for the DeepSeek Harness web GUI host |
| `frontend-static` | `@deepseek-ai/dsh-host-frontend-static` | — | 153 | SPA dist server for the Web shell: owns the webserver fallback seat, serving explicit index entries and static |
| `open-in-app` | `@deepseek-ai/dsh-host-open-in-app` | — | 1663 | Host half of open-in-app: resolved application catalog, icons, and the launch endpoint as three webServer rout |
| `plugin-inventory` | `@deepseek-ai/dsh-host-plugin-inventory` | — | 198 | Read-only Remote projection of current Cordis Loader plugin state |
| `product-telemetry-otel` | `@deepseek-ai/dsh-host-product-telemetry-otel` | productTelemetry | 121 | Explicit product usage events exported through OpenTelemetry HTTP logs |
| `webserver` | `@deepseek-ai/dsh-host-webserver` | webServer | 991 | Web route-registration plugin: HTTP and upgrade routes, per-Peer index transform taps, and static dist fallbac |

### identity/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `anonymous-user-id` | `@deepseek-ai/dsh-anonymous-user-id` | — | 100 | Shared anonymous user identity for DeepSeek Harness telemetry and feedback correlation |

### interaction/ — 6 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `action-cards` | `@deepseek-ai/dsh-action-cards` | actionCards | 638 | Optional action cards below answers: card state, user actions and status notices |
| `commands` | `@deepseek-ai/dsh-commands` | commands | 734 | Plugin-owned human command registry for DeepSeek Harness UIs |
| `permission-presets` | `@deepseek-ai/dsh-permission-presets` | permissionPresets | 641 | User-facing permission presets (ctx.permissionPresets) for the DeepSeek Harness: one product-level Permissions |
| `tool-ask-user` | `@deepseek-ai/dsh-tool-ask-user` | — | 332 | Model-facing ask_user_question tool over the ctx.userQuestions seam |
| `user-approval` | `@deepseek-ai/dsh-user-approval` | approval | 430 | User-approval seam (ctx.approval) for the DeepSeek Harness: one-shot permission decisions dispatched to compos |
| `user-questions` | `@deepseek-ai/dsh-user-questions` | userQuestions | 985 | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |

### jobs/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `jobs` | `@deepseek-ai/dsh-jobs` | jobs | 722 | Background job registry (ctx.jobs) for the DeepSeek Harness — shared ids, owner isolation, polling, cancellati |
| `jobs-local` | `@deepseek-ai/dsh-jobs-local` | — | 1055 | Process-local implementation of the DeepSeek Harness background job registry seam |
| `tool-jobs` | `@deepseek-ai/dsh-tool-jobs` | — | 699 | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |

### llm/ — 9 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `deepseek-llm-api-extensions` | `@deepseek-ai/dsh-deepseek-llm-api-extensions` | deepseekLlmApiExtensions | 308 | Additive request-field registry for the official DeepSeek LLM API adapter |
| `llm` | `@deepseek-ai/dsh-llm` | llm | 4273 | Provider-neutral LLM service interface for the DeepSeek Harness |
| `llm-deepseek` | `@deepseek-ai/dsh-llm-deepseek` | — | 3861 | DeepSeek Messages adapter |
| `llm-deepseek-account` | `@deepseek-ai/dsh-llm-deepseek-account` | — | 272 | DeepSeek account provider authentication and discovery |
| `llm-deepseek-api-key` | `@deepseek-ai/dsh-llm-deepseek-api-key` | — | 198 | DeepSeek api-key provider authentication and discovery |
| `llm-pi-ai` | `@deepseek-ai/dsh-llm-pi-ai` | piAiProviders | 5052 | pi-ai-backed DeepSeek adapter for the DeepSeek Harness LLM seam (design-verification twin of dsh-llm-deepseek) |
| `llm-retry` | `@deepseek-ai/dsh-llm-retry` | — | 319 | Provider-routed LLM request retry policy for the DeepSeek Harness |
| `plugin-package-inventory-deepseek` | `@deepseek-ai/dsh-plugin-package-inventory-deepseek` | — | 233 | Active Loader-backed plugin package inventory for official DeepSeek LLM API requests |
| `token-meter` | `@deepseek-ai/dsh-token-meter` | tokenMeter | 1627 | Replay-aware token measurement service (ctx.tokenMeter) for the DeepSeek Harness |

### lsp/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `lsp` | `@deepseek-ai/dsh-lsp` | lsp | 320 | Abstract LSP capability seam (ctx.lsp) for the DeepSeek Harness — language-server provider registry keyed by b |
| `lsp-stdio` | `@deepseek-ai/dsh-lsp-stdio` | — | 1757 | Generic stdio language-server provider for the DeepSeek Harness LSP capability seam (ctx.lsp) — spawns configu |
| `tool-lsp` | `@deepseek-ai/dsh-tool-lsp` | — | 439 | Model-facing lsp tool over the DeepSeek Harness LSP capability seam (ctx.lsp) — one read-only tool with goToDe |

### mcp/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `mcp-account` | `@deepseek-ai/dsh-mcp-account` | mcpAccounts | 559 | MCP connector accounts on the Plugins page: each connector's OAuth server in the connector account registry, a |
| `mcp-client` | `@deepseek-ai/dsh-mcp-client` | mcpClientHost | 3630 | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |
| `mcp-manager` | `@deepseek-ai/dsh-mcp-manager` | mcpManager | 854 | MCP server manager: a settings-driven fleet of mcp-client instances with runtime status, restart, and probe |
| `mcp-resources` | `@deepseek-ai/dsh-mcp-resources` | mcpResources | 224 | Scoped MCP resource discovery and reading through shared model tools |

### plan/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `plan-mode` | `@deepseek-ai/dsh-plan-mode` | planMode | 617 | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |

### preset/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `agent-preset` | `@deepseek-ai/dsh-agent-preset` | — | 30 | Declare an Agent capability composition in Cordis YAML |
| `agent-preset-registry` | `@deepseek-ai/dsh-agent-preset-registry` | agentPresets | 1096 | Declarative Agent preset registry and profile-backed editing |
| `persona` | `@deepseek-ai/dsh-persona` | — | 67 | Composition-authored deployment persona section for the DeepSeek Harness |

### ptc-runtime/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `ptc-runtime` | `@deepseek-ai/dsh-ptc-runtime` | ptcRuntime | 391 | Abstract PTC execution seam (ctx.ptcRuntime) for the DeepSeek Harness |
| `ptc-runtime-node` | `@deepseek-ai/dsh-ptc-runtime-node` | — | 4129 | Node PTC execution with async function, REPL, scoped REPL and VM Script evaluators and optional retained state |

### sandbox/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `sandbox` | `@deepseek-ai/dsh-sandbox` | sandbox | 760 | Abstract process-sandbox seam (ctx.sandbox) for the DeepSeek Harness: same-world confinement vocabulary and th |
| `sandbox-local` | `@deepseek-ai/dsh-sandbox-local` | — | 686 | Local process-sandbox backends for the DeepSeek Harness sandbox seam: bwrap, the npm-distributed landlock-run  |
| `sandbox-policy` | `@deepseek-ai/dsh-sandbox-policy` | sandboxPolicy | 336 | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and  |
| `sandbox-windows-acl` | `@deepseek-ai/dsh-sandbox-windows-acl` | — | 2194 | Windows ACL write-restriction sandbox backend (restricted-token spawn with capability-SID write allowlist) for |

### schedule/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `schedule` | `@deepseek-ai/dsh-schedule` | schedule | 3791 | Host-wide durable reminders with shared management and delivery to existing or new Sessions |
| `tool-schedule` | `@deepseek-ai/dsh-tool-schedule` | — | 492 | Model-facing scheduled task tools (schedule_create, schedule_list, schedule_view, schedule_edit) over the Host |

### sdk/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `client` | `@deepseek-ai/dsh-sdk-client` | — | 1438 | TypeScript client SDK for driving a DeepSeek Harness runtime subprocess over stdio JSON-RPC: the DeepSeekHarne |
| `protocol` | `@deepseek-ai/dsh-sdk-protocol` | — | 577 | Shared wire protocol for the DeepSeek Harness SDK runtime: the newline-delimited JSON-RPC stdio transport and  |
| `server` | `@deepseek-ai/dsh-sdk-jsonrpc-server` | — | 1299 | Stdio JSON-RPC server plugin for out-of-process DeepSeek Harness SDK clients |

### session/ — 23 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `message-quotes` | `@deepseek-ai/dsh-message-quotes` | — | 208 | Selected-text quotation and Markdown blockquote presentation |
| `session-checkpoint-policy` | `@deepseek-ai/dsh-session-checkpoint-policy` | — | 83 | Semantic session durability checkpoints before model requests and tool side effects |
| `session-format` | `@deepseek-ai/dsh-session-format` | — | 945 | Streaming adjacent Session format migration machinery |
| `session-format-catalog` | `@deepseek-ai/dsh-session-format-catalog` | — | 150 | Build-static first-party Session format codec and migration catalog |
| `session-format-v0-to-v1` | `@deepseek-ai/dsh-session-format-v0-to-v1` | — | 2879 | Frozen released-v0 Session codec and identity migration to v1 |
| `session-format-v1-to-v2` | `@deepseek-ai/dsh-session-format-v1-to-v2` | — | 1256 | Frozen released-v1 Session codec and assistant-stream migration to v2 |
| `session-format-v2-to-v3` | `@deepseek-ai/dsh-session-format-v2-to-v3` | — | 815 | Streaming system-prompt, canonical-envelope and PTC migration into V3 |
| `session-format-v3-to-v4` | `@deepseek-ai/dsh-session-format-v3-to-v4` | — | 1717 | Streaming tool-role migration and delivery validation from Session V3 to V4 |
| `session-log-deepseek` | `@deepseek-ai/dsh-session-log-deepseek` | sessionLogDeepSeek | 417 | Incremental lossless session-log request extension for the official DeepSeek LLM API |
| `session-persistence` | `@deepseek-ai/dsh-session-persistence` | sessionPersistence | 659 | Abstract durable session persistence seam (ctx.sessionPersistence) for the DeepSeek Harness |
| `session-persistence-jsonl` | `@deepseek-ai/dsh-session-persistence-jsonl` | — | 5218 | JSONL durable session persistence backend for the DeepSeek Harness |
| `session-persistence-sqlite` | `@deepseek-ai/dsh-session-persistence-sqlite` | — | 3788 | SQLite Session event storage backend for the DeepSeek Harness |
| `session-projection` | `@deepseek-ai/dsh-session-projection` | sessionProjections | 1031 | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessio |
| `session-projection-cache` | `@deepseek-ai/dsh-session-projection-cache` | sessionProjectionCache | 579 | Persisted projection cache (ctx.sessionProjectionCache): durable per-session checkpoint records on the session |
| `session-stats` | `@deepseek-ai/dsh-session-stats` | — | 299 | Whole-log conversation counts and wall times projection (sessionStats) for the DeepSeek Harness |
| `session-telemetry` | `@deepseek-ai/dsh-session-telemetry` | sessionTelemetry | 479 | SessionTelemetryBackend seam for the DeepSeek Harness: session-event capture, projection, redaction, and hando |
| `session-telemetry-otel` | `@deepseek-ai/dsh-session-telemetry-otel` | — | 661 | Feedback-authorized Session logs over byte-bounded OpenTelemetry HTTP requests |
| `session-title` | `@deepseek-ai/dsh-session-title` | sessionTitle | 1025 | Log-backed session title service and provider registry for the DeepSeek Harness |
| `session-title-first-prompt-llm` | `@deepseek-ai/dsh-session-title-first-prompt-llm` | — | 166 | First-message LLM provider plugin for DeepSeek Harness session titles |
| `session-title-llm` | `@deepseek-ai/dsh-session-title-llm` | — | 291 | Shared LLM generation policy for DeepSeek Harness session-title providers |
| `session-turn-outline` | `@deepseek-ai/dsh-session-turn-outline` | — | 229 | Whole-log turn outline projection (turnOutline) for the DeepSeek Harness |
| `tool-session-control` | `@deepseek-ai/dsh-tool-session-control` | — | 130 | Send model-authored messages to ordinary Web Sessions with acceptance receipts |
| `working-directory` | `@deepseek-ai/dsh-working-directory` | workingDirectory | 319 | Session working directories with durable changes and model context |

### session-query/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `session-log-export` | `@deepseek-ai/dsh-session-log-export` | sessionLogDownload | 2015 | Web Session-log ZIP export and Session Markdown copy |
| `session-query` | `@deepseek-ai/dsh-session-query` | sessionQuery | 2285 | Combined session query service contract with concrete reads, traces, and filters |
| `session-query-sqlite` | `@deepseek-ai/dsh-session-query-sqlite` | — | 1782 | Concrete ctx.sessionQuery backend with SQLite FTS5 search |
| `tool-session-list` | `@deepseek-ai/dsh-tool-session-list` | — | 223 | Read-only paginated Workspace and Session metadata tools |

### settings/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `settings` | `@deepseek-ai/dsh-settings` | settings | 704 | Abstract user-settings seam (ctx.settings) for the DeepSeek Harness |

### shared-texture/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `shared-texture` | `@deepseek-ai/dsh-shared-texture` | desktopFrameReceiver, sharedTexture | 176 | Host and Client shared-texture Cordis services (ctx.sharedTexture) and renderer bridge types |

### shell/ — 10 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `bash-local` | `@deepseek-ai/dsh-bash-local` | — | 404 | Local-subprocess implementation of the DeepSeek Harness bash executor seam |
| `bash-sandbox` | `@deepseek-ai/dsh-bash-sandbox` | — | 206 | Sandbox-consuming implementation of the DeepSeek Harness bash executor seam (confines every command via ctx.sa |
| `pwsh-local` | `@deepseek-ai/dsh-pwsh-local` | — | 528 | Local PowerShell implementation of the DeepSeek Harness bash executor seam |
| `pwsh-sandbox` | `@deepseek-ai/dsh-pwsh-sandbox` | — | 320 | Sandbox-consuming implementation of the DeepSeek Harness PowerShell executor seam (confines every command via  |
| `shell` | `@deepseek-ai/dsh-shell` | shell | 377 | Abstract bash executor seam (ctx.shell) for the DeepSeek Harness |
| `shell-env` | `@deepseek-ai/dsh-shell-env` | shellEnv | 255 | Tool-independent managed DSH_* shell environment registry |
| `tool-bash` | `@deepseek-ai/dsh-tool-bash` | — | 872 | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| `tool-bash-persistent` | `@deepseek-ai/dsh-tool-bash-persistent` | — | 488 | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| `tool-pwsh` | `@deepseek-ai/dsh-tool-pwsh` | — | 946 | Model-facing pwsh tool over the bash executor seam |
| `tool-pwsh-persistent` | `@deepseek-ai/dsh-tool-pwsh-persistent` | — | 500 | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |

### skill/ — 5 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `skill` | `@deepseek-ai/dsh-skill` | skills | 902 | Agent skill provider registry for the DeepSeek Harness |
| `skill-filesystem` | `@deepseek-ai/dsh-skill-filesystem` | — | 1064 | Local filesystem skill provider for the DeepSeek Harness |
| `skill-office` | `@deepseek-ai/dsh-skill-office` | — | 139 | Bundled Word, PowerPoint, and Excel workflows and Office operation guidance |
| `tool-skill` | `@deepseek-ai/dsh-tool-skill` | — | 453 | Model-facing skill loading tool for the DeepSeek Harness |
| `tool-workspace-dependencies` | `@deepseek-ai/dsh-tool-workspace-dependencies` | — | 388 | The load_workspace_dependencies tool: absolute paths into a bundled Python, Node.js, and pnpm payload |

### spill/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `spill` | `@deepseek-ai/dsh-spill` | spillStore | 138 | Abstract spill storage seam (ctx.spillStore) for the DeepSeek Harness — save oversized tool text and return a  |
| `spill-local` | `@deepseek-ai/dsh-spill-local` | — | 727 | Local-filesystem implementation of the DeepSeek Harness spill storage seam (private session-scoped files) |
| `spill-policy` | `@deepseek-ai/dsh-spill-policy` | — | 346 | Token-budgeted tool-result retention with recoverable text and image paths |

### ssh/ — 5 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `fs-ssh` | `@deepseek-ai/dsh-fs-ssh` | — | 136 | Filesystem provider over the shared POSIX SSH helper |
| `sandbox-ssh` | `@deepseek-ai/dsh-sandbox-ssh` | — | 33 | Remote POSIX sandbox argv provider over the shared SSH helper |
| `ssh` | `@deepseek-ai/dsh-ssh` | ssh | 1527 | Shared OpenSSH connection and versioned POSIX remote helper |
| `ssh-helper-runtime` | `@deepseek-ai/dsh-ssh-helper-runtime` | — | 39 | Private executable carrier for the POSIX SSH helper and managed workers |
| `subprocess-ssh` | `@deepseek-ai/dsh-subprocess-ssh` | — | 345 | Subprocess and terminal provider over the shared POSIX SSH helper |

### storage/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `storage` | `@deepseek-ai/dsh-storage` | storage | 364 | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the DeepSeek Harness |
| `storage-domain` | `@deepseek-ai/dsh-storage-domain` | storageDomain | 910 | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for t |
| `storage-json` | `@deepseek-ai/dsh-storage-json` | — | 844 | JSON file KV storage backend for the DeepSeek Harness storage hub |
| `storage-sqlite` | `@deepseek-ai/dsh-storage-sqlite` | — | 516 | SQLite storage backend (kv facet) for the DeepSeek Harness storage hub |

### subagent/ — 9 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `subagent` | `@deepseek-ai/dsh-subagent` | subagents | 5539 | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| `subagent-acp` | `@deepseek-ai/dsh-subagent-acp` | — | 747 | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protoc |
| `subagent-claude-code` | `@deepseek-ai/dsh-subagent-claude-code` | — | 893 | One-shot Claude Code subagent provider over the official Agent SDK |
| `subagent-codex` | `@deepseek-ai/dsh-subagent-codex` | — | 1277 | One-shot Codex subagent provider over the official app-server protocol |
| `subagent-dsh-sdk` | `@deepseek-ai/dsh-subagent-dsh-sdk` | — | 561 | Out-of-process SDK subagent backend: drives a child DeepSeek Harness runtime subprocess over stdio JSON-RPC th |
| `subagent-fork-in-process` | `@deepseek-ai/dsh-subagent-fork-in-process` | — | 83 | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| `subagent-spawn-in-process` | `@deepseek-ai/dsh-subagent-spawn-in-process` | — | 59 | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |
| `tool-subagent` | `@deepseek-ai/dsh-tool-subagent` | subagentModelSelection | 910 | Model-facing subagent delegation tool over the ctx.subagents seam |
| `tool-subagent-control` | `@deepseek-ai/dsh-tool-subagent-control` | — | 388 | Shared messaging, interruption, and child discovery tools for subagents |

### subprocess/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `subprocess` | `@deepseek-ai/dsh-subprocess` | subprocess | 576 | Subprocess seam (ctx.subprocess) for the DeepSeek Harness — managed process groups, bounded spill-backed outpu |
| `subprocess-local` | `@deepseek-ai/dsh-subprocess-local` | — | 5139 | Local-subprocess implementation of the DeepSeek Harness subprocess seam |
| `win32-process` | `@deepseek-ai/dsh-win32-process` | — | 1195 | Shared low-level Win32 process, stdio, and Job Object primitives |

### team/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `agent-team` | `@deepseek-ai/dsh-agent-team` | agentTeams | 1115 | Shared task DAG and change waits for subagent trees |
| `tool-agent-team` | `@deepseek-ai/dsh-tool-agent-team` | — | 258 | Scoped model-facing Agent Teams tools over ctx.agentTeams |

### telemetry/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `otel` | `@deepseek-ai/dsh-otel` | otel | 553 | Cordis service for independent ordinary-event and byte-bounded Session-log OTLP channels |

### terminal/ — 2 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `terminal` | `@deepseek-ai/dsh-terminal` | terminals | 694 | Persistent PTY session seam for the DeepSeek Harness — owner-scoped ids, backend registry, interactive sends,  |
| `terminal-bash` | `@deepseek-ai/dsh-terminal-bash` | — | 1369 | Persistent shell PTY backend over the DeepSeek Harness subprocess terminal primitive |

### test-support/ — 8 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `agent-loop-testkit` | `@deepseek-ai/dsh-agent-loop-testkit` | — | 211 | Prerequisite mounting, production AgentLoop drivers, and Inbox stubs for tests |
| `client-runtime` | `@deepseek-ai/dsh-client-test-runtime` | — | 3303 | Browser test runtimes: a jsdom slot bench with test-owned Session and Workspace doubles, and a whole-client ti |
| `llm-mock-server` | `@deepseek-ai/dsh-llm-mock-server` | — | 1018 | Scriptable Messages HTTP/SSE fault server for LLM recovery tests |
| `llm-replay` | `@deepseek-ai/dsh-llm-replay` | — | 1212 | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (ke |
| `loader-smoke` | `@deepseek-ai/dsh-loader-smoke` | — | 375 | Shared subprocess and direct-agent harness for keyless real-Loader example smoke tests |
| `remote-mock` | `@deepseek-ai/dsh-remote-mock` | — | 929 | Endpoint-named mock for Typert Remote traffic: unary answers and stream scripts per <namespace>/<method>, live |
| `session-snapshot` | `@deepseek-ai/dsh-session-snapshot` | — | 4825 | Session-log snapshot core with an ACP protocol adapter, expected-output normalization, and fixture invariants |
| `tool-testkit` | `@deepseek-ai/dsh-tool-testkit` | — | 141 | Tool definition and execution fixtures for tests and benchmarks |

### todo/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `tool-todo` | `@deepseek-ai/dsh-tool-todo` | — | 493 | Model-facing todo_write tool over the DeepSeek Harness event-sourced session log |

### typert/ — 4 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `generator` | `@deepseek-ai/dsh-typert-generator` | — | 7602 | TypeScript project analyzer and model-driven Typert artifact generator |
| `loader` | `@deepseek-ai/dsh-typert-loader` | — | 507 | Loader integration for generated Typert package contributions |
| `protocol` | `@deepseek-ai/dsh-typert-protocol` | typert | 1805 | Compiler-independent Remote metadata and Typert provider protocols |
| `registry` | `@deepseek-ai/dsh-typert-registry` | — | 977 | Runtime registry for generated package reflection and Zod schemas |

### util/ — 24 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `atomic-write` | `@deepseek-ai/dsh-atomic-write` | — | 293 | Atomic file replacement: exclusive-create random-suffix temp + rename carrying the caller-stated permissions ( |
| `brand` | `@deepseek-ai/dsh-brand` | — | 39 | Stateless branded primitive types for the DeepSeek Harness |
| `chunked-list` | `@deepseek-ai/dsh-chunked-list` | — | 58 | Persistent append-only chunked lists with bounded copying and JSON checkpoint validation |
| `code-language` | `@deepseek-ai/dsh-util-code-language` | — | 233 | Single file-extension to syntax-highlighting language table shared by Client code surfaces and the Host read c |
| `crypto` | `@deepseek-ai/dsh-util-crypto` | — | 41 | Zero-dependency browser-safe UUID and byte-encoding helpers |
| `deque` | `@deepseek-ai/dsh-deque` | — | 95 | Zero-dependency circular deque with amortized constant-time end operations and bounded vacant storage |
| `error` | `@deepseek-ai/dsh-error` | — | 22 | Dependency-free HarnessError base class with a stable machine-routable code for the DeepSeek Harness |
| `file-drag` | `@deepseek-ai/dsh-util-file-drag` | — | 76 | Shared file drag names and native transfer requests |
| `home-paths` | `@deepseek-ai/dsh-home-paths` | — | 238 | Shared filesystem path helpers for the DeepSeek Harness |
| `http-proxy` | `@deepseek-ai/dsh-http-proxy` | — | 737 | Process-wide outbound HTTP proxy policy for DeepSeek Harness: resolve it from the launch environment and insta |
| `launch-environment` | `@deepseek-ai/dsh-launch-environment` | — | 137 | Immutable DeepSeek Harness launch environment that records which layer supplied each value |
| `lazy-require` | `@deepseek-ai/dsh-lazy-require` | — | 24 | Caller-relative, success-cached lazy loading for CommonJS-compatible Host dependencies |
| `native-command` | `@deepseek-ai/dsh-native-command` | — | 1052 | Host-native command and path-opening utilities with shell-free execution, cancellation, desktop detection, and |
| `official-bundles` | `@deepseek-ai/dsh-official-bundles` | — | 308 | Installation-owned lists of official dsh bundles (shipped profile templates, optional, on-demand, connector, a |
| `output-retention` | `@deepseek-ai/dsh-output-retention` | — | 460 | Zero-dependency bounded-retention primitive: ItemRetainer/TextRetainer + neutral notice helpers (what did we k |
| `package-manifest` | `@deepseek-ai/dsh-package-manifest` | — | 185 | Shared type declarations for package.json.dsh configuration fields |
| `plugin-detail` | `@deepseek-ai/dsh-plugin-detail` | — | 485 | Plugin detail documents: meta.detail or README selection, image paths, and local and npm CDN file sources |
| `plugin-market-index` | `@deepseek-ai/dsh-plugin-market-index` | — | 535 | Plugin market index format 1: JSON validation, relative icon resolution, and pinned install arguments |
| `ripgrep` | `@deepseek-ai/dsh-util-ripgrep` | — | 109 | Packaged ripgrep resolution and subprocess streaming helpers |
| `text-search` | `@deepseek-ai/dsh-util-text-search` | — | 301 | Multilingual fuzzy filtering for in-memory search lists |
| `time` | `@deepseek-ai/dsh-util-time` | — | 1708 | Strict instant and IANA zone parsing, millisecond spans, and bounded Cron/RRULE recurrence arithmetic |
| `timeout` | `@deepseek-ai/dsh-timeout` | — | 212 | Zero-dependency timeout/deadline primitive: clampTimeout, deadline, timeoutOf, TimeoutReason (timing + classif |
| `values` | `@deepseek-ai/dsh-util-values` | — | 975 | Duplicate-install-safe value primitives for the DeepSeek Harness |
| `workspace-path` | `@deepseek-ai/dsh-util-workspace-path` | — | 232 | Browser-safe Workspace path and display helpers |

### web/ — 5 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `tool-web` | `@deepseek-ai/dsh-tool-web` | — | 1151 | Model-facing web tools (web_search, web_fetch) over the DeepSeek Harness web capability seam (ctx.web) |
| `web` | `@deepseek-ai/dsh-web` | web | 545 | Abstract web access capability seam (ctx.web) for the DeepSeek Harness — search/fetch provider registry, regis |
| `web-deepseek-api` | `@deepseek-ai/dsh-web-deepseek-api` | — | 943 | DeepSeek Search and Fetch API providers for the DeepSeek Harness web capability seam (ctx.web) |
| `web-fetch-http` | `@deepseek-ai/dsh-web-fetch-http` | — | 601 | Anonymous HTTP(S) fetch provider for the DeepSeek Harness web capability seam (ctx.web) |
| `web-search-deepseek` | `@deepseek-ai/dsh-web-search-deepseek` | — | 740 | DeepSeek-backed search provider (native web_search via the Anthropic-compatible API) for the DeepSeek Harness  |

### workflow/ — 3 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `tool-workflow` | `@deepseek-ai/dsh-tool-workflow` | — | 621 | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |
| `workflow` | `@deepseek-ai/dsh-workflow` | workflowEngine | 397 | Workflow capability seam: ctx.workflowEngine service, run vocabulary, and workflow/* events |
| `workflow-ptc` | `@deepseek-ai/dsh-workflow-ptc` | — | 1355 | Workflow orchestration in the shared sandboxed Node PTC runtime |

### workspace/ — 1 个包

| 包目录 | 包名 | ctx key | 行数 | 职责 |
|---|---|---|---|---|
| `workspace` | `@deepseek-ai/dsh-workspace` | workspaceRegistry | 1475 | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment |

<!-- END appendix-detail -->

## 如何用这张索引

三项最常见的查询：

- **反查 ctx 键归属**：在「ctx key」列搜索服务名（例如 `sessions`），得到声明它的包。若一个键出现在多个包，说明有多个包做了声明合并，通常其中一个是定义侧、其他是消费侧。
- **按体量定位重点包**：行数超过 5,000 的包只有少数几个（`client/ui-chat`、`client/ui-forge` 相关的实验包、`api/session-controller`、`api/gateway`、`experimental/inspector`、`experimental/liveshare`、`boot/app-boot`），它们承载了产品的主要复杂度。
- **找补丁层**：只有 2 行的包（如各 `*-bundle`）一定是组合单元，不是实现单元；它们的 `dsh.bundle` 字段指向 patch 文件，读那个文件比读 `src/` 有效。

## 索引的统计口径

- 行数来自包内 `src/` 下的 `.ts`/`.tsx`，不含 `tests/`、`lib/` 与生成产物；
- `ctx key` 来自源码里对 Cordis `Context` 接口的声明合并，因此不含只在运行时通过 `ctx.get()` 读取的可选服务；
- 职责列取自各包 `package.json` 的 `description`，为英文原文，保留以便与源码对照。

## 索引的局限

这张表不包含依赖边。想知道“谁依赖这个包”，查自动生成的 `docs/module-graph.md`；想知道“这个服务被谁消费”，查 `docs/capability-seams.md`。两者都是生成物，不会与源码漂移。
