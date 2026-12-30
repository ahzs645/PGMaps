// Bundles the main process, preload and utility-process workers into dist-electron/, as T3 Code
// bundles its desktop app into dist-electron/. The workers bundle the web app's own modules (the
// canonical atlas bake, the road designer's whole catchments), not second implementations.
import { stageBcData } from './bcDataFiles.mjs'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const desktop = fileURLToPath(new URL('../', import.meta.url))
const root = path.resolve(desktop, '../..')
const out = path.join(desktop, 'dist-electron')
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const dirty = !!execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
  cwd: root,
  encoding: 'utf8',
}).trim()
const source = revision + (dirty ? '-dirty' : '')
await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
const catalogue = stageBcData(root, out)
const common = {
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  tsconfig: path.join(root, 'tsconfig.json'),
  external: ['electron'],
  logLevel: 'warning',
  // The web app's modules read Vite's env; Node has none. `import.meta.url` is read only where a page
  // starts a module worker, which no desktop worker does.
  logOverride: { 'empty-import-meta': 'silent' },
  define: {
    __BC_DATA_CATALOGUE__: JSON.stringify(catalogue),
    __BC_DATA_PATHS__: JSON.stringify(catalogue.files.map(({ name }) => name)),
    __PGMAPS_SOURCE_REVISION__: JSON.stringify(source),
    'import.meta.env': JSON.stringify({ BASE_URL: '/', MODE: 'production', DEV: false, PROD: true }),
  },
}
const entries = {
  'main.cjs': 'src/main.ts',
  'preload.cjs': 'src/preload.ts',
  'workers/tree-atlas.cjs': 'src/workers/tree-atlas.ts',
  'workers/whole-catchments.cjs': 'src/workers/whole-catchments.ts',
}
await Promise.all(
  Object.entries(entries).map(([file, entry]) =>
    build({ ...common, entryPoints: [path.join(desktop, entry)], outfile: path.join(out, file) }),
  ),
)
await writeFile(path.join(out, 'build-info.json'), JSON.stringify({ sourceRevision: source }, null, 2) + '\n')
