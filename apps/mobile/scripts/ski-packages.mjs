// Run from a checkout with the game's published public/hills files. No game code is downloaded at run time.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const game = resolve(import.meta.dirname, '../../../vendor/hart-ski-hill')
const git = (...args) => execFileSync('git', args, { cwd: game, encoding: 'utf8' }).trim()
const target = resolve(import.meta.dirname, '../src/ski/packages.json')
const revision = git('log', '-1', '--format=%H', '--', 'public/hills')
const packages = {}
const credits = {}
for (const path of git('ls-tree', '-r', '--name-only', revision, 'public/hills').split('\n')) {
  const parts = /^public\/hills\/([a-z0-9-]+)\/([a-z0-9-]+\.(?:json|geojson|bin))$/.exec(path)
  if (!parts) continue
  const [, folder, name] = parts
  const data = readFileSync(resolve(game, path))
  if (git('hash-object', path) !== git('rev-parse', revision + ':' + path)) throw Error('Unpublished data in ' + path)
  const files = (packages[folder] ??= {})
  files[name] = { bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  if (name === 'hill.json') {
    const sources = JSON.parse(data.toString('utf8')).attribution
    if (!sources.some((s) => s.id === 'osm') || sources.some((s) => !s.url.startsWith('https://')))
      throw Error('Check the hill credits in ' + path)
    credits[folder] = sources
  }
}
writeFileSync(target, JSON.stringify({ revision, packages, credits }, null, 2) + '\n')
