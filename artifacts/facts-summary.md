# Package fact sheets

Generated from the checkout at 2026-11-29T15:57:17.006Z. Regenerate with `node whitepaper/tools/extract-facts.mjs`.

419 workspace packages in 56 groups.

## account/ (2 packages, 1947 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `deepseek-account` | 1575 | deepseekAccount | — | Sign in to DeepSeek and manage account credentials and notifications |
| `deepseek-auth` | 372 | deepseekAuth | — | DeepSeek request authentication (ctx.deepseekAuth): choose between the API key and the account sign-in for one DeepSeek API request and release its he |

## acp/ (1 packages, 1786 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `acp` | 1786 | — | agent/error, agent/inbox/claimed, agent/status, approval/request, llm/adapters-updated, session/event, tool/call, tool/result | Automation-only Agent Client Protocol server for driving DeepSeek Harness agents over JSON-RPC stdio |

## api/ (9 packages, 25012 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `session-controller` | 9729 | sessionController, sessionFileReferences, sessionSkillCatalog, sessions | 34 names | Session Remote commands, cold reads, and live control transport |
| `gateway` | 5739 | remote, typertGateway | — | Typert Remote Host dispatcher and Client API endpoint |
| `terminal-controller` | 2857 | terminalController, webTerminals | session/not-found, terminal/control-unavailable, terminal/limit-reached, terminal/unavailable, terminal/view | Session-owned interactive terminals with shell discovery, screen recovery and typed Remote control |
| `workspace-controller` | 1963 | directoryPickerController, workspaceController, workspaces | session/not-found, workspace/invalid-path, workspace/move-invalid, workspace/name-conflict, workspace/not-found, workspace/session-active | Workspace Remote commands and reconnect-safe state transport |
| `workspace-files` | 1714 | workspaceFiles | fs/observed | Workspace file service and Client resource provider: bounded reads, directory listing, and live metadata over the workspaceFiles Remote namespace |
| `remote-access` | 1073 | remoteAccess | — | Method-level Remote access control for non-owner Peers and the per-Peer access snapshot |
| `job-controller` | 997 | jobController, jobs | job/not-found | Job Remote observation stream and the reference-counted client job-output service |
| `remotes` | 479 | remote | approval/request, commands/change, goal/activation-changed, llm/adapters-updated, llm/models-updated, schedule/changed, settings/document-updated, web/providers-changed | Remote BFF assembly for application-selected Host capabilities |
| `settings-controller` | 461 | credentialsController, settingsController | credential/rejected, settings/conflict, settings/rejected | Remote owner for the configuration surfaces over the settings-domain seams |

## attachment/ (2 packages, 2339 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `attachment-local` | 1622 | — | — | Private content-addressed DSH_HOME attachment storage |
| `attachment` | 717 | attachments | — | Durable immutable attachment storage seam for the DeepSeek Harness |

## boot/ (6 packages, 14323 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `app-boot` | 5647 | pluginPackages, profileContext | — | Shared boot glue for the app bins: .env loading, fail-loud Loader guards, snapshot-aware config resolution, and the Loader boot sequence |
| `plugin-manager` | 4338 | pluginManager | agent/pre-step | Current-profile plugin and bundle management shared by dsh CLI, Web and agent tools |
| `plugin-market` | 2061 | pluginMarket | — | Configured plugin market indexes for the Web Discover page and the plugin_market agent tool |
| `hmr` | 1747 | hmr | — | Coordinated module and profile configuration hot reload |
| `config-editor` | 291 | configEditor | — | Persist plugin configuration through profile patches and Loader reconciliation |
| `cmdline` | 239 | — | — | Immutable command-line handoff from a dsh launcher to any app plugin that injects cmdlineArgs |

## browser-use/ (1 packages, 65 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `browser-use` | 65 | browserUse | — | Exclusive named browser-use provider registration |

## bundle/ (6 packages, 1534 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `headless` | 978 | headlessStartup | agent/assistant-stream, agent/error, session/event, tool/call, tool/result | The dsh one-shot bundle: a direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer |
| `web-app` | 428 | webApp | — | The dsh browser-surface bundle: the web patch layer over dsh-base plus the runtime glue plugin (frontend dist serving, bash runtime variables, URL lin |
| `sdk-app` | 62 | — | — | The dsh SDK profile bundle: stdio JSON-RPC serving and process lifecycle over dsh-base |
| `acp-app` | 48 | — | — | The dsh ACP profile bundle: automation-only JSON-RPC stdio and process lifecycle over dsh-base |
| `base` | 9 | — | — | The shared dsh core as a profile bundle: the first patch layer of base-backed profiles, inserting core rows over the empty profile root |
| `sdk-minimal` | 9 | — | — | The standalone minimal SDK profile bundle: JSON-RPC, one DeepSeek adapter, persistent shell, and JSONL sessions |

## client/ (80 packages, 196669 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `ui-conversation` | 18636 | conversation, uiConversation | session/attachment-invalid, session/cancel, session/prompt, session/queue-item-not-found, session/steer-unavailable, session/writer-held, subagent/attachment-invalid | Target-neutral Conversation assembly, shell, composer, queue, and view navigation |
| `ui-chat` | 17355 | chatFileMentions | 14 names | Chat Conversation target, node definitions, renderers, and details surface |
| `ui-primitives` | 14325 | — | — | Pure React atoms for the dsh web UI: controls, icons, markdown, and JSON inspectors (zero cordis) |
| `ui-trajectory` | 11306 | — | 13 names | Trajectory event ledger and timing overview with live tool-result inspection |
| `ui-schedule` | 8413 | — | schedule/catalog, schedule/changed, schedule/input-invalid, schedule/list, tool/call, tool/result | Host task management page and Session reminder catalog |
| `ui-plugin-manager` | 8160 | pluginChanges, pluginRegistryProbe | — | Plugin management for the dsh web client: the sidebar Plugins panel installs, enables, disables, retries, and composes installed plugin packages |
| `ui-workspace` | 7240 | uiWorkspace | 11 names | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |
| `ui-settings-models` | 6818 | — | llm/adapters-updated, settings/conflict, settings/document-updated | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `ui-sidebar-documentpreview` | 6483 | documentPreviews | — | Extensible Sidebar previews for Office documents, spreadsheets, Markdown, code, images, PDF, HTML, and plain text |
| `ui-tool` | 5526 | userQuestionPanels | todo/write, tool/call, tool/ptc-dispatch-start | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `ui-sidebar-right` | 4770 | sidebarRight, sidebarRightTabs | — | Right Sidebar: the docking surface's session-bound state, its panel and header expand control, and the navigation service over it |
| `ui-dockkit` | 4594 | — | — | Docking layout kit: split-tree engine with invertible operations, and the React components that render and drive it (zero cordis) |
| `ui-sidebar-files` | 4058 | — | — | The workspace files page and one workspace directory tree per pane beside docked and floating file previews, listed lazily over the workspaceFiles Rem |
| `modules` | 3886 | clientModules, modules | — | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, bundle route, index tap, webPlugins ser |
| `remote-connection` | 3370 | remoteConnection | — | QR login, private login links, and owner-approved browser pairing |
| `ui-renderer` | 3296 | slots, uiRenderer | — | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `ui-settings-account` | 3065 | accountSignIn, accountUi | account/watch, llm/adapters-updated | Manage DeepSeek login and open Platform billing pages |
| `ui-deliverables` | 2649 | — | session/not-found, tool/call, tool/result, workspace/changes | Changed-files card with per-file comparison tabs, delivery cards, and clickable final-response file references for Web |
| `ui-user-questions` | 2510 | — | tool/call, tool/ptc-dispatch, tool/ptc-dispatch-start, tool/result | Web ask_user_question composer takeover and plan-review presentation UI |
| `ui-agent-preset` | 2509 | — | settings/document-updated | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `ui-settings-general` | 2340 | — | settings/describe | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, settings dictionaries, and the versio |
| `connection` | 2312 | connection | — | Authenticated RPC transport and generation lifecycle |
| `ui-plugin-market` | 2209 | — | — | Discover tab of the dsh web Plugins page: browse configured plugin market indexes and install their bundles |
| `ui-subagent` | 2083 | — | — | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `ui-slots` | 2057 | — | — | Slot registry pure core: typed ordinary Slots and reusable Component Factories, derived props, Store seats, and renderer installation |
| `ui-commands` | 1855 | commandUi | command/executed, commands/change | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `ui-input-trigger` | 1853 | inputTriggers | — | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `ui-sidebar-browser` | 1814 | — | — | Sandboxed Web browser tabs for the right Sidebar |
| `ui-model-selection` | 1708 | modelDirectories | llm/adapters-updated, llm/models-updated, session/writer-held, settings/document-updated | Model selection over the shared model catalog, Session projection, and session.selectModel |
| `ui-theme` | 1690 | theme | — | Theme plugin: Host bootstrap for the pre-plugin palette; ThemeRuntime for light/dark/system state and icon replacements; --dsw-* token styles and Appe |
| `ui-open-in-app` | 1589 | — | — | Session application submenus and native opening controls for directories and previewed files |
| `ui-settings-web-search` | 1466 | — | web/providers-changed | Settings page for web search and fetch on the dsh web client's Plugins page: the Search and Fetch provider menus, the DeepSeek Search API result count |
| `ui-settings-subagent` | 1350 | — | llm/adapters-updated, settings/document-updated | Settings page of Subagent delegation on the dsh web client's Plugins page: recursion depth, parallel capacity, the default Subagent model, and the mod |
| `ui-session-panel` | 1308 | — | — | Floating Session panel opened from the Session header, composed of sections that plugins register |
| `ui-directory-picker-browse` | 1300 | — | — | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creation primitives |
| `ui-sidebar` | 1289 | — | session/create | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `locale` | 1280 | locale | — | Locale plugin: Host-backed preference, extensible language catalog, browser fallback, and typed built-in dictionaries |
| `ui-permission-presets` | 1275 | — | — | Permission surfaces: a new-session default in General settings and a current-session /permission popup over the permissions projection |
| `shortcuts` | 1255 | shortcuts | — | Application keyboard command registry and physical-key routing |
| `ui-message-feedback` | 1185 | feedbackUi | — | The Web feedback surface: per-message Like/Dislike in the assistant-message action strip and the feedback dialog behind both ratings and /feedback, ba |
| `ui-settings` | 1122 | configForms, settingsSchema | settings/document-updated | Settings domain base plugin: shared configuration forms and the canonical settings slot-type contract |
| `ui-layout` | 1113 | layout | — | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `ui-jobs` | 1035 | — | job/kill | Session panel background-job list with on-demand streaming record panels |
| `ui-sidebar-terminal` | 1006 | — | — | Interactive shell tabs for the right Sidebar |
| `file-upload` | 975 | fileUpload, fileUploads | session/attachment-invalid, session/disposed, session/event, session/not-found, subagent/attachment-invalid | Agent-scoped browser file upload, streaming intake, and staged receipt service |
| `ui-connector-account` | 960 | connectorAccounts | — | Connector account surfaces: the Host registry CLI app plugins and MCP connectors register their accounts with, and the Plugins page section, title tag |
| `ui-attachment` | 957 | — | — | Dynamic attachment presentation plugin for conversation input, message-image, and trajectory image slots |
| `ui-workflow-run` | 921 | — | — | Durable workflow-run Conversation Node and nested member disclosure for dsh web |
| `ui-secret-mask` | 914 | — | — | Web display masking for recognized credentials in sent user text |
| `web` | 911 | — | — | Web boot kernel: static module table, Cordis loader, framework-free boot page, and UI-renderer handoff |
| `ui-agent-team` | 895 | — | — | Web shared task board for a subagent tree |
| `ui-shortcuts` | 886 | — | — | Keyboard shortcut reference, recording, and local preference editing |
| `ui-goal` | 874 | — | command/run, goal/activation-changed | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `ui-reference` | 871 | — | — | Unified Web @file and @session reference source |
| `ui-context-menu` | 817 | — | — | Typed, plugin-extensible context menus with captured targets and shared Web presentation |
| `ui-plan` | 783 | — | plan/invalid-address, plan/not-found, plan/read-failed, tool/call, tool/ptc-dispatch, tool/ptc-dispatch-start | Plan mode controls, persistent transcript plan cards, and sidebar Markdown previews |
| `ui-session-status` | 739 | sessionStatus | session/event | Client Session status table over Host reading records: running state, the effective pending interaction, and read or unread reminders shared by client |
| `ui-session` | 674 | uiSession | — | Session Controller adapter for React and session-scoped slots |
| `ui-approval` | 653 | — | approval/request | Approval composer takeover over the scoped Remote Event waterfall |
| `ui-skill` | 616 | — | — | Web skill references and the dedicated skill tool row |
| `ui-creation-recommendations` | 603 | — | — | Body of the personalized page card: location choice, creation progress, Undo and Restore |
| `ui-account-notifications` | 583 | — | — | Display account notifications and refresh localized content |
| `ui-plugin-recommendations` | 535 | — | — | Official plugin card body with catalog text and enabling |
| `ui-action-cards` | 501 | actionCards | — | Action cards below completed answers: the shared card frame, kind bodies and the layer that hides the answer blocks offering them |
| `product-analytics` | 495 | productAnalytics | compaction/start, session/event | Desktop product event collection and authenticated Host reporting |
| `ui-brand-official` | 462 | — | — | Official DeepSeek Harness brand artwork and click-triggered home background |
| `store` | 427 | — | — | React-free observable and snapshot-store contracts with the shared Zustand/Immer engine |
| `ui-file-actions` | 424 | — | — | Original-file saving and image clipboard actions for Web and Desktop |
| `hmr` | 387 | — | — | Web client graph and rebuilt-bundle delivery over an authenticated Remote stream |
| `resources` | 371 | resources | — | Unified client resource model: protocol-registered providers turn URL addresses into live values, consumed through the useResource global standard hoo |
| `ui-settings-shell` | 352 | — | — | Settings page of the shell executor on the dsh web client's Plugins page: the command timeout and the per-stream output cap of the shell namespace |
| `ui-settings-agent-loop` | 314 | — | — | Settings page of the agent loop on the dsh web client's Plugins page: the parallel tool-call cap of the agent-loop namespace |
| `ui-file-drag` | 274 | fileDrag | — | Application-owned file drag transfers and localized failure feedback |
| `ui-entry-customization` | 231 | — | — | Customize plugin entries in the left sidebar, conversation views, and right sidebar, and quickly create new plugins. |
| `ui-settings-session-log` | 212 | — | — | General settings control for Session-log upload with DeepSeek API requests |
| `script-realm-iframe` | 189 | — | — | Optional iframe ScriptRealm provider |
| `script-realm` | 143 | scriptRealms | — | Direct-reference script environments and Cordis-owned provider registration |
| `ui-directory-picker-native` | 121 | — | — | Native directory-picker surface: the renderless workspace directory-flow occupant driving the local Desktop or Host OS chooser |
| `ui-responsive` | 77 | uiResponsive | — | Window media-query answers and mobile-device detection for every Web Client Slot component |
| `config` | 59 | config | — | Types of browser-synced plugin configuration |

## compaction/ (5 packages, 2920 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `compaction-basic` | 1806 | — | 9 names | Token-meter-driven compaction policy and LLM summarization backend for the DeepSeek Harness |
| `compaction` | 505 | compaction | compaction/end, compaction/prune, compaction/start, compaction/summary, compaction/summary-error, tool/result | Abstract compaction service seam (ctx.compaction) for the DeepSeek Harness |
| `compaction-tool-result-pruner` | 303 | toolResultPruner | compaction/prune, tool/result | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |
| `compaction-image-offload` | 197 | — | agent/request-error, compaction/summary-error, tool/result | Durable image offload for image-capable routes: replace over-budget request images with placeholders and retry |
| `command-compact` | 109 | — | — | Human-facing slash command for explicit session compaction |

## computer-use/ (1 packages, 65 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `computer-use` | 65 | computerUse | — | Exclusive named computer-use provider registration |

## connector/ (9 packages, 5360 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `dingtalk` | 1006 | — | — | DingTalk plugin: the official dws CLI with its skills, and sign-in from the Plugins page |
| `feishu` | 981 | — | — | Feishu plugin: the official lark-cli with its embedded skills, and account connection from the Plugins page |
| `cli-account` | 886 | cliAccounts | — | Host Service of CLI app plugins: each plugin registers its third-party CLI and account, and the Service gives the model the CLI's absolute path, runs  |
| `tencent-meeting` | 663 | — | — | Tencent Meeting plugin: the official tmeet with its skill, and account connection from the Plugins page |
| `wecom` | 609 | — | — | WeCom plugin: the official wecom-cli with its skills, and authorization from the Plugins page |
| `upstream-skills` | 514 | upstreamSkills | — | Host Service of CLI app plugins: each plugin registers its entry skill and a pinned directory of the vendor's GitHub repository, and the Service downl |
| `tencent-docs` | 235 | — | — | Tencent Docs plugin: Tencent Docs' hosted MCP server, authorized through the shared MCP manager |
| `linear` | 234 | — | — | Linear plugin: Linear's hosted MCP server, authorized through the shared MCP manager |
| `notion` | 232 | — | — | Notion plugin: Notion's hosted MCP server, authorized through the shared MCP manager |

## context/ (7 packages, 4565 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `agent-instructions` | 2114 | — | agent/pre-step, session/event, tools/result | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| `session-reference` | 1012 | sessionReferenceResolver | agent/pre-step, tool/result | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| `file-reference-local` | 523 | — | agent/created, agent/disposed, session/event, tool/result | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| `time-context` | 359 | — | agent/pre-step, tool/result | Durable per-step context with the current time and elapsed time |
| `tmux-context` | 272 | — | agent/pre-step | Opt-in durable per-step context with this agent's tmux pane and window location |
| `harness-dev-context` | 173 | — | — | Model context naming the DeepSeek Harness checkout and Web GUI URL without letting either change the system prompt |
| `file-reference` | 112 | fileReferences | — | File-reference discovery contract and shared @file grammar |

## core/ (10 packages, 15701 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `tools` | 4455 | tools | tool/call, tool/result, tools/change, tools/execute, tools/post-execute, tools/pre-execute, tools/result | Tool registry and execution pipeline for the DeepSeek Harness |
| `session` | 3776 | sessions | 47 names | Event-sourced session store for the DeepSeek Harness |
| `agent-loop` | 2130 | agentLoop | 16 names | The concrete agent loop plugin for the DeepSeek Harness |
| `agent` | 1831 | agents | 16 names | Agent interface, registry, initiator scope, and event vocabulary for the DeepSeek Harness |
| `tool-registry-ptc` | 1733 | — | sandbox/mode, session/event, tool/ptc-dispatch, tool/ptc-dispatch-start, tools/ptc-dispatch-log | PTC program execution, tool bindings, and generated SDK prompts |
| `system-prompt` | 1133 | systemPrompt | compaction/summary, system-prompt/assemble, system-prompt/change | System prompt assembly registry for the DeepSeek Harness |
| `scope` | 471 | — | — | Scoped-context registration primitive (scope tags, scope-filtered event dispatch) for the DeepSeek Harness |
| `agent-default-model` | 98 | agentDefaultModel | — | Default model selection shared by Agent entry points |
| `agent-tool-presentation` | 54 | — | — | Deprecated tool presentation selector; use dsh-tool-registry-native or dsh-tool-registry-ptc directly |
| `tool-registry-native` | 20 | — | — | Native tool registry plugin |

## credentials/ (3 packages, 1956 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `credentials-local` | 930 | — | — | File-backed credentials provider ($DSH_HOME/.env under the live process environment) for the DeepSeek Harness |
| `authorization` | 541 | authorization | — | Authorization seam (ctx.authorization): plugin-owned flows that obtain a credential through a conversation with the human |
| `credentials` | 485 | credentials | — | Abstract credential seam (ctx.credentials): settings carry references to secrets, providers own the values |

## deliverables/ (3 packages, 1478 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `workspace-changes` | 1320 | workspaceChanges | 9 names | Per-turn workspace file changes recorded from git working-tree snapshots and whole-file captures, with per-file comparisons, for the DeepSeek Harness |
| `tool-present` | 127 | — | tools/result | Explicit workspace file delivery declarations for the DeepSeek Harness |
| `deliverable-file-references` | 31 | — | — | Shared model guidance for file links and deliverables across DeepSeek Harness hosts |

## document/ (2 packages, 2713 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `office-kit` | 1922 | officeKit | session/disposed | Shared Office rendering, conversion, and recalculation with bounded queues and caching |
| `tool-document` | 791 | — | agent/created, session/event, tools/result | Model-facing Office tools for rendering, converting, and recalculating documents |

## experimental/ (79 packages, 169027 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `client-ui-forge` | 28898 | forgeChanges, forgePanel | 9 names | Session panel entries for a Session's change requests, with a worktree option for new Sessions and its Host Remote |
| `liveshare` | 21063 | liveshareShares | 52 names | Opt-in LiveShare host bundle: share a Session through a separate Relay at the view or bounded-write tier, with forking and attachment uploads as indep |
| `inspector` | 16314 | inspector | — | Experimental cross-realm CDP hub for Host debugging and Client Runtime inspection |
| `webworker-runtime` | 14792 | — | fs/promises | Browser-only harness runtime: in-memory VFS, module transform and loader, postMessage tunnel, and the dedicated Web Worker assembly, with the Node-com |
| `timeline` | 10570 | timeline | 12 names | Replace Todo in long-running sessions with task trees, a live progress bar, and timed reports |
| `im` | 6876 | im | 21 names | Platform-neutral IM host: intake, message store, im/message waterfall, hosted sessions, send funnel and output renderers |
| `client-ui-stats` | 6546 | — | 11 names | Per-turn and per-step context, timing, cache, and tool-cost table contributed as an experimental conversation View |
| `client-ui-office-frame-forwarding` | 5161 | — | office/document-expired, office/frame-retry | Experimental Desktop Office native read-only preview |
| `cua` | 4530 | cuaAccess, cuaPrograms | agent/created, agent/error, agent/inbox/inserted, agent/pre-step, session/event, tools/execute, tools/result | Shared Computer Use application objects, authorization, and logged tool execution |
| `forge-gitlab` | 3853 | — | — | GitLab provider for the experimental forge registry, read and written through the GitLab CLI on the host |
| `claude-code-mods` | 3818 | claudeCodeMods | agent/created, agent/disposed, agent/pre-step, session/event, tools/execute, tools/post-execute, tools/result | Experimental bridge: load Claude Code mods (hooks modules) and run their hook chains on DeepSeek Harness extension points |
| `forge-github` | 3574 | — | — | GitHub provider for the experimental forge registry, read through the GitHub CLI on the host |
| `session-inspector` | 3218 | — | tool/call, tool/result | Experimental virtualized Session log and live Chat group/node inspectors |
| `deepseek-chat-import` | 2927 | deepseekChatImport | session/title, tool/call, tool/result | Import DeepSeek chat exports as stored Sessions in a chosen Workspace |
| `client-ui-connectors` | 2675 | connectors | — | Plugins page tab that lists, installs, and opens the official connectors and manages custom MCP servers |
| `frame-forwarding` | 2463 | frameForwarding | — | Experimental native frame forwarding: transferable channels whose producer processes present frames through Desktop shared textures |
| `client-ui-voice-input` | 2178 | — | — | Record speech and insert editable text into the conversation draft |
| `forge` | 2160 | forge | — | Provider-neutral change request registry with shared status polling |
| `environment` | 2145 | environments | — | Runs tool-owned functions in provider-managed execution processes, with calls back to host handlers |
| `webworker-packer` | 1452 | — | — | Build-time packer for the browser runtime's base VFS image and ordered data-overlay archives |
| `worktree` | 1445 | worktrees | workspace/session-archived, workspace/session-unarchiving | Creates a named Git worktree and changes the calling Session working directory |
| `tool-session-query` | 1414 | — | — | Workspace-authorized model-facing session history search, trace, and event read tools |
| `forge-session` | 1354 | forgeSession | session/disposed, session/event, tool/call, tool/ptc-dispatch, tool/result, tools/result | Binds change requests to the Session that created, pushed, or tracked them |
| `liveshare-protocol` | 1173 | — | — | Liveshare wire frames and the identity contract shared by the owner bundle and the Relay |
| `client-ui-read-aloud` | 1051 | — | — | Read assistant replies aloud from the message action row |
| `speech-to-text-sensevoice` | 922 | — | — | Local SenseVoice ONNX transcription with a managed sherpa-onnx process |
| `auto-review` | 876 | — | subagent/descriptor, tool/call, tool/ptc-dispatch-start, tools/pre-execute | Per-tool LLM authorization review for the DeepSeek Harness Auto permission preset |
| `translator` | 825 | translator | — | Machine translation with reusable Session results |
| `cua-windows` | 774 | — | — | Windows C# computer use through shared application and window objects |
| `client-ui-cot-translation` | 765 | cotTranslation | llm/adapters-updated, settings/document-updated | Optional machine translation of expanded reasoning, preserving original Session text |
| `cua-macos` | 763 | — | agent/pre-step, session/event | macOS native provider for shared Computer Use application and window objects |
| `hook-protocol` | 759 | — | hook/invoked, hook/result | Shared Claude Code / Codex hook wire protocol: matcher engine, stdin/exit-code/stdout codec, multi-hook merge, and hook/* session events |
| `terminal-panel` | 755 | — | — | Persistent Agent terminals shown in the Web sidebar, plus read-only access to the user's terminals |
| `browser-use-stagehand-native` | 738 | — | tools/execute | Experimental Stagehand browser tools with separately configured native models |
| `environment-ssh` | 670 | — | fs/promises | OpenSSH transport for the execution environment, with strict host-key checking |
| `tool-terminal` | 623 | — | — | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |
| `read-aloud` | 622 | readAloud | — | Experimental paced read-aloud of assistant replies for browser clients |
| `im-session-commands` | 600 | — | im/message | Slash-command handling at the head of the dsh-im message waterfall |
| `cua-mcp` | 586 | — | tools/call, tools/list | Computer Use as an MCP stdio server: a dsh profile bundle that exposes cua_run_code to external agent harnesses |
| `tool-ralph` | 525 | — | — | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| `browser-use-runtime` | 502 | — | agent/created, system-prompt/assemble, tools/change, tools/execute | Session-owned browser resource lifecycles and MCP integration for experimental providers |
| `hooks-claude-code` | 492 | — | agent/created, agent/pre-step, agent/turn-stopping, subagent/end, subagent/start, tools/post-execute, tools/pre-execute | Bridge plugin: run a Claude Code hooks.json / settings hook config on the DeepSeek Harness interception seams |
| `speech-to-text` | 468 | speechToText | — | Experimental speech recognition with independently selectable providers |
| `webhook` | 457 | webhookRuntime | — | Fire-and-forget webhook rule runtime that creates Workspace-backed DeepSeek Harness Sessions |
| `subagent-oar` | 456 | — | — | Experimental one-shot subagents through OAR runtimes |
| `hooks-codex` | 418 | — | agent/created, agent/pre-step, agent/turn-stopping, tools/post-execute, tools/pre-execute | Bridge plugin: run a Codex hooks.json hook config on the DeepSeek Harness interception seams |
| `client-ui-sidechat` | 404 | — | session/fork-unavailable | Branch the conversation at its current point into a side conversation that opens in the right Sidebar |
| `environment-ssh-config` | 379 | — | — | Execution environments contributed from OpenSSH configuration aliases |
| `speech-to-text-deepseek` | 372 | — | — | DeepSeek speech recognition through the /v1/tools/asr API, authenticated by the DeepSeek account or API key |
| `client-ui-claude-code-mods` | 359 | — | — | Web band above the prompt for Claude Code mods: draws each session's mod tree and sends button presses back to the bridge |
| `text-to-speech` | 337 | textToSpeech | — | Experimental speech synthesis with independently registered providers |
| `text-to-speech-deepseek` | 337 | — | — | DeepSeek speech synthesis through the /v1/tools/tts API, authenticated by the DeepSeek account or API key |
| `webhook-github` | 286 | — | — | Signed GitHub HTTP webhook adapter for the DeepSeek Harness webhook runtime |
| `sandbox-policy-git` | 221 | — | agent/created, agent/disposed, session/event | Grants a Session that works in a linked Git worktree write access to its repository's Git directory |
| `computer-use-cua-driver-native` | 183 | — | tools/execute | Experimental computer-use provider embedding the Cua Driver native npm SDK |
| `session-title-all-prompts-llm` | 175 | — | — | All-user-messages LLM provider plugin for DeepSeek Harness session titles |
| `api-speech-to-text` | 137 | speechController | — | Authenticated experimental speech transcription for browser clients |
| `tool-subagent-oar` | 103 | — | — | Delegate standalone tasks to configured external subagent providers |
| `environment-local` | 91 | — | — | Local execution environment provider using a managed Node process |
| `tool-worktree` | 86 | — | — | Model tool that creates and enters a new Git worktree |
| `computer-use-cua-driver-mcp` | 72 | — | — | Experimental computer use through an installed Cua Driver MCP executable |
| `skill-badge` | 60 | — | — | Bundled dsh badge skill provider for DeepSeek Harness |
| `llm-mock` | 56 | — | — | Keyless mock model route that answers every call with fixed text |
| `browser-use-playwright-mcp` | 51 | — | — | Experimental per-Session Chromium browser tools through @playwright/mcp |
| `browser-use-chrome-devtools-mcp` | 43 | — | — | Experimental per-Session Chromium browser tools through chrome-devtools-mcp |
| `inspector-profile` | 3 | — | — | Optional Web bundle for raw Session logs and Chat node inspection |
| `badge-skill-bundle` | 2 | — | — | Let agents add a “powered by dsh” badge to documents, pull requests, and other outputs. |
| `cot-translation-bundle` | 2 | — | — | Experimental machine translation of expanded reasoning |
| `cua-bundle` | 2 | — | — | Optional Computer Use for macOS and Windows |
| `forge-bundle` | 2 | — | — | Experimental change request panel and worktree option for Sessions in Git repositories |
| `im-bundle` | 2 | — | — | Connect Feishu/Lark chats to one shared agent session. |
| `office-frame-forwarding-bundle` | 2 | — | — | Experimental native read-only Office preview; disabled by default, renders only in Desktop |
| `plugin-market-bundle` | 2 | — | — | Experimental custom plugin indexes: a Discover tab that browses and installs bundles from plugin indexes |
| `ralph-bundle` | 2 | — | — | Run explicitly requested repeated work with fresh agents. |
| `read-aloud-bundle` | 2 | — | — | Experimental read-aloud of assistant replies with DeepSeek cloud speech synthesis |
| `session-search` | 2 | — | — | Give agents tools to search and read earlier sessions from the current workspace. |
| `session-titles-bundle` | 2 | — | — | Refresh session titles as new human prompts arrive. |
| `terminal-bundle` | 2 | — | — | Let the agent run long-lived commands in terminals you can watch in the sidebar. |
| `voice-input-bundle` | 2 | — | — | Experimental voice input with DeepSeek cloud recognition through a DeepSeek account or API key, and optional local SenseVoice |

## extensions/ (6 packages, 31496 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `cordis-host-runner` | 16990 | cordisInspect, dynamicCordisRunner | 64 names | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half packages |
| `cordis-client-runner` | 11426 | cordisInspect, dynamicCordisRunner | — | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entries |
| `ui-cordis` | 2012 | — | — | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |
| `creation-recommendations` | 543 | — | agent/created, agent/disposed | Create persistent removable interface plugins from explicit conversation needs |
| `plugin-recommendations` | 453 | pluginRecommendations | — | Official plugin suggestions with explicit user activation and persistent conversation decisions |
| `tool-cordis` | 72 | — | — | Read-only runtime API inspection for Harness plugin development |

## feedback/ (2 packages, 687 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `message-feedback` | 490 | messageFeedback | feedback/committed, feedback/message-delete, feedback/message-put | Canonical Session-log ratings and notes for finalized assistant messages |
| `command-feedback` | 197 | sessionFeedback | feedback/record | Log-only session feedback: the record event, the sessionFeedback Host Remote, and the human-facing slash command |

## fs/ (8 packages, 7449 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `tool-fs` | 2462 | — | fs/delete-intent, fs/edit-intent, fs/observed, fs/write-intent | Model-facing filesystem tools (read, write, edit) over the DeepSeek Harness filesystem seam (ctx.fs) |
| `tool-fs-search` | 1543 | — | tools/post-execute | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| `fs-local` | 1424 | — | — | Local-filesystem implementation of the DeepSeek Harness filesystem seam (ctx.fs) |
| `fs` | 685 | fs | fs/delete-intent, fs/edit-intent, fs/observed, fs/write-intent | Abstract filesystem capability seam (ctx.fs) for the DeepSeek Harness — vocabulary types, the FileSystem service (text IO + optional version-guarded a |
| `tool-str-replace-editor` | 537 | — | fs/edit-intent, fs/observed, fs/write-intent | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |
| `fs-patch` | 350 | — | — | Pure Codex-style patch parser and LF text updater with structured match failures |
| `fs-sandbox` | 278 | — | — | Sandbox-enforcing implementation of the DeepSeek Harness filesystem seam: fences write/edit by the per-call sandbox mode (read-only denies mutation, w |
| `fs-observation-policy` | 170 | — | fs/delete-intent, fs/edit-intent, fs/observed, fs/write-intent | File-context policy plugin for the DeepSeek Harness — observed-state, read-before-edit, and version-guarded write/edit added over the ctx.fs provider  |

## goal/ (4 packages, 2502 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `goal` | 1309 | goals | agent/created, goal/activation-changed, goal/change, goal/changed, session/event | Event-sourced same-session goal state and lifecycle service for the DeepSeek Harness |
| `goal-round-driver` | 510 | — | 10 names | Race-fenced same-session goal-round driver |
| `tool-goal` | 483 | — | — | Model-facing same-session goal tools with execution-time authority checks |
| `command-goal` | 200 | — | — | Human-facing slash command for persisted same-session goals |

## guard/ (2 packages, 326 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `repeat-tool-reminder` | 245 | — | agent/pre-step, tools/post-execute | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| `timeout-policy` | 81 | — | tools/execute | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOOL_TIMEOUT when it wins |

## host/ (11 packages, 5273 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `open-in-app` | 1663 | — | — | Host half of open-in-app: resolved application catalog, icons, and the launch endpoint as three webServer routes |
| `webserver` | 991 | webServer | — | Web route-registration plugin: HTTP and upgrade routes, per-Peer index transform taps, and static dist fallback |
| `directory-picker-native` | 781 | — | — | Native-OS-chooser backend of the directory-picker seam for the DeepSeek Harness web GUI host |
| `authentication-token` | 629 | — | — | Default token authentication provider and HTTP cookie exchange |
| `directory-picker-browse` | 324 | — | — | In-app browsing backend of the directory-picker seam (listing/creation primitives over the host filesystem) |
| `directory-picker-auto` | 217 | — | — | Adaptive chooser of the directory-picker seam: resolves the host situation at boot and mounts the native or browse backend for the DeepSeek Harness we |
| `plugin-inventory` | 198 | — | — | Read-only Remote projection of current Cordis Loader plugin state |
| `directory-picker` | 154 | directoryPicker | — | Abstract workspace-directory picking seam (ctx.directoryPicker) for the DeepSeek Harness web GUI host |
| `frontend-static` | 153 | — | — | SPA dist server for the Web shell: owns the webserver fallback seat, serving explicit index entries and static assets with traversal rejection and 404 |
| `product-telemetry-otel` | 121 | productTelemetry | — | Explicit product usage events exported through OpenTelemetry HTTP logs |
| `authentication-desktop` | 42 | — | — | Desktop private-channel authentication provider |

## identity/ (1 packages, 100 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `anonymous-user-id` | 100 | — | — | Shared anonymous user identity for DeepSeek Harness telemetry and feedback correlation |

## interaction/ (6 packages, 3760 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `user-questions` | 985 | userQuestions | agent/inbox/claimed, agent/inbox/discarded, session/event, tool/call, tool/ptc-dispatch, tool/result | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |
| `commands` | 734 | commands | command/done, command/run, commands/change | Plugin-owned human command registry for DeepSeek Harness UIs |
| `permission-presets` | 641 | permissionPresets | agent/created, approval/policy, sandbox/mode, session/end-seed | User-facing permission presets (ctx.permissionPresets) for the DeepSeek Harness: one product-level Permissions select bundling the sandbox-mode and ap |
| `action-cards` | 638 | actionCards | agent/pre-step | Optional action cards below answers: card state, user actions and status notices |
| `user-approval` | 430 | approval | approval/asked, approval/decided, approval/policy, approval/request | User-approval seam (ctx.approval) for the DeepSeek Harness: one-shot permission decisions dispatched to composed answerers over the approval/request w |
| `tool-ask-user` | 332 | — | — | Model-facing ask_user_question tool over the ctx.userQuestions seam |

## jobs/ (3 packages, 2476 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `jobs-local` | 1055 | — | job/registered, job/settled | Process-local implementation of the DeepSeek Harness background job registry seam |
| `jobs` | 722 | jobs | job/registered, job/settled, tool/call, workspace/session-activity, workspace/session-stop | Background job registry (ctx.jobs) for the DeepSeek Harness — shared ids, owner isolation, polling, cancellation, and completion listeners for long-ru |
| `tool-jobs` | 699 | — | agent/inbox/claimed, agent/inbox/inserted, session/event, tools/pre-execute | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |

## llm/ (9 packages, 16143 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `llm-pi-ai` | 5052 | piAiProviders | — | pi-ai-backed DeepSeek adapter for the DeepSeek Harness LLM seam (design-verification twin of dsh-llm-deepseek) |
| `llm` | 4273 | llm | llm/adapters-updated, llm/model-discovery-rejected, llm/models-updated, llm/stream | Provider-neutral LLM service interface for the DeepSeek Harness |
| `llm-deepseek` | 3861 | — | llm/models-updated | DeepSeek Messages adapter |
| `token-meter` | 1627 | tokenMeter | compaction/prune, compaction/summary, llm/retry, llm/retry-started, session/event | Replay-aware token measurement service (ctx.tokenMeter) for the DeepSeek Harness |
| `llm-retry` | 319 | — | agent/request-error, llm/retry, llm/retry-started | Provider-routed LLM request retry policy for the DeepSeek Harness |
| `deepseek-llm-api-extensions` | 308 | deepseekLlmApiExtensions | — | Additive request-field registry for the official DeepSeek LLM API adapter |
| `llm-deepseek-account` | 272 | — | agent/error | DeepSeek account provider authentication and discovery |
| `plugin-package-inventory-deepseek` | 233 | — | — | Active Loader-backed plugin package inventory for official DeepSeek LLM API requests |
| `llm-deepseek-api-key` | 198 | — | — | DeepSeek api-key provider authentication and discovery |

## lsp/ (3 packages, 2516 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `lsp-stdio` | 1757 | — | workspace/configuration | Generic stdio language-server provider for the DeepSeek Harness LSP capability seam (ctx.lsp) — spawns configured servers, translates JSON-RPC, and se |
| `tool-lsp` | 439 | — | — | Model-facing lsp tool over the DeepSeek Harness LSP capability seam (ctx.lsp) — one read-only tool with goToDefinition/findReferences/goToImplementati |
| `lsp` | 320 | lsp | — | Abstract LSP capability seam (ctx.lsp) for the DeepSeek Harness — language-server provider registry keyed by branded id and extension mapping, order-i |

## mcp/ (4 packages, 5267 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `mcp-client` | 3630 | mcpClientHost | agent/disposed, tools/list | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |
| `mcp-manager` | 854 | mcpManager | — | MCP server manager: a settings-driven fleet of mcp-client instances with runtime status, restart, and probe |
| `mcp-account` | 559 | mcpAccounts | — | MCP connector accounts on the Plugins page: each connector's OAuth server in the connector account registry, authorized through the MCP manager |
| `mcp-resources` | 224 | mcpResources | — | Scoped MCP resource discovery and reading through shared model tools |

## plan/ (1 packages, 617 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `plan-mode` | 617 | planMode | agent/created, agent/pre-step, command/done, command/run, plan/mode, session/event | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |

## preset/ (3 packages, 1193 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `agent-preset-registry` | 1096 | agentPresets | session/event, tools/change | Declarative Agent preset registry and profile-backed editing |
| `persona` | 67 | — | — | Composition-authored deployment persona section for the DeepSeek Harness |
| `agent-preset` | 30 | — | — | Declare an Agent capability composition in Cordis YAML |

## ptc-runtime/ (2 packages, 4520 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `ptc-runtime-node` | 4129 | — | sandbox/mode, session/event | Node PTC execution with async function, REPL, scoped REPL and VM Script evaluators and optional retained state |
| `ptc-runtime` | 391 | ptcRuntime | — | Abstract PTC execution seam (ctx.ptcRuntime) for the DeepSeek Harness |

## sandbox/ (4 packages, 3976 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `sandbox-windows-acl` | 2194 | — | — | Windows ACL write-restriction sandbox backend (restricted-token spawn with capability-SID write allowlist) for the DeepSeek Harness sandbox seam |
| `sandbox` | 760 | sandbox | — | Abstract process-sandbox seam (ctx.sandbox) for the DeepSeek Harness: same-world confinement vocabulary and the SandboxProvider contract |
| `sandbox-local` | 686 | — | — | Local process-sandbox backends for the DeepSeek Harness sandbox seam: bwrap, the npm-distributed landlock-run launcher, macOS Seatbelt, or the Windows |
| `sandbox-policy` | 336 | sandboxPolicy | sandbox/mode | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and workspace root, shared by every enforcin |

## schedule/ (2 packages, 4283 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `schedule` | 3791 | schedule | schedule/change, schedule/changed, schedule/input-invalid, schedule/resolve-agent, schedule/target-archived, session/not-found, workspace/session-activity, workspace/session-stop | Host-wide durable reminders with shared management and delivery to existing or new Sessions |
| `tool-schedule` | 492 | — | — | Model-facing scheduled task tools (schedule_create, schedule_list, schedule_view, schedule_edit) over the Host ctx.schedule service |

## sdk/ (3 packages, 3314 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `client` | 1438 | — | agent/inbox/spliced, command/done, command/run, session/prompt, session/query, session/resume, session/working-directory/get, session/working-directory/set | TypeScript client SDK for driving a DeepSeek Harness runtime subprocess over stdio JSON-RPC: the DeepSeekHarness high-level turns API and the lower-le |
| `server` | 1299 | — | 18 names | Stdio JSON-RPC server plugin for out-of-process DeepSeek Harness SDK clients |
| `protocol` | 577 | — | approval/request, session/prompt, session/query, session/resume, session/wait, session/working-directory/get, session/working-directory/set | Shared wire protocol for the DeepSeek Harness SDK runtime: the newline-delimited JSON-RPC stdio transport and the named request, result, and notificat |

## session/ (23 packages, 23344 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `session-persistence-jsonl` | 5218 | — | session/disposed, session/event, session/flush | JSONL durable session persistence backend for the DeepSeek Harness |
| `session-persistence-sqlite` | 3788 | — | compaction/prune, compaction/summary, session/disposed, session/event, session/flush, storage/unreadable, tool/call, tool/result | SQLite Session event storage backend for the DeepSeek Harness |
| `session-format-v0-to-v1` | 2879 | — | 35 names | Frozen released-v0 Session codec and identity migration to v1 |
| `session-format-v3-to-v4` | 1717 | — | 41 names | Streaming tool-role migration and delivery validation from Session V3 to V4 |
| `session-format-v1-to-v2` | 1256 | — | 11 names | Frozen released-v1 Session codec and assistant-stream migration to v2 |
| `session-projection` | 1031 | sessionProjections | session/created, session/event | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessionProjections registry serving whole curr |
| `session-title` | 1025 | sessionTitle | llm/stream, session/disposed, session/event, session/title | Log-backed session title service and provider registry for the DeepSeek Harness |
| `session-format` | 945 | — | — | Streaming adjacent Session format migration machinery |
| `session-format-v2-to-v3` | 815 | — | 15 names | Streaming system-prompt, canonical-envelope and PTC migration into V3 |
| `session-telemetry-otel` | 661 | — | feedback/committed, feedback/message-delete, feedback/message-put, feedback/record, session/disposed, session/event | Feedback-authorized Session logs over byte-bounded OpenTelemetry HTTP requests |
| `session-persistence` | 659 | sessionPersistence | — | Abstract durable session persistence seam (ctx.sessionPersistence) for the DeepSeek Harness |
| `session-projection-cache` | 579 | sessionProjectionCache | session/created, session/disposed, session/event | Persisted projection cache (ctx.sessionProjectionCache): durable per-session checkpoint records on the session_projcache storage domain (per-record la |
| `session-telemetry` | 479 | sessionTelemetry | agent/error, session/created, session/disposed, session/event, session/flush, tool/result | SessionTelemetryBackend seam for the DeepSeek Harness: session-event capture, projection, redaction, and handoff to a reporting backend |
| `session-log-deepseek` | 417 | sessionLogDeepSeek | tool/result | Incremental lossless session-log request extension for the official DeepSeek LLM API |
| `working-directory` | 319 | workingDirectory | system-prompt/assemble | Session working directories with durable changes and model context |
| `session-stats` | 299 | — | tool/call, tool/result | Whole-log conversation counts and wall times projection (sessionStats) for the DeepSeek Harness |
| `session-title-llm` | 291 | — | session/title-llm-request | Shared LLM generation policy for DeepSeek Harness session-title providers |
| `session-turn-outline` | 229 | — | — | Whole-log turn outline projection (turnOutline) for the DeepSeek Harness |
| `message-quotes` | 208 | — | — | Selected-text quotation and Markdown blockquote presentation |
| `session-title-first-prompt-llm` | 166 | — | — | First-message LLM provider plugin for DeepSeek Harness session titles |
| `session-format-catalog` | 150 | — | — | Build-static first-party Session format codec and migration catalog |
| `tool-session-control` | 130 | — | session/agent-busy | Send model-authored messages to ordinary Web Sessions with acceptance receipts |
| `session-checkpoint-policy` | 83 | — | agent/pre-step, llm/stream, tools/execute | Semantic session durability checkpoints before model requests and tool side effects |

## session-query/ (4 packages, 6305 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `session-query` | 2285 | sessionQuery | todo/write, tool/call, tool/result | Combined session query service contract with concrete reads, traces, and filters |
| `session-log-export` | 2015 | sessionLogDownload | agent/inbox/spliced, command/executed, compaction/summary, session/title, team/message/queued, tool/call, tool/ptc-dispatch, tool/result | Web Session-log ZIP export and Session Markdown copy |
| `session-query-sqlite` | 1782 | — | — | Concrete ctx.sessionQuery backend with SQLite FTS5 search |
| `tool-session-list` | 223 | — | — | Read-only paginated Workspace and Session metadata tools |

## settings/ (1 packages, 704 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `settings` | 704 | settings | settings/document-updated | Abstract user-settings seam (ctx.settings) for the DeepSeek Harness |

## shared-texture/ (1 packages, 176 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `shared-texture` | 176 | desktopFrameReceiver, sharedTexture | — | Host and Client shared-texture Cordis services (ctx.sharedTexture) and renderer bridge types |

## shell/ (10 packages, 4896 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `tool-pwsh` | 946 | — | — | Model-facing pwsh tool over the bash executor seam |
| `tool-bash` | 872 | — | — | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| `pwsh-local` | 528 | — | — | Local PowerShell implementation of the DeepSeek Harness bash executor seam |
| `tool-pwsh-persistent` | 500 | — | — | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |
| `tool-bash-persistent` | 488 | — | — | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| `bash-local` | 404 | — | — | Local-subprocess implementation of the DeepSeek Harness bash executor seam |
| `shell` | 377 | shell | — | Abstract bash executor seam (ctx.shell) for the DeepSeek Harness |
| `pwsh-sandbox` | 320 | — | — | Sandbox-consuming implementation of the DeepSeek Harness PowerShell executor seam (confines every command via ctx.sandbox, reports denial/enforcement  |
| `shell-env` | 255 | shellEnv | — | Tool-independent managed DSH_* shell environment registry |
| `bash-sandbox` | 206 | — | — | Sandbox-consuming implementation of the DeepSeek Harness bash executor seam (confines every command via ctx.sandbox, reports denial/enforcement result |

## skill/ (5 packages, 2946 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `skill-filesystem` | 1064 | — | fs/observed | Local filesystem skill provider for the DeepSeek Harness |
| `skill` | 902 | skills | — | Agent skill provider registry for the DeepSeek Harness |
| `tool-skill` | 453 | — | agent/pre-step | Model-facing skill loading tool for the DeepSeek Harness |
| `tool-workspace-dependencies` | 388 | — | — | The load_workspace_dependencies tool: absolute paths into a bundled Python, Node.js, and pnpm payload |
| `skill-office` | 139 | — | — | Bundled Word, PowerPoint, and Excel workflows and Office operation guidance |

## spill/ (3 packages, 1211 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `spill-local` | 727 | — | — | Local-filesystem implementation of the DeepSeek Harness spill storage seam (private session-scoped files) |
| `spill-policy` | 346 | — | tools/post-execute, tools/ptc-dispatch-log | Token-budgeted tool-result retention with recoverable text and image paths |
| `spill` | 138 | spillStore | — | Abstract spill storage seam (ctx.spillStore) for the DeepSeek Harness — save oversized tool text and return a retrieval locator |

## ssh/ (5 packages, 2080 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `ssh` | 1527 | ssh | — | Shared OpenSSH connection and versioned POSIX remote helper |
| `subprocess-ssh` | 345 | — | — | Subprocess and terminal provider over the shared POSIX SSH helper |
| `fs-ssh` | 136 | — | — | Filesystem provider over the shared POSIX SSH helper |
| `ssh-helper-runtime` | 39 | — | — | Private executable carrier for the POSIX SSH helper and managed workers |
| `sandbox-ssh` | 33 | — | — | Remote POSIX sandbox argv provider over the shared SSH helper |

## storage/ (4 packages, 2634 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `storage-domain` | 910 | storageDomain | — | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for the DeepSeek Harness |
| `storage-json` | 844 | — | — | JSON file KV storage backend for the DeepSeek Harness storage hub |
| `storage-sqlite` | 516 | — | — | SQLite storage backend (kv facet) for the DeepSeek Harness storage hub |
| `storage` | 364 | storage | — | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the DeepSeek Harness |

## subagent/ (9 packages, 10457 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `subagent` | 5539 | subagents | 28 names | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| `subagent-codex` | 1277 | — | — | One-shot Codex subagent provider over the official app-server protocol |
| `tool-subagent` | 910 | subagentModelSelection | subagent/model-selection-policy, subagent/provider-added, subagent/provider-removed | Model-facing subagent delegation tool over the ctx.subagents seam |
| `subagent-claude-code` | 893 | — | — | One-shot Claude Code subagent provider over the official Agent SDK |
| `subagent-acp` | 747 | — | — | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol |
| `subagent-dsh-sdk` | 561 | — | session/wait | Out-of-process SDK subagent backend: drives a child DeepSeek Harness runtime subprocess over stdio JSON-RPC through the TypeScript SDK client |
| `tool-subagent-control` | 388 | — | agent/disposed, agent/inbox/inserted | Shared messaging, interruption, and child discovery tools for subagents |
| `subagent-fork-in-process` | 83 | — | — | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| `subagent-spawn-in-process` | 59 | — | — | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |

## subprocess/ (3 packages, 6910 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `subprocess-local` | 5139 | — | — | Local-subprocess implementation of the DeepSeek Harness subprocess seam |
| `win32-process` | 1195 | — | — | Shared low-level Win32 process, stdio, and Job Object primitives |
| `subprocess` | 576 | subprocess | — | Subprocess seam (ctx.subprocess) for the DeepSeek Harness — managed process groups, bounded spill-backed output, and escalated kills behind one abstra |

## team/ (2 packages, 1373 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `agent-team` | 1115 | agentTeams | agent/created, team/member, team/message/delivered, team/message/queued, team/mode, team/task | Shared task DAG and change waits for subagent trees |
| `tool-agent-team` | 258 | — | agent/created, agent/disposed, session/event, subagent/start, team/mode | Scoped model-facing Agent Teams tools over ctx.agentTeams |

## telemetry/ (1 packages, 553 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `otel` | 553 | otel | — | Cordis service for independent ordinary-event and byte-bounded Session-log OTLP channels |

## terminal/ (2 packages, 2063 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `terminal-bash` | 1369 | — | sandbox/mode, session/event | Persistent shell PTY backend over the DeepSeek Harness subprocess terminal primitive |
| `terminal` | 694 | terminals | — | Persistent PTY session seam for the DeepSeek Harness — owner-scoped ids, backend registry, interactive sends, reads, signals, and awaited cleanup |

## test-support/ (8 packages, 12014 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `session-snapshot` | 4825 | — | 12 names | Session-log snapshot core with an ACP protocol adapter, expected-output normalization, and fixture invariants |
| `client-runtime` | 3303 | — | account/watch, session/control, session/follow, session/list, settings/describe, terminal/watch, workspace/follow | Browser test runtimes: a jsdom slot bench with test-owned Session and Workspace doubles, and a whole-client tier that boots the web roster through the |
| `llm-replay` | 1212 | — | compaction/summary, llm/stream | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (keyless snapshot tests) |
| `llm-mock-server` | 1018 | — | — | Scriptable Messages HTTP/SSE fault server for LLM recovery tests |
| `remote-mock` | 929 | — | — | Endpoint-named mock for Typert Remote traffic: unary answers and stream scripts per <namespace>/<method>, live stream control, a log, and the Connecti |
| `loader-smoke` | 375 | — | agent/created, agent/inbox/spliced, session/event | Shared subprocess and direct-agent harness for keyless real-Loader example smoke tests |
| `agent-loop-testkit` | 211 | — | — | Prerequisite mounting, production AgentLoop drivers, and Inbox stubs for tests |
| `tool-testkit` | 141 | — | — | Tool definition and execution fixtures for tests and benchmarks |

## todo/ (1 packages, 493 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `tool-todo` | 493 | — | agent/pre-step, todo/write | Model-facing todo_write tool over the DeepSeek Harness event-sourced session log |

## typert/ (4 packages, 10891 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `generator` | 7602 | — | — | TypeScript project analyzer and model-driven Typert artifact generator |
| `protocol` | 1805 | typert | — | Compiler-independent Remote metadata and Typert provider protocols |
| `registry` | 977 | — | — | Runtime registry for generated package reflection and Zod schemas |
| `loader` | 507 | — | — | Loader integration for generated Typert package contributions |

## util/ (24 packages, 8555 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `time` | 1708 | — | — | Strict instant and IANA zone parsing, millisecond spans, and bounded Cron/RRULE recurrence arithmetic |
| `native-command` | 1052 | — | — | Host-native command and path-opening utilities with shell-free execution, cancellation, desktop detection, and WSL handoff |
| `values` | 975 | — | — | Duplicate-install-safe value primitives for the DeepSeek Harness |
| `http-proxy` | 737 | — | — | Process-wide outbound HTTP proxy policy for DeepSeek Harness: resolve it from the launch environment and install it as undici's global dispatcher |
| `plugin-market-index` | 535 | — | — | Plugin market index format 1: JSON validation, relative icon resolution, and pinned install arguments |
| `plugin-detail` | 485 | — | — | Plugin detail documents: meta.detail or README selection, image paths, and local and npm CDN file sources |
| `output-retention` | 460 | — | — | Zero-dependency bounded-retention primitive: ItemRetainer/TextRetainer + neutral notice helpers (what did we keep, what did we omit) |
| `official-bundles` | 308 | — | — | Installation-owned lists of official dsh bundles (shipped profile templates, optional, on-demand, connector, and retired bundles) and the plugin manag |
| `text-search` | 301 | — | — | Multilingual fuzzy filtering for in-memory search lists |
| `atomic-write` | 293 | — | — | Atomic file replacement: exclusive-create random-suffix temp + rename carrying the caller-stated permissions (writeFileAtomic) |
| `home-paths` | 238 | — | — | Shared filesystem path helpers for the DeepSeek Harness |
| `code-language` | 233 | — | — | Single file-extension to syntax-highlighting language table shared by Client code surfaces and the Host read card |
| `workspace-path` | 232 | — | — | Browser-safe Workspace path and display helpers |
| `timeout` | 212 | — | — | Zero-dependency timeout/deadline primitive: clampTimeout, deadline, timeoutOf, TimeoutReason (timing + classification only, no termination) |
| `package-manifest` | 185 | — | — | Shared type declarations for package.json.dsh configuration fields |
| `launch-environment` | 137 | — | — | Immutable DeepSeek Harness launch environment that records which layer supplied each value |
| `ripgrep` | 109 | — | — | Packaged ripgrep resolution and subprocess streaming helpers |
| `deque` | 95 | — | — | Zero-dependency circular deque with amortized constant-time end operations and bounded vacant storage |
| `file-drag` | 76 | — | — | Shared file drag names and native transfer requests |
| `chunked-list` | 58 | — | — | Persistent append-only chunked lists with bounded copying and JSON checkpoint validation |
| `crypto` | 41 | — | — | Zero-dependency browser-safe UUID and byte-encoding helpers |
| `brand` | 39 | — | — | Stateless branded primitive types for the DeepSeek Harness |
| `lazy-require` | 24 | — | — | Caller-relative, success-cached lazy loading for CommonJS-compatible Host dependencies |
| `error` | 22 | — | — | Dependency-free HarnessError base class with a stable machine-routable code for the DeepSeek Harness |

## web/ (5 packages, 3980 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `tool-web` | 1151 | — | agent/created, model/selection, session/event, web/providers-changed | Model-facing web tools (web_search, web_fetch) over the DeepSeek Harness web capability seam (ctx.web) |
| `web-deepseek-api` | 943 | — | — | DeepSeek Search and Fetch API providers for the DeepSeek Harness web capability seam (ctx.web) |
| `web-search-deepseek` | 740 | — | web/deepseek-search-llm-request | DeepSeek-backed search provider (native web_search via the Anthropic-compatible API) for the DeepSeek Harness web capability seam (ctx.web) |
| `web-fetch-http` | 601 | — | — | Anonymous HTTP(S) fetch provider for the DeepSeek Harness web capability seam (ctx.web) |
| `web` | 545 | web | web/providers-changed | Abstract web access capability seam (ctx.web) for the DeepSeek Harness — search/fetch provider registry, registration-order-independent selection, req |

## workflow/ (3 packages, 2373 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `workflow-ptc` | 1355 | — | workflow/agent-end, workflow/agent-start, workflow/end, workflow/log, workflow/phase, workflow/start | Workflow orchestration in the shared sandboxed Node PTC runtime |
| `tool-workflow` | 621 | — | workflow/agent-end, workflow/agent-start, workflow/log, workflow/phase | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |
| `workflow` | 397 | workflowEngine | workflow/agent-end, workflow/agent-start, workflow/end, workflow/log, workflow/phase, workflow/start | Workflow capability seam: ctx.workflowEngine service, run vocabulary, and workflow/* events |

## workspace/ (1 packages, 1475 src lines)

| Package | Lines | ctx keys | Events | Summary |
|---|---|---|---|---|
| `workspace` | 1475 | workspaceRegistry | workspace/not-found, workspace/session-activity, workspace/session-archived, workspace/session-stop, workspace/session-unarchiving | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment over the domain data form for the DeepS |

