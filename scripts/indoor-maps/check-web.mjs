// Run the public visitor without a sibling checkout, or check the deployable site with --built.
// An explicit PGMAPS_E2E_BASE_URL can point to a separate local server.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { createServer, preview } from 'vite'
import { root, writeVisitor } from './visitor.mjs'

const passed = process.argv.slice(2)
const built = passed.includes('--built')
const map = passed.includes('--map')
const field = passed.includes('--field')
if ([built, map, field].filter(Boolean).length > 1) throw Error('Run --map, --built and --field separately.')
const args = passed.filter((arg) => !['--built', '--map', '--field'].includes(arg))
const project = args.some((arg) => arg === '--project' || arg.startsWith('--project=')) ? [] : ['--project=chromium']
const suite = field ? 'indoor-field' : built ? 'indoor-maps-public' : map ? 'indoor-maps' : 'indoor-journeys'
const listen = { host: '127.0.0.1', port: 42173 }
let staging, server
try {
  if (field) {
    const folder = resolve(process.env.PGMAPS_FIELD_EXPORT || join(root, 'apps/mobile/dist'))
    if (!existsSync(join(folder, 'metadata.json'))) throw Error('Export Field first. See docs/indoor-journeys.md.')
    process.env.PGMAPS_INDOOR_FIELD = folder
  } else if (built) {
    process.env.PGMAPS_INDOOR_PUBLIC = '1'
    if (!process.env.PGMAPS_E2E_BASE_URL) {
      if (!existsSync(join(root, 'dist/dev/indoor-maps/index.html'))) throw Error('Run npm run build first.')
      server = await preview({ root, preview: listen })
    }
  } else {
    staging = mkdtempSync(join(tmpdir(), 'pgmaps-indoor-'))
    writeVisitor(() => join(staging, 'build/campus'))
    process.env.OPENINDOORMAPS_DIR = staging
    if (!process.env.PGMAPS_E2E_BASE_URL) {
      process.env.VITE_DATA_HOSTS_LOCAL = '1'
      server = await createServer({
        root,
        // A null watch option is lost when Vite merges the repo's ignore rules.
        // The test server has a fixed input and needn't traverse the vendored tiles.
        server: { ...listen, watch: { ignored: () => true }, hmr: false, ws: false },
      })
      await server.listen()
    }
  }
  if (server) process.env.PGMAPS_E2E_BASE_URL = server.resolvedUrls.local[0]
  const run = spawn(
    process.execPath,
    [
      createRequire(import.meta.url).resolve('@playwright/test/cli'),
      'test',
      '--config=playwright.indoor.config.ts',
      'tests/e2e/' + suite + '.spec.ts',
      ...project,
      '--reporter=line',
      ...args,
    ],
    { cwd: root, stdio: 'inherit' },
  )
  const [code] = await once(run, 'exit')
  process.exitCode = code ?? 1
} finally {
  await server?.close()
  if (staging) rmSync(staging, { recursive: true, force: true })
}
