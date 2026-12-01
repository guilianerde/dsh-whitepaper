# 第10章 沙箱、SSH 与远程执行世界

上一章讲完“命令怎么执行”，还剩两个问题：命令被允许碰到什么，以及整台机器在哪里。前者由 `packages/sandbox/` 回答：把子进程的 argv 包进一层文件效果策略，让它在同内核、同文件系统里只能做被允许的事。后者由 `packages/ssh/` 回答：不新造一套工具，而是把已有的 `ctx.fs`、`ctx.subprocess`、`ctx.sandbox` 三个 provider 一起换成远端的实现，模型看到的工具与提示完全不变，变的只是执行世界。

这两个包的共同设计哲学是**接缝替换，不是功能叠加**：沙箱不改工具，只在调用链下方替换 argv；SSH 不改工具，只替换 provider。因此本章的重点不是“有哪些新 API”，而是“哪些不变量被搬到了哪一层”。

## 10.1 本章覆盖的包

| 包名 | ctx key | 源码行数 | 一句话职责 |
|---|---|---|---|
| `sandbox/sandbox` | `ctx.sandbox` | 760 | 进程约束接缝：文件效果模式、执行完整性事实、按调用策略、包裹 argv 的方言与 fail-closed 错误 |
| `sandbox/sandbox-local` | 注册 `ctx.sandbox` | 686 | 本机后端：Linux bwrap/landlock、macOS Seatbelt、Windows ACL 受限令牌，按平台选链并做功能探针 |
| `sandbox/sandbox-policy` | `ctx.sandboxPolicy` | 336 | 共享策略家：部署默认、会话模式覆盖、额外可写根、模型可见的当前策略 |
| `sandbox/sandbox-windows-acl` | 无（库，被 `sandbox-local` 作为 win32 后端挂载） | 2194 | Windows 写限制：受限令牌 + 能力 SID 允许表 + 低完整性标签 |
| `ssh/ssh` | `ctx.ssh` | 1527 | 一条不重连的 OpenSSH 连接、已安装 helper 的身份校验与传输生命周期 |
| `ssh/fs-ssh` | `ctx.fs` | 136 | 远端文件身份、读取与带守卫的原子变更 |
| `ssh/subprocess-ssh` | `ctx.subprocess` | 345 | 远端可执行文件解析、普通进程、fd 7 控制流与终端 |
| `ssh/sandbox-ssh` | `ctx.sandbox` | 33 | 远端文件效果约束，直接使用远端已装的后端 |
| `ssh/ssh-helper-runtime` | 无（私有可执行载体） | 39 | 不依赖远端 Node/npm 的 helper 可执行分发入口 |

三个 SSH provider 是配套关系：`fs-ssh`、`subprocess-ssh`、`sandbox-ssh` 都通过同一条 `ctx.ssh` 连接，并且共享同一个“执行世界坐标系”——路径、可执行文件、进程 cwd、沙箱工作区根，指的都是远端主机上的东西。

## 10.2 沙箱的词汇：模式管文件效果

`SandboxMode` 只有三个值，而且**只管文件效果**：网络访问与进程可见性不在这个词汇里。

| 模式 | 文件效果 |
|---|---|
| `read-only` | 拒绝写入，只放行 shell 需要的必要 sink（POSIX 后端额外给 `/dev/null`；Windows ACL 后端不给任何显式可写根） |
| `workspace-write` | 允许写工作区根、后端支持时的额外目录、以及后端承诺的临时区域 |
| `danger-full-access` | 绕过约束；消费者直接 spawn 原始 argv，**根本不会调用** `ctx.sandbox` |

只有前两种模式能送进 provider，因此还有一个 `ConfinedSandboxMode = Exclude<SandboxMode, 'danger-full-access'>`。这个类型差别是刻意的：`SandboxPolicy` 继承 `SandboxExecutionPolicy` 却把 `mode` 收窄成受限模式，于是“拿一个 danger-full-access 的策略去 confine”在类型层面就不成立。

```ts
type SandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'
type ConfinedSandboxMode = Exclude<SandboxMode, 'danger-full-access'>
type SandboxEnforcement = 'full' | 'partial'
```

源码：`packages/sandbox/sandbox/src/index.ts`

`SandboxEnforcement` 是**被上报的事实**，不是承诺。`full` 表示后端管住了模式所承诺的每一个文件效果；`partial` 表示只有一部分被管住——当前的 partial 情形是旧版 Landlock ABI，以及 Windows ACL 的硬链接、不受约束的读取与 AppContainer ACL 边界。要求绝对边界的消费者必须把 `partial` 当作不足，而不是当作 `full`。

## 10.3 `sandbox/sandbox` — 约束接缝（重点）

- **一句话职责**：定义 `ctx.sandbox`，把“这条 argv 在该策略下受限执行”抽象成一次 `confine` 调用，并给出受限 argv、执行完整性，以及两套互不相同的 stderr 分类方言。
- **规模**：760 行，5 个源文件；`ctx.sandbox`。
- **源码结构**：`src/index.ts`（230 行）服务契约、模式与策略类型、两个 fail-closed 错误；`src/escalation.ts`（264 行）提权阶梯、参数配对校验、审批编排、模型可见的拒绝与提示标记；`src/roots.ts`（106 行）`writableRoots`/`workspaceWritableRoots` 共享的可写根推导；`src/diagnostics.ts`（100 行）拒绝与执行器故障的分类辅助；`src/locales.ts`（60 行）审批文案的多语言资源。

### 一次 confine 的形状

```ts
export abstract class SandboxProvider extends Service {
  abstract confine(argv: readonly string[], policy: SandboxPolicy, signal?: AbortSignal): Promise<ConfinedArgv>
}
```

源码：`packages/sandbox/sandbox/src/index.ts`

`argv` 是调用方**即将 spawn 的那条精确 argv**，不是 shell 字符串——shell 形状的消费者要自己传 `['bash', '-c', command]`。返回值 `ConfinedArgv` 携带四样东西：替换后的 argv（runner、profile、分隔符、然后才是调用方的 argv）、这次执行的 `enforcement`、该后端的**拒绝方言** `denialSignatures`、以及结构化的 `runnerFailureRules`。

拒绝方言是按后端定制的，不是跨后端的并集：bwrap 的只读绑定对应 EROFS 文本，Landlock 对应 EACCES，Seatbelt 对应 EPERM。用并集会声称某些后端根本不会产生的拒绝，从而把应用自身的错误误判成策略拒绝。

### 两类失败：拒绝与执行器故障

`RunnerFailureRule` 描述“runner 自己坏了”的证据：要求非零退出、可选的允许退出码闸、以及在剩余的某一行 stderr 里大小写不敏感地匹配致命签名；在这之前先用大小写不敏感的**整行相等**剔除良性提示行，避免一条无害的 runner 通知自己把失败证明了。匹配到的行保留为错误详情，分类过程不改写 stderr。

为什么这两类必须分开：**runner 失败意味着命令从未运行**；**拒绝意味着约束生效并挡住了它**。消费者必须先查执行器故障，再查拒绝；顺序反了就会把“坏掉的沙箱”报成“策略拒绝”，让模型去申请提权——而提权治不好一个起不来的后端。

### 按调用携带的策略

策略是**每次调用**携带的，不是固定在 provider 上的：同一瞬间两个消费者可以在不同策略下受约束（bash 在 `read-only` 下跑，而一个受限的子 agent 需要它的状态目录可写），一次经批准的提权重试就是一次带更宽策略的新调用。

```ts
interface SandboxExecutionPolicy {
  mode: SandboxMode
  workspaceRoot: string
  additionalWritableRoots?: readonly string[]
  sessionId?: SessionId
}
```

源码：`packages/sandbox/sandbox/src/index.ts`

`workspaceRoot` 在 `read-only` 与 `danger-full-access` 下也会被携带，这样调用方可以“先解析策略，再决定走哪条约束路径”，而不必解析两次。`additionalWritableRoots` 必须存在、是目录、且不是符号链接，执行主机在**每次调用**时检查；远端路径在远端主机上检查。`sessionId` 给后端按会话缓存私有状态用的（Windows ACL 就靠它给每个活的 session/workspace 对发一个随机私有临时目录与 SID）。

### fail-closed

无可用后端时 `confine()` 抛 `SandboxUnavailableError`，码 `SANDBOX_UNAVAILABLE`；provider 无法为某个可执行模式准备主机状态时抛 `SandboxPreparationError`，码 `SANDBOX_PREPARATION_FAILED` 或 `SANDBOX_INVALID_TEMP_ROOT`。契约里写明：**对受限策略静默地不受约束地放行，永远不合法**。

### 提权阶梯也住在这里

`escalation.ts` 同时服务 bash 与 fs 两个工具族：严格更宽的阶梯表、参数配对校验、模型可见的拒绝与提示标记，以及 `approveEscalation`——一条有序的、fail-closed 的流程，在**任何东西执行之前**通过用户审批通道解析 `sandbox_permissions`。审批通道在这里是一个最小结构形状（一个闭包），而不是审批服务的类型，于是这个包不依赖 approval 与 agent 包。

## 10.4 `sandbox/sandbox-local` — 本机后端（重点）

- **一句话职责**：在 Linux、macOS、Windows 上分别选一条 runner 链，把策略表达成该 runner 的 profile，并如实上报执行完整性与故障方言。
- **规模**：686 行，2 个源文件；注册 `ctx.sandbox`。
- **源码结构**：`src/index.ts`（626 行）插件入口：runner 链选择、功能探针、按调用包裹、ACL 授权生命周期；`src/profiles.ts`（60 行）按平台的 profile 构造：bwrap 挂载、Landlock 授权、Seatbelt SBPL。

### 三个后端

- **Linux：bwrap，然后 Landlock。** bwrap profile 是“只读绑定整个宿主根 + 全新 `/dev` + 私有 PID 命名空间里的 `/proc`”，`workspace-write` 再加一个瞬时 `/tmp` 与工作区及各显式额外根的可写绑定。私有 PID 命名空间是刻意的：命令能管自己的后代，但看不见宿主进程，因此 procfs 的魔法链接也无法绕过挂载。Landlock 走 `@deepseek-ai/node-addon-system/landlock-run` 提供的启动器、功能探针与授权词汇，本包只负责把模式映射成授权。
- **macOS：Seatbelt（`sandbox-exec`）。** profile 是“默认允许 + `(deny file-write*)` + 由共享 `writableRoots` 推导出的写允许表”，因此被管住的正好是模式承诺的那些文件效果；每个根都做规范化，因为 Seatbelt 匹配的是解析后的路径（`/tmp` 就是 `/private/tmp`）。
- **Windows：ACL 受限令牌（见下一节）。** 这里的 profile 不是挂载或授权，而是一次受限令牌创建加一组 ACL 编辑。

### 选链：先平台，后探针

每个平台有一条链（`linux`：bwrap → Landlock；`darwin`：Seatbelt；`win32`：ACL 受限令牌 runner）。**唯一的候选不做探针直接选用**；多个候选按链序各做一次功能探针，第一个可用判定在整个 provider 生命周期内被缓存。平台没有链、或链上每个探针都失败，就是不可用，在 `confine()` 处 fail-closed。探针超时由 `probeTimeoutMs` 控制（默认 5000 毫秒）。

`runnerCommand` 是操作者断言：给了自定义 runner argv 之后，bwrap 兼容的 profile 参数会被追加、声明 `full` 执行、并且跳过内置选择与探针；同时必须给 `runnerFailureSignatures`。这条覆盖路径把“这个 runner 诚实实现了 bwrap 兼容 profile”变成运维承诺，而不是可验证的事实。

源码：`packages/sandbox/sandbox-local/src/profiles.ts`

```ts
export function bwrapProfileArgs(policy: SandboxPolicy): string[] {
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--proc', '/proc', '--die-with-parent']
  if (policy.mode === 'workspace-write') {
    args.push('--tmpfs', '/tmp')
    for (const root of workspaceWritableRoots(policy)) args.push('--bind', root, root)
  }
  return args
}
```

### 额外可写根与准备失败

Seatbelt、bwrap、Landlock 都在 `workspace-write` 下纳入策略的显式 `additionalWritableRoots`；`read-only` 忽略这些授权。路径缺失、不是目录、是符号链接目录，或检查本身失败，都会在命令启动之前抛 `SANDBOX_INVALID_ROOT`。Windows ACL 后端**不检查**这些额外根，只保留工作区与私有临时目录的访问。

Windows 的按会话准备在命令启动之前 reject：宿主临时根落在工作区之内时是 `SANDBOX_INVALID_TEMP_ROOT`；SID、ACL 授权或私有临时目录创建失败时是 `SANDBOX_PREPARATION_FAILED`，`cause` 携带 `Win32Error` 或 Node 错误，已做的部分授权会被回滚。

### 拒绝与执行器故障方言

每个 runner 的内核说自己的拒绝方言，随每次包裹作为 `denialSignatures` 传出；`runnerFailureRules` 给出各自致命签名与退出码闸。精确字符串与退出码住在 `src/index.ts`，不在文档里复制——这是有意的：方言是后端实现事实，文档抄一遍就会漂移。

## 10.5 `sandbox/sandbox-policy` — 一个策略家（重点）

- **一句话职责**：为每个能力调用解析出完整策略（模式、工作区根、额外可写根），让 bash、fs、terminal 三个受限能力用同一套模式与边界，并把“当前策略”作为 runtime context 提供给模型。
- **规模**：336 行，2 个源文件；`ctx.sandboxPolicy`。
- **源码结构**：`src/index.ts`（281 行）`SandboxPolicyService`、`Config`、解析与上下文贡献；`src/session-mode.ts`（55 行）`sandbox/mode` 事件、它的折叠与写入路径。

### 优先级

`resolve({ session, mode })` 返回一次调用的完整策略，优先级从高到低是：**经批准显式给出的模式 > 该会话最后一条 `sandbox/mode` 事件 > 部署默认**。

```ts
resolve(request: SandboxPolicyRequest = {}): SandboxExecutionPolicy
registerWritableRoot(session: Session, directory: string): () => void
overrideOf(session: Session): SandboxMode | undefined
```

源码：`packages/sandbox/sandbox-policy/src/index.ts`

工作区根来自工作目录服务：会话当前目录就是 `workspace-write` 的边界，因此宿主把会话移进或移出 worktree 时，边界跟着移动。没有工作目录服务时退回会话 header 目录，再退回配置的 `workspaceRoot`；绝对拼写被保留，不做宿主侧解析——远端 `symlink/..` 永远不在 Harness 主机上被解开。

### 模式覆盖就是一条事件

运行时切换模式只产生一条**仅日志**的 `sandbox/mode` 事件，不产生任何带外状态：`effective = explicit grant ?? fold(events) ?? deployment default`。于是覆盖靠重放活过重启，两个会话永不串味。工作区身份不需要自己的事件，因为它由工作目录服务的 `workingDirectory` 投影为每次调用命名。

配置的默认模式是 `read-only`（fail-safe 默认），想要可写代理必须显式写 `workspace-write`。非法模式在插件加载时被拒绝，所以一个拼写错误会立刻失败，而不是悄悄改变策略。

### 运行时授权

`registerWritableRoot(session, directory)` 给某个**活会话**加一个物理绝对目录，返回确切的 Cordis effect disposer。授权是运行时的、不持久：恢复或 fork 之后的会话需要重新注册。已解析的操作与持久进程保留原权限——要使用当前授权必须起新进程。`read-only` 保持只读。Windows 上只有 harness 文件工具遵循额外授权，受限进程仍然只有工作区与私有临时目录。

```ts
function renderPolicyContext(policy: SandboxExecutionPolicy): string {
  switch (policy.mode) {
    case 'read-only':
      return 'Current DSH file policy: read-only. ...'
    case 'workspace-write': { ... }
    case 'danger-full-access':
      return 'Current DSH file policy: danger-full-access. ...'
  }
}
```

源码：`packages/sandbox/sandbox-policy/src/index.ts`（`sandbox:policy` runtime context 的文本生成）

模型侧只看到一段能力中立的文件效果描述与记录的工作区路径（`workspace-write` 时还有显式额外目录），**不枚举**挂了哪些能力；操作级拒绝与提权指引留给工具插件，审批策略单独贡献到同一快照。`read-only` 的文案特意加一句“不要仅凭这条策略就拒绝必要的修改：先正常调用可用工具，再遵循它返回的拒绝与提权指引”，因为过早拒绝会让模型连第一次尝试都不做。

## 10.6 `sandbox/sandbox-windows-acl` — Windows 写限制后端

- **一句话职责**：在 Windows 上把受限子进程的写与删限制在工作区与一个私有临时目录，`workspace-write` 两者都给，`read-only` 两者都不给。
- **规模**：2194 行，11 个源文件；库，被 `sandbox-local` 作为 win32 后端挂载，也可直接使用 `AclSandbox` API。
- **源码结构**：`src/acl.ts`（448 行）安全描述符与 ACE 编辑、`AclWriteGrant`；`src/index.ts`（447 行）`AclSandbox` 公共 API 与生命周期；`src/ffi.ts`（314 行）沙箱侧 Win32 绑定；`src/token.ts`（243 行）受限令牌创建与降完整性；`src/runner.ts`（229 行）runner 入口；`src/grant.ts`（141 行）授权形状。

### 机制

调用方的令牌被复制成 `WRITE_RESTRICTED` 令牌，其 restricting SIDs 携带互相独立的工作区与私有临时能力，并被降到 Low 完整性。Windows 做两次访问检查（普通 SID 一次、restricting SID 一次），只有两次都通过才授予写类访问；同时内核的强制完整性检查拒绝对一切未标 Low 的对象做写类访问。

每一份授权都在**一次** `SetNamedSecurityInfoW` 里同时应用三件事：能力 SID 的允许 ACE、对 world SID 拒绝 `FILE_DELETE_CHILD`、以及 Low 标签。第二件事是必需的：写 SID 的交集只覆盖对象自身的访问检查，而 Windows 也能从父目录的 `FILE_DELETE_CHILD` 授权一次删除，而那个右键不需要任何 restricting SID 副署——只有把父目录的这个权限拒掉，能力 ACE 的 DELETE 位才是授权根内唯一的删除权威。

工作区 SID 由规范化后的工作区路径确定性派生，所以工作区根的安全描述符编辑每台机器每个工作区只物化一次；每个**活的** session/workspace 对则拿到一个随机私有临时目录和一个由该路径派生的临时 SID。于是共享同一工作区的两个会话共享预期的工作区写权限，但彼此不能写对方的临时目录。全新的 provider 总是选新的临时路径与 SID，崩溃残留既挡不住也授权不了恢复后的会话。

### 完整性只是 partial

它上报 `partial`，理由都写在契约里：NTFS 硬链接把同一个文件对象挂到多个路径上，因此工作区授权会传播到外部别名；读取完全不受约束；被另一个 AppContainer 工具用包 SID ACL 过的树对 Low 完整性子进程不可读。另外写与删被限制，但**读、网络与进程可见性没有**——所以 `read-only` 要真正表达出来还需要一侧读策略。

### 失败

`init()` 对任何 Win32 失败都抛错——子进程绝不会在无约束状态下被 spawn。runner 在命令执行之前失败时会打印 `windows-acl-run: <detail>` 到 stderr 并退出 127，接缝的 runner 失败规则把它分类成“坏掉的沙箱”而不是拒绝。清理是尽力而为：`dispose()` 尝试每一处临时撤销并把失败聚合成 `AggregateError`。

还有一个诊断面：内置 Windows runner 且挂了技能注册表时，provider 会注册 `diagnose-windows-sandbox-acl` 技能，用来诊断一个它解释不了的拒绝——读请求路径与每一级祖先，给缺 `WRITE_DAC`/`WRITE_OWNER` 的祖先补上登录用户的全控制允许 ACE，并在来源处移除显式的包允许 ACE，每步改动都重新读取验证；改动前备份 DACL，失败按逆序回滚。它只修改 `-AllowRoot` 或严格位于其内的对象，拒绝 reparse 路径与受管应用树。

## 10.7 `ssh/ssh` — 一条不重连的连接（重点）

- **一句话职责**：用部署拥有的一条 OpenSSH 别名连到一个 POSIX 远端主机上已安装的 helper，校验已安装产物的摘要，然后为三个 provider 提供管理 RPC 与按流分离的转发通道。
- **规模**：1527 行，7 个源文件；`ctx.ssh`。
- **源码结构**：`src/index.ts`（331 行）`SshConnection`：配置、master 启动、hello 校验、心跳、请求与流转发、销毁；`src/helper-processes.ts`（456 行）远端进程与终端的 RPC 面；`src/helper.ts`（303 行）helper 侧的操作分派；`src/protocol.ts`（235 行）版本化 JSON-RPC 帧；`src/schemas.ts`（127 行）请求/响应校验；`src/stream-security.ts`（47 行）每流的 TLS 认证。

### 配置与身份

`Config` 全部是部署拥有的值，**没有任何模型参数能选择它们**：`host` 是已有的 OpenSSH 别名（连同它自己的用户、密钥、known-host 配置）、`launch` 是 `{ kind: 'executable' }` 或 `{ kind: 'node-script', node }`、`helper` 是远端已安装入口的绝对路径、`helperHash` 是该入口的小写 SHA-256、`workspace` 是远端默认工作区。其余是资源与超时：`requestTimeoutMs`（默认 30000 毫秒）、`maxFrameBytes`（默认 64 MiB）、`maxPending`（默认 128，心跳与有界清理请求另有保留额度）、`leaseMs`（默认 30000 毫秒）。

两端都必须是 Linux 或 macOS；本地 `ssh` 需要支持连接复用与 Unix socket 转发，服务端也必须允许这种转发。

### host-key 校验与产物校验

连接启动的 master 参数是显式的：

```ts
const child = spawn('ssh', [
  '-T', '-M', '-S', this.controlPath(), '-o', 'ControlPersist=no', '-o', 'BatchMode=yes',
  '-o', 'StrictHostKeyChecking=yes', '-o', 'ForwardAgent=no', '-o', 'ClearAllForwardings=yes',
  '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3', this.config.host, command,
], { stdio: ['pipe', 'pipe', 'pipe'] })
```

源码：`packages/ssh/ssh/src/index.ts`

也就是说：host key 严格校验（不会静默接受未知主机）、批量模式（不弹交互式认证）、关闭 agent 转发、清空所有转发，连接复用通过 `-M`/`-S` 的 master 与 `ControlPersist=no` 控制。启动与服务都没有交互式认证流程：别名、凭据与 known-host 条目必须在启动前配好。

拿到 hello 之后做三项校验，任一不符就拒绝连接：协议版本与运行时类型、helper 摘要与 `helperHash`、以及 script 部署下 PTC bootstrap 的摘要。摘要校验能发现 helper 启动后被人换掉的产物；它**不能**让可写的部署文件变成可安全执行的，也不能认证一个恶意 SSH 主机——这是文档里明说的边界。

### 传输的分离与终态

管理 RPC 走 helper 的 SSH exec 流；普通 stdin/stdout/stderr、终端输出与可选的 fd 7 控制流量走**各自认证的转发 Unix socket**。每条转发流有自己的 SSH 信道窗口，因此一个被暂停的程序输出不会与 控制/管理流共享窗口（它们仍然共享连接带宽与传输故障）。

每条流的预留都带一个随机 256 位 TLS 预共享密钥，只经管理 RPC 传递；TLS 双向认证并保护每一个流字节，密钥从不作为流的前缀发送。socket 目录是私有的（`0700`），socket 是 `0600`。因此替换一个可写的 socket 路径既不能冒充端点，也不能揭示流密钥——攻击者仍然可以中断服务或转发不透明的 TLS 记录。

连接是**不重连**的：传输丢失会拒绝所有未确认操作并使连接失效；helper 在 SSH EOF、终止信号或心跳过期时启动远端清理。断开的客户端无法确认远端结果，因此操作永远不会被自动重连或重放。

### 关键方法

```ts
async request<T>(method: string, params: unknown, result: z.ZodType<T>, signal?: AbortSignal, wait: boolean = false): Promise<T>
async connectStream(endpoint: SshStreamEndpoint, signal?: AbortSignal): Promise<Socket>
dispose(): Promise<void>
```

源码：`packages/ssh/ssh/src/index.ts`

`request` 的 `wait` 参数允许一次进程观察**超出**管理 deadline——管理超时只约束单次 RPC 观察，它不替代 bash 或 ptc-runtime 消费者自己选的执行 deadline。`connectStream` 返回的是一个**已暂停**的 socket，调用方必须先挂上消费者再恢复它，否则会丢开头的字节。

`ready` 是一个 Promise：调用方在启动远端任何东西之前必须 await 它，因为只有 hello 校验过之后才存在可信的远端坐标与 `ptcLaunch`。`[Service.init]()` 就靠 await 它把插件就绪拖到校验完成之后。

## 10.8 远端世界：三个 provider 一起搬

```text
                      Harness host (Node, model transport, Session storage)
   ┌──────────────────────────────────────────────────────────────────────┐
   │  ctx.tools (bash / pwsh / fs / terminal tools)  ← 完全不变           │
   │        │ 消费的是三个能力接缝，而不是某个 provider                   │
   │        ├── ctx.fs ───────────┐                                       │
   │        ├── ctx.subprocess ───┤                                       │
   │        └── ctx.sandbox ──────┤                                       │
   └─────────────────────────────┼────────────────────────────────────────┘
                                 │  三个 provider 同时被替换
                                 v
                        ctx.ssh (SshConnection)
                                 │  OpenSSH master（严格 host key / BatchMode / 无 agent 转发）
                                 v
   ┌──────────────────────────────────────────────────────────────────────┐
   │  remote helper（POSIX 主机上的已安装产物，启动前校验 SHA-256）        │
   │    ├── fs-ssh    → 远端 fs-local + fs-sandbox（同一个远端路径命名空间） │
   │    ├── subprocess-ssh → 远端 subprocess-local（原生进程范围与终端）    │
   │    └── sandbox-ssh    → 远端 sandbox-local（远端主机的后端与 enforcement）│
   └──────────────────────────────────────────────────────────────────────┘
                                 │
                                 v
                     远端文件系统 / 进程 / 内核约束（真正的执行世界）
```

三条正交的规则：

1. **执行世界坐标一致。** 文件身份、可执行文件解析、进程 cwd、沙箱工作区根、语言服务器的 file URL，指的都是 SSH 主机。`processPath()` 给出配对 subprocess provider 可用的路径；`processPathFromHostPath()` 在 SSH 下**不可用**（返回 `undefined`）——装上远端的产物不会让任意宿主路径变成可移植的。
2. **SSH 只是传输。** helper 用远端机器上可信的本地 provider 执行文件与进程请求；文件效果由远端选中的沙箱 provider 强制。SSH 本身不约束 payload。
3. **远端路径不在宿主解析。** 策略解析器保留绝对执行世界拼写，只做绝对性与 NUL 检查；规范化发生在真正存在这些路径的远端。

## 10.9 `ssh/fs-ssh` — 远端文件系统（重点）

- **一句话职责**：在 helper 所在文件系统里提供 `ctx.fs`，让文件工具读写的正是远端 bash、终端、语言服务器与 Node 程序看到的同一批文件。
- **规模**：136 行，1 个源文件；`ctx.fs`；`inject = ['ssh', 'sandboxPolicy']`。
- **没有自己的配置**：连接身份与默认工作区属于 `dsh-ssh`，文件效果模式属于 `sandboxPolicy`。

### 路径与一次调用的策略

`resolve()` 在**远端主机**上规范化路径。`processPath()` 与 `fileUrl()` 在同一远端命名空间里命名文件，它们不授予宿主侧访问。file URL 编码字面的百分号、反斜杠与换行而不改变文件名。

**全部六个变更操作**都会把解析好的按调用策略送到 helper：`patchText`、`deleteFile`、`moveFile` 分别走 `fs.patch`、`fs.delete`、`fs.move`，守卫与结果与本地 provider 一致；`writeBytes` 把精确字节以 base64 送到 `fs.writeBytes`，一次写最多 8 MiB，超出在发送任何东西之前就以 `FS_TOO_LARGE` 失败。读取保留共享的文件系统错误码。

### 边界

`watch()` 没有覆盖：基类因此按 `FS_IO_ERROR` 拒绝，不会为远端路径开一个本地 watcher，也不会轮询。整文本读取与单个字节窗口都被 helper 限制在 8 MiB，更大的读取要用文本流或多个窗口。传输丢失上报 I/O 失败；**一个变更可能已经提交**，并且不会自动重试——这与连接的“不重放”规则是同一条。

## 10.10 `ssh/subprocess-ssh` — 远端进程与终端（重点）

- **一句话职责**：用同一条 helper 实现 `ctx.subprocess`：远端可执行文件查找、普通进程、fd 7 控制流量与终端会话。
- **规模**：345 行，1 个源文件；`ctx.subprocess`；没有自己的部署配置。
- **上游**：`ctx.ssh` 与 `fs-ssh`；真正的执行下沉到远端的 `subprocess-local`。

### 生命周期语义

普通 spawn 在远端分配还在进行时就返回句柄；管道 stdin 与可选的双工控制端点在接受分配期间就可以写入。终端分配、写入、前台检查、信号与终止保留异步接口。`done` 报告的**直接**退出不证明受管范围已静默；`waitForExit()` 单独观察远端范围，它的可选 signal 约束整个观察过程（包括待处理的分配与终止），取消返回 `false` 而**不**停止进程。已确认的空范围返回 `true`；真正的观察失败才 reject。

连接丢失会拒绝未确认的工作，自动重放永远不跟随一次有歧义的启动或变更。终端的 shell 事实与可执行文件校验来自远端 helper；查找未命中与 SSH 故障保持可区分。PTY 创建转发调用方的 `terminalType`，`resize()` 更新远端终端而不替换它的进程。

### 输出与不变量

helper 在启动之前预留并认证所有必需的流；stdout、stderr、stdin 与 fd 7 各占独立 SSH 信道。收集式输出发布一份最终有界的原始尾部快照，带整条流的字节偏移，因此网络延迟不会改变已完成的观察。可选的 spill 文件使用本地 provider 的私有保留输出目录——在**远端**主机上。

## 10.11 `ssh/sandbox-ssh` — 远端约束

- **一句话职责**：为 SSH subprocess provider 启动的进程提供 `ctx.sandbox`，让远端主机用它自己装好的沙箱后端，在远端应用每次调用的策略。
- **规模**：33 行，1 个源文件；`ctx.sandbox`；没有包专属配置。

`confine(argv, policy, signal)` 通过运行中的 helper 把每条策略与命令解析过去。调用方必须传完整的 `read-only` 或 `workspace-write` 策略；工作区在远端主机上被解释并规范化。`danger-full-access` 由消费者自己绕过 `confine()`——连接不会发明一个额外的本地/远端策略开关。运行中的 helper 规范化策略根，并询问它已加载的沙箱 provider 要约束 argv、执行完整性与 runner 失败证据；SSH subprocess provider 直接执行返回的 argv，并拥有 fd 7 传输与受管进程生命周期。取消或后端不可用时，在调用方拿到任何可启动命令之前就 reject。

## 10.12 `ssh/ssh-helper-runtime` — 不装 Node 的远端

- **一句话职责**：产出一个自带 Node 运行时的 helper 可执行归档，让远端机器不需要安装 Node 或 npm 包。
- **规模**：39 行，1 个源文件；私有工作区产物，不是 profile 插件，也不是 npm CLI。

入口是一个私有 SEA（single executable application）分派器：确认自己确实跑在打包出来的可执行文件里（`isSea()`），然后把平台相关的原生包解析指针指到可执行文件旁边的 `native/system/`，再从环境变量里选一个身份——`DSH_SUBPROCESS_RUNNER` 表示要跑受管子进程 runner，`DSH_PTC_RUNTIME_NODE=1` 表示要跑 PTC worker，两者都没有时才是 SSH helper 本体，并且这两个变量在读走之后立刻从环境里删除。

```ts
export async function runSshHelperRuntime(): Promise<void> {
  if (!isSea()) throw new Error('SSH helper runtime must run from its packaged executable')
  const nativeManifest = join(dirname(process.execPath), 'native', 'system', 'package.json')
  statSync(nativeManifest)
  const platformPackage = `@deepseek-ai/node-addon-system-${process.platform}-${process.arch}/package.json`
  registerHooks({ resolve(specifier, context, nextResolve) { ... } })
  ...
}
```

源码：`packages/ssh/ssh-helper-runtime/src/index.ts`

OS 必须从**真实文件**执行 Landlock 与 PTY 启动器，所以进程内有一个解析钩子把系统包指向共同发布的原生目录；node-pty 用它既有的“相对可执行文件找 spawn-helper”约定。打包前检查内嵌原生模块，发布前检查外部资源。

安装与验证在文档里写死：把校验过校验和的归档解到项目外、被替换的临时挂载之外的版本化位置，让原生资源与可执行文件待在一起；安装目录可以只读，但 helper 用户需要一个可写的临时/缓存位置。配置用 `launch: { kind: 'executable' }`、绝对 `helper` 路径与清单里的 SHA-256，然后通过 `ctx.ssh.ptcLaunch` 拿内嵌的 PTC 调用。

## 10.13 失败与边界行为

| 场景 | 行为 |
|---|---|
| 沙箱无可用后端 | `confine()` 抛 `SANDBOX_UNAVAILABLE` 并点名该平台缺哪个 runner；命令绝不在未约束状态下运行 |
| 沙箱主机状态准备失败 | `SANDBOX_PREPARATION_FAILED`（`cause` 带平台错误）或 `SANDBOX_INVALID_TEMP_ROOT`（宿主临时根在工作区内），命令不运行，已准备的部分回滚 |
| runner 启动后拒绝自己的 profile | 按 runner 致命 stderr 签名 + 退出码识别，报沙箱基础设施故障，而不是把它当成命令失败或策略拒绝 |
| 命令被策略挡住 | 按该后端的拒绝方言匹配，结果带 `denied: true`；应用自己打印相似文本可能被误判，被截断掉的拒绝可能漏判 |
| enforcement 为 `partial` | 如实上报；要求绝对边界的消费者必须拒绝或显式呈现这个差别（Windows ACL 与旧 Landlock ABI 是当前 partial 情形） |
| 显式额外可写根非法 | 缺失、非目录、符号链接目录或检查失败，在命令启动前抛 `SANDBOX_INVALID_ROOT`；Windows ACL 后端不检查这类根 |
| Windows 子进程受限失败 | `init()` 对任何 Win32 失败抛错，子进程绝不无约束 spawn；`dispose()` 尽力撤销临时授权并聚合失败 |
| host-key 校验失败 | 连接参数强制 `StrictHostKeyChecking=yes`，未知或变更的主机直接拒绝，没有交互式接受路径 |
| helper 产物与配置不符 | hello 里摘要/运行时类型/PTC bootstrap 摘要任一不符就拒绝连接；这只能发现产物被换掉，不能认证恶意主机 |
| 心跳/租约过期或 SSH 断开 | helper 启动远端受管清理；客户端拒绝所有未确认操作并让连接失效，**从不重连重放** |
| 变更可能已提交 | 传输丢失时文件变更上报 I/O 失败，可能已落盘，不自动重试 |
| 远端观察范围 | `done` 的直接退出不证明静默；`waitForExit()` 观察远端受管范围，取消时返回 `false` 而不停止进程 |
| 远端路径 | 路径在远端规范化与校验；宿主侧不解析远端 `symlink/..`；`processPathFromHostPath()` 返回 `undefined` |
| 远端文件系统限制 | 单次读/写与字节窗口上限 8 MiB；`watch()` 不支持，按 `FS_IO_ERROR` 拒绝 |

## 10.14 要改这里从哪下手

- 新增一个沙箱后端：先在 `packages/sandbox/sandbox-local/src/index.ts` 的 runner 链里加一个候选，再到 `src/profiles.ts` 写它的 profile；必须同时提供三样东西——`denialSignatures`（该内核真实的拒绝方言，不要抄别的后端）、`runnerFailureRules`（执行前失败的致命签名与退出码闸）、以及一个诚实的 `enforcement` 判定。做之前先读 `packages/sandbox/sandbox/src/index.ts` 的 `ConfinedArgv` 契约与 `escalation.ts` 的阶梯，不要改拒绝/故障的先后顺序。
- 改变模式语义或新增模式：`SandboxMode` 与 `ConfinedSandboxMode` 在 `packages/sandbox/sandbox/src/index.ts`，`danger-full-access` 的绕过路径在每个受限消费者里（`bash-sandbox`、`pwsh-sandbox`、`fs-sandbox`、`sandbox-ssh`），改名一遍要全改；`renderPolicyContext` 与审批文案在 `sandbox-policy/src/index.ts` 与 `sandbox/src/locales.ts`，模型可见文本必须同步。
- 改策略优先级或工作区边界：`packages/sandbox/sandbox-policy/src/index.ts` 的 `resolve` 与 `src/session-mode.ts` 的事件折叠；任何改变“谁是工作区根”的改动都要检查 `working-directory` 的投影与 `registerWritableRoot` 的运行时语义（授权不持久，恢复后要重新注册）。
- 改 SSH 连接的信任面：master 参数在 `packages/ssh/ssh/src/index.ts` 的 `spawn('ssh', [...])`，hello 校验紧随其后。放宽任何一条（例如 host-key 检查或摘要校验）都必须重新评估“可写部署文件是否变成可执行代码”这条边界；改协议要同时改 `src/protocol.ts` 的版本号与 `src/schemas.ts` 的校验，并检查 `ssh-helper-runtime` 的打包产物。
- 让远端路径在宿主侧可用：先看 `packages/ssh/fs-ssh/src/index.ts` 的 `processPath`/`fileUrl`/`processPathFromHostPath` 三个方法，再确认消费者是否真的只需要“远端命名空间里的名字”；把远端路径当宿主路径用会静默读到错误的文件。
