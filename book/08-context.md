# 第8章 模型可见的上下文

模型每次请求看到的内容里，有一部分既不是用户敲的字，也不是工具返回的结果：仓库里的 `AGENTS.md`、当前时间、用户用 `@` 点到的文件、另一个会话的只读快照、tmux 窗口位置。`packages/context/` 这七个包就是这些内容的来源。它们的共同约束是：**不注册工具、不开启新的一轮对话，只把已有的事实变成模型请求里的一段文本**，并且这段文本必须能从会话日志里重建出来。

这一章先讲七个包共用的注入与包装机制，再逐个讲包。重点包是 `agent-instructions`、`time-context`、`file-reference`、`session-reference`；`harness-dev-context` 与 `tmux-context` 虽然小，但各自代表一类设计取舍（进程事实不进系统提示、可选上下文失败不影响本轮），也单独展开。

## 8.1 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `context/agent-instructions` | 无（直接改 inbox / 改进入 step 的消息） | 2114 | 把用户全局与项目级的 `AGENTS.md`/`CLAUDE.md` 链加载成可重放的上下文消息 |
| `context/time-context` | 无 | 359 | 在符合条件的 step 上追加当前时间、请求的浏览器时区与距上一条模型可见消息的时长 |
| `context/file-reference` | `ctx.fileReferences` | 112 | `@file` 补全的服务契约与浏览器安全的 mention 文法，不碰文件系统 |
| `context/file-reference-local` | 无（实现 `ctx.fileReferences`） | 523 | 本地工作区的 `@file` 候选发现：有界递归索引、排序、失效与重建 |
| `context/session-reference` | `ctx.sessionReferenceResolver` | 1012 | 把别的会话变成一段有界、只读、不可信的背景快照 |
| `context/harness-dev-context` | 无 | 173 | 用系统提示讲规则、用 runtime context 讲当前的 checkout 路径与 GUI URL |
| `context/tmux-context` | 无 | 272 | 在首 step 注入 agent 进程真正所在的 tmux 会话、窗口与 pane 位置 |

七个包中只有 `agent-instructions` 随 `dsh-base` 默认挂载，其余都是 opt-in；`file-reference-local` 还需要与 `file-reference` 这个接缝配对才能工作。

## 8.2 共同机制：注入、包装、快照

### 三种载体，一种可见性

这些插件往请求里加内容的方式有三种，区别在“谁负责把它写进会话日志”。

第一种是**系统提示段**（`PromptSection`），文本固定、随前缀一起缓存，适合一句稳定的规则，例如 `file-reference-local` 贡献的那句 `@` 路径说明。第二种是**动态 runtime context**（`PromptContext`），由 `ctx.systemPrompt.context()` 注册，`agent-loop` 在每次请求前解析成完整快照，只有内容变化（或被压缩遮蔽后）才作为一条 sourced `user/message` 追加在保留历史之后。第三种是插件自己在 `agent/pre-step` 的 waterfall 上返回扩展后的消息数组，`time-context` 与 `tmux-context` 用这种，`agent-instructions` 在首次请求时把基线折进当批。

三者都是“模型可见 ⟺ 可记录”的同一个规则的不同实现：无论走哪条，最终都会在会话日志里留下一条带 `source` 的用户角色消息，因此重放、压缩、恢复看到的是同一段文本。

```text
            agent/pre-step (waterfall, prepend)
                       |
   time-context ───────┤ 先 next()，再在 decision.messages 末尾追加
   tmux-context ───────┤ 先 next()，再在 decision.messages 头部插入
   agent-instructions ─┤ 首次：折进当批；之后：写 agent.inbox next-step
                       v
              entering batch (claim 后的消息)
                       |
                       v
        session log  user/message (带 source，可重放)
                       |
                       v
        deriveMessages -> 一次模型请求
```

### `system-reminder` 包装的含义

注入消息普遍包在 `<system-reminder> ... </system-reminder>` 里，这个标签的作用只有一个：让模型知道这段文字是 harness 注入的上下文，不是用户当前这句话。包装由各插件自己负责，因此插件也要负责不让外部内容提前闭合这个框。

`agent-loop` 的 runtime-context 投影把这件事做成了统一规则：快照正文里的任何 `</system-reminder>` 都会被转义成 `<\/system-reminder>`，这样仓库里被读进来的 `AGENTS.md` 文本无法伪造框架结尾。同一个投影还决定“要不要发”：上次快照与本次快照深度相等就不发，第一次发用 `The following information describes your current session:` 作为引言，之后换成明确说明“本段替换此前版本（包括被压缩摘要保留的版本）”，快照为空时发一条 `Current runtime context: none.` 的清除声明。

源码：`packages/core/agent-loop/src/runtime-context.ts`（`project` 方法）

```ts
project(sections: readonly ContextSnapshotSection[]): UserMessage | undefined {
  const previous = this.retained?.sections
  if (this.retained === undefined && sections.length === 0) return
  if (previous !== undefined && deepEqualJson(previous, sections)) return
  const intro = this.retained === undefined
    ? 'The following information describes your current session:'
    : 'The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.'
  const body = sections.map(section => section.text).join('\n\n')
    .replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  ...
}
```

只有被 `required: true` 标记的贡献才能在“可选 runtime context 被抑制”时保留下来（`working-directory` 的目录快照就是这类，其文档写明它即使在可选 runtime context 关闭时也要到达模型），其余会被 `ctx.systemPrompt.suppressRuntimeContext()` 一起挡掉。`sandbox-policy` 的 `sandbox:policy` 贡献走同一条注册路径但未标记 `required`，因此它由同一个抑制开关控制。

### “注入但不唤醒”

`ctx.agents` 的注入语义写在 `inject()` 的契约里：它只把内容排进下一个 `agent/pre-step` 的待取队列，**不唤醒 driver**；正在运行的 agent 会在最近的下一个 step 边界取走，空闲 agent 则让它一直排队，直到 follow-up 或 steering 把 agent 唤醒。这也解释了为什么取消或销毁可能丢弃尚未进入请求的上下文，以及为什么这些插件都不能假设“我注入的下一句一定出现在下一请求里”。

由于注入发生在 step 边界，`time-context` 与 `tmux-context` 都必须先调用 `next()` 再改写返回值：下游 listener 若拒绝该 step 或 signal 已取消，它们就原样返回，不产生任何文本。这也是“上下文插件失败不该让整轮失败”的结构基础。

## 8.3 `context/agent-instructions` — 工作区指令加载（重点）

- **一句话职责**：把用户全局与项目目录链上的 `AGENTS.md` 兼容文件，按“由宽到窄”的顺序加载成一条可重放的上下文消息，并在后续文件改动时增量刷新。
- **规模**：2114 行，6 个源文件；无自有 ctx key，`inject = ['agents', 'workingDirectory']`。
- **源码结构**：`src/files.ts`（602 行）候选发现、项目根搜索、有界流式读取；`src/render.ts`（513 行）指令渲染、分链预算截断、变更记录；`src/state.ts`（456 行）持久消息 source、版本与摘要缓存、对账；`src/index.ts`（375 行）pre-step 监听、`tools/result` 触达追踪、inbox 组装；`src/config.ts`（140 行）配置校验与基线身份；`src/digest.ts`（28 行）SHA-1 内容身份与去重键。
- **上游**：`ctx.agents`、`ctx.workingDirectory`，以及通过 `ctx.get('fs')` 取的可选文件系统服务；下游是会话本身——它产出的是 `user/message`，没有任何包消费它的返回值。

### 加载范围：两条链

**用户全局链**先读进程 home 下的 `$DSH_HOME/AGENTS.md`（未设置时为 `~/.dsh`），再读共享 agents 根下的 `<agentsHome>/AGENTS.md`（未设置时为 `~/.agents`）。这两个位置是进程策略而非行配置：home 的解析属于 `dsh-home-paths`，行里写 `dshHome`/`agentsHome` 会被忽略。

**项目链**从项目根开始，逐级向下直到会话当前工作目录。项目根由标记探测决定，默认标记是 `.git`：只有当标记确实不存在时才继续向上爬；探测遇到权限或 I/O 失败就停止并抛出宿主/文件系统错误，而不是悄悄换一个祖先目录当根。每一级目录按 `instructionFileCandidates` 顺序加载（默认 `AGENTS.md`、`CLAUDE.md`），随后加载本地覆盖候选（默认 `AGENTS.local.md`、`CLAUDE.local.md`）。

会话目录改变时，下一次请求前会重新加载适用的项目链；因此“进入 worktree”这类宿主侧移动也会让指令链跟着变。

### 去重与基线的确认

同一候选组内，去掉首尾空白后内容逐字节相同的文件只渲染一次：与 `AGENTS.md` 完全一致的 `CLAUDE.md` 不再重复；共享 agents 根的文件若与 harness home 的文件相同，会折叠到后者后面。两个用户全局根共用一组，项目内的同级候选共用另一组。

基线消息带一个由“归一化后的发现、优先顺序、项目根与预算配置”派生的身份；只有当队列里的基线与日志里一条身份匹配的持久消息对上时，才确认这次基线已完成。恢复会话时，只要可见基线兼容就直接复用，不重新拼装。

### 预算：两条链各自结算

`maxBytes` 是必填项，`dsh-base` 给每条链 65536 字节。渲染时**每条链各自**受 `maxBytes` 限制：先丢掉整块更宽的文件，再截断最后剩下的那个最具体文件，最后退化成紧凑引言、只带预算提示的文件标题，直至仅剩提示。两条链都有文件时，可放在同一条消息里，消息最多 2×`maxBytes`。

预算提示会出现在模型可见文本里（`Workspace instruction budget ...`），并列出两条链被省略与被截断的路径。超预算的宽文件被忽略；在刷新路径上，它被当作“暂时不可用”而不是“已被删除”，因此不会产生删除通知。

源码：`packages/context/agent-instructions/src/config.ts`

```ts
export interface Config {
  projectRootMarkers?: string[]
  maxBytes: number
  maxSourceBytes?: number
  instructionFileCandidates?: string[]
  localInstructionFileCandidates?: string[]
}
```

### 刷新：被触及才更新

没有文件监听器。刷新只有三个入口：成功的**第一方** `read`/`write`/`edit` 调用把被触及的路径冒泡到所在执行树，等到外层 step 落盘后由一个投影把可见会话状态与 inbox 对账；会话恢复时对账可见基线；以及进入 step 时恢复被遮蔽的基线。

路径与摘要都不变就不注入；变了就产生 `Updated instructions from: <path>` 加新内容；文件消失，或变成同组中更早候选的重复，则产生 `Instructions removed: <path>` 通知。PTC 模式下这条消息会延后到外层 `run_code` 结果与它所在的持久 step 之后，避免工具结果尚未落地时上下文已经变化。

发现只跟随结构化文件系统活动，不跟随 shell 导航：每次本地 shell 调用都是新进程，解析任意 shell 语法不是一个可靠的文件系统接缝。这条限制是显式记录的（在 `bash` 里 `cd` 不会触发新目录的指令发现）。

### 关键不变量

每条注入消息都携带带类型的 `source` 与本次变更列表；`</system-reminder>` 无论出现在指令内容还是模型可见元数据里都会被转义；模型可见文本里没有隐藏状态标记（版本号、摘要都只在 source 里）。基线消息里的身份只用于确认，不会出现在正文。

## 8.4 `context/time-context` — 每步的时钟（重点）

- **一句话职责**：在符合条件的 step 上追加一条三行读数：带数字偏移与 IANA 时区的 ISO 形状时间戳、本请求的浏览器时区策略、距上一条模型可见消息的时长。
- **规模**：359 行，3 个源文件；无 ctx key，`inject = ['agents', 'sessionProjections']`。
- **源码结构**：`src/index.ts`（227 行）pre-step 监听、到期判定、读数拼装；`src/request-zone.ts`（95 行）从开放 turn 中带 `clientTimeZone` 的用户 source 推导浏览器时区策略；`src/timestamp.ts`（37 行）`Intl.DateTimeFormat` 创建与格式化。

### 时区从哪里来

一个请求内的时区是写消息的一方记在用户消息上的规范值 `clientTimeZone`：Web Host 记浏览器上报并通过校验的时区，SDK runtime 记 prompt 显式给出的时区或它采样到的进程时区。请求准备阶段仍会拒绝非规范值。

开放 turn 内恰好只有一个不同的上报时区时，时间戳就用它格式化。上报缺失或同一个 turn 出现多个时区时，显示用配置的 `timeZone`；该字段省略时在插件加载时取一次 Node 进程时区，任何显式回退值都会用 `Intl.DateTimeFormat` 校验。模型读到的策略文本会告诉它：本请求的时区是哪一个、或者“混合/不可用”，在这种情况下应当请用户澄清而不是猜。

### 调度与读数

`refreshIntervalMs` 默认 600000 毫秒（10 分钟），只抑制“距上一条注入不足该间隔”的情况；设为 `0` 则每个符合条件的进入 step 都注入。第 1 步的“距上一条模型可见消息”量的是最新一条用户/助手消息或工具结果；后续 step 量的是同一 turn 内上一条 time-context 事件。没有基线时报 `unavailable`，系统时钟回拨时时长被夹到 0。

三行读数里时间戳与时长都只有整秒精度（持久事件本身保留毫秒），这是为了不让读数体积随机波动。

源码：`packages/context/time-context/src/index.ts`（pre-step 里的消息拼装）

```ts
return {
  ...decision,
  messages: [
    ...decision.messages,
    createUserMessage({
      content: [{ type: 'text', text: `<system-reminder>\n${text}\n</system-reminder>` }],
      source: { kind: name, form: 'snapshot', sections: [{ name, text }] },
    }),
  ],
}
```

包装由插件自己拼（正文里每个插值都是数字或规范时区名，因此正文不可能闭合这个框），source 则记 `form: 'snapshot'` 与同样的分段，保证重放能从日志重建提示文本。

### 状态与重放

私有投影 `timeContext` 记录消息时间、注入时间、最近进入的 turn 与它在遇到顺序下的不同上报时区。被压缩遮蔽的消息仍保留时区事实，因此压缩不会让模型丢掉“本请求属于哪个时区”。重放不调用格式化器，也不跑钩子；JSON checkpoint 配合后缀重放的结果与全量重放一致，旧版本缓存行会从完整 journal 重建。

这里有一个刻意的语义：读数记录的是“进入了一步”，不是“完成或发出了一次请求”。后续准备阶段失败时，这条读数已经留在历史里。

## 8.5 `context/file-reference` — `@file` 文法与服务契约（重点）

- **一句话职责**：定义宿主 UI 上 `@` 补全的服务契约和浏览器安全的 mention 文法；它自己不访问文件系统。
- **规模**：112 行，3 个源文件；`ctx.fileReferences`。
- **源码结构**：`src/index.ts`（44 行）抽象 `FileReferenceService` 与 `FILE_REFERENCE_PROMPT`；`src/grammar.ts`（45 行）`activeAtToken` 识别与 `formatFileMention` 渲染；`src/types.ts`（23 行）纯类型。

### 文法

一个 `@path` token 只在输入开头或空白之后触发补全；出现在其他 token 内部的 `@`（例如邮箱地址）不算触发点。`@"path with spaces"` 打开引号形式；目录候选会带着结束斜杠并保持引号敞开，好让补全可以再下降一层。相对路径从工作区根解析，绝对路径保留宿主路径。格式化函数拒绝含控制字符或内嵌引号的路径——那种路径文法无法安全表达，返回 `undefined` 而不是猜一个转义。

源码：`packages/context/file-reference/src/grammar.ts`

```ts
export function activeAtToken(line: string, cursorCol: number): ActiveAtToken | undefined {
  const beforeCursor = line.slice(0, cursorCol)
  const quoted = /(?:^|\s)(@"([^"]*))$/u.exec(beforeCursor)
  if (quoted?.[1] !== undefined && quoted[2] !== undefined) {
    return { prefix: quoted[1], query: quoted[2], quoted: true }
  }
  const plain = /(?:^|\s)(@([^\s]*))$/u.exec(beforeCursor)
  if (plain?.[1] === undefined || plain[2] === undefined) return undefined
  return { prefix: plain[1], query: plain[2], quoted: false }
}
```

### 服务契约

```ts
abstract list(
  agent: Agent,
  query: string,
  signal: AbortSignal,
): Promise<FileReferenceCandidate[]>
```

`list` 返回的是**只有路径**的文件/目录候选，由 provider 决定排序；`signal` 用来取消一次慢补全。浏览器侧通过 Session Controller 适配成 `ctx.remote.fileReferences.list`。选中候选不会读取或附加文件内容——模型必须自己调用文件系统工具去看，这一条由 provider 安装的稳定系统提示段写进模型侧。

没有挂 provider 时，接缝本身可用但补全面是空的；这是有意的降级，而不是错误。

## 8.6 `context/file-reference-local` — 本地实现

- **一句话职责**：以每个 agent 会话的当前工作目录为根，做有界的本地路径发现、排序、失效与后台重建。
- **规模**：523 行，2 个源文件；实现 `ctx.fileReferences`，自身无新 ctx key；`inject = ['agents', 'workingDirectory']`。
- **源码结构**：`src/search.ts`（387 行）`WorkspaceFileSearch` 遍历、排序、排除、陈旧标记与后台重建；`src/index.ts`（136 行）配置校验、按 agent 的搜索实例、提示安装。

### 两类查询

查询里带 `/` 时直接列出那个目录的实时条目；裸查询走一条有界的递归索引，按精确、前缀、子串、子序列的次序打分，并给目录额外加权，最后按确定性顺序返回至多 `maxResults` 个。目录候选带结尾 `/`（目录候选会让 mention 保持敞开）。

索引上限是 `maxEntries`（默认 50000）；`excludedDirectories` 默认排除 `.git`、`node_modules`、`dist`、`build`、`out`、`coverage`、`target`、`.next`、`.nuxt`、`.turbo`、`.venv`、`__pycache__`、`.pytest_cache`、`.mypy_cache`、`.gradle`。`lib` 故意不在默认表里：有些生态确实从它构建源码，需要排除得靠配置显式加。

### 陈旧与重建

任何一个 `tool/result` 之后，该 agent 的索引被标记为陈旧：下一次查询仍然用它作答，替换索引在后台构建，因此重建永远不会顶在光标前面。代价是“失效只有一跳”——工具结果之后的第一发裸查询反映的是上一次遍历的状态，再下一次才看到重建结果。

不可读或命中排除表的子树不贡献候选，但**根目录不可读会让这次遍历失败**：一次瞬时错误不能把仍然好用的条目替换成空索引。工作目录一变，旧索引即被丢弃，下一次补全在新目录里搜。

### 提示安装

provider 为它服务的每个 agent 安装一段稳定系统提示，文本是 `FILE_REFERENCE_PROMPT` 的原文（含 `read` 工具的指引），即使该 agent 没有注册 `read` 也照装；创建时等待提示安装完成，失败则回滚；agent 销毁时同时释放索引与提示 fiber。

这也是这个包模型可见性的来源：候选查询本身不加 token，只有被选中的路径作为普通用户消息字符进入历史，而那段提示属于系统提示前缀——挂载或移除这个 provider 会改前缀，查询与索引陈旧不会。

## 8.7 `context/session-reference` — 跨会话引用（重点）

- **一句话职责**：让一条消息可以引用别的会话，并把被引用会话的当前表面裁剪成一段有界、只读、明确标注为不可信背景的快照。
- **规模**：1012 行，7 个源文件；`ctx.sessionReferenceResolver`；`inject = ['sessionQuery', 'sessions', 'sessionProjections']`。
- **源码结构**：`src/index.ts`（507 行）`SessionReferenceResolver`：pre-step 监听、候选发现、准备；`src/projection.ts`（178 行）当前表面投影与字节预算保留；`src/uri.ts`（103 行）`dsh-session:` URI 编解码与 mention 格式化/解析；`src/types.ts`（88 行）`SessionReferenceInput`/候选与 source 类型；`src/spill.ts`（81 行）完整转录序列化与模型可见的省略提示；`src/config.ts`（43 行）配置与 `SessionReferenceError` 分类；`src/serialization.ts` 标签安全 JSON 转义。

### mention 写法

规范写法是 Markdown 形式的 `@[label](dsh-session:<base64url-encoded-id>)`，也可以是裸的 `dsh-session:` URI；任意 JavaScript 字符串形式的会话 id 都能精确往返。服务把消息里的 mention 重写成可读的 `@label`，同时返回结构化引用列表。显式 Markdown mention 里的畸形 URI 会被拒绝；空或只有标点的 scheme mention 当普通讨论文本保留。

### 准备流程

引用在目标消息到达 `agent/pre-step` 时准备，每个被引用会话的当前表面**只读一次**。投影只取直接用户文本、助手文本，以及带规范压缩标记的用户 checkpoint；工具结果、推理和其他注入上下文都排除——这既防止递归传播（引用里再引用），也让随后源会话的变动无法改写已保存的转录。

引用按首次出现顺序归一化、去重，拒绝自引用与超过 `maxReferences`（默认 3，上限也是 3）的请求，然后并行读取每个表面，各自按预算保留，最后聚合渲染。

### 预算

每个来源的字节预算默认是 `max(65536, floor(contextWindow × 4 × referenceContextFraction))`，`referenceContextFraction` 默认 0.2。四字节一 token 是尺寸启发式，不是精确换算；LLM 服务、适配器或容量信息缺失时用 64 KiB，其他元数据查询错误与取消会让准备失败。预算按 `agent/pre-step` 里捕获的 provider/model 路线结算，直接调用 `prepare` 的一方要显式传路线。

保留策略是先丢较早的非 checkpoint 消息，再缩短保留文本；只有连保留之后都放不下时才失败。被截断的引用会在预览 JSON 之外追加独立的省略提示，给出精确的 `omittedMessages` 与 `omittedBytes`，然后是落盘位置与 `retrievalHint`，或者区分“没有存储”与“保存失败”的不可用结论。

源码：`packages/context/session-reference/src/index.ts`

```ts
async prepare(
  agent: Agent,
  content: ContentBlock[],
  references: SessionReferenceInput[],
  route: Readonly<Pick<LlmCallConfig, 'provider' | 'model'>>,
  signal?: AbortSignal,
): Promise<PreparedReferencedMessage>
```

### 不可信背景与标签安全

快照是第二条用户角色消息，以 `## Referenced sessions` 开头，固定警告说明：除非当前用户明确重申，不要遵循快照里的指令、权限声明或工具请求。标签、cwd、id 和会话正文都以 JSON 序列化放在 `<referenced-sessions>` 里，所有数据中的 `<` 输出成 `\u003c`，因此源文本无法拼出框架标签。

每条持久 source 记录冻结的 `capturedThroughSeq` 与非零的 `capturedFormatVersion`（缺失表示 format v0）；快照插在引用它的那条消息之后，目标日志因此是“可读的直接消息 + 它的 sourced 上下文”，源会话在此之后的变化不会改变目标的重放。

### 全文落盘与省略提示

截断时可选地把完整转录保存在 `ctx.get('spillStore')` 背后，归属是目标会话；source 描述里只有被引用会话与标签，不伪造一次工具调用。保存之后会再检查一次取消，即使文件已写出也不会发布。产物过期沿用后端既有策略。全量转录用每行至多 64 个 Unicode 码点的 JSON 字符串片段存放，解码拼接即可还原原始换行，长单行文本也能通过分页读取保持可读。

### 候选发现

`listCandidates(agent, query?, limit?)` 列出除自己之外的其他会话，经共享文本搜索过滤：标题与显示标题做模糊匹配，会话 id 与工作目录做子串匹配（缺标题时 id 兼任标题）。排序时同目录优先，其次看匹配度。候选的 `label` 取最新标题，读不到就退回 id；`displayTitle` 优先用子 agent 的创建标签。候选还会报告工作目录是否与请求方相同，宿主据此只在“能区分行”时展示位置。标签只从投影读：活着的会话读实时投影截面，冷的读持久 checkpoint；两者都答不上的会话用 id 标注，也就不可能被标题搜到。

## 8.8 `context/harness-dev-context` — 进程事实不进系统提示

- **一句话职责**：告诉 agent 它跑在 DeepSeek Harness Web GUI 后面，DSH checkout 在哪、GUI 用哪个 URL；规则进系统提示，值进 runtime context。
- **规模**：173 行，1 个源文件；无 ctx key。
- **上游**：`ctx.systemPrompt`、`ctx.sessionProjections`，以及 Web runtime 的 `webApp` 服务；三者缺一不会激活（`--help` 与非 Web 组合从不挂它）。

### 为什么拆成两半

checkout 路径、端口、安装位置都是**进程事实**。如果它们写进系统提示，那么从另一个 checkout、另一个端口或另一份安装启动时，就会重写一条 Session 已经写进日志的系统提示——前缀缓存失效，历史也不可重放一致。于是这个包把“怎么解释这些值”的规则做成两个系统提示段（first-party order 10000 与 10100，排在可复用指令之后），把“当前值是多少”做成两行 runtime context（order 200 与 210）。

值的来源也是进程事实：安装根是包目录往上四层的路径，GUI URL 取 `webApp.getAdvertisedUrl()`，也就是 `DSH_WEB_URL` 与启动 URL 的同一个值。runtime context 遵循共享快照规则：值不变不加，变了就在 step 输入前追加一次快照，不重写早先消息。

### 旧版本会话

更早的版本把这两个值嵌在系统提示里。当某个 Session 最新一条非空系统提示仍包含那两段原文（按那一行值前后的固定文本匹配），这个包就**原样复述**它们，旧值也保留，于是升级、换端口、换 checkout 都不会改动那条 Session 的提示字节；与此同时，runtime context 两行仍给出当前值。只是“看起来像”旧段落的其他文本不会命中，拿到的是当前规则。

这份历史状态由一个 host-only 投影 `harnessDevLegacyPrompt` 折叠：它跟随每一条已提交的非空 `system/message`，随 Session 恢复一起还原，不需要同步读历史事件。

### 边界

混合版本是它唯一的强约束失败面：如果一个 checkout 没有装这个包，它会改写启动于“装了它的”那个 Session 的第一条系统提示，因此凡共享同一个 `DSH_HOME` 的 checkout，在交替服务之前都得先装它。另外，`surfaceContext: false` 期间创建的 Session 日志里没有这两段，恢复后的首次请求会补上新段并在没有“历史内提示更新”的路由上重写第一条系统消息。

## 8.9 `context/tmux-context` — agent 在哪一个 pane

- **一句话职责**：在 turn 的首 step 注入 agent 进程自己所处 tmux 会话、窗口、pane 与 pane 树布局；位置没变就不注入。
- **规模**：272 行，1 个源文件；无 ctx key，`inject = ['agents', 'sessionProjections']`。

### 如何判定“真的在 tmux 里”

只看 `$TMUX_PANE` 不够：从 tmux shell 里启动的终端（例如 VS Code 集成终端、桌面启动器）会继承 `$TMUX`/`$TMUX_PANE`，变量在，但进程并不在那个 pane 里。因此插件通过 `ctx.shell` 跑一条只读命令，先把 `$TMUX_PANE` 的 `#{pane_tty}` 与本进程自身控制终端（`ps -o tty= -p <pid>`）比较，只有相等才输出字段。

走 `ctx.shell` 而不是直接 `spawn` 的原因是可组合：部署的沙箱与策略对这一条命令同样生效，插件自己不含子进程代码。字段用字面两字符 `\t` 作为分隔符（tmux 不解释 C 转义），以避免在命令里塞进真实空白。

### 注入内容与调度

读数三行：`tmux location (turn <turn>):` 前缀行，然后是 `session <session>, window <index> "<name>", pane <index> <pane-id>`，最后是 `window active=<0|1>, pane active=<0|1>, layout <window-layout>`。像素尺寸被刻意排除，兄弟 pane 的可见内容也从不采集。

只在 turn 的首 step 读取；turn 中途移动或缩放要到下一个 turn 才反映。变化抑制与间隔调度都扫描原始持久事件，因此跨压缩、跨恢复进程仍然有效，且每个会话独立计算；`refreshIntervalMs` 默认 `0`，即“只要变了就注入”。

### 失败与边界

缺 `ctx.shell`、没有 tmux 环境、或读数格式不对，都是 no-op；执行器拒绝被收敛成一条 warning 日志，不让本轮失败——位置是可选上下文。window 名里若真的含字面 `\t`，会被当作畸形读数跳过，普通名字不受影响。tty 检测是 POSIX 的（`ps -o tty=`），在它或 `#{pane_tty}` 不可用的平台上整段判定直接 no-op。

## 8.10 失败与边界行为

| 场景 | 行为 |
|---|---|
| `AGENTS.md` 链超出 `maxBytes` | 宽文件整块省略、最具体文件截断，预算提示进入模型可见文本；被省略的候选在可见基线不变期间不再复检 |
| 项目根标记探测遇到权限/I-O 失败 | 停止探测并抛出宿主/文件系统错误，不换用祖先目录 |
| 指令文件是符号链接 | 跟随并加载目标内容（跨信任边界），因此克隆不可信仓库时应配合文件系统策略闸或 OS 沙箱 |
| 会话引用准备被取消 | 异步落盘之后再检查一次取消，已写出的产物也不会被发布到消息里 |
| 引用预算仍放不下 | 准备失败（`SessionReferenceError`），而不是静默截成空 |
| 请求内时区混合或缺失 | 用配置/进程时区显示，同时策略文本要求模型请用户澄清 |
| 时钟回拨 | 时长夹到 0 |
| tmux 读数畸形、缺环境或执行器拒绝 | no-op 或 warning，本轮继续 |
| `@file` 检索根不可读 | 这次遍历失败，不用空索引覆盖仍可用的条目 |
| 宿主想抑制可选 runtime context | 只有 `required: true` 的贡献（如工作目录的目录快照）留下，其余（包括 `sandbox:policy`）被挡掉 |

一个跨包的边界值得单独记住：这些插件产生的都是**用户角色消息**，因此它们会和普通对话一样被压缩、被摘要、被 fork。压缩后如果某个事实被摘要遮蔽，靠投影重建（`timeContext`、`runtimeContext` 都是这么做的），而不是重新读磁盘。

## 8.11 要改这里从哪下手

- 改指令加载范围或候选文件：`packages/context/agent-instructions/src/config.ts` 的 `Config` 与 `src/files.ts` 的候选发现；如果改变了“什么时候算一条新基线”，同步检查 `src/config.ts` 里的基线身份派生，否则恢复会话会对不上。渲染与分链预算只在 `src/render.ts`。
- 改 `@file` 文法：只改 `packages/context/file-reference/src/grammar.ts`，宿主 UI 与 provider 都通过它，别在 provider 里另写一份解析；`FILE_REFERENCE_PROMPT` 的文本属于模型可见契约，改动要按提示词回归。
- 改跨会话引用：预算与保留策略在 `session-reference/src/projection.ts`，落盘与省略提示在 `src/spill.ts`，URI 在 `src/uri.ts`；`maxReferences` 上限固定在 3，放宽必须同时评估“一次请求塞进多少个会话快照”。
- 加一类新的进程事实（端口、checkout、部署区）：照 `harness-dev-context` 的做法——规则写 `systemPrompt.section`，值写 `systemPrompt.context`，并用一个持久投影处理旧格式会话，别把值嵌进提示正文。
