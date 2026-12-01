#!/usr/bin/env node
/**
 * Coverage audit: every workspace package must be discussed by at least one
 * chapter. Reports uncovered packages and which chapter covers each one.
 *
 * A package counts as covered when a chapter mentions its npm name
 * (`@deepseek-ai/dsh-<x>`) or its `group/dir` path. The appendix index
 * (`26-appendix-index.md`) is excluded from the "real discussion" count so a
 * table of contents cannot satisfy the audit on its own.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../..', import.meta.url).pathname
const BOOK = join(ROOT, 'whitepaper', 'book')
const facts = JSON.parse(readFileSync(join(ROOT, 'whitepaper', 'artifacts', 'source-facts.json'), 'utf8'))

const chapters = readdirSync(BOOK)
  .filter((f) => /^\d\d-.*\.md$/.test(f) && !f.startsWith('26-'))
  .sort()
  .map((f) => ({ file: f, text: readFileSync(join(BOOK, f), 'utf8') }))

const uncovered = []
const covered = []
for (const pkg of facts.packages) {
  // A package counts as covered when a chapter names it by npm name, by
  // `group/dir` path, or by its directory name in backticks — chapters list
  // members of a group as `` `dir` `` rows in coverage tables.
  const needles = [pkg.name, `${pkg.group}/${pkg.dir}`, '`' + pkg.dir + '`']
  const hit = chapters.find((c) => needles.some((n) => c.text.includes(n)))
  if (hit) covered.push({ pkg, chapter: hit.file })
  else uncovered.push(pkg)
}

console.log(`packages: ${facts.packages.length}  covered: ${covered.length}  uncovered: ${uncovered.length}`)
if (uncovered.length) {
  for (const p of uncovered) console.log(`  MISSING  ${p.group}/${p.dir}  (${p.srcLines} lines)`)
}

const byChapter = new Map()
for (const { pkg, chapter } of covered) {
  if (!byChapter.has(chapter)) byChapter.set(chapter, [])
  byChapter.get(chapter).push(pkg)
}
console.log('\nper chapter:')
for (const [chapter, pkgs] of [...byChapter].sort()) {
  console.log(`  ${chapter.padEnd(30)} ${pkgs.length} packages, ${pkgs.reduce((n, p) => n + p.srcLines, 0)} lines`)
}

process.exit(uncovered.length ? 1 : 0)
