import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const desktop = fileURLToPath(new URL('../', import.meta.url))
const root = path.resolve(desktop, '../..')
const generated = path.join(desktop, 'generated')
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const dirty = !!execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: root, encoding: 'utf8' }).trim()
const source = revision + (dirty ? '-dirty' : '')
await mkdir(generated, { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: [path.join(desktop, 'native/tree-atlas.ts')],
  outfile: path.join(generated, 'tree-atlas.cjs'),
  bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  tsconfig: path.join(root, 'tsconfig.json'),
  define: { __PGMAPS_SOURCE_REVISION__: JSON.stringify(source) },
})
await writeFile(path.join(generated, 'build-info.json'), JSON.stringify({ sourceRevision: source }, null, 2) + '\n')
