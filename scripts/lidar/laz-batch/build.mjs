/** Build the optional POINT14 decoder. The Vite build uses the checked-in asset. */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const cwd = fileURLToPath(new URL('.', import.meta.url))
const dest = new URL('../../../src/lib/lidar/laz_batch.wasm', import.meta.url)
const version = execFileSync('rustc', ['--version'], { encoding: 'utf8' })
if (!version.startsWith('rustc 1.101.0 ')) throw Error('Use rustc 1.101.0 with the wasm32-unknown-unknown target.')
const cargo = resolve(process.env.CARGO_HOME || join(homedir(), '.cargo'))
const flags = [
  '-Clink-arg=--max-memory=33554432',
  '--remap-path-prefix=' + cargo + '=/cargo',
  '--remap-path-prefix=' + cwd + '=/src/',
]
const target = 'wasm32-unknown-unknown'
execFileSync('cargo', ['build', '--locked', '--target', target, '--release', '--target-dir', 'target'], {
  cwd,
  stdio: 'inherit',
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f') },
})
const bytes = readFileSync(join(cwd, 'target', target, 'release', 'laz_batch.wasm'))
if (process.argv.includes('--check')) {
  if (!bytes.equals(readFileSync(dest))) throw Error('Rebuild and commit laz_batch.wasm.')
} else writeFileSync(dest, bytes)
process.stdout.write(`laz_batch.wasm (${bytes.length} bytes) matches ${version}`)
