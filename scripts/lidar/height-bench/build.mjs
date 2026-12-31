/** Rebuild the worker kernel without adding a Rust dependency to the browser build. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'

const cwd = fileURLToPath(new URL('.', import.meta.url))
const asset = new URL('../../../src/lib/lidar/canopy_height.wasm', import.meta.url)
const dir = mkdtempSync(join(tmpdir(), 'pgmaps-chm-'))
try {
  const output = join(dir, 'canopy_height.wasm')
  const version = execFileSync('rustc', ['--version'], { encoding: 'utf8' })
  if (!version.startsWith('rustc 1.101.0 ')) throw Error('Use rustc 1.101.0 with the wasm32-unknown-unknown target.')
  execFileSync(
    'rustc',
    [
      'walk.rs',
      '--edition=2021',
      '--crate-type=cdylib',
      '--target=wasm32-unknown-unknown',
      '-Copt-level=3',
      '-Cpanic=abort',
      '-Cstrip=symbols',
      '-Clink-arg=--max-memory=469762048',
      '-o',
      output,
    ],
    { cwd, stdio: 'inherit' },
  )
  const bytes = readFileSync(output)
  if (process.argv.includes('--check')) {
    if (!bytes.equals(readFileSync(asset))) throw Error('Rebuild and commit canopy_height.wasm.')
  } else writeFileSync(asset, bytes)
  process.stdout.write(`canopy_height.wasm (${bytes.length} bytes) matches ${version}`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
