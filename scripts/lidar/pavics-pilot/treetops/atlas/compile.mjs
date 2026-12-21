// Build the December 2026 Prince George snapshot. Only data comes from the run folder.
// The viewer, its source notes and its grid are versioned together with these inputs.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const hashes = {
  'pg-forest.bin.gz': '1cc7074b9e2649f149c01eee0750e47bc197b558ab3b03803ba071644099e3a5',
  'base.gz': 'eb887e5a9a134253b4dd3e2d776f4da3deb4ddd41e0053a7b30f3980e03e450b',
  'held_out.csv': '1ee9539d30ed0cdeb944da7b1f7565cfc380a60d59064c25f88434b555a392cd',
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

// This pinned CSV uses unquoted fields. Its key is the zero-based flat raster
// cell, never the crown ID, point-row index, or City inventory ID.
export function joinTrial(forest, csv) {
  const offset = 4 + forest.readUInt32LE()
  const { n, park } = JSON.parse(forest.subarray(4, offset))
  if (!Number.isSafeInteger(n) || n < 1 || offset + 14 * n !== forest.length) throw Error('Invalid point columns')
  const [header, ...lines] = csv.trim().split(/\r?\n/)
  const fields = header.split(',')
  const keys = [
    'apex_cell',
    'reference',
    'all_lidar',
    'linear',
    'plus_season',
    'lightgbm_conifer',
    'confidence',
    'decision',
  ]
  if (keys.some((key) => !fields.includes(key)) || csv.includes('"')) throw Error('Unexpected trial format')
  const cells = new Map()
  for (const line of lines) {
    const values = line.split(',')
    const [cell, ...prediction] = keys.map((key) => values[fields.indexOf(key)])
    if (values.length !== fields.length || !/^\d+$/.test(cell) || cells.has(+cell))
      throw Error('Invalid or duplicate trial cell')
    cells.set(+cell, prediction)
  }
  const names = new Map()
  for (const [, , row, , , latin] of park) {
    if (row === -1) continue
    if (!Number.isInteger(row) || row < 0 || row >= n || names.has(row)) throw Error('Invalid City link')
    names.set(row, latin)
  }
  const trial = []
  let flat = 0
  for (let i = 0; i < n; i++) {
    flat += forest.readUInt32LE(offset + 4 * i)
    if (!names.has(i)) continue
    const p = cells.get(flat)
    if (!p) continue
    const [reference, trees, linear, season, conifer, score, decision] = p
    if (names.get(i) !== reference) throw Error('Reference disagrees with City link at cell ' + flat)
    trial.push([
      i,
      { trees, linear, season, group: conifer === 'True' ? 'Conifer' : 'Broadleaf', score: +score, decision },
    ])
    cells.delete(flat)
  }
  if (cells.size) throw Error('Trial cells without a matching City peak')
  return trial
}

export function compile(folder, output) {
  const start = performance.now()
  if (!/\.html$/i.test(output)) throw Error('Choose a new .html file')
  function input(name) {
    const bytes = readFileSync(join(folder, name))
    if (sha(bytes) !== hashes[name]) throw Error('Wrong snapshot or damaged input: ' + name)
    return bytes
  }
  const forest = input('pg-forest.bin.gz')
  const base = input('base.gz')
  const trial = joinTrial(gunzipSync(forest), input('held_out.csv').toString('utf8'))
  if (trial.length !== 1421) throw Error('Incomplete trial')
  const dist = dirname(createRequire(import.meta.url).resolve('proj4'))
  const read = (path) => readFileSync(path, 'utf8')
  const src = (name) => read(new URL(name, import.meta.url))
  const proj = '/*' + read(join(dist, '..', 'LICENSE.md')) + '*/\n' + read(join(dist, 'proj4.js'))
  const tokens = {
    '/*__PROJ__*/': proj,
    '/*__APP__*/': src('viewer.js'),
    __STREETS__: base.toString('base64'),
    __TREES__: forest.toString('base64'),
    __TRIAL__: JSON.stringify(trial).replaceAll('<', '\\u003c'),
  }
  let html = src('template.html')
  for (const [key, value] of Object.entries(tokens)) {
    if (html.indexOf(key) < 0 || html.indexOf(key) !== html.lastIndexOf(key)) throw Error('Bad template slot ' + key)
    html = html.replace(key, () => value)
  }
  writeFileSync(output, html, { flag: 'wx', mode: 0o600 })
  return {
    output,
    trialRows: trial.length,
    bytes: Buffer.byteLength(html),
    sha256: sha(html),
    elapsedMs: Math.round(performance.now() - start),
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length !== 4) throw Error('Usage: node compile.mjs INPUT_DIRECTORY NEW_OUTPUT.html')
  console.log(JSON.stringify(compile(...process.argv.slice(2))))
}
