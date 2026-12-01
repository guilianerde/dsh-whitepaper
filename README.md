# DeepSeek Harness 源码学习白皮书（阅读入口）

English | [中文](README.zh.md)

This directory holds the source-reading whitepaper for the whole DeepSeek Harness repository: 30 chapters that walk every workspace package group, plus the framework layer, the application shells, and the engineering gates around them.

## What to open

| Deliverable | Use it when |
|---|---|
| [`dsh-source-whitepaper.html`](dsh-source-whitepaper.html) | You want to read it in a browser. Single self-contained file, no network, with a sidebar table of contents, light/dark theming, and cross-links between sections. |
| [`dsh-source-whitepaper.md`](dsh-source-whitepaper.md) | You want plain text, a diff-friendly copy, or to paste chapters into another tool. One file with a generated table of contents. |
| [`book/`](book/) | You want to read or edit one chapter at a time. |

## What it covers

The book answers three questions per area: why the code exists, how it is organized, and how the parts connect. Coverage is exhaustive at the package level — all 419 workspace packages appear in a chapter table with their `ctx` service key and source size, and every group gets worked explanation rather than a listing.

| Part | Chapters | Subject |
|---|---|---|
| Overview | 0–3 | How to read the book, global architecture and one request's timeline, the repository map, the Cordis plugin framework |
| Spine | 4–6 | Session log, prompt assembly and tools, Agent and AgentLoop |
| Model and context | 7–8 | LLM adapters and streaming, model-visible context |
| Execution and capabilities | 9–13 | Shell and subprocess and terminals, sandbox and SSH, filesystem and LSP, web and skills and MCP, PTC and workflow |
| Data plane | 14–15 | Session persistence and projections, query/storage/attachments/spill/deliverables |
| Orchestration | 16–17 | Subagents and teams and jobs; goal, schedule, plan, todo, guards, compaction, presets |
| Interaction | 18–20 | Approval and credentials and settings, Typert and the Remote API, SDK and ACP |
| Interfaces | 21–22 | Host services and boot and plugin management, the Web client |
| Experiments and primitives | 23, 28 | The experimental capability map, and the shared primitives (`util`, `test-support`, `telemetry`, `identity`, `shared-texture`, `extensions`) |
| Wrap-up | 24–27, 29 | The rest of the repository (apps, python, native, scripts, benchmarks), a learning path with exercises, the full package index, event and `ctx` key reference, and the group overview |

## Regenerating it

Every number in the book is computed from the checkout, not typed by hand.

```bash
node tools/extract-facts.mjs     # per-package facts: size, ctx keys, events, deps
node tools/coverage.mjs         # every package must be discussed by a chapter
node tools/refine-appendix.mjs  # regenerate the index and ctx-key summary
node tools/lint.mjs             # fences, table widths, heading levels, line-count claims
node tools/bundle-md.mjs        # build dsh-source-whitepaper.md
node tools/render.mjs           # build dsh-source-whitepaper.html
```

Run them from the repository root — this directory is the repository root, so the paths are `tools/*.mjs` with no prefix.

`extract-facts.mjs` scans the DSH source checkout. Like the original layout, it assumes that checkout is one level up (this repo sits inside it as `whitepaper/`); point `DSH_ROOT` elsewhere to read a different checkout:

```bash
DSH_ROOT=../deepseek-harness node tools/extract-facts.mjs
```

The other scripts need no checkout: `coverage.mjs` and `refine-appendix.mjs` and the two builders read only the committed `book/` and `artifacts/`, and `lint.mjs` runs its structural checks alone, noting that the `src/<file>` line-count cross-check is skipped when `packages/` is absent.

## Layout

```text
./
  README.md                     this file
  README.zh.md                  the Chinese reading entry
  dsh-source-whitepaper.md      single-file Markdown book
  dsh-source-whitepaper.html    single-file HTML book
  book/                         one Markdown file per chapter
  artifacts/                    extracted facts and the client package table
  meta/                         the authoring guide and the chapter plan
  tools/                        the generator and checker scripts
```

`artifacts/source-facts.json` is the machine-readable basis: each package's `group`, `dir`, npm `name`, `description`, `ctxKeys`, `events`, dependency sets, `srcLines`, and per-file line counts with header comments. The chapters cite it, and the appendix tables are regenerated from it.

## Facts and judgment

The book separates the two deliberately. Package names, `ctx` keys, source sizes, event dispatch modes, and dependency sets are produced by `extract-facts.mjs`. The architecture narration, timelines, diagrams, trade-offs, and failure analysis are written by the authors after reading the sources. Where the two disagree, the source wins and the chapter says so.
