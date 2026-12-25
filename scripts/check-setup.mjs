// Read-only. A checkout can run the normal web and Field checks without private datasets.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const exists = (file) => existsSync(resolve(root, file))
const read = (file) => readFileSync(resolve(root, file), 'utf8')
function problem(what, command) {
  console.error('Missing ' + what + '. Run ' + command + '.')
  process.exitCode = 1
}
const major = Number(read('.nvmrc').trim())
if (Number(process.versions.node.split('.')[0]) < major) problem('Node ' + major + ' or newer', 'nvm use')
const worldgen = 'vendor/threejs-worldgen'
const missing = [...read('.gitmodules').matchAll(/^\s*path\s*=\s*(\S+)/gm)]
  .map((m) => m[1])
  .filter((dir) => dir !== worldgen && !exists(dir + '/.git'))
if (missing.length) problem('submodules ' + missing.join(', '), 'git submodule update --init --recursive')
if (!exists(worldgen + '/.git'))
  console.log('Optional Worldgen renderer is absent. For web or desktop run npm run worldgen:checkout.')
for (const [file, cmd] of [
  ['node_modules/vite/package.json', 'npm ci'],
  ['apps/mobile/node_modules/expo/package.json', 'npm --prefix apps/mobile ci'],
  ['apps/mobile/node_modules/react-native/package.json', 'npm --prefix apps/mobile ci'],
]) {
  if (!exists(file)) problem(file, cmd)
}
if (!process.exitCode) {
  const result = spawnSync(process.execPath, ['apps/mobile/scripts/check-shared-paths.mjs'], {
    cwd: root,
    stdio: 'inherit',
  })
  if (result.status !== 0) process.exitCode = 1
}
const bc = 'vendor/bcdatamapper/datascrapers/bc/'
const optional = [
  ['Early Learning', exists(bc + 'early-learning/cache/products/latest.json') ? 'local release' : 'districts only'],
  [
    'Remediation',
    exists(bc + 'environmental-remediation/cache/map-manifest.json') ? 'local manifest' : 'published snapshot',
  ],
  [
    'Carrier archives',
    ['telus', 'bell', 'rogers']
      .filter((id) =>
        ['.vite/pgmaps-network/', 'vendor/bcdatamapper/datascrapers/network/'].some((base) =>
          exists(base + id + '/output/tiles'),
        ),
      )
      .join(', ') || 'none staged',
  ],
]
for (const [name, status] of optional) console.log(name + ' — ' + status)
if (!process.exitCode)
  console.log(
    'Checkout, dependency entry points and shared paths passed. Optional data above reflects local files only.',
  )
