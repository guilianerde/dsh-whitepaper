#!/usr/bin/env node
/**
 * Concatenate `book/*.md` into one portable Markdown book, with a title page,
 * table of contents generated from the chapter headings, and a stat line.
 *
 * Output: whitepaper/dsh-source-whitepaper.md
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../..', import.meta.url).pathname
const BOOK = join(ROOT, 'whitepaper', 'book')
const OUT = join(ROOT, 'whitepaper', 'dsh-source-whitepaper.md')
const facts = JSON.parse(readFileSync(join(ROOT, 'whitepaper', 'artifacts', 'source-facts.json'), 'utf8'))

const files = readdirSync(BOOK).filter((f) => /^\d\d-.*\.md$/.test(f)).sort()
const chapters = files.map((f) => {
  const text = readFileSync(join(BOOK, f), 'utf8')
  const title = (text.match(/^#\s+(.*)$/m) ?? [, f])[1]
  const sections = [...text.matchAll(/^##\s+(.*)$/gm)].map((m) => m[1])
  const han = (text.match(/\p{Script=Han}/gu) ?? []).length
  return { file: f, text: text.trimEnd(), title, sections, han }
})

const anchor = (s) =>
  s.replace(/`/g, '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')

const totalHan = chapters.reduce((n, c) => n + c.han, 0)
const totalLines = facts.packages.reduce((n, p) => n + p.srcLines, 0)

const toc = chapters
  .map((c) => {
    const subs = c.sections.map((s) => `    - [${s}](#${anchor(s)})`).join('\n')
    return `- [${c.title}](#${anchor(c.title)})\n${subs}`
  })
  .join('\n')

const header = [
  '# DeepSeek Harness 源码学习白皮书',
  '',
  '> 逐个源码包拆解整个仓库：从 Cordis 插件框架，到会话日志、Agent 循环、模型层、能力族、数据面、Remote API 与 Web 客户端。',
  '',
  '| 项 | 值 |',
  '|---|---|',
  `| 章节 | ${chapters.length} 章 |`,
  `| 覆盖的工作区包 | ${facts.packages.length} 个，分属 ${new Set(facts.packages.map((p) => p.group)).size} 个分组 |`,
  `| 被讲解的源码 | ${totalLines.toLocaleString('en-US')} 行（\`packages/*/*/src\`，不含测试） |`,
  `| 正文汉字 | 约 ${(totalHan / 10000).toFixed(1)} 万字 |`,
  '',
  '生成方式：正文来自 `whitepaper/book/*.md`；包名、`ctx` 键与源码行数来自 `whitepaper/tools/extract-facts.mjs` 对仓库的静态统计。全部数字可用同一套脚本重算。',
  '',
  '## 目录',
  '',
  toc,
  '',
  '---',
  '',
].join('\n')

writeFileSync(OUT, header + chapters.map((c) => c.text).join('\n\n---\n\n') + '\n')
console.log(`chapters: ${chapters.length}`)
console.log(`chinese chars: ${totalHan}`)
console.log(`wrote ${OUT}`)
