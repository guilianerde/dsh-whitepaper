# 第9章 Shell、子进程与终端

模型要干活就得让机器执行命令。这一章讲三段管道：模型看到的 `bash`/`pwsh` 工具、把命令变成可执行进程的 executor 接缝、以及真正创建进程并管住整棵进程树的 subprocess 服务；最后是建立在同一套进程原语之上、让状态跨调用存活的持久终端。

三者是三条独立的接缝，各有明确的所有权划分：**工具**决定模型看到什么、参数怎么校验、结果怎么渲染；**executor** 决定一次调用算什么命令、默认超时多少、输出留多少；**进程服务**决定进程怎么起、怎么收、整棵树什么时候算干净。理解了这个分工，才能理解为什么 `bash` 工具的代码里几乎看不到 `spawn`。

## 9.1 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `shell/shell` | `ctx.shell` | 377 | 命令执行接缝：请求/规格两段式、前台结果、后台句柄、退出状态文法 |
| `shell/bash-local` | 注册 `ctx.shell` | 404 | POSIX 上以全新非登录 `bash -c` 进程执行命令，不施加任何约束 |
| `shell/bash-sandbox` | 注册 `ctx.shell` | 206 | 把同一条 bash argv 交给 `ctx.sandbox` 包裹后执行，并上报模式、拒绝与执行器故障 |
| `shell/pwsh-local` | 注册 `ctx.shell` | 528 | Windows 上以全新 `pwsh -Command` 执行，负责可执行文件解析与 UTF-8 输出固定 |
| `shell/pwsh-sandbox` | 注册 `ctx.shell` | 320 | pwsh 版的受限执行器，逐调用对齐 `bash-sandbox` |
| `shell/shell-env` | `ctx.shellEnv` | 255 | 每次模型 shell 调用收到的受管 `DSH_*` 环境注册表 |
| `shell/tool-bash` | 注册到 `ctx.tools` | 872 | 模型侧 `bash` 工具：一次执行、后台作业、沙箱升级、结果渲染 |
| `shell/tool-bash-persistent` | 注册到 `ctx.tools` | 488 | 模型侧 `bash` 工具：每个 agent 一个持久 shell，状态跨调用存活 |
| `shell/tool-pwsh` | 注册到 `ctx.tools` | 946 | 模型侧 `pwsh` 工具，`bash` 工具的 PowerShell 对应物 |
| `shell/tool-pwsh-persistent` | 注册到 `ctx.tools` | 500 | 模型侧 `pwsh` 持久 shell 工具 |
| `subprocess/subprocess` | `ctx.subprocess` | 576 | 子进程接缝：可执行文件解析、全显式 spawn 规格、终端原语、受管进程范围 |
| `subprocess/subprocess-local` | 注册 `ctx.subprocess` | 5139 | 主机上的子进程与终端实现：按平台选原生所有者，退化路径显式告警 |
| `subprocess/win32-process` | 无（库） | 1195 | 共享 Win32 绑定：受限令牌进程、stdio、Job 对象、句柄清理 |
| `terminal/terminal` | `ctx.terminals` | 694 | 持久 PTY 会话服务：不透明 id、按 agent 隔离、等待静默清理 |
| `terminal/terminal-bash` | 注册到 `ctx.terminals` 的后端 | 1369 | 交互式 bash/pwsh 后端：就绪检测、有界滚动输出、整段沙箱边界 |

`dsh-tool-bash` 与 `dsh-tool-pwsh` 都是 `ctx.tools` 的消费者，`dsh-shell` 是 Service Definition，`bash-local`/`bash-sandbox`/`pwsh-local`/`pwsh-sandbox` 是四个互斥的 Service Provider（一个组合里只能挂一个，第二个注册会按 Cordis 的重复服务规则直接失败）。

## 9.2 一次调用穿过四层

```text
  model
    |
    v
  dsh-tool-bash (Consumer)             参数校验 / workdir 解析 / 沙箱策略 / 作业注册 / 渲染
    |  ShellExecRequest { command, workdir?, timeoutMs?, signal?, dshEnv?, sandboxPolicy? }
    v
  ctx.shell.resolve(request) ---------> ShellExecSpec { command, workdir!, timeoutMs!, onExpiry!, stdoutMaxBytes! }
    |                                    （默认值与上限在这一步落地，run/execute 里不再有隐藏默认）
    v
  executor.execute(spec)
    |    f(argv) -> ['bash','-c',command]   或   沙箱版：await ctx.sandbox.confine(argv, policy)
    v
  ctx.subprocess.spawn(SubprocessSpawnSpec)     argv / cwd / stdio 逐流声明 / graceMs / env
    |
    v
  subprocess-local: 选所有者（Linux systemd scope、Windows Job、PGID 退化）
    |
    v
  child process  --> collect 模式：内存尾部 + 可选 spill 文件
    |
    v
  ShellExecution.result()  <-- exitCode / signal / timedOut / aborted / stdout / stderr / sandbox
```

每一层只做自己那一层的决定：工具不拼 argv，executor 不创建进程，进程服务不知道什么叫“超时”。这条规则在仓库里被当作“包边界上显式优于隐式”的模板，`dsh-shell` 的 request/spec 拆分就是它的出处。

## 9.3 `shell/shell` — 执行接缝（重点）

- **一句话职责**：定义 `ctx.shell` 服务，把“跑一条 shell 命令”抽象成 resolve 与 execute 两步，并提供前台/后台两种使用方式的统一句柄。
- **规模**：377 行，3 个源文件；`ctx.shell`。
- **源码结构**：`src/types.ts`（238 行）请求、规格、结果、句柄与沙箱事实类型；`src/index.ts`（96 行）抽象服务类与方法契约；`src/render.ts`（43 行）退出状态标记的共享解析。

### request 与 spec

`ShellExecRequest` 是调用方的请求，`workdir`、`timeoutMs`、`onExpiry` 都是可选的；`ShellExecSpec` 是执行方拿到的规格，这些字段全部必填。中间的 `resolve(request)` 由每个 executor 实现，负责填默认、按配置封顶。仓库里明确禁止把默认值藏进 `execute()`：`?? default` 只允许出现在 `resolve()` 里。

```ts
export interface ShellExecRequest {
  command: string
  workdir?: string | undefined
  timeoutMs?: number | undefined
  onExpiry?: ShellExpiryPolicy | undefined
  stdoutMaxBytes?: number | undefined
  signal?: AbortSignal | undefined
  stdin?: string | undefined
  env?: Record<string, string> | undefined
  dshEnv?: DshEnvironment | undefined
  sandboxPolicy?: SandboxExecutionPolicy | undefined
}
```

源码：`packages/shell/shell/src/types.ts`

### 前台只是“等结果”

接缝里只有 `execute(spec): Promise<ShellExecution>` 一个执行入口。“前台”不是 spawn 的属性，而是**调用方等什么**的属性：等 `result()` 就是前台，拿着句柄继续干别的就是后台。`ShellExecution` 继承 `ShellProcess`，额外给一个记忆化的 `result()` 投影。

这里有一处文档与源码的差异值得知道：`docs/subsystems/shell.md` 说该服务拥有 `run` 与后台的 `start`，`src/types.ts` 的 JSDoc 也提到 `ShellExecutor.start`，而源码里只有 `resolve` 与 `execute` 两个抽象成员——前台/后台的区分完全由调用方等不等 `result()` 决定，没有第二个方法。以源码为准。

```ts
export abstract class ShellExecutor extends Service {
  abstract resolve(request: ShellExecRequest): ShellExecSpec
  abstract execute(spec: ShellExecSpec): Promise<ShellExecution>
}
```

源码：`packages/shell/shell/src/index.ts`

这个设计的实际收益：`bash` 工具可以让一条命令“等 120 秒就放弃等待”，而进程继续跑——因为它先按 `onExpiry: 'none'` 执行，再自己给等待设上限，句柄在调用方停止等待之后仍然有效。接缝里没有“交接协议”，也没有交接时刻。

### 结果与句柄

`ShellRunResult` 把正交的事实分开报告：`exitCode`、`signal`、`timedOut`、`aborted` 各占一个字段。理由很实在——一个进程完全可能捕获了 SIGTERM 然后以 0 退出，所以“超时了”和“退出码是 0”必须能同时为真。`timedOut` 与 `aborted` 互斥，因为一个融合的 deadline 同时驱动超时与调用方取消，先发生的那一个才算“首个原因”。

`ShellProcess` 的后台语义：`done` 永不 reject（provider 拒绝会落成 `killed` 加一条阶段中立的消息写到 stderr 读路径上）；`readOutput()` 是**消费式**增量读，连续两次读不会重复投递；`observed` 是**非消费式**的按偏移读取器，给独立观察者（例如作业注册表）用，两边互不抢字节；`kill()` 幂等，进程已经结束就返回 `false`。

`CollectedOutput` 的截断约定：`text` 是流的**尾部**，`truncated` 为真，`spillPath` 指向完整流的文件。这意味着“输出被截断”时模型看到的是最近的部分——错误和最终结果通常聚在尾部。

### 退出状态文法

`dsh-shell` 还导出 `parseExitStatus`，它是两个工具渲染器所追加的 `[exit code: N]` / `[killed by signal: X]` 标记的逆运算：把渲染文本切成“输出正文 + 结构化退出状态”。Web 终端卡片只要一行胶囊就能显示退出码，前提是重放时能把标记从正文里摘掉，否则退出状态会显示两次。

```ts
export function parseExitStatus(text: string): ParsedExitStatus {
  const signal = /\n\[killed by signal: ([^\]\n]+)\]$/.exec(text)
  if (signal?.[1] !== undefined) return { body: text.slice(0, signal.index), signal: signal[1] }
  const exit = /\n\[exit code: (\d+)\]$/.exec(text)
  if (exit?.[1] !== undefined) return { body: text.slice(0, exit.index), exitCode: Number(exit[1]) }
  return { body: text, exitCode: 0 }
}
```

源码：`packages/shell/shell/src/render.ts`

## 9.4 `shell/bash-local` — 默认 POSIX 执行器（重点）

- **一句话职责**：在 POSIX 上把每条命令跑成一个全新的非登录 `bash -c` 进程，施加配置里的预算，并分类超时与取消。
- **规模**：404 行，1 个源文件；注册 `ctx.shell`。
- **上游**：`ctx.subprocess`（真正创建进程）；下游：`dsh-tool-bash` 与任何进程内插件。

### 配置与预算

| 字段 | 默认值 | 含义 |
|---|---|---|
| `cwd` | `process.cwd()` | 命令的默认工作目录 |
| `timeoutMs` | 120000 | 前台默认超时 |
| `maxTimeoutMs` | 600000 | 单次 `timeoutMs` 覆盖的封顶 |
| `maxOutputBytes` | 64000 | 每流的内存输出上限，溢出写到临时文件 |
| `maxSpillBytes` | 67108864 | 每流完整输出的 spill 上限 |
| `graceMs` | 3000 | 终止升级与退出后管道排空的宽限 |

`resolve()` 做三件事：用 `clampTimeout` 取“请求值或配置默认”再按 `maxTimeoutMs` 封顶（并验证请求值为正有限数）；`stdoutMaxBytes` 取请求值或配置上限并校验为正有限数；`workdir` 退回配置或进程目录。`stdin`、`env`、`dshEnv` 原样带过，不给配置默认——因为合并顺序与清洗由 subprocess 服务拥有。

### 环境

每条命令默认带 `NO_COLOR=1 TERM=dumb PAGER=cat GIT_PAGER=cat`，避免分页器与 ANSI 颜色把输出搅乱；调用方显式给出的同名条目仍然赢。真正的叠加顺序是：终端覆盖 → `spec.env` → `spec.dshEnv`，然后由 subprocess 服务在清洗掉环境里的凭据与继承的 `DSH_*` 之后整体合并。

源码：`packages/shell/bash-local/src/index.ts`

```ts
const collect = (maxBytes: number): SubprocessCollect =>
  ({ maxBytes, spill: { maxBytes: this.config.maxSpillBytes.get() } })
return {
  argv, cwd: spec.workdir,
  stdio: {
    stdin: spec.stdin !== undefined ? { data: spec.stdin } : 'ignore',
    stdout: collect(stdoutMaxBytes),
    stderr: collect(this.config.maxOutputBytes.get()),
  },
  graceMs: this.config.graceMs.get(), signal,
  env: { ...ENV_OVERRIDES, ...spec.env, ...spec.dshEnv },
}
```

### 进程与输出

`execute()` 只做一件事：把规格拼成 `['bash', '-c', command]` 再交给 `executeArgv`。`spawnSpec()` 把每条流显式声明：`stdin` 在给了 `stdin` 字符串时用 `{ data }`，否则 `'ignore'`；stdout 用 `collect(stdoutMaxBytes)`，stderr 用 `collect(maxOutputBytes)`，两者都带 spill 上限。所以“输出截断”这件事是执行器请求的，不是进程服务擅自决定的。

`executeArgv` 负责生命周期语义：前台 deadline 在 argv 准备之前就开始计时，因此准备阶段超时也会返回一个已结算的 `timedOut` 句柄（空输出、`exitCode` 与 `signal` 都为 `null`）；准备期间的取消或失败会在句柄发布**之前** reject，晚期准备成功也不会再 spawn。

## 9.5 `shell/bash-sandbox` — 受限执行器（重点）

- **一句话职责**：继承 `bash-local` 的全部进程机制，只把 argv 换成 `ctx.sandbox.confine()` 返回的受限 argv，并把“拒绝”和“沙箱坏了”如实上报成结果事实。
- **规模**：206 行，2 个源文件；注册 `ctx.shell`；`inject = ['subprocess', 'sandbox', 'sandboxPolicy']`。
- **源码结构**：`src/index.ts`（192 行）`SandboxBashExecutor`：策略落定、包裹、事实分类；`src/helpers.ts`（14 行）拒绝与执行器故障的签名匹配。

### 它不拥有策略

执行器自己的配置就是 `bash-local` 的旋钮，逐字继承；**默认模式与工作区根不在这里**，它们在 `ctx.sandboxPolicy`。工具调用把调用会话解析出的完整策略放进 `ShellExecRequest.sandboxPolicy`，直接调用（没有会话）才退回部署策略。

```ts
override resolve(request: ShellExecRequest): ShellExecSpec {
  return { ...super.resolve(request), sandboxPolicy: request.sandboxPolicy ?? this.ctx.sandboxPolicy.resolve() }
}
```

源码：`packages/shell/bash-sandbox/src/index.ts`

`danger-full-access` 是一条例外：执行器**根本不会去问** provider，而是直接跑原始 argv，然后给结果盖上 `sandbox: { mode, denied: false }`。这是显式的“不约束”，不是一个更宽的沙箱配置。

### 两种失败必须分开

受限执行器要区分两件截然不同的事：

- **拒绝（denial）**：沙箱工作正常，命令被挡住。结果带 `sandbox: { mode, denied: true }`，工具层据此追加 `[sandbox: file access denied under <mode> mode]`。
- **执行器故障（runner failure）**：沙箱自己没能跑起来，命令根本没执行。前台调用抛 `SANDBOX_UNAVAILABLE`，后台进程在结算后带 `runnerFailed`。

判定顺序是刻意的：先查 runner failure，再查 denial。因为 runner 失败意味着命令没运行，把它误读成“策略拒绝”会让模型去申请提权，而提权也治不好一个坏掉的沙箱。

每个进程的事实按句柄单独存（`processFacts` 这个 `Map<ShellProcess, …>`），因为重叠调用之间 provider 可能给出不同的 enforcement 与诊断方言，共享一个“最近一次包裹”的值会把某个进程按错误的方言分类。

### 前台拦截与后台盖章

`decorateResult` 只就地修饰句柄的 `result()` 投影并记忆化，句柄本身保持同一个对象——因为进程事实与 `onProcessDone` 都以对象身份为键。后台路径则由 `onProcessDone` 在 `done` 结算**之前**盖上沙箱事实；provider 拒绝时，只有当错误字符串独立地指向 `argv[0]` 时才归因给 runner，否则以“已结算的 runner 失败优先于类拒绝诊断”的规则处理。

## 9.6 `shell/pwsh-local` 与 `shell/pwsh-sandbox`

- **`pwsh-local`**（528 行，2 个源文件）：Windows 上的 `bash-local` 对应物，逐调用镜像其语义，另加 PowerShell 形状的三件事——可执行文件解析（`pwshPath` → 已知安装位置 → PATH → Windows PowerShell 5.1 兜底）、UTF-8 输出固定（每条命令先跑一段编码前导）、环境（`NO_COLOR=1 PAGER=cat GIT_PAGER=cat`，**没有** `TERM=dumb`，那是 POSIX 概念）。命令作为一个参数交给 `-Command`，中间没有 shell 引号层，Win32 原生路径原样通过。
- **`pwsh-sandbox`**（320 行，2 个源文件）：继承 `pwsh-local` 的进程机制，把 argv 交给 `ctx.sandbox`。`workspace-write` 下它会把 `TMP`/`TEMP` 改写到策略给的私有临时目录再 spawn；`read-only` 的边界在 Windows 上仍是 `partial`（硬链接、不受约束的读、AppContainer ACL 边界）。

两条 Windows 差异值得记住：强制终止在 Windows 上表现为 exit 1 且 `signal: null`，所以基于信号的判断只适用于 POSIX；`pwsh-local` 的前导位于命令之前，因此脚本首语句是 `param(...)`/`#requires`/`using` 时必须包一层 `& { … }` 或改用文件。

## 9.7 `shell/shell-env` — 受管的 `DSH_*` 环境

- **一句话职责**：为每次模型 shell 调用生成一份受管 `DSH_*` 快照，内置事实归注册表，插件可注册自己的事实并随插件卸载消失。
- **规模**：255 行，2 个源文件；`ctx.shellEnv`。
- **源码结构**：`src/index.ts`（227 行）插件入口、`ShellEnvRegistry` 服务与内置事实；`src/error.ts`（28 行）`ShellEnvError` 与错误码。

### 内置事实

`DSH_HOME`（Harness 主目录绝对路径）、`DSH_SHELL=1`，有 agent 的调用还有 `DSH_SESSION_ID`。非单可执行应用里还有 `DSH_NODE_EXECUTABLE`（跑 Harness 的可执行文件绝对路径）；Desktop 下那是 Electron 可执行文件，只有 `ELECTRON_RUN_AS_NODE=1` 时才当 Node 用。启动器提供了 profile 上下文时再加 `DSH_PROFILE`、`DSH_PROFILE_DIR`、`DSH_INSTALL_DIR`。

### 注册与冲突

`register(contributor)` 要求贡献者声明**它会返回的每一个键**，并给每个键一句描述。重复声明同一个键、或企图占用内置键，在插件加载时就失败；返回未声明键或非字符串时该次调用失败（`SHELL_ENV_CONTRIBUTION_INVALID`）。`collect(execution)` 从内置开始，有 agent 时加会话 id，然后按贡献者名排序合并；结果是冻结且按键排序的快照。`list()` 只枚举声明、不跑 resolver，因此看不到依赖执行上下文的实际值。

```ts
register(contributor: BashEnvContributor): () => void
collect(execution: ToolExecution): DshEnvironment
list(): BashEnvVariableInfo[]
```

源码：`packages/shell/shell-env/src/index.ts`

为什么值得单独一套机制：`DSH_*` 是**进程事实**，如果直接继承父进程环境，嵌套 harness 或并发的主/子 agent 就会泄漏过期的身份。因此执行器先丢弃环境里所有 `DSH_*`，再合并注册表快照——`process.env` 本身从不被修改。

## 9.8 `shell/tool-bash` — 模型侧的 `bash`（重点）

- **一句话职责**：注册 `bash` 工具，把模型给的一条命令变成一次 `ctx.shell` 调用，并把 stdout/stderr/退出标记渲染成模型可读的文本。
- **规模**：872 行，3 个源文件；注册到 `ctx.tools`。
- **源码结构**：`src/index.ts`（602 行）工具注册、提示词段、参数校验、提权、请求拼装；`src/background.ts`（144 行）异步准备、结算到作业结果的映射、环形读当作进程读；`src/render.ts`（126 行）结果文本。

### 参数与请求

工具的参数是 `command`、`description`（`workdir`、`timeoutMs`、`run_in_background`、`sandbox_permissions`、`justification` 按条件出现）。它**从不暴露** `stdin`、`env`、`stdoutMaxBytes`，请求由命令字段加注册表收集的 `dshEnv` 拼成，因此模型给的键无法替换受管值。

`workdir` 在 `ctx.shell.resolve()` 之前就被解析：显式相对路径按会话当前目录解析，与沙箱权限根无关（两者是不同的东西——沙箱根决定能写哪里，工作目录决定从哪开始）。

### 结果渲染

渲染顺序固定：stdout 正文，然后（若有）`[stderr]\n<stderr>` 段，正文为空时正好是 `(no output)`；之后是条件标记，各占一行，顺序是沙箱拒绝（+同轮提权提示）→ 超时 → `[stopped: <reason>]` → 信号或 `[exit code: N]`。退出标记放在最后，因为 `parseExitStatus` 以它锚定结尾。

源码：`packages/shell/tool-bash/src/render.ts`

```ts
if (result.sandbox?.denied) {
  markers.push(sandboxDenialMarker(result.sandbox.mode))
  if (escalationModes.length > 0) {
    markers.push(escalationHintMarker('command'))
  }
}
if (result.timedOut) markers.push(`[timed out after ${result.timeoutMs}ms]`)
if (result.stopped !== undefined) markers.push(`[stopped: ${result.stopped}]`)
```

非零退出是**结果**而不是工具错误：模型自己读 `[exit code: N]` 并决定下一步。只有基础设施失败（spawn 失败、取消）才以 `isError` 结果上报。

### 后台与超时晋升

组合里挂了作业运行时时，**每条命令从启动起就是作业**：`run_in_background: true` 立刻返回 id；前台调用把句柄注册给 `ctx.jobs` 并等那个作业。命令在超时内结束，返回普通前台结果，作业记录随之离开注册表，模型从不见到 id；命令跑超时了，它本来就已经是作业，于是调用返回 `[still running after <timeoutMs>ms; moved to background job <id>]`，并附带一次消费式读取的输出快照，`job_output` 之后正好接上。

把外部 kill（真人在任务列表里停掉）渲染成 `[stopped: <reason>]` 而不是命令失败，是为了让模型读到原因、不要重试。晋升是尽力而为：`promoteOnTimeout: false`、没有作业注册表、或注册表在启动时拒绝该作业，就退回执行器 deadline 的 kill 路径。

后台运行把句柄的非消费式 `observed` 读取器交给作业注册表当拉取源，注册表按自己的节奏（`pumpPollMs`）把它们抽进作业的输出环：Web 端因此能实时看到输出，而模型的 `job_output` 通过另一个游标消费同样的字节。环形缓冲只是尽力而为的实时预览——同一轮轮询窗口内两个流的写入会先 stdout 后 stderr，而不是真实写入顺序。

### 沙箱提权

被拒绝后，模型可以在同一轮里用完全相同的命令重试一次，带上 `sandbox_permissions`（够用的最窄更宽模式）与一句 `justification`；那个重试触发的审批提示就是用户同意的途径。请求当前模式或更弱的模式是 no-op（沙箱从不收窄一次调用），因此不需要审批。没有 `sandbox_permissions` 时 `justification` 可省、可空；给了非空理由却没有模式会被拒绝。

### 启动条件

执行器与 `ctx.shellEnv` 都挂上之后才注册 `bash`；`tools`、`shell`、`systemPrompt`、`shellEnv` 缺一就保持 pending。它还会为这个注册范围贡献一段固定系统提示：`Check the [exit code: N] marker on every bash result; investigate failures before moving on.` 沙箱状态**不进**这段文字，而是由策略所有者通过 runtime context 提供，所以模式切换不会让系统提示前缀失效。

## 9.9 `shell/tool-bash-persistent` — 一个 agent 一个 shell（重点）

- **一句话职责**：给 agent 一个 `cwd`、导出变量、函数与后台作业都跨调用存活的 `bash` 工具，每个 agent 一个隔离 shell，命令串行执行。
- **规模**：488 行，1 个源文件；注册到 `ctx.tools`；`inject = ['tools', 'terminals', 'workingDirectory']`。
- **配置**：`backendType`（默认 `shell`）、`timeoutMs`（默认 300000）、`maxOutputChars`（默认 16000）、`description`（模型可见环境契约）。

### 一个 shell 一个所有者

shell 注册表按调用方 `Agent` 键控，因此并发 agent 永不共享状态；同一 agent 的命令通过每个所有者的队列串行化。shell 懒创建、在插件卸载或所有者销毁时被杀掉，`ctx.terminals` 把每个操作都栅到确切的所有者——知道了别人的 session id 也够不着别人的 shell。

### 标记锚定的提取

每条命令被包成**一行物理文本**：先 printf 一个唯一开始标记，再是 `$'…'` 转义的命令体，再 printf 结束标记与 `$?`。这样命令里嵌入的换行无法把终端提示混进结果。启动时先跑 `stty -echo; set +H`，关掉输入回显与历史展开——后者让 `!` 序列原样到达 bash，而不是被改写或整行拒绝。

结果提取靠轮询滚动缓冲：按 1000 行一页读，直到看见结束标记，然后取标记之间的跨度并渲染。私有完成标记不出现在结果里；每条结算的命令末尾追加 `[Command finished with exit code N]`，shell 在报状态前就退出则追加 `[shell exited: code N]` / `[shell killed by signal: SIG]` / `[shell exited]` 并重置。

源码：`packages/shell/tool-bash-persistent/src/index.ts`

```ts
function wrapCommand(command: string, marker: CommandMarkers): string {
  // Keep the wrapper on one physical line: an interactive bash prints PS2 for
  // embedded newlines before executing the buffer, which would leak prompts.
  return `printf '%s\\n' ${quoteForBash(marker.start)}; eval -- ${quoteForBash(command)}; __dsh_persistent_bash_status=$?; printf '%s%s\\n' ${quoteForBash(marker.end)} "$__dsh_persistent_bash_status"`
}
```

### 重置，从不修复

任何不确定状态都关掉 shell，下一次调用从干净状态开始：显式 `exit`、超时、发送失败、取消。理由直白——一个“半已知”的 shell 比一个干净的新 shell 更糟。超时会捕获部分输出、追加 `[Command timed out or OOM]` 再重置，并告知模型下一次调用从工作区开始、目录与环境都是新的。

长输出保留**最早的**前缀而不是尾部（与一次性 `bash` 相反，那里截断留尾部），并附裁剪说明；如果终端滚动缓冲已经把这段前缀丢掉了，就明说“开头已被丢弃，以下是仍保留的最早输出”，而不是把尾部伪装成完整输出。

交互式前台子进程（例如 REPL）只有在后端能证明其 stdin 等待时才提前返回部分输出，否则会一直跑到 `timeoutMs`，然后关掉这个状态不确定的 shell 并告知已重置。取消同样是重置并丢弃结果，即使完整的结束标记已经可见；清理结算后 ToolRuntime 发布 `Error: tool call aborted`（`ABORTED`），取消理由不会渲染成命令输出；排队中被取消的调用则不会发送任何命令。

## 9.10 `tool-pwsh` 与 `tool-pwsh-persistent`

`tool-pwsh`（946 行，3 个源文件）是 `tool-bash` 的 PowerShell 对应物：同样的参数面、同样的“每条命令都是作业”的注册策略、同样的沙箱升级字段，只是命令走 `pwsh` 工具名与 PowerShell 方言，结果是 `renderPwshResult` 渲染。`tool-pwsh-persistent`（500 行，1 个源文件）同样对应 `tool-bash-persistent`：一个 agent 一个 PowerShell shell，配置为 `backendType`、`timeoutMs`、`maxOutputChars`、`description`，默认后端是一个配了 `shellDialect: pwsh` 的 `dsh-terminal-bash` 实例。

两个持久工具共享同一条硬边界：**需要交互式 stdin 的命令不适用**。前台子进程读输入会一直阻塞到命令超时（然后 shell 被重置），交互式工作属于终端工具。

## 9.11 `subprocess/subprocess` — 进程接缝（重点）

- **一句话职责**：定义 `ctx.subprocess`，拥有可执行文件解析、全显式 spawn 规格、collect 模式的偏移读取器、受管进程范围与真实终端原语。
- **规模**：576 行，4 个源文件；`ctx.subprocess`。
- **源码结构**：`src/types.ts`（297 行）spawn 规格、stdio 处置、读取器、句柄、结果；`src/index.ts`（172 行）抽象服务与四个方法契约；`src/error.ts`（83 行）`SubprocessError` 与错误码；`src/control.ts`（24 行）继承控制通道的辅助入口。

### 本接缝不施加任何默认

`SubprocessSpawnSpec` 的每个字段都必须显式给出：argv、cwd、每一条流的处置、grace、可选 signal、可选环境。这是刻意的：让调用方自己的配置决定这些值，而不是让进程服务藏一个默认。

```ts
export interface SubprocessSpawnSpec {
  argv: readonly string[]
  cwd: string
  stdio: SubprocessStdio
  graceMs: number
  signal?: AbortSignal | undefined
  env?: NodeJS.ProcessEnv | undefined
}
```

源码：`packages/subprocess/subprocess/src/types.ts`

`argv` 从不经过 shell 解释。`stdio` 的每条流各有三种处置：`'pipe'` 把原始流交给调用方自己解码（LSP 的 JSON-RPC、ACP 的 ndjson）、`'inherit'` 让子进程直接用父进程描述符、collect 对象则在内存里有界保留尾部并可选 spill 到文件。`control: 'pipe'` 额外申请一条 fd 7 上的字节双工通道。

### 读取器与结果

collect 模式的读取器是**整条流的字节偏移**坐标，不消费：两个独立读者互不偷取。请求的偏移已经滑出内存尾部窗口时，这次读是 `lossy`，返回整个保留尾部，缺口只能从 spill 文件补回。

`done` 只报 Node `close` 事件的词汇（`exitCode`、`signal`），**刻意不含超时或取消分类**——那是调用方自己拥有的 deadline 才能判断的。收集到的输出在结算之后仍可通过 `handle.collected` 读，因此批处理与流式调用共用一条访问路径。

### 受管范围

`terminate()` 是接缝里唯一的终止动词：幂等，范围已经消失后是 no-op，spec 的 abort 信号会触发同一套过程。`waitForExit()` 观察**同一个**受管范围，只有该范围被证明为空才 resolve——直接命令退出不等于范围干净，一个 `setsid` 逃走的后代仍然被算在里面。

```ts
abstract resolveExecutable( command: string, env?: Readonly<Record<string, string>>, signal?: AbortSignal, ): Promise<string>
abstract terminalEnvironment(signal?: AbortSignal): Promise<SubprocessTerminalEnvironment>
abstract spawn(spec: SubprocessSpawnSpec): SubprocessHandle
abstract spawnTerminal(spec: SubprocessTerminalSpawnSpec): Promise<SubprocessTerminalHandle>
```

源码：`packages/subprocess/subprocess/src/index.ts`

`resolveExecutable` 的约定是：绝对路径做校验；裸名走 provider 清洗后的 PATH 加显式覆盖；含分隔符的**相对**路径直接拒绝——解析基点未定义，宁可显式失败也不猜。

`spawnTerminal` 是唯一的非管道进程原语：provider 分配控制终端、拥有 UTF-8 文本传输、前台进程组检查与信号、以及一次被 await 的 TERM→KILL 操作。就绪判定、滚动缓冲、沙箱策略与持久会话所有权都属于 PTY 消费者，普通 `spawn()` 无法重建控制终端语义。

## 9.12 `subprocess/subprocess-local` — 主机实现（重点）

- **一句话职责**：在主机上运行子进程与终端，尽量给原生所有者（Linux user-systemd scope、Windows Job），否则用显式告警的退化路径。
- **规模**：5139 行，17 个源文件；注册 `ctx.subprocess`；无配置——所有选择都来自 spawn 请求。
- **源码结构**：`src/linux-scope.ts`（730 行）scope 能力检查、启动、信号、静默判定；`src/process-inspector.ts`（560 行）POSIX 进程树与会话检查；`src/spawn-runner.ts`（507 行）Linux 一次性 exec 引导与 Windows Job runner；`src/spawn.ts`（500 行）共享管道：直接结果、尾部保留收集、spill、退化 spawn；`src/terminal.ts`（479 行）`node-pty` 句柄、scope 附着、前台检查、退化清理；`src/index.ts`（394 行）服务装配、活动句柄集合、销毁、宿主退出收尾。

### 每次 spawn 选一个所有者

同一个所有者负责**发信号**与**证明静默**两件事。支持的 Linux 普通与终端启动用瞬时 user-systemd scope；支持的 Windows 普通启动用 helper 拥有的 kill-on-close Job；macOS、拿不到 user-systemd 的 Linux、拿不到原生支持的 Windows 走分离进程组、`taskkill` 或终端会话观察，并打一条告警。

关键规则：**原生路径可能已经启动过命令之后，绝不回退重放一遍**。重放一条可能已执行过的命令，比报告一次失败危险得多。

### 收集与截断

collect 模式在内存里保留 `maxBytes` 的最后一段（错误与最终结果聚在尾部）；配了 spill 上限时，完整流追加写到 OS 临时目录下的私有进程目录（`0700` 目录、随机名 `0600` 文件）。流超过 spill 上限就丢弃已写的不完整 spill，只返回标记为截断的尾部。spilling 是尽力而为：打不开或追加失败（临时目录被清理器删了、`EACCES`、`EMFILE`、`ENOSPC`）时丢弃 spill、记一条 `error` 日志，继续收集内存尾部——结果截断但没有 spill 路径。

### 进程树清理与宿主退出

正常销毁会终止每一个运行中的受管范围与终端会话并等待静默。对**JavaScript 可观察的宿主退出**（直接 `process.exit()`、默认的未捕获异常/未处理拒绝）另有一套同步收尾：让 Linux scope 杀掉成员，杀掉每个 Windows runner 使其唯一的 Job 句柄关闭，退化路径用既有 PGID/`taskkill`/捕获身份操作。它不创建 promise、不设 timer，也**不声称**静默。

没被处理的 `SIGTERM`/`SIGINT`/`SIGHUP`（系统默认处置会绕过 Node 的 `exit` 事件）、`SIGKILL`、致命 OOM、原生崩溃与断电，都需要外部监督者——容器 init 或同等的 OS 所有者。

## 9.13 `subprocess/win32-process` — Win32 原语库

- **一句话职责**：为 Windows ACL 沙箱与普通子进程 Job runner 提供仓库里唯一一套 Koffi 绑定表：进程创建、stdio、Job 对象、句柄清理。
- **规模**：1195 行，7 个源文件；**库，不是服务**（事实表把 `kernel32`、`lib` 记成 ctx key，实际是 `src/ffi.ts` 里的内部绑定名与加载器）。
- **源码结构**：`src/process.ts`（641 行）进程创建、管道、Job 归属、结算操作；`src/ffi.ts`（383 行）懒加载 `kernel32.dll`/`advapi32.dll`、校验 `STARTUPINFOW`/`PROCESS_INFORMATION`、类型化操作与错误格式化；`src/abi.ts`（52 行）常量与 x64 布局；`src/control-stdio.ts`（47 行）fd 7 控制管道的 CRT 描述符表；`src/index.ts`（38 行）公开导出；`src/errors.ts`（24 行）`Win32Error`。

机制上有三条要点：受限令牌用 `CreateProcessAsUserW`；普通 Job 路径通过 `uv_get_osfhandle()` 把 runner 的 CRT 描述符映射成 OS 句柄，用 `STARTF_USESTDHANDLES` 传过去，子进程先**挂起创建**、归入 Job、再恢复初始线程，因此目标代码不可能在 Job 归属之前运行；每次部分失败都关闭该操作已拥有的句柄，Koffi 的 out 参数与结构体内存用后释放。常量与结构偏移由 `verify/abi-probe.cpp` 对着 MinGW 头文件校验。

## 9.14 `terminal/terminal` — 持久 PTY 会话服务（重点）

- **一句话职责**：给 harness 提供持久、按所有者隔离的终端会话：不透明 id、后端注册表、交互式发送、有界读、信号，以及等待静默的清理。
- **规模**：694 行，3 个源文件；`ctx.terminals`。
- **源码结构**：`src/index.ts`（458 行）`TerminalSessionService`；`src/types.ts`（162 行）id、等待原因、后端与会话契约；`src/error.ts`（74 行）路由用的稳定错误码。

### 所有权与栅栏

每个会话由打开它的那个 `Agent` 拥有，且是**确切**身份：任何指名会话的操作在调用方不是该 agent 时被拒绝，所以模型即使知道别人的 id 也够不着别人的终端。可选 `name` 只是所有者本地显示元数据（`main`、`gdb`），只在所有者范围内唯一。

每次 open 成功返回 id、type、后端有的 pid、状态和被裁剪的启动消息。会话跨后端或工具插件重载存活，但 **PTY 状态与原始字节只在本进程内**：harness 重启就没了，持久工作应该落到文件或其他持久系统里。

### 发送与等待原因

一个活会话同时只接受一次发送，第二次发送会失败直到第一次结算。结算时给出等待原因，它和会话状态是两件事：

```ts
type TerminalWaitReason = 'stdin_read' | 'inferred_idle' | 'timeout' | 'session_exit'
type TerminalSessionStatus =
  | { kind: 'running' }
  | { kind: 'exited'; exitCode: number | null; signal: NodeJS.Signals | null }
```

源码：`packages/terminal/terminal/src/types.ts`

`stdin_read` 表示 shell 正在等输入，`inferred_idle` 表示输出安静，`timeout` 表示到达绝对上限，`session_exit` 表示顶层 shell 退出。`inferred_idle` 或 `timeout` **不能证明**前台命令已经结束——这一点在契约里写明，因为把安静当成完成会让后续命令在错误的状态下执行。

### 稳定错误码

`NO_BACKEND`（类型未注册）、`NO_SESSION`（id 未知）、`FOREIGN_SESSION`（别人的会话）、`SEND_ACTIVE`（已有发送在进行）、`OWNER_NOT_LIVE`（所有者已不活）。后端 setup 失败在发布之前 reject；清理失败会让 close reject 而不是声称成功。

## 9.15 `terminal/terminal-bash` — 交互式 shell 后端

- **一句话职责**：在部署的沙箱策略下启动一个持久交互式 shell，检测输入就绪，并保留有界、按行的输出供读取。
- **规模**：1369 行，4 个源文件；在 `ctx.terminals` 上注册 `shell` 这个后端类型。
- **源码结构**：`src/session.ts`（798 行）会话实现：就绪、发送、滚动缓冲、清理；`src/index.ts`（241 行）后端注册与装配；`src/sanitize.ts`（188 行）输出规范化；`src/config.ts`（142 行）配置解析。

### 配置与就绪

| 字段 | 默认值 | 含义 |
|---|---|---|
| `backendType` | `shell` | 在 `ctx.terminals` 上注册的后端类型 |
| `shellDialect` | `bash` | 交互式 shell 栈：`bash` 或 `pwsh` |
| `maxReadBytes` | 262144 | 一次 read 或结算 send 返回的最大 UTF-8 字节 |
| `timeoutMs` | 30000 | 一次发送等待的绝对上限 |
| `disposeGraceMs` | 3000 | 拆除升级到 `SIGKILL` 前的宽限 |

还有一组就绪定时（`pollIntervalMs`、`exactProbeAfterMs`、`idleSilenceMs`、`handoffGraceMs`、`promptTailGraceMs`）、终端尺寸（`rows`、`cols`）与滚动缓冲上限（`scrollbackLines`、`scrollbackMaxBytes`）。

两种方言暴露同一套就绪契约，消费者不必区分。一次发送在以下任一条件下结算：受控提示符被验证、前台进程组可证明在等 stdin（Linux）、输出安静（`inferred_idle`）、或到达绝对 `timeoutMs`。若提示符标记的可打印尾部还没到，会额外等到 `promptTailGraceMs`——因为标记和它的尾部是同一次提示渲染写出的。

### 沙箱与安全操作

shell 整个生命周期都在有效沙箱边界里运行。**所有者还有未关闭的会话或正在进行的 spawn 时，改变有效沙箱模式会被拒绝**：先等创建结算、关掉会话，否则一个用更宽权限打开的终端会活过一次降级。后端只提供终端专属的环境覆盖，共享的凭据清洗由 subprocess provider 做。

`danger-full-access` 直接启动 shell；受限模式需要一个同世界的 `ctx.sandbox` provider，没有就在 shell 启动之前失败。约束准备会收到打开时的信号，取消能阻止终端分配，即使 provider 稍后才返回结果。

### 边界

输出是**按行**的：无头 xterm 只为终端协议应答维护控制序列状态，返回的输出被规范化成行，全屏备用缓冲交互不支持。就绪检测在没有精确层级时是启发式的（取决于所挂的 subprocess provider）。Windows ACL 沙箱的 `read-only` 模式可能拒绝 pwsh 引导里的 `[Console]::` 写入，此时启动会在 `timeoutMs` 处 reject，而不是发布一个不完整的 shell。进程树拆除的保证属于 `SubprocessTerminalHandle` 契约，不属于这个后端。

## 9.16 失败与边界行为

| 场景 | 行为 |
|---|---|
| 超时 | `'kill'` 策略在 deadline 杀命令并分类 `timedOut`；`'none'` 不设 deadline，只由调用方信号或 `kill()` 停止 |
| 准备阶段超时 | 返回已结算的超时句柄，空输出、`exitCode`/`signal` 均 `null`；晚期准备不会再 spawn |
| 取消 | 准备期间的取消在发布前 reject；已运行进程被杀死后以 `aborted` 结果返回（与 `timedOut` 互斥，取首个原因） |
| 输出截断 | 内存里保留**尾部**，`text` 即尾部，`truncated=true`，`spillPath` 指向完整流；后台读若失去未读字节则 `lossy` |
| spill 写失败 | 丢弃 spill、记一条 `error`，继续收集内存尾部：结果截断但无 spill 路径 |
| 后台 spawn 失败 | `done` 从不 reject，落成 `killed` 并在读路径上带一条阶段中立消息；`result()` 则以 reject 报同一失败 |
| 进程树清理 | 原生范围（Linux scope / Windows Job）能观察到全部成员；退化路径（PGID、`taskkill`、终端会话观察）可能漏掉逃逸后代，且会显式告警 |
| 宿主退出 | 只有 JavaScript 可观察的退出能做同步收尾且不声称静默；`SIGKILL`、OOM、原生崩溃需外部监督者 |
| Windows 差异 | 强制终止表现为 exit 1 + `signal: null`；`SIGINT` 以 Ctrl-C 输入写入投递且是控制台级；`SIGTSTP`/`SIGHUP` 不可用；Job 默认继承但 breakaway 进程不在保证内 |
| 沙箱 fail-closed | 没有可用后端时 `confine()` 抛 `SANDBOX_UNAVAILABLE`，命令**绝不**在未约束状态下跑；`danger-full-access` 是唯一绕过路径且不咨询 provider |
| 沙箱拒绝误判 | 拒绝由 stderr 签名推断：应用自身打印相似错误可能被判成拒绝，被截断掉的拒绝也可能漏判 |
| 持久 shell 不确定状态 | 显式 `exit`、超时、发送失败、取消都关闭 shell 并告知已重置；取消还会丢弃已可见的完整状态标记 |
| 终端模式降级 | 所有者仍有活会话或进行中的 spawn 时拒绝改变沙箱模式 |

## 9.17 要改这里从哪下手

- 改一次命令的默认值与封顶（超时、输出上限、工作目录、清洗环境）：动 `packages/shell/bash-local/src/index.ts` 的 `resolve()` 与 `spawnSpec()`；`bash-sandbox` 只继承，不要在那里重复加默认。要新增请求字段，先改 `packages/shell/shell/src/types.ts` 的 request/spec 两侧，再改每个 executor 的 `resolve()`——漏一个实现会在类型层面暴露。
- 改模型看到的结果文本：`packages/shell/tool-bash/src/render.ts` 是唯一的渲染点，标记顺序有契约（退出标记必须在最后，`parseExitStatus` 以它锚定）；改标记文本要同步 `packages/shell/shell/src/render.ts` 的正则与 `tool-pwsh` 的渲染器，并检查 Web 卡片的重放。
- 改持久 shell 的命令包装或就绪判定：`packages/shell/tool-bash-persistent/src/index.ts` 的标记拼装与滚动缓冲轮询；就绪与提示符验证在 `packages/terminal/terminal-bash/src/session.ts`，两处改动要一起验证（工具靠后端提供的就绪信号决定何时停止轮询）。
- 改进程树清理：先看 `packages/subprocess/subprocess-local/src/linux-scope.ts` 与 `src/spawn.ts` 选了哪个所有者，再改 `waitForExit` 的静默证明；新增平台路径必须同时决定“原生观察不到时的退化路径怎么告警”，并且绝不能在原生路径可能已启动之后回退重放。
- 改 PTY 会话归属或暴露面：`packages/terminal/terminal/src/index.ts` 的栅栏与清理，`src/types.ts` 的等待原因；任何让会话跨 agent 可见的改动都会破坏现有隔离契约，需要显式设计新的所有权模型。
