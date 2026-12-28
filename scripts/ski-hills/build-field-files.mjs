// The files PGMaps Field loads for a ski hill (docs/ski-hills.md, Ski Hills in PGMaps Field): written to
// public/data/ski-hills by the site's prebuild and never committed. A file's name carries its hash, and index.json
// says which files make up each hill, so a phone reads one hill's files as one set and checks every byte.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { elevationArchive, readLand } from './elevation-archive.mjs'

const root = resolve(import.meta.dirname, '../..')
/** Raise it when an app already in use could not read the files. It then keeps to its saved copies. */
const FORMAT = 1
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))

/** Every file of one hill but its elevation archive, by the name the app asks for. */
export function hillSources(id, folder, pin = json('apps/mobile/src/ski/packages.json')) {
  const read = (path) => readFileSync(join(root, path))
  const data = 'src/pages/dev-ski-hills/data/' + id
  const files = { 'map.json': read(data + '.json') }
  if (existsSync(join(root, data + '-report.json'))) files['report.json'] = read(data + '-report.json')
  files['trees.bin'] = read(data + '-trees.bin')
  files['cover-day.webp'] = read('apps/mobile/assets/ski/cover-' + id + '.webp')
  files['cover-night.webp'] = read('apps/mobile/assets/ski/cover-' + id + '-night.webp')
  for (const [name, { sha256 }] of Object.entries(pin.packages[folder])) {
    const bytes = read('vendor/hart-ski-hill/public/hills/' + folder + '/' + name)
    if (sha(bytes) !== sha256) throw Error('Hill data has changed. Check ski-packages.mjs for ' + name)
    files['ride/' + name] = bytes
  }
  return files
}

export async function buildFieldFiles(output = join(root, 'public/data/ski-hills')) {
  const pin = json('apps/mobile/src/ski/packages.json')
  const hills = {}
  for (const [id, { package: folder }] of Object.entries(json('scripts/ski-hills/hills.json'))) {
    mkdirSync(join(output, id), { recursive: true })
    const sources = hillSources(id, folder, pin)
    const files = {}
    const keep = new Set()
    const place = (name, file, bytes) => {
      keep.add(file)
      if (!existsSync(join(output, id, file))) writeFileSync(join(output, id, file), bytes)
      files[name] = { path: id + '/' + file, bytes: bytes.length, sha256: sha(bytes) }
    }
    for (const [name, bytes] of Object.entries(sources))
      place(name, sha(bytes).slice(0, 12) + '-' + basename(name), bytes)
    // The archive takes seconds to make, so it is named by what it is made from and kept until that changes.
    const land = readFileSync(join(root, 'src/pages/dev-ski-hills/data', id + '-land.bin'))
    const made = [readFileSync(join(import.meta.dirname, 'elevation-archive.mjs')), land]
    const ride = Object.fromEntries(
      Object.entries(sources).flatMap(([name, bytes]) => (name.startsWith('ride/') ? [[name.slice(5), bytes]] : [])),
    )
    for (const name of ['hill.json', 'terrain.bin', 'surroundings.bin']) made.push(ride[name])
    const archive = sha(Buffer.concat(made)).slice(0, 12) + '-elevation.pmtiles'
    const kept = join(output, id, archive)
    place(
      'elevation.pmtiles',
      archive,
      existsSync(kept) ? readFileSync(kept) : await elevationArchive(ride, readLand(land)),
    )
    for (const file of readdirSync(join(output, id))) if (!keep.has(file)) rmSync(join(output, id, file))
    const version = sha(JSON.stringify(Object.entries(files).map(([name, file]) => [name, file.sha256]))).slice(0, 12)
    hills[id] = { version, files }
  }
  writeFileSync(join(output, 'index.json'), JSON.stringify({ format: FORMAT, hills }))
  return hills
}

if (import.meta.filename === resolve(process.argv[1] ?? ''))
  for (const [id, { version, files }] of Object.entries(await buildFieldFiles())) {
    const bytes = Object.values(files).reduce((sum, file) => sum + file.bytes, 0)
    console.log(`${id} ${version}: ${Object.keys(files).length} files, ${(bytes / 1e6).toFixed(1)} MB`)
  }
