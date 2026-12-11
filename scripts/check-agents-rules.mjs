#!/usr/bin/env node
/**
 * Checks the agent rule book: the root `AGENTS.md` and the area rules files in `docs/agent-rules/`.
 *
 * Every rule is one line (a bullet, a numbered step or a paragraph); headings, blank lines and the
 * `>` notes at the top of each rules file are not rules.
 *
 *   node scripts/check-agents-rules.mjs
 *     The standing check: no rule line appears twice across the root file and the rules files,
 *     every rules file is named in the root file's router, and every path the router names exists.
 *
 *   node scripts/check-agents-rules.mjs --base <revision>
 *     Also checks a move against the `AGENTS.md` of <revision> (read with `git show`): every rule
 *     line of it appears exactly once, byte for byte, across the new files; every `##` heading of
 *     it is still a heading; and the rules of each old section that landed in one file keep their
 *     order. A line that is missing but begins like a new line is reported as altered.
 *
 * Plain Node, no dependencies. Exits 1 on any fault.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const RULES_DIR = 'docs/agent-rules'
const ROOT_FILE = 'AGENTS.md'

const args = process.argv.slice(2)
const baseAt = args.indexOf('--base')
const base = baseAt >= 0 ? args[baseAt + 1] : undefined
if (baseAt >= 0 && !base) {
  console.error('--base needs a revision, for example --base main')
  process.exit(2)
}

const isRule = (line) => line.trim() !== '' && !line.startsWith('#') && !line.startsWith('> ')

/** Rule lines of a text, with the `##` section each sits in. */
function rulesOf(text) {
  const out = []
  let section = ''
  text.split('\n').forEach((line, index) => {
    if (line.startsWith('## ')) section = line.slice(3)
    if (isRule(line)) out.push({ line, section, lineNumber: index + 1 })
  })
  return out
}

const rulesFiles = fs
  .readdirSync(path.join(root, RULES_DIR))
  .filter((name) => name.endsWith('.md'))
  .sort()
  .map((name) => `${RULES_DIR}/${name}`)
const files = [ROOT_FILE, ...rulesFiles]
const texts = new Map(files.map((file) => [file, fs.readFileSync(path.join(root, file), 'utf8')]))

const faults = []
const short = (line) => (line.length > 110 ? `${line.slice(0, 110)}…` : line)

// Where each rule line now is.
const where = new Map()
for (const file of files) {
  rulesOf(texts.get(file)).forEach((rule, index) => {
    const list = where.get(rule.line) ?? []
    list.push({ file, index, lineNumber: rule.lineNumber })
    where.set(rule.line, list)
  })
}

// Standing check 1: no rule twice.
for (const [line, places] of where) {
  if (places.length > 1)
    faults.push(`duplicated (${places.map((p) => `${p.file}:${p.lineNumber}`).join(', ')}): ${short(line)}`)
}

// Standing check 2: the router names every rules file, and every path it names exists.
const rootText = texts.get(ROOT_FILE)
const named = new Set()
for (const match of rootText.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) named.add(match[1])
for (const match of rootText.matchAll(/`((?:docs|src|scripts|apps|packages|public|tests|crates|vendor|\.agents|\.claude)\/[^`*\s]*)`/g))
  named.add(match[1])
for (const file of rulesFiles) {
  if (!named.has(file)) faults.push(`not named in ${ROOT_FILE}'s router: ${file}`)
}
for (const target of named) {
  if (/^[a-z]+:/.test(target)) continue
  if (!fs.existsSync(path.join(root, target))) faults.push(`${ROOT_FILE} names a path that does not exist: ${target}`)
}

let report = `${files.length} files, ${where.size} rule lines; root ${Buffer.byteLength(rootText)} bytes`

// The move, against an earlier AGENTS.md.
if (base) {
  const old = execFileSync('git', ['show', `${base}:${ROOT_FILE}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 })
  const oldRules = rulesOf(old)
  const oldLines = new Set(oldRules.map((rule) => rule.line))
  let found = 0
  for (const rule of oldRules) {
    const places = where.get(rule.line) ?? []
    if (places.length === 1) {
      found++
      continue
    }
    if (places.length > 1) continue // reported above
    const start = rule.line.slice(0, 48)
    const near = [...where.keys()].find((line) => !oldLines.has(line) && line.startsWith(start))
    faults.push(
      near
        ? `altered (old ${base}:${ROOT_FILE}:${rule.lineNumber}, section ${rule.section}): ${short(rule.line)}`
        : `missing (old ${base}:${ROOT_FILE}:${rule.lineNumber}, section ${rule.section}): ${short(rule.line)}`,
    )
  }
  const oldCounts = new Map()
  for (const rule of oldRules) oldCounts.set(rule.line, (oldCounts.get(rule.line) ?? 0) + 1)
  for (const [line, count] of oldCounts)
    if (count > 1) faults.push(`appears ${count} times in the old file, so cannot be checked once: ${short(line)}`)

  const newHeadings = new Set(files.flatMap((file) => texts.get(file).split('\n').filter((l) => l.startsWith('## '))))
  for (const heading of old.split('\n').filter((l) => l.startsWith('## ')))
    if (!newHeadings.has(heading)) faults.push(`old heading no longer a heading: ${heading}`)

  // Order within each old section, per file it landed in.
  const bySection = new Map()
  for (const rule of oldRules) {
    const list = bySection.get(rule.section) ?? []
    list.push(rule)
    bySection.set(rule.section, list)
  }
  for (const [section, rules] of bySection) {
    const last = new Map()
    for (const rule of rules) {
      const place = where.get(rule.line)?.[0]
      if (!place) continue
      if ((last.get(place.file) ?? -1) > place.index)
        faults.push(`out of order in ${place.file} (section ${section}): ${short(rule.line)}`)
      last.set(place.file, place.index)
    }
  }
  const added = [...where.keys()].filter((line) => !oldLines.has(line)).length
  report += `\nagainst ${base}:${ROOT_FILE}: ${oldRules.length} rule lines, ${found} found exactly once; ${added} new lines (router and notes)`
}

console.log(report)
if (faults.length) {
  console.log(`\n${faults.length} fault${faults.length === 1 ? '' : 's'}:`)
  for (const fault of faults) console.log(`- ${fault}`)
  process.exit(1)
}
console.log('OK')
