| 包目录 | ctx key | 行数 | 一句话职责 |
|---|---|---|---|
| `config` | config | 59 | Types of browser-synced plugin configuration |
| `connection` | connection | 2312 | Authenticated RPC transport and generation lifecycle |
| `file-upload` | fileUpload, fileUploads | 975 | Agent-scoped browser file upload, streaming intake, and staged receipt service |
| `hmr` | — | 387 | Web client graph and rebuilt-bundle delivery over an authenticated Remote stream |
| `locale` | locale | 1280 | Locale plugin: Host-backed preference, extensible language catalog, browser fallback, and typed built-in dicti |
| `modules` | clientModules, modules | 3886 | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, |
| `product-analytics` | productAnalytics | 495 | Desktop product event collection and authenticated Host reporting |
| `remote-connection` | remoteConnection | 3370 | QR login, private login links, and owner-approved browser pairing |
| `resources` | resources | 371 | Unified client resource model: protocol-registered providers turn URL addresses into live values, consumed thr |
| `script-realm` | scriptRealms | 143 | Direct-reference script environments and Cordis-owned provider registration |
| `script-realm-iframe` | — | 189 | Optional iframe ScriptRealm provider |
| `shortcuts` | shortcuts | 1255 | Application keyboard command registry and physical-key routing |
| `store` | — | 427 | React-free observable and snapshot-store contracts with the shared Zustand/Immer engine |
| `ui-account-notifications` | — | 583 | Display account notifications and refresh localized content |
| `ui-action-cards` | actionCards | 501 | Action cards below completed answers: the shared card frame, kind bodies and the layer that hides the answer b |
| `ui-agent-preset` | — | 2509 | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `ui-agent-team` | — | 895 | Web shared task board for a subagent tree |
| `ui-approval` | — | 653 | Approval composer takeover over the scoped Remote Event waterfall |
| `ui-attachment` | — | 957 | Dynamic attachment presentation plugin for conversation input, message-image, and trajectory image slots |
| `ui-brand-official` | — | 462 | Official DeepSeek Harness brand artwork and click-triggered home background |
| `ui-chat` | chatFileMentions | 17355 | Chat Conversation target, node definitions, renderers, and details surface |
| `ui-commands` | commandUi | 1855 | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `ui-connector-account` | connectorAccounts | 960 | Connector account surfaces: the Host registry CLI app plugins and MCP connectors register their accounts with, |
| `ui-context-menu` | — | 817 | Typed, plugin-extensible context menus with captured targets and shared Web presentation |
| `ui-conversation` | conversation, uiConversation | 18636 | Target-neutral Conversation assembly, shell, composer, queue, and view navigation |
| `ui-creation-recommendations` | — | 603 | Body of the personalized page card: location choice, creation progress, Undo and Restore |
| `ui-deliverables` | — | 2649 | Changed-files card with per-file comparison tabs, delivery cards, and clickable final-response file references |
| `ui-directory-picker-browse` | — | 1300 | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creatio |
| `ui-directory-picker-native` | — | 121 | Native directory-picker surface: the renderless workspace directory-flow occupant driving the local Desktop or |
| `ui-dockkit` | — | 4594 | Docking layout kit: split-tree engine with invertible operations, and the React components that render and dri |
| `ui-entry-customization` | — | 231 | Customize plugin entries in the left sidebar, conversation views, and right sidebar, and quickly create new pl |
| `ui-file-actions` | — | 424 | Original-file saving and image clipboard actions for Web and Desktop |
| `ui-file-drag` | fileDrag | 274 | Application-owned file drag transfers and localized failure feedback |
| `ui-goal` | — | 874 | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `ui-input-trigger` | inputTriggers | 1853 | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `ui-jobs` | — | 1035 | Session panel background-job list with on-demand streaming record panels |
| `ui-layout` | layout | 1113 | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `ui-message-feedback` | feedbackUi | 1185 | The Web feedback surface: per-message Like/Dislike in the assistant-message action strip and the feedback dial |
| `ui-model-selection` | modelDirectories | 1708 | Model selection over the shared model catalog, Session projection, and session.selectModel |
| `ui-open-in-app` | — | 1589 | Session application submenus and native opening controls for directories and previewed files |
| `ui-permission-presets` | — | 1275 | Permission surfaces: a new-session default in General settings and a current-session /permission popup over th |
| `ui-plan` | — | 783 | Plan mode controls, persistent transcript plan cards, and sidebar Markdown previews |
| `ui-plugin-manager` | pluginChanges, pluginRegistryProbe | 8160 | Plugin management for the dsh web client: the sidebar Plugins panel installs, enables, disables, retries, and  |
| `ui-plugin-market` | — | 2209 | Discover tab of the dsh web Plugins page: browse configured plugin market indexes and install their bundles |
| `ui-plugin-recommendations` | — | 535 | Official plugin card body with catalog text and enabling |
| `ui-primitives` | — | 14325 | Pure React atoms for the dsh web UI: controls, icons, markdown, and JSON inspectors (zero cordis) |
| `ui-reference` | — | 871 | Unified Web @file and @session reference source |
| `ui-renderer` | slots, uiRenderer | 3296 | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `ui-responsive` | uiResponsive | 77 | Window media-query answers and mobile-device detection for every Web Client Slot component |
| `ui-schedule` | — | 8413 | Host task management page and Session reminder catalog |
| `ui-secret-mask` | — | 914 | Web display masking for recognized credentials in sent user text |
| `ui-session` | uiSession | 674 | Session Controller adapter for React and session-scoped slots |
| `ui-session-panel` | — | 1308 | Floating Session panel opened from the Session header, composed of sections that plugins register |
| `ui-session-status` | sessionStatus | 739 | Client Session status table over Host reading records: running state, the effective pending interaction, and r |
| `ui-settings` | configForms, settingsSchema | 1122 | Settings domain base plugin: shared configuration forms and the canonical settings slot-type contract |
| `ui-settings-account` | accountSignIn, accountUi | 3065 | Manage DeepSeek login and open Platform billing pages |
| `ui-settings-agent-loop` | — | 314 | Settings page of the agent loop on the dsh web client's Plugins page: the parallel tool-call cap of the agent- |
| `ui-settings-general` | — | 2340 | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome conten |
| `ui-settings-models` | — | 6818 | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `ui-settings-session-log` | — | 212 | General settings control for Session-log upload with DeepSeek API requests |
| `ui-settings-shell` | — | 352 | Settings page of the shell executor on the dsh web client's Plugins page: the command timeout and the per-stre |
| `ui-settings-subagent` | — | 1350 | Settings page of Subagent delegation on the dsh web client's Plugins page: recursion depth, parallel capacity, |
| `ui-settings-web-search` | — | 1466 | Settings page for web search and fetch on the dsh web client's Plugins page: the Search and Fetch provider men |
| `ui-shortcuts` | — | 886 | Keyboard shortcut reference, recording, and local preference editing |
| `ui-sidebar` | — | 1289 | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `ui-sidebar-browser` | — | 1814 | Sandboxed Web browser tabs for the right Sidebar |
| `ui-sidebar-documentpreview` | documentPreviews | 6483 | Extensible Sidebar previews for Office documents, spreadsheets, Markdown, code, images, PDF, HTML, and plain t |
| `ui-sidebar-files` | — | 4058 | The workspace files page and one workspace directory tree per pane beside docked and floating file previews, l |
| `ui-sidebar-right` | sidebarRight, sidebarRightTabs | 4770 | Right Sidebar: the docking surface's session-bound state, its panel and header expand control, and the navigat |
| `ui-sidebar-terminal` | — | 1006 | Interactive shell tabs for the right Sidebar |
| `ui-skill` | — | 616 | Web skill references and the dedicated skill tool row |
| `ui-slots` | — | 2057 | Slot registry pure core: typed ordinary Slots and reusable Component Factories, derived props, Store seats, an |
| `ui-subagent` | — | 2083 | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `ui-theme` | theme | 1690 | Theme plugin: Host bootstrap for the pre-plugin palette; ThemeRuntime for light/dark/system state and icon rep |
| `ui-tool` | userQuestionPanels | 5526 | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `ui-trajectory` | — | 11306 | Trajectory event ledger and timing overview with live tool-result inspection |
| `ui-user-questions` | — | 2510 | Web ask_user_question composer takeover and plan-review presentation UI |
| `ui-workflow-run` | — | 921 | Durable workflow-run Conversation Node and nested member disclosure for dsh web |
| `ui-workspace` | uiWorkspace | 7240 | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |
| `web` | — | 911 | Web boot kernel: static module table, Cordis loader, framework-free boot page, and UI-renderer handoff |