import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const kit = fileURLToPath(new URL('../vendor/legalkit/', import.meta.url))
const modified = (file) =>
  statSync(new URL(`../vendor/legalkit/${file}`, import.meta.url), { throwIfNoEntry: false })?.mtimeMs ?? 0
const lock = modified('package-lock.json')
if (!lock) throw new Error('Initialize LegalKit with `git submodule update --init vendor/legalkit`.')

const run = (args) => execFileSync('npm', args, { cwd: kit, stdio: 'inherit' })
if (modified('node_modules/.package-lock.json') < lock) run(['ci', '--no-audit', '--no-fund'])
run(['run', 'build'])
