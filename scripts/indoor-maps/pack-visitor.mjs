// Run after npm run build:campus in the clean sibling OpenIndoorMaps checkout.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { archive, digest, pin, root, visitorFiles } from './visitor.mjs'

const source = resolve(root, process.env.OPENINDOORMAPS_DIR || '../openindoormaps')
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim()
if (git('status', '--porcelain')) throw Error('Commit OpenIndoorMaps changes before packaging')
const revision = git('rev-parse', 'HEAD')
const build = join(source, 'build/campus')
const moduleBytes = readFileSync(join(build, 'campus.js'))
const files = { 'campus.js': moduleBytes }
for (const name of readdirSync(join(build, 'assets')).sort()) {
  const path = 'assets/' + name
  if (moduleBytes.includes(path)) files[path] = readFileSync(join(build, path))
}
const licenses = [
  'LICENSE',
  'app/indoor-project/vendor/geo-toolkit/LICENSE',
  'app/indoor-project/vendor/geo-toolkit/NOTICE-OpenIndoorMaps.md',
  ...['three', 'fflate', '@noble/hashes', 'react', 'lucide-react', 'earcut'].map(
    (name) => 'node_modules/' + name + '/LICENSE',
  ),
]
files['NOTICE.txt'] = strToU8(
  [
    'OpenIndoorMaps UNBC visitor · https://github.com/ahzs645/openindoormaps/tree/' + revision,
    ...licenses.map((path) => path + '\n' + readFileSync(join(source, path), 'utf8')),
  ].join('\n\n'),
)
const bytes = zipSync(files, { level: 9, mtime: new Date(2000, 0, 1) })
const sha256 = digest(bytes)
visitorFiles(bytes, sha256)
writeFileSync(archive, bytes)
writeFileSync(pin, JSON.stringify({ revision, sha256 }, null, 2) + '\n')
console.log('Packaged UNBC visitor', revision, sha256, Object.keys(files))
