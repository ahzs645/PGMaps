#!/usr/bin/env node
/**
 * What a commit must pass before it goes to `main`, run on this machine. GitHub runs none of this by
 * itself (AGENTS.md, **CI workflows**).
 *
 *   npm run check:merge                     the current commit: what its change needs, or everything
 *                                           when it changes what the whole site uses (check-all/scope.mjs)
 *   npm run check:all                       the current commit, everything
 *   npm run check:all -- --only lint,types  some of its steps
 *   npm run check:all -- --dir <folder>     another place for the clean checkout
 *   VITEST_MAX_WORKERS=3 npm run check:all  fewer tests at once, on a busy machine
 *
 * It checks the commit in a clean checkout beside this one, with the submodules at the commits it
 * pins, so uncommitted edits, a moved submodule or a leftover file cannot change the result. The
 * checkout is kept between runs. The commit must contain the latest `main`: what passes is then
 * exactly what the merge puts there.
 *
 * It fits itself to the machine: heavy steps never run together, a heavy step waits for free memory,
 * and the light steps run beside them only where there is room for both.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeSteps } from './check-all/scope.mjs'
import { PREPARE, stepsFor } from './check-all/steps.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const option = (name) => {
  const at = process.argv.indexOf(name)
  if (at < 0) return undefined
  const value = process.argv[at + 1]
  if (!value || value.startsWith('--')) stop(`${name} needs a value`)
  return value
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }).trim()

function stop(message) {
  console.error(`check:all: ${message}`)
  process.exit(2)
}

const dir = path.resolve(option('--dir') ?? process.env.PGMAPS_CHECK_DIR ?? `${root}-checks`)
const only = option('--only')?.split(',')
const forMerge = process.argv.includes('--merge')
if (forMerge && only) stop('--merge picks the steps itself; leave out --only')

git(root, 'fetch', '--quiet', 'origin', 'main')
const commit = git(root, 'rev-parse', 'HEAD')
const main = git(root, 'rev-parse', 'FETCH_HEAD')
try {
  git(root, 'merge-base', '--is-ancestor', main, commit)
} catch {
  stop('main has commits this one lacks. Merge origin/main, then run this again.')
}
if (git(root, 'status', '--porcelain', '--ignore-submodules=all'))
  console.log('note: uncommitted changes are not checked; this checks the commit.')

// A clean checkout of the commit, with its submodules.
if (!existsSync(dir)) git(root, 'worktree', 'add', '--detach', dir, commit)
else if (!git(root, 'worktree', 'list', '--porcelain').split('\n').includes(`worktree ${dir}`))
  stop(`${dir} exists and is not a checkout of this repository. Pass --dir <folder>.`)
else {
  const edits = git(dir, 'status', '--porcelain', '--untracked-files=no', '--ignore-submodules=all')
  if (edits) stop(`the checkout in ${dir} has edited files, so it is not a clean copy:\n${edits}`)
  git(dir, 'checkout', '--quiet', '--detach', commit)
}
console.log(`Checking ${commit.slice(0, 10)} in ${dir}`)
const logs = path.join(dir, 'tmp', 'check-all')
mkdirSync(logs, { recursive: true })

/** Memory programs can still take, in GB. `os.freemem` leaves out what Linux would give back from its caches. */
function availableGb() {
  try {
    return Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) / 1024 ** 2
  } catch {
    return Infinity
  }
}

/** Wait up to ten minutes for `gb` to come free, then go on with what there is. */
async function waitForMemory(name, gb) {
  for (let tries = 0; availableGb() < gb && tries < 60; tries += 1) {
    if (!tries) console.log(`  wait  ${name}: needs ${gb} GB of memory, ${availableGb().toFixed(1)} is free`)
    await new Promise((resolve) => setTimeout(resolve, 10_000))
  }
}

const results = []
const notRun = []
async function runStep({ name, run, env, heavy }) {
  if (heavy) await waitForMemory(name, heavy)
  // As many Vitest workers as were asked for, or about 1.2 GB for each and never more than there are processors. Where
  // free memory cannot be read, as on a Mac, half the processors: with all of them the slow tests time out.
  const memory = availableGb()
  const most = Number.isFinite(memory)
    ? Math.min(availableParallelism(), Math.floor(memory / 1.2))
    : availableParallelism() >> 1
  const workers = Number(process.env.VITEST_MAX_WORKERS) || Math.max(1, most)
  return new Promise((resolve) => {
    const started = Date.now()
    const log = path.join(logs, `${name.replace(/\W+/g, '-')}.log`)
    const out = createWriteStream(log)
    const child = spawn('bash', ['-c', run], {
      cwd: dir,
      env: {
        ...process.env,
        CI: '1',
        FORCE_COLOR: '0',
        // Python takes any FORCE_COLOR as a yes.
        PYTHON_COLORS: '0',
        PGMAPS_CHECK_LOGS: logs,
        VITEST_MAX_WORKERS: String(workers),
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.pipe(out, { end: false })
    child.stderr.pipe(out, { end: false })
    child.on('close', async (status) => {
      await new Promise((written) => out.end(written))
      const passed = status === 0
      results.push({ name, passed })
      console.log(`  ${passed ? 'pass' : 'FAIL'}  ${name} (${Math.round((Date.now() - started) / 1000)} s)`)
      if (!passed) console.log(`        ${log}`)
      // The changed-files check says what it could not run here, such as Field's own tests.
      if (name === 'changed files') notRun.push(...(readFileSync(log, 'utf8').match(/^ {2}NOT RUN .*$/gm) ?? []))
      resolve(passed)
    })
  })
}

// `ci` empties node_modules, so it runs only when the lockfile differs from the one installed.
const lock = createHash('sha256')
  .update(readFileSync(path.join(dir, 'package-lock.json')))
  .digest('hex')
const installed = path.join(dir, 'node_modules', '.check-all-lock')
const isInstalled = existsSync(installed) && readFileSync(installed, 'utf8') === lock
const setup = [
  {
    name: 'submodules',
    run: 'git submodule sync --quiet --recursive && GIT_LFS_SKIP_SMUDGE=1 git submodule update --init --recursive --checkout --force --depth 1 --jobs 6',
  },
  ...(isInstalled ? [] : [{ name: 'npm ci', run: 'npm ci --ignore-scripts --no-audit --no-fund' }]),
  ...PREPARE,
]
for (const step of setup) {
  if (!(await runStep(step))) process.exit(1)
  if (step.name === 'npm ci') writeFileSync(installed, lock)
}

const changed = git(root, 'diff', '--name-only', `${main}...${commit}`).split('\n').filter(Boolean)
const scope = forMerge ? mergeSteps(changed, main) : { steps: stepsFor(changed) }
const steps = scope.steps.filter(({ name }) => !only || only.includes(name))
if (scope.wide) console.log(`The full check: ${scope.wide}.`)
else if (forMerge)
  console.log(`The check for ${changed.length} changed file(s). Left out: ${scope.leftOut.join(', ')}.`)
if (!steps.length) stop(`no step is called ${only.join(' or ')}`)
const lane = async (queue) => {
  for (const step of queue) await runStep(step)
}
const heavy = steps.filter((step) => step.heavy)
const light = steps.filter((step) => !step.heavy)
// Leave room for the light checks alongside the type check's 10 GiB heap.
if (availableGb() >= 12) await Promise.all([lane(heavy), lane(light)])
else await lane([...light, ...heavy])

const failed = results.filter((result) => !result.passed)
if (failed.length) {
  console.log(`\n${failed.length} failed: ${failed.map((result) => result.name).join(', ')}`)
  process.exit(1)
}
if (notRun.length) console.log(`\nRun by hand before the merge:\n${notRun.join('\n')}`)
console.log(
  only
    ? `\nPassed: ${only.join(', ')}. The other steps did not run.`
    : `\nEverything passed for ${commit}, on main at ${main.slice(0, 10)}. It can be merged while main is still there.`,
)
