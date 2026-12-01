# 第28章 地基与配套：util、telemetry、identity、shared-texture、test-support、extensions

## 为什么这些包要单独成章

前 20 多章讲的都是“能力”。这一章讲三类配套：**被所有人使用但自己不含业务语义的**（`util`）、**为整个产品提供横向基础设施的**（`telemetry`、`identity`、`shared-texture`）、**只服务于开发与测试的**（`test-support`），外加一个体量与定位严重不匹配的 `extensions`。

它们加起来约 5.6 万行源码，其中 `extensions` 占 3.1 万。共同点是：**读它们不会让你更懂产品行为，但读不懂它们，很多能力章会卡住**。

| 分组 | 包数 | 源码行 | 定位 |
|---|---|---|---|
| `util` | 24 | 8,555 | 零业务语义的机制原语，被每个能力包引用 |
| `test-support` | 8 | 12,014 | 测试基础设施：testkit、回放、Loader 冒烟 |
| `telemetry` | 1 | 553 | Cordis OTel 通道服务 |
| `identity` | 1 | 100 | 匿名安装身份 |
| `shared-texture` | 1 | 176 | Host/Client 共享纹理桥 |
| `extensions` | 6 | 31,496 | 运行时自我修改（模型在运行时挂载插件） |

## util：24 个原语

`util` 组有一个明确的设计纪律：**每个根入口都是库，不注册任何产品服务或事件**，消费方保留业务语义。唯一例外是 `official-bundles`——它是一份数据清单，不是机制。

| 包 | 源码行 | 解决的问题 |
|---|---|---|
| `time` | 1,708 | 严格的瞬时与 IANA 时区解析、毫秒跨度、有界的 Cron/RRULE 递推算术 |
| `native-command` | 1,052 | Host 原生命令与路径打开：无 shell 执行、取消、桌面探测、WSL 交接 |
| `values` | 975 | 可重复安装安全的值原语：校验、快照、比较、冻结无损 JSON |
| `http-proxy` | 737 | 进程级出站代理策略：从启动环境解析，装成 undici 的全局 dispatcher |
| `plugin-market-index` | 535 | 插件市场索引格式 1：JSON 校验、相对图标解析、固定安装参数 |
| `plugin-detail` | 485 | 插件详情文档：`meta.detail` 或 README 选择、图片路径、本地与 npm CDN 来源 |
| `output-retention` | 460 | 有界保留原语：`ItemRetainer`/`TextRetainer` + 中立的省略提示（保留了什么、省了什么） |
| `official-bundles` | 308 | 安装自带的官方 bundle 清单（出厂模板、可选、按需、连接器、已退役） |
| `text-search` | 301 | 多语言模糊过滤，用于内存列表搜索 |
| `atomic-write` | 293 | 原子替换文件：独占创建随机后缀临时文件 + rename，并携带调用方声明的权限 |
| `home-paths` | 238 | Harness home 与其 config/data/state/cache/backup 路径解析、波浪号展开、稳定 watch 路径 |
| `code-language` | 233 | 单个“扩展名 → 语法高亮语言”表，客户端代码面与 Host 读取卡片共用 |
| `workspace-path` | 232 | 浏览器安全的工作区路径与显示辅助 |
| `timeout` | 212 | 超时/截止时间原语：钳制提示、融合截止、区分超时与取消 |
| `package-manifest` | 185 | `package.json` 的 `dsh` 字段类型声明（bundle 与 profile 共用的那份） |
| `launch-environment` | 137 | 不可变的启动环境，记录每个值由哪一层提供 |
| `ripgrep` | 109 | 打包的 ripgrep 解析与子进程流式辅助 |
| `deque` | 95 | 零依赖环形双端队列，均摊常数时间 |
| `file-drag` | 76 | 文件拖拽名称与原生传输请求 |
| `chunked-list` | 58 | 持久化的只追加分块列表，有界复制与 JSON checkpoint 校验 |
| `crypto` | 41 | 零依赖、浏览器安全的 UUID 与字节编码 |
| `brand` | 39 | 无状态的品牌基础类型 |
| `lazy-require` | 24 | 相对调用方、成功即缓存的惰性加载（面向 CJS 兼容的 Host 依赖） |
| `error` | 22 | 无依赖的 `HarnessError` 基类，带稳定的机器可路由 code |

### 读 util 的四个抓手

**1. `brand` 与 `error` 是两条全局约定。**

`brand` 解决的是“两个都是 string，但不能互换”的问题。仓库规定跨边界的不透明 id 必须品牌化，例如 `SessionId`、`SessionSeq`、`SessionLogOffset`。它只有 39 行，因为品牌在运行时消失，只剩类型层。

`error` 只有 22 行，但它是所有结构化失败的根：

源码：packages/util/error/src/index.ts

```ts
export class HarnessError extends Error {
  /** Stable machine-routable failure class (e.g. `RATE_LIMIT`); route on this, never by parsing `message`. */
  readonly code: string

  constructor(message: string, code: string, options?: ErrorOptions) {
    super(message, options)
    this.code = code
    this.name = new.target.name
  }
}
```

`code` 是机器可路由的键：工具结果、重试逻辑、回放过滤都靠它判断“这是什么失败”，而不是匹配错误消息文本。源码注释里那句“route on this, never by parsing `message`”是这条约定的原始出处。

**2. `values` 不只是一个深拷贝工具。**

它的描述是“可重复安装安全的值原语”。含义是：monorepo 里同一个包可能被安装成多份实例，因此值层面的判断不能依赖 `instanceof` 或原型身份。`values` 提供的校验、快照、比较、冻结都以“结构”为准。

**3. `timeout` 只做时间算术，不执行终止。**

这是刻意的职责切分：`timeout` 提供 `clampTimeout`、`deadline`、`timeoutOf`、`TimeoutReason`，负责“现在离截止还有多久”和“到底是超时还是被取消”。真正的终止由持有 `AbortController` 的调用方做。这样超时语义可以在没有副作用的地方被测试。

**4. `atomic-write` 与 `home-paths` 是持久化的地基。**

`atomic-write` 做的是“独占创建随机后缀临时文件，写完 rename 覆盖”，并携带调用方声明的权限位。它防的是：部分写入、符号链接劫持、权限放宽。会话持久化、设置、凭据都靠它。

`home-paths` 定义整个产品的路径契约：`$DSH_HOME`（默认 `~/.dsh`）与其下的 config/data/state/cache/backup 分类目录，外加共享的 agent 配置根。第14章的 attachment 路径、第21章的 profile 路径都以它为基准。

### 一份数据包为什么在 util 里

`official-bundles` 是唯一非机制条目。它列出安装自带、按需安装、已退役的官方 bundle 与插件包，供插件管理器判断“哪些能装、哪些要保护、哪些该展示”。它被放在 `util` 是因为**它必须被 Host 与 Client 同时安全引用**（浏览器安全），而不是因为它是一份机制。

## telemetry/otel：一个通道工厂

只有 553 行、一个 `ctx.otel` 服务，职责很窄：把一个共享的 OTel 服务变成**相互独立的通道**，每个通道有自己的 exporter、resource、instrumentation scope 与队列。

三条关键约束：

- **只挂载不发送**：挂载服务本身不创建传输、不建立身份、不发任何数据；业务消费方自己拥有授权、脱敏、字段选择与该通道的销毁。
- **通道隔离**：普通事件通道与会话日志通道分开，队列与 exporter 各自独立，一路拥塞不影响另一路。
- **字节有界**：会话日志通道有字节上限，避免把一条长日志无界推上去。

消费它的包不止一个：第14章的 `session-telemetry` 与 `session-telemetry-otel` 负责把会话记录投影成 OTel 记录，第21章的 `host/product-telemetry-otel` 负责产品事件。

## identity：一行 UUID 撑起的关联

100 行，做一件事：为每个 harness home 生成并持久化一个随机 UUID，写在 `$DSH_HOME/.anonymous-user-id`。

它的价值在**关联**：同一个安装产生的遥测、反馈确认与 DeepSeek 请求可以互相归组，而不识别用户本人。几个明确的性质：

| 性质 | 含义 |
|---|---|
| 每个 home 一个 | 不同 home 用不同标识，价值不含机器或账号数据 |
| 跨重启持久 | 删掉文件才会重新生成 |
| 不能跨 home join | 消费方可以复用它做安装级关联，但无法把两个 home 的记录连起来 |

## shared-texture：一桥两服务

176 行，三个 `ctx` 键：Host 的 `sharedTexture`、客户端的 `desktopFrameReceiver`，外加渲染桥类型。

它存在的原因是桌面形态需要把**帧**从生产者进程传到渲染层，而不能走常规图片管线（太慢）。这个包只提供抽象的 Host 服务、客户端桥接插件与渲染桥类型；具体实现落在实验区的 `frame-forwarding`（第23章）。

这种“桥接类型 + 空实现放在产品组、真实现放在实验区”的切法，让产品代码可以引用稳定接口，而实验性实现可以独立演进。

## test-support：8 个包撑起无密钥测试

这一组不发布给用户，但决定了这个仓库的测试可信度。

| 包 | 源码行 | 作用 |
|---|---|---|
| `session-snapshot` | 4,825 | 会话日志快照核心 + ACP 协议适配 + 期望输出归一化 + 夹具不变量 |
| `client-runtime` | 3,303 | 浏览器测试运行时：jsdom 槽位测试台 + 带测试自有 Session/Workspace 替身的整客户端 |
| `llm-replay` | 1,212 | 回放 LLM 插件：从录制的会话 JSONL 重建模型 chunk，短路 `llm/stream` |
| `llm-mock-server` | 1,018 | 可编排的 Messages HTTP/SSE 故障服务器，用于 LLM 恢复测试 |
| `remote-mock` | 929 | 按端点命名的 Typert Remote mock：按 `<namespace>/<method>` 配一元应答与流脚本 |
| `loader-smoke` | 375 | 无密钥真实 Loader 冒烟的共享子进程与直接 agent 夹具 |
| `agent-loop-testkit` | 211 | 前置挂载、生产 AgentLoop 驱动与 Inbox 桩 |
| `tool-testkit` | 141 | 工具定义与执行夹具，供测试与基准使用 |

### 回放为什么能无密钥

```text
录制阶段（需要 API key）
  真实模型调用 → 会话日志里记录了 assistant/message（含完整紧凑流）
        │
        ▼
回放阶段（CI，无 key）
  llm-replay 挂载 → 短路 llm/stream
        │  从录制的 JSONL 里取出完全相同的 chunk 序列
        ▼
  与录制时一致的模型输出 → 比对期望输出
```

关键在“完整紧凑流”这一设计（第4章）：每条 `assistant/message` 内嵌产生它的精确流，所以回放不需要重放网络，只需要重放日志里已经记录的东西。这就是“模型可见即已记录”这条规则带来的额外收益。

`llm-mock-server` 解决另一类需求：**故障注入**。它提供可编排的 HTTP/SSE 服务器，能造出限流、半途断流、错误码等状态，用来测重试与恢复路径。

### 测试夹具为什么要做成包

因为测试需要**真实组合**。仓库的测试政策要求产品可见插件必须有非单元的真实组合测试：通过 Loader 启动 test-only 的 `cordis.yml`，只 mock 外部服务或非确定性输入，断言模型可见、持久或用户可见的输出。`loader-smoke` 与 `agent-loop-testkit` 提供的正是“怎么起一个真实组合”的公共脚手架。

## extensions：运行时自我修改

6 个包、3.1 万行，是全仓技术风险最高的一块。它让 agent 在运行时**检查活着的插件树**并**挂载/卸载插件**。

| 包 | 源码行 | 角色 |
|---|---|---|
| `cordis-host-runner` | 16,990 | Host 半边：动态包定义注册表、沙箱化的 host-half 生命周期、inspect 注册表及其 Host provider |
| `cordis-client-runner` | 11,426 | 浏览器半边：把浏览器侧源码求值成活插件，回答运行请求 |
| `ui-cordis` | 2,012 | 浏览器面板与历史生命周期工具卡片 |
| `creation-recommendations` | 543 | 从明确的会话需求创建持久、可移除的界面插件 |
| `plugin-recommendations` | 453 | 官方插件建议，带显式用户激活与持久化的会话决策 |
| `tool-cordis` | 72 | 一个只读工具：运行时 API 发现 |

### 为什么它这么危险

```text
模型（或被诱导的提示词）
   │ 调用 cordis_define 写一个插件
   ▼
cordis-host-runner
   │ 在沙箱里求值 host-half 源码
   │ 挂进活着的插件树
   ▼
运行中的产品行为被修改
   │ 卸载时依赖 Cordis 的 effect 回收把一切复原
```

三处风险：

1. **求值任意代码**：host 半边在沙箱里跑，但沙箱边界本身就是要被反复审查的对象；
2. **在活树上挂载**：与 HMR 同一类问题，但这次改动来自模型而不是开发者；
3. **双侧插件**：一个可运行插件可能同时有 host 与 browser 两半，两边的生命周期必须协调（因此拆成两个 runner 包）。

正因为如此，这个组的标准入口是**插件管理器**（第21章），而不是让模型直接改树：Cordis 定义卡提供“运行/停止”开关，用户显式激活；`creation-recommendations` 与 `plugin-recommendations` 都要求显式用户激活，并把决策持久化进会话。

`extensions` 组不在实验区，是因为它的产品角色明确（让 agent 能扩展界面）；但它的技术风险仅次于实验区里最激进的那几个包，读它时要带着“这里的默认是关闭”的预期。

## 这一章的落点

读完应该能回答：

- `util` 的“库不含业务语义”纪律体现在哪，唯一的例外是什么；
- `brand` 与 `error` 为什么只需要几十行却影响全仓；
- `values` 说的“可重复安装安全”在什么场景下才重要；
- `timeout` 为什么不负责终止；
- 回放为什么能在没有 API key 的 CI 上验证模型输出；
- `shared-texture` 为什么把接口放产品组、实现放实验区；
- `extensions` 的三处风险，以及为什么它的标准入口是插件管理器而不是模型工具。
