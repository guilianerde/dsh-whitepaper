#!/usr/bin/env node
/**
 * Regenerate appendix data in place: the 419-package index table (chapter 26)
 * and the ctx-key frequency summary near the top of chapter 27.
 *
 * Rewrites only the regions between the BEGIN/END marker comments so prose
 * written by hand survives. Read-only with respect to source packages.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../..', import.meta.url).pathname
const BOOK = join(ROOT, 'whitepaper', 'book')
const facts = JSON.parse(readFileSync(join(ROOT, 'whitepaper', 'artifacts', 'source-facts.json'), 'utf8'))

/** Chapter that owns each group's explanation, used by the index's locator column. */
const LOCATOR = {
  account: '第18章', acp: '第20章', api: '第19章', attachment: '第15章', boot: '第21章',
  'browser-use': '第23章', bundle: '第21章', client: '第22章', compaction: '第17章',
  'computer-use': '第23章', connector: '第12章', context: '第8章', core: '第4–6章',
  credentials: '第18章', deliverables: '第15章', document: '第12章', experimental: '第23章',
  extensions: '第28章', feedback: '第18章', fs: '第11章', goal: '第17章', guard: '第17章',
  host: '第21章', identity: '第28章', interaction: '第18章', jobs: '第16章', llm: '第7章',
  lsp: '第11章', mcp: '第12章', plan: '第17章', preset: '第17章', 'ptc-runtime': '第13章',
  sandbox: '第10章', schedule: '第17章', sdk: '第20章', session: '第14章',
  'session-query': '第15章', settings: '第18章', 'shared-texture': '第28章', shell: '第9章',
  skill: '第12章', spill: '第15章', ssh: '第10章', storage: '第15章', subagent: '第16章',
  subprocess: '第9章', team: '第16章', telemetry: '第28章', terminal: '第9章',
  'test-support': '第28章', todo: '第17章', typert: '第19章', util: '第28章', web: '第12章',
  workflow: '第13章', workspace: '第15章',
}

const escapeCell = (s) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')

const groups = [...new Set(facts.packages.map((p) => p.group))].sort((a, b) => a.localeCompare(b))

const overview = [
  '| 分组 | 包数 | 总源码行 | 本书讲解位置 |',
  '|---|---|---|---|',
  ...groups.map((g) => {
    const ps = facts.packages.filter((p) => p.group === g)
    return `| \`${g}/\` | ${ps.length} | ${ps.reduce((n, p) => n + p.srcLines, 0)} | ${LOCATOR[g] ?? '第2章'} |`
  }),
].join('\n')

const detail = groups
  .map((g) => {
    const rows = facts.packages
      .filter((p) => p.group === g)
      .sort((a, b) => a.dir.localeCompare(b.dir))
      .map((p) =>
        `| \`${p.dir}\` | \`${p.name}\` | ${p.ctxKeys.join(', ') || '—'} | ${p.srcLines} | ${escapeCell(p.description.slice(0, 110))} |`)
    return [
      `### ${g}/ — ${facts.packages.filter((p) => p.group === g).length} 个包`,
      '',
      '| 包目录 | 包名 | ctx key | 行数 | 职责 |',
      '|---|---|---|---|---|',
      ...rows,
      '',
    ].join('\n')
  })
  .join('\n')

function replaceRegion(text, name, body) {
  const begin = `<!-- BEGIN ${name} -->`
  const end = `<!-- END ${name} -->`
  const start = text.indexOf(begin)
  const stop = text.indexOf(end)
  if (start < 0 || stop < 0) throw new Error(`missing ${name} markers`)
  return `${text.slice(0, start + begin.length)}\n${body}\n${text.slice(stop)}`
}

const indexFile = join(BOOK, '26-appendix-index.md')
let index = readFileSync(indexFile, 'utf8')
index = replaceRegion(index, 'appendix-overview', overview)
index = replaceRegion(index, 'appendix-detail', detail)
writeFileSync(indexFile, index)

// Ctx-key frequency summary for chapter 27.
const keys = [...new Set(facts.packages.flatMap((p) => p.ctxKeys))].sort()
const owners = new Map()
for (const p of facts.packages) for (const k of p.ctxKeys) {
  if (!owners.has(k)) owners.set(k, [])
  owners.get(k).push(`${p.group}/${p.dir}`)
}
const shared = [...owners].filter(([, v]) => v.length > 1)
const summary = [
  `- 声明的 \`ctx\` 服务键共 **${keys.length}** 个。`,
  `- 其中 **${shared.length}** 个键被多个包声明（意义是声明合并，通常定义侧与消费侧各一份）。`,
  `- 单包独占的键 **${keys.length - shared.length}** 个。`,
  '',
  '| 被多个包声明的键 | 声明者 |',
  '|---|---|',
  ...shared.map(([k, v]) => `| \`${k}\` | ${v.join('、')} |`),
].join('\n')

const eventsFile = join(BOOK, '27-appendix-events.md')
let events = readFileSync(eventsFile, 'utf8')
events = replaceRegion(events, 'appendix-ctx-summary', summary)
writeFileSync(eventsFile, events)

console.log(`index: ${groups.length} groups, ${facts.packages.length} packages`)
console.log(`ctx keys: ${keys.length}, shared: ${shared.length}`)
