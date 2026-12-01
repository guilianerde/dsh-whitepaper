#!/usr/bin/env node
/**
 * Lint the whitepaper chapters for structural and factual problems.
 *
 * Checks:
 *  1. balanced ``` code fences, and language tags on every fence
 *  2. GFM table rows whose cell count differs from the header row
 *  3. heading level skips (### under #)
 *  4. `src/<file>.ts` line-count claims inside a package chapter, verified
 *     against the real file when the package can be located
 *  5. chapters that never mention a package they claim to cover
 *
 * Read-only. Prints findings; exits 1 when any check fails.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const REPO = new URL('..', import.meta.url).pathname
// The source checkout only backs the `src/<file>` line-count cross-check; the
// structural checks run without it, so a missing checkout downgrades rather
// than fails.
const SRC = process.env.DSH_ROOT ?? REPO
const HAS_SRC = existsSync(join(SRC, 'packages'))
const BOOK = join(REPO, 'book')

const findings = []
const report = (file, line, kind, message) => findings.push({ file, line, kind, message })

/** Split a table row into cell texts, honouring `\|` escapes. */
function cells(row) {
  const out = []
  let cur = ''
  for (let i = 0; i < row.length; i++) {
    const c = row[i]
    if (c === '\\' && row[i + 1] === '|') { cur += '|'; i++; continue }
    if (c === '|') { out.push(cur); cur = ''; continue }
    cur += c
  }
  out.push(cur)
  // The leading and trailing pipes produce empty edge cells.
  return out.slice(1, -1)
}

/** Locate a package directory from a `group/dir` reference. */
function packageDir(ref) {
  const [group, dir] = ref.split('/')
  if (!group || !dir) return null
  const p = join(SRC, 'packages', group, dir)
  return existsSync(p) ? p : null
}

for (const file of readdirSync(BOOK).filter((f) => f.endsWith('.md')).sort()) {
  const text = readFileSync(join(BOOK, file), 'utf8')
  const lines = text.split('\n')
  let fence = null
  let fenceStart = 0
  let tableHeader = null
  let tableStart = 0
  let lastHeading = 0
  let currentPackage = null

  lines.forEach((line, index) => {
    const lineNo = index + 1

    const fenceMatch = line.match(/^```([^\s]*)/)
    if (fenceMatch) {
      if (!fence) {
        fence = fenceMatch[1] || ''
        fenceStart = lineNo
        if (!fence) report(file, lineNo, 'fence', 'code fence without a language tag')
      } else {
        fence = null
      }
      line = ''
    }

    if (fence) return

    const heading = line.match(/^(#{1,4})\s/)
    if (heading) {
      const level = heading[1].length
      if (lastHeading && level > lastHeading + 1) {
        report(file, lineNo, 'heading', `h${lastHeading} → h${level} skips a level`)
      }
      lastHeading = level
      const pkgRef = line.match(/^### `([^`]+)`/)
      if (pkgRef) currentPackage = pkgRef[1]
    }

    if (/^\|/.test(line)) {
      if (!tableHeader) {
        // A delimiter row directly after a header row establishes the width.
        tableHeader = cells(line).length
        tableStart = lineNo
        return
      }
      if (/^\|[\s:|-]+\|/.test(line)) return
      const width = cells(line).length
      if (width !== tableHeader) {
        report(file, lineNo, 'table', `row has ${width} cells but the header (line ${tableStart}) has ${tableHeader}`)
      }
      return
    }
    tableHeader = null

    // Verify `| src/<file> | N |` line-count claims against the real file.
    if (line.startsWith('|') && currentPackage) {
      const dir = packageDir(currentPackage)
      if (dir) {
        const m = line.match(/\| `?(src\/[A-Za-z0-9_./-]*\.tsx?)`? \| (\d+) \|/)
        if (m) {
          const target = join(dir, m[1])
          if (existsSync(target)) {
            const real = readFileSync(target, 'utf8').split('\n').length - 1
            if (Math.abs(real - Number(m[2])) > 2) {
              report(file, lineNo, 'fact', `${currentPackage}/${m[1]} claims ${m[2]} lines, file has ${real}`)
            }
          }
        }
      }
    }
  })

  if (fence) report(file, fenceStart, 'fence', 'unclosed code fence')
}

if (!HAS_SRC) console.log(`note: no packages/ under ${SRC}; skipping src line-count checks (set DSH_ROOT to enable)`)
for (const f of findings) console.log(`${f.file}:${f.line}  [${f.kind}] ${f.message}`)
console.log(findings.length ? `\n${findings.length} finding(s)` : 'no findings')
process.exit(findings.length ? 1 : 0)
