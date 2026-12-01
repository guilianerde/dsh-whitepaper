#!/usr/bin/env node
/**
 * Extract machine-readable source facts for every workspace package under
 * packages/<group>/<package>/, plus apps/, python/, native/, scripts/.
 *
 * Outputs:
 *   artifacts/source-facts.json   full structured facts
 *   artifacts/facts-summary.md    compact per-group reading aid
 *
 * Inputs come from the DSH source checkout, located by $DSH_ROOT and defaulting
 * to this repository's root (the layout where this repo is `whitepaper/`
 * inside the checkout). Outputs always go to this repository's own artifacts/.
 *
 * The script only reads the source checkout; it never modifies source files.
 */
import { readdirSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const REPO = new URL('..', import.meta.url).pathname
const SRC = process.env.DSH_ROOT ?? REPO
const OUT = join(REPO, 'artifacts')

if (!existsSync(join(SRC, 'packages'))) {
  console.error(`no packages/ under ${SRC}`)
  console.error('Point DSH_ROOT at the DeepSeek Harness checkout, e.g. DSH_ROOT=../deepseek-harness node tools/extract-facts.mjs')
  process.exit(1)
}

const isDir = (p) => {
  try { return statSync(p).isDirectory() } catch { return false }
}
const read = (p) => readFileSync(p, 'utf8')

/** Collect every .ts file under a directory, excluding node_modules and lib. */
function walkTs(dir) {
  const out = []
  const go = (d) => {
    for (const name of readdirSync(d)) {
      if (name === 'node_modules' || name === 'lib' || name === 'dist') continue
      const p = join(d, name)
      if (isDir(p)) go(p)
      else if (name.endsWith('.ts') || name.endsWith('.tsx')) out.push(p)
    }
  }
  if (isDir(dir)) go(dir)
  return out
}

/** First doc block of a file, trimmed to its leading summary sentence(s). */
function headDoc(text) {
  const m = text.match(/^\/\*\*([\s\S]*?)\*\//)
  if (!m) return ''
  return m[1]
    .split('\n')
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => !l.startsWith('@module') && l.length > 0)
    .join(' ')
    .slice(0, 240)
}

/** Package-relative module paths plus line counts and head docs. */
function sourceMap(pkgDir) {
  const srcDir = join(pkgDir, 'src')
  const files = walkTs(srcDir).map((f) => {
    const body = read(f)
    return {
      path: relative(pkgDir, f),
      lines: body.split('\n').length - 1,
      doc: headDoc(body),
      isTest: f.includes('/tests/') || f.endsWith('.test.ts'),
    }
  })
  return files.sort((a, b) => b.lines - a.lines)
}

/** `ctx` service keys claimed through Cordis declaration merging. */
function ctxKeys(pkgDir) {
  const keys = new Set()
  for (const f of walkTs(join(pkgDir, 'src'))) {
    const text = read(f)
    // Only Cordis declaration merging claims a service key: `interface Context`
    // augmentations, including `extends Pick<X, ...>` mixes.
    for (const m of text.matchAll(/interface\s+Context\s*(?:extends\s+(?:Pick|Omit)<[^>]*>)?\s*\{([\s\S]*?)\n\s*\}/g)) {
      const body = m[1]
      for (const k of body.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:/gm)) keys.add(k[1])
      for (const k of body.matchAll(/Pick<[\w$.]*,\s*((?:'[^']*'(?:\s*\|\s*)?)+)>/g)) {
        for (const q of k[1].matchAll(/'([^']*)'/g)) keys.add(q[1])
      }
    }
  }
  return [...keys].sort()
}

/**
 * Declared event discriminants: `namespace/name` string literals inside
 * src, filtered to the shapes this repo uses for typed events.
 */
function eventNames(pkgDir) {
  const names = new Set()
  for (const f of walkTs(join(pkgDir, 'src'))) {
    const text = read(f)
    for (const m of text.matchAll(/'([a-z][a-z0-9-]*(?:\/[a-z0-9-]+)+)'/g)) {
      const v = m[1]
      if (/^(session|agent|tool|tools|llm|fs|system-prompt|shell|im|hook|schedule|goal|job|workflow|web|skill|subagent|team|terminal|lsp|compaction|telemetry|approval|interaction|command|commands|mcp|plugin|client|host|remote|session-projection|session-query|storage|workspace|spill|deliverable|attachment|preset|guard|acp|sdk|extensions|model|context|credential|settings|account|identity|feedback|plan|todo|browser|computer|documents|office|read-aloud|translation|voice|frame|shared-texture|environment|sandbox|subprocess|ssh|boot|hMR)\//.test(v)) {
        names.add(v)
      }
    }
  }
  return [...names].sort()
}

/** README section headings, in order, with the anchor ids the README links to. */
function readmeSections(pkgDir) {
  const f = join(pkgDir, 'README.md')
  if (!existsSync(f)) return []
  const text = read(f)
  return [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim())
}

function pkgFact(group, dir) {
  const pkgDir = join(SRC, 'packages', group, dir)
  const pj = JSON.parse(read(join(pkgDir, 'package.json')))
  const files = sourceMap(pkgDir)
  const srcFiles = files.filter((f) => !f.isTest)
  const totalLines = srcFiles.reduce((n, f) => n + f.lines, 0)
  const testDir = join(pkgDir, 'tests')
  const testFiles = existsSync(testDir) ? walkTs(testDir).length : 0
  return {
    kind: 'package',
    group,
    dir,
    name: pj.name,
    version: pj.version,
    description: pj.description ?? '',
    private: Boolean(pj.private),
    exports: Object.keys(pj.exports ?? {}),
    dsh: pj.dsh ?? null,
    bins: pj.bin ? Object.keys(pj.bin) : [],
    deps: Object.keys(pj.dependencies ?? {}).sort(),
    peerDeps: Object.keys(pj.peerDependencies ?? {}).sort(),
    devDeps: Object.keys(pj.devDependencies ?? {}).sort(),
    ctxKeys: ctxKeys(pkgDir),
    events: eventNames(pkgDir),
    readmeSections: readmeSections(pkgDir),
    srcLines: totalLines,
    srcFiles: srcFiles,
    testFiles,
    hasLocale: existsSync(join(pkgDir, 'locale')),
  }
}

const facts = { generatedAt: new Date().toISOString(), packages: [], areas: [] }

for (const group of readdirSync(join(SRC, 'packages')).sort()) {
  const gp = join(SRC, 'packages', group)
  if (!isDir(gp)) continue
  for (const dir of readdirSync(gp).sort()) {
    const pkgDir = join(gp, dir)
    if (!isDir(pkgDir) || !existsSync(join(pkgDir, 'package.json'))) continue
    facts.packages.push(pkgFact(group, dir))
  }
}

/** Non-package source areas, described at directory granularity. */
for (const area of ['apps', 'python', 'native', 'scripts', 'benchmarks', 'vendor', 'website', 'snapshots']) {
  const p = join(SRC, area)
  if (!isDir(p)) continue
  const entries = readdirSync(p).filter((n) => isDir(join(p, n)))
  const tsLines = walkTs(p).filter((f) => !f.includes('node_modules')).reduce((n, f) => n + read(f).split('\n').length, 0)
  facts.areas.push({ kind: 'area', area, entries, tsLines })
}

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'source-facts.json'), JSON.stringify(facts, null, 2) + '\n')

// Compact summary: one table per group.
const byGroup = new Map()
for (const pkg of facts.packages) {
  if (!byGroup.has(pkg.group)) byGroup.set(pkg.group, [])
  byGroup.get(pkg.group).push(pkg)
}
const md = []
md.push('# Package fact sheets', '')
md.push(`Generated from the checkout at ${facts.generatedAt}. Regenerate with \`node tools/extract-facts.mjs\`.`, '')
md.push(`${facts.packages.length} workspace packages in ${byGroup.size} groups.`, '')
for (const [group, pkgs] of [...byGroup].sort()) {
  md.push(`## ${group}/ (${pkgs.length} packages, ${pkgs.reduce((n, p) => n + p.srcLines, 0)} src lines)`, '')
  md.push('| Package | Lines | ctx keys | Events | Summary |')
  md.push('|---|---|---|---|---|')
  for (const p of pkgs.sort((a, b) => b.srcLines - a.srcLines)) {
    const ev = p.events.length > 8 ? `${p.events.length} names` : p.events.join(', ')
    md.push(`| \`${p.dir}\` | ${p.srcLines} | ${p.ctxKeys.join(', ') || '—'} | ${ev || '—'} | ${p.description.replace(/\|/g, '\\|').slice(0, 150)} |`)
  }
  md.push('')
}
writeFileSync(join(OUT, 'facts-summary.md'), md.join('\n') + '\n')

console.log(`packages: ${facts.packages.length}`)
console.log(`groups: ${byGroup.size}`)
console.log(`total src lines: ${facts.packages.reduce((n, p) => n + p.srcLines, 0)}`)
console.log(`wrote ${join(OUT, 'source-facts.json')}`)
console.log(`wrote ${join(OUT, 'facts-summary.md')}`)
