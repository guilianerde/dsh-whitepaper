// Markdown → single-file HTML renderer for the DSH source-reading whitepaper.
//
// Inputs:  whitepaper/book/*.md  (chapters, in filename order)
// Output:  whitepaper/dsh-source-whitepaper.html  (self-contained; no network)
//
// Supported Markdown subset: ATX headings, paragraphs, fenced code, GFM tables,
// ordered/unordered lists, blockquotes, horizontal rules, inline code, bold,
// italic, links, and <a id="..."> anchors (passed through).
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../..', import.meta.url).pathname
const BOOK = join(ROOT, 'whitepaper', 'book')
const OUT = join(ROOT, 'whitepaper', 'dsh-source-whitepaper.html')

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Inline formatting: code spans first, then links/emphasis, then escaping. */
function inline(text) {
  const codes = []
  let s = text.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${esc(code)}</code>`)
    return `\u0000${codes.length - 1}\u0000`
  })
  s = esc(s)
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => `<a href="${href.replace(/"/g, '%22')}">${label}</a>`)
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)])
  return s
}

const slugify = (text) =>
  text
    // Strip anything a heading may carry that an anchor cannot: inline code
    // marks, emphasis, link destinations, and HTML anchors.
    .replace(/<a id="[^"]*"><\/a>/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*`]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')

/**
 * GitHub-style heading slug: repeated titles get `-1`, `-2`, … so every
 * heading keeps a unique, stable anchor inside one chapter.
 */
function makeAnchor(state) {
  return (text) => {
    const base = slugify(text)
    const seen = state.get(base)
    state.set(base, (seen ?? 0) + 1)
    return seen === undefined ? base : `${base}-${seen}`
  }
}

/** Parse one chapter file into a flat block list plus heading outline. */
function parseChapter(source, filename) {
  const lines = source.split('\n')
  const blocks = []
  const outline = []
  let i = 0
  let title = ''
  const anchor = makeAnchor(new Map())

  while (i < lines.length) {
    const line = lines[i]

    // Fenced code block
    const fence = line.match(/^```([a-zA-Z0-9_-]*)/)
    if (fence) {
      const lang = fence[1] || 'text'
      const body = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) {
        body.push(lines[i])
        i++
      }
      i++ // closing fence
      blocks.push({ type: 'code', lang, text: body.join('\n') })
      continue
    }

    // Heading
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const text = heading[2].replace(/\s*\{#.*\}$/, '').trim()
      const slug = anchor(text)
      if (level === 1 && !title) title = text.replace(/[*`]/g, '')
      if (level <= 3) outline.push({ level, text: text.replace(/`/g, ''), slug })
      blocks.push({ type: 'heading', level, text, slug })
      i++
      continue
    }

    // Horizontal rule
    if (/^-----\s*$/.test(line) || /^---\s*$/.test(line)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Table: a header row followed by a delimiter row
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1])) {
      const cells = (row) => row.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
      const head = cells(line)
      i += 2
      const rows = []
      while (i < lines.length && /^\|/.test(lines[i])) {
        rows.push(cells(lines[i]))
        i++
      }
      blocks.push({ type: 'table', head, rows })
      continue
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const body = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        body.push(lines[i].replace(/^>\s?/, ''))
        i++
      }
      blocks.push({ type: 'quote', text: body.join(' ') })
      continue
    }

    // Lists (ordered and unordered, with indented continuation)
    if (/^[-*+]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\.\s+/.test(line)
      const items = []
      while (i < lines.length && (/^[-*+]\s+/.test(lines[i]) || /^\d+\.\s+/.test(lines[i]) || /^\s{2,}/.test(lines[i]) || lines[i] === '')) {
        if (lines[i] === '') {
          // A blank line ends the list unless a new item follows.
          if (i + 1 < lines.length && (/^[-*+]\s+/.test(lines[i + 1]) || /^\d+\.\s+/.test(lines[i + 1])) && ordered === /^\d+\.\s+/.test(lines[i + 1])) {
            i++
            continue
          }
          break
        }
        const itemMatch = lines[i].match(/^([-*+]|\d+\.)\s+(.*)$/)
        if (itemMatch) items.push({ text: itemMatch[2], depth: 0 })
        else if (items.length) items[items.length - 1].text += ' ' + lines[i].trim()
        i++
      }
      blocks.push({ type: 'list', ordered, items })
      continue
    }

    // Blank line
    if (line.trim() === '') {
      i++
      continue
    }

    // Paragraph: consecutive non-structural lines
    const body = [line]
    i++
    while (i < lines.length && lines[i].trim() !== '' && !/^[#|>]/.test(lines[i]) && !/^```/.test(lines[i]) && !/^[-*+]\s+/.test(lines[i]) && !/^\d+\.\s+/.test(lines[i]) && !/^-----/.test(lines[i]) && !/^---/.test(lines[i])) {
      body.push(lines[i])
      i++
    }
    blocks.push({ type: 'paragraph', text: body.join(' ') })
  }

  return { filename, title: title || filename, blocks, outline }
}

/** Render blocks to HTML. */
function renderBlocks(blocks) {
  const out = []
  for (const block of blocks) {
    switch (block.type) {
      case 'heading': {
        const id = block.slug
        out.push(`<h${block.level} id="${id}">${inline(block.text)}</h${block.level}>`)
        break
      }
      case 'paragraph':
        out.push(`<p>${inline(block.text)}</p>`)
        break
      case 'code':
        out.push(`<pre class="code lang-${block.lang}"><span class="lang-tag">${block.lang}</span><code>${esc(block.text)}</code></pre>`)
        break
      case 'table': {
        const head = block.head.map((c) => `<th>${inline(c)}</th>`).join('')
        const rows = block.rows
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('\n')
        out.push(`<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`)
        break
      }
      case 'quote':
        out.push(`<blockquote>${inline(block.text)}</blockquote>`)
        break
      case 'list': {
        const tag = block.ordered ? 'ol' : 'ul'
        const items = block.items.map((it) => `<li>${inline(it.text)}</li>`).join('')
        out.push(`<${tag}>${items}</${tag}>`)
        break
      }
      case 'hr':
        out.push('<hr>')
        break
    }
  }
  return out.join('\n')
}

// ---- Assemble ----

const files = readdirSync(BOOK)
  .filter((f) => f.endsWith('.md') && !f.startsWith('00-PLAN') && !f.startsWith('AUTHORING'))
  .sort()

const chapters = files.map((f) => parseChapter(readFileSync(join(BOOK, f), 'utf8'), f))

const nav = chapters
  .map((c) => {
    const subs = c.outline.filter((h) => h.level === 2).slice(0, 8)
    const subList = subs.length
      ? `<ul>${subs.map((s) => `<li><a href="#${s.slug}">${esc(s.text)}</a></li>`).join('')}</ul>`
      : ''
    return `<li><a href="#${c.outline[0]?.slug ?? slugify(c.title)}">${esc(c.title)}</a>${subList}</li>`
  })
  .join('\n')

const body = chapters
  .map((c) => {
    const rendered = renderBlocks(c.blocks)
    return `<article class="chapter" data-file="${c.filename}">\n${rendered}\n</article>`
  })
  .join('\n')

const stats = {
  chapters: chapters.length,
  tables: chapters.reduce((n, c) => n + c.blocks.filter((b) => b.type === 'table').length, 0),
  code: chapters.reduce((n, c) => n + c.blocks.filter((b) => b.type === 'code').length, 0),
}
const words = chapters.reduce((n, c) => n + c.blocks.reduce((m, b) => (b.type === 'paragraph' || b.type === 'quote' ? m + b.text.length : m), 0), 0)

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DeepSeek Harness 源码学习白皮书</title>
<style>
:root {
  --bg: #ffffff; --fg: #1a1a1a; --muted: #5b6470; --line: #e4e7ec;
  --accent: #2f6fed; --code-bg: #f6f8fa; --panel: #fbfcfd; --warn: #fff8e6;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0f1216; --fg: #e6e9ee; --muted: #9aa4b2; --line: #262c35;
          --accent: #6ea8ff; --code-bg: #161b22; --panel: #131820; --warn: #2a2414; }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0; background: var(--bg); color: var(--fg);
  font: 16px/1.75 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
        "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.layout { display: grid; grid-template-columns: 288px minmax(0, 1fr); max-width: 1500px; margin: 0 auto; }
nav.sidebar {
  position: sticky; top: 0; align-self: start; height: 100vh; overflow-y: auto;
  padding: 28px 18px 60px; border-right: 1px solid var(--line); background: var(--panel);
  font-size: 13px;
}
nav.sidebar h1 { font-size: 15px; line-height: 1.4; margin: 0 0 6px; }
nav.sidebar .sub { color: var(--muted); font-size: 12px; margin-bottom: 18px; }
nav.sidebar ul { list-style: none; padding-left: 0; margin: 0; }
nav.sidebar li { margin: 0 0 10px; }
nav.sidebar li > a { display: block; font-weight: 600; padding: 3px 0; }
nav.sidebar li ul { margin: 4px 0 0 12px; }
nav.sidebar li ul li { margin: 0 0 3px; }
nav.sidebar li ul li a { font-weight: 400; color: var(--muted); }
main { padding: 44px 56px 120px; min-width: 0; }
header.cover {
  border-bottom: 2px solid var(--line); padding-bottom: 28px; margin-bottom: 40px;
}
header.cover h1 { font-size: 34px; line-height: 1.3; margin: 0 0 10px; letter-spacing: -0.5px; }
header.cover p { color: var(--muted); margin: 6px 0; }
header.cover .meta { font-size: 13px; color: var(--muted); margin-top: 16px; }
article.chapter { margin-bottom: 64px; padding-bottom: 32px; border-bottom: 1px solid var(--line); }
h1, h2, h3, h4 { line-height: 1.4; scroll-margin-top: 24px; }
article.chapter h2 { font-size: 24px; margin: 44px 0 14px; padding-top: 8px; }
article.chapter h3 { font-size: 19px; margin: 32px 0 10px; }
article.chapter h4 { font-size: 16px; margin: 24px 0 8px; color: var(--muted); }
p { margin: 12px 0; }
ul, ol { margin: 12px 0; padding-left: 22px; }
li { margin: 5px 0; }
blockquote {
  margin: 16px 0; padding: 10px 16px; background: var(--warn);
  border-left: 3px solid #d9a441; border-radius: 4px;
}
hr { border: 0; border-top: 1px solid var(--line); margin: 32px 0; }
pre.code {
  position: relative; background: var(--code-bg); border: 1px solid var(--line);
  border-radius: 8px; padding: 14px 16px; overflow-x: auto; margin: 16px 0;
  font-size: 13px; line-height: 1.6;
}
pre.code code { font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace; white-space: pre; }
pre.code .lang-tag {
  position: absolute; top: 0; right: 0; font-size: 10px; letter-spacing: .08em;
  text-transform: uppercase; color: var(--muted); background: var(--panel);
  padding: 2px 8px; border-left: 1px solid var(--line); border-bottom: 1px solid var(--line);
  border-radius: 0 7px 0 6px;
}
code { background: var(--code-bg); padding: 1px 5px; border-radius: 4px; font-size: 0.92em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
pre.code code { background: none; padding: 0; }
.table-wrap { overflow-x: auto; margin: 16px 0; border: 1px solid var(--line); border-radius: 8px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
thead th {
  background: var(--panel); text-align: left; font-weight: 600;
  padding: 9px 12px; border-bottom: 1px solid var(--line); white-space: nowrap;
}
td { padding: 9px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
tbody tr:last-child td { border-bottom: 0; }
footer.end { color: var(--muted); font-size: 13px; margin-top: 40px; }
@media (max-width: 1080px) {
  .layout { grid-template-columns: 1fr; }
  nav.sidebar { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); }
  main { padding: 28px 20px 80px; }
}
</style>
</head>
<body>
<div class="layout">
<nav class="sidebar">
  <h1>DeepSeek Harness 源码学习白皮书</h1>
  <div class="sub">${stats.chapters} 章 · ${stats.tables} 张表 · ${stats.code} 段代码</div>
  <ul>
${nav}
  </ul>
</nav>
<main>
<header class="cover">
  <h1>DeepSeek Harness 源码学习白皮书</h1>
  <p>逐个源码包拆解整个仓库：从 Cordis 插件框架，到会话日志、Agent 循环、模型层、能力族、数据面、Remote API 与 Web 客户端。</p>
  <p class="meta">面向第一次阅读本仓库源码的工程师 · 基于当前 checkout 的源码与包 README 编写 · 正文约 ${(words / 10000).toFixed(1)} 万字</p>
</header>
${body}
<footer class="end">
由 <code>whitepaper/tools/render.mjs</code> 从 <code>whitepaper/book/*.md</code> 生成。源码事实取自仓库本身，包规模由 <code>whitepaper/tools/extract-facts.mjs</code> 统计。
</footer>
</main>
</div>
</body>
</html>
`

writeFileSync(OUT, html)
console.log(`chapters: ${stats.chapters}  tables: ${stats.tables}  code blocks: ${stats.code}`)
console.log(`paragraph chars: ${words}`)
console.log(`wrote ${OUT}`)
