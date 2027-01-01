#!/usr/bin/env node
/**
 * Check a change without the whole suite: lint, format, the tests related to the changed files and
 * the tests that scan the whole source, and the core type check, road designer boundary and mobile
 * tests when what changed reaches them. Before a merge, `npm run check:merge` runs this with the
 * whole-repository type check (`tsc -b`, about 4.8 GB), or the full suite when the change is wide.
 *
 *   npm run check:changed                   against origin/main
 *   npm run check:changed -- --base <ref>   against another ref
 *
 * Changed means: committed since the merge base with the base ref, staged, unstaged or untracked.
 * Deleted files are left out (nothing to lint or relate). The steps run one at a time, because this
 * machine is shared. Which steps run is `scripts/check-changed/plan.mjs`.
 */
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { aliasImports, planChecks } from './check-changed/plan.mjs'
import { OWN, SHARED } from './road-design/manifest.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
process.chdir(root)

function argValue(name, fallback) {
  const at = process.argv.indexOf(name)
  if (at < 0) return fallback
  const value = process.argv[at + 1]
  if (!value || value.startsWith('--')) {
    console.error(`${name} needs a value`)
    process.exit(2)
  }
  return value
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const lines = (text) => text.split('\n').filter(Boolean)
const isFile = (file) => {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

const base = argValue('--base', 'origin/main')
let mergeBase
try {
  mergeBase = git('merge-base', base, 'HEAD').trim()
} catch {
  console.error(`check:changed: cannot find a merge base with ${base}. Fetch it, or pass --base <ref>.`)
  process.exit(2)
}

// Against the merge base, the working tree's diff holds committed, staged and unstaged changes.
const changed = new Set([
  ...lines(git('diff', '--name-only', '--diff-filter=ACMRT', mergeBase)),
  ...lines(git('ls-files', '--others', '--exclude-standard')),
])

// The toolkit is a submodule: its own changes show above only as the folder. List its files too,
// against the commit the merge base pins.
const TOOLKIT = 'packages/geo-toolkit'
if (changed.has(TOOLKIT) || existsSync(path.join(TOOLKIT, '.git'))) {
  changed.delete(TOOLKIT)
  try {
    const pinned = git('rev-parse', `${mergeBase}:${TOOLKIT}`).trim()
    const inToolkit = (...args) => execFileSync('git', ['-C', TOOLKIT, ...args], { encoding: 'utf8' })
    for (const file of [
      ...lines(inToolkit('diff', '--name-only', '--diff-filter=ACMRT', pinned)),
      ...lines(inToolkit('ls-files', '--others', '--exclude-standard')),
    ]) {
      changed.add(`${TOOLKIT}/${file}`)
    }
  } catch {
    console.log(`note: could not list the changes inside ${TOOLKIT}; its own CI checks it`)
  }
}
const existing = [...changed].filter(isFile)

// The `@/` modules the field app imports through Metro (apps/mobile/README.md).
const mobileSources = []
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (/\.(ts|tsx)$/.test(entry.name)) mobileSources.push(full)
  }
}
if (existsSync('apps/mobile/src')) walk('apps/mobile/src')
// Its tests import more of the designer than the app does: the round-trip test issues a road through
// `fieldReview.ts`, which the app reaches only as `fieldReviewRules.ts`.
if (existsSync('apps/mobile/test')) walk('apps/mobile/test')
const mobileImports = [...new Set(mobileSources.flatMap((file) => aliasImports(readFileSync(file, 'utf8'), isFile)))]

// Git's pathspec `*` crosses folders, so this is every depth; untracked tests count too.
const nodeTests = lines(
  git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'scripts/*.test.mjs'),
).filter(isFile)

const plan = planChecks(existing, {
  roadDesign: [...OWN, ...SHARED],
  mobileImports,
  mobileInstalled: existsSync('apps/mobile/node_modules'),
  nodeTests,
})

console.log(
  `check:changed against ${base} (merge base ${mergeBase.slice(0, 10)}): ${plan.files.length} changed file(s)`,
)
if (plan.files.length === 0) console.log('  nothing changed; the source scans still run')
else if (plan.files.length <= 40) for (const file of plan.files) console.log(`  ${file}`)

const results = []
for (const step of plan.steps) {
  console.log(`\n▶ ${step.name}: ${step.why}`)
  const started = Date.now()
  const run = spawnSync(step.command, step.args, { stdio: 'inherit', shell: false })
  const seconds = ((Date.now() - started) / 1000).toFixed(0)
  const passed = run.status === 0
  results.push({ name: step.name, passed, seconds })
}

console.log('\ncheck:changed summary')
for (const result of results) console.log(`  ${result.passed ? 'pass' : 'FAIL'}  ${result.name} (${result.seconds} s)`)
for (const skip of plan.skipped) console.log(`  ${skip.needed ? 'NOT RUN' : 'skipped'}  ${skip.name}: ${skip.why}`)
console.log(
  '\nNot run: the whole-repository type check (`npx tsc -b`) and the full unit suite. `npm run check:merge` runs what the merge needs.',
)
process.exit(results.every((result) => result.passed) ? 0 : 1)
