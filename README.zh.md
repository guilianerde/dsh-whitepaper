# DeepSeek Harness 源码学习白皮书（阅读入口）

[English](README.md) | 中文

这个目录里是 DeepSeek Harness 全仓的源码学习白皮书：30 章，逐个走完每个工作区包分组，外加框架层、应用外壳与它们周围的工程质量门禁。

## 先打开哪个

| 交付物 | 什么时候用 |
|---|---|
| [`dsh-source-whitepaper.html`](dsh-source-whitepaper.html) | 想在浏览器里读。单文件、完全自包含、不联网，带侧栏目录、明暗主题与章节内跳转。 |
| [`dsh-source-whitepaper.md`](dsh-source-whitepaper.md) | 想要纯文本、便于 diff，或把某一章贴到别的工具里。单文件，带生成的目录。 |
| [`book/`](book/) | 想一章一章读或改。 |

## 覆盖了什么

每一部分都回答三个问题：这段代码为什么存在、它怎么组织、各部分怎么串起来。包级别的覆盖是穷尽的——419 个工作区包都会出现在某一章的表格里，带 `ctx` 服务键与源码规模；每个分组都有展开讲解，而不是只列清单。

| 部分 | 章节 | 主题 |
|---|---|---|
| 总览 | 第0–3章 | 怎么读这本书、全局架构与一次请求的时序、仓库地形图、Cordis 插件框架 |
| 脊柱 | 第4–6章 | 会话日志、提示词装配与工具系统、Agent 与 AgentLoop |
| 模型与上下文 | 第7–8章 | 模型适配器与流式协议、模型可见的上下文 |
| 执行与能力 | 第9–13章 | Shell/子进程/终端、沙箱与 SSH、文件系统与 LSP、web/技能/MCP、PTC 与 workflow |
| 数据面 | 第14–15章 | 会话持久化与投影、检索/存储/附件/溢出/交付物 |
| 编排与自治 | 第16–17章 | 子代理与团队与后台任务；goal、schedule、plan、todo、防护、压缩、preset |
| 交互与安全 | 第18–20章 | 审批与凭据与设置、Typert 与 Remote API、SDK 与 ACP |
| 界面 | 第21–22章 | Host 服务与启动与插件管理、Web 客户端 |
| 实验与地基 | 第23、28章 | 实验性能力全景；全仓共用原语（`util`、`test-support`、`telemetry`、`identity`、`shared-texture`、`extensions`） |
| 收尾 | 第24–27、29章 | 仓库其他部分（apps、python、native、scripts、benchmarks）、学习路线与练习、全包索引、事件与 `ctx` 键速查、分组总览 |

## 怎么重新生成

书里每一个数字都是从当前 checkout 算出来的，不是手敲的。

```bash
node tools/extract-facts.mjs     # 每个包的事实：规模、ctx 键、事件、依赖
node tools/coverage.mjs         # 每个包都必须被某一章讲到
node tools/refine-appendix.mjs  # 重新生成索引与 ctx 键概况
node tools/lint.mjs             # 围栏、表格列数、标题层级、行数断言
node tools/bundle-md.mjs        # 生成 dsh-source-whitepaper.md
node tools/render.mjs           # 生成 dsh-source-whitepaper.html
```

在仓库根目录运行即可——这个目录本身就是仓库根，所以路径是 `tools/*.mjs`，不带前缀。

`extract-facts.mjs` 要扫 DSH 源码 checkout，沿用原有布局：它假定 checkout 在上一级（也就是本仓库作为 `whitepaper/` 放在里面）。换一个 checkout 就设 `DSH_ROOT`：

```bash
DSH_ROOT=../deepseek-harness node tools/extract-facts.mjs
```

其余脚本都不需要 checkout：`coverage.mjs`、`refine-appendix.mjs` 与两个构建脚本只读仓库内已提交的 `book/` 与 `artifacts/`；`lint.mjs` 的结构检查可独立运行，找不到 `packages/` 时会提示跳过 `src/<file>` 的行数核对。

## 目录结构

```text
./
  README.md                     本文件的英文版
  README.zh.md                  本文件
  dsh-source-whitepaper.md      单文件 Markdown 合订本
  dsh-source-whitepaper.html    单文件 HTML 合订本
  book/                         一章一个 Markdown 文件
  artifacts/                    抽取的事实与 client 包清单
  meta/                         写作规范与章节规划
  tools/                        生成与校验脚本
```

`artifacts/source-facts.json` 是机器可读的基础数据：每个包的 `group`、`dir`、npm `name`、`description`、`ctxKeys`、`events`、依赖集合、`srcLines`，以及逐文件行数与头注释。各章引用它，附录表格由它重新生成。

## 事实与判断的分工

这本书刻意把两者分开。包名、`ctx` 键、源码规模、事件派发模式、依赖集合由 `extract-facts.mjs` 产出；架构讲解、时序图、取舍与失败分析由作者读过源码后写成。两者冲突时以源码为准，并在章节里注明差异。
