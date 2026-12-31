// The campus for another screen, such as a Dashbo kiosk: the packaged visitor, the page's own trip planner with
// its rules and data, every public place with its key, and the logos. One archive and its receipt.
//   npm run indoor:venue -- <folder>      writes venue.zip and venue-source.json there
// The same commit always gives the same bytes. See "A venue package for other screens" in docs/indoor-maps.md.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { strFromU8, strToU8, zipSync } from 'fflate'
import { archive, digest, pin, root, visitorFiles } from './visitor.mjs'

const indoor = join(root, 'src/pages/dev-indoor-maps')
const json = (path) => JSON.parse(readFileSync(join(indoor, path), 'utf8'))

const plugin = {
  name: 'pgmaps',
  setup(b) {
    b.onResolve({ filter: /\?raw$/ }, ({ path, resolveDir }) => ({
      path: resolve(resolveDir, path.slice(0, -4)),
      namespace: 'raw',
    }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, ({ path }) => ({ contents: readFileSync(path), loader: 'text' }))
  },
}
const bundle = async (entry, minify) => {
  const { outputFiles } = await build({
    entryPoints: [join(indoor, entry)],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2023',
    minify,
    legalComments: 'none',
    // Some names here differ from another file's only by a capital, which esbuild takes for the same one.
    resolveExtensions: ['.ts', '.tsx', '.js', '.json'],
    loader: { '.bin': 'binary' },
    alias: { '@': join(root, 'src'), '@pgmaps/geo-toolkit': join(root, 'packages/geo-toolkit/src') },
    plugins: [plugin],
  })
  return outputFiles[0].contents
}

const route = 'clearRoute(){'
/**
 * Lets whoever mounts the visitor show a walk that it did not work out itself, as GeoToolkit's own `drawRoute`
 * does. The packaged visitor is older than that, so the same method is added to its text, in the names its own
 * `directions` uses there. Any other text stops the package.
 */
export function withDrawRoute(source) {
  if (source.includes('drawRoute(')) return source
  const own =
    /show\(e,t\)\{let r=e===void 0\?void 0:u\[e\];(\w+)\.follow\(r&&t\),\1\.setRoute\(c\),(\w+)\(\(r&&t\?\.floor\)\?\?(\w+)\.floorOf\(r\?\.levelId\?\?c\.nodes\[0\]\.levelId\)\),r&&\1\.focusStep\(r,t\)\}/g
  const found = [...source.matchAll(own)]
  if (found.length !== 1 || source.split(route).length !== 2) throw Error('The visitor has changed. Check drawRoute.')
  return source.replace(route, () => `drawRoute(c,u){return{${found[0][0]}}},` + route)
}

/**
 * Lets whoever mounts the visitor say which way is up, as GeoToolkit's own `setBearing` and a guide's `bearing` do:
 * for a screen that stays where it is, the way somebody looking at it faces. The visitor is pinned by its digest, so
 * these are its exact words. Any other text stops the package.
 */
const bearing = [
  // The scene keeps the way it is turned, and the drawing's own way, which depends on the shape of the screen.
  // It moves as it does between the plan and 3D: a walk being followed is framed again.
  [
    'let{initial:n,onStatus:a,onSelect:o,onBuilding:s,layout:c=`docked`,',
    'let turn,own=0,turnBack=()=>{m.move({target:_.target.clone(),zoom:v.zoom,tilt:_.getPolarAngle(),azimuth:turn??own},0),I===`follow`?Fe(300):je(300)};$&',
  ],
  [
    'i=(n>r*1.1?t.bearing?.landscape:t.bearing?.portrait)??0;R=',
    'i=(own=(n>r*1.1?t.bearing?.landscape:t.bearing?.portrait)??0,turn??own);R=',
  ],
  // A step has its own way at the top, unless its guide names another.
  ['top:n=0,bottom:r=0,ms:i=600}){', 'top:n=0,bottom:r=0,ms:i=600,bearing:up}){'],
  ['s=Math.hypot(o.x,o.z)>1?', 's=up!==void 0?-up*Math.PI/180:Math.hypot(o.x,o.z)>1?'],
  [
    'm.setPlan(be,.76),N&&(!I&&v.zoom<=R*1.01?Me(300):I===`follow`?Fe(300):je(300))}},',
    '$&setBearing(e){turn=e===void 0?void 0:-e*Math.PI/180,N&&!(de&&ue)&&(!I&&v.zoom<=R*1.01?Me(300):turnBack())},',
  ],
  // After a walk it goes back to that, and not to the way of its last step.
  ['(Be=new Set,m.setPlan(be,.76))', '(Be=new Set,m.setPlan(be,.76),turnBack())'],
  ['setPlan:m.setPlan,', '$&setBearing:m.setBearing,'],
]
export function withBearing(source) {
  if (source.includes('setBearing')) return source
  return bearing.reduce((text, [from, to]) => {
    if (text.split(from).length !== 2) throw Error('The visitor has changed. Check setBearing.')
    return text.replace(from, () => to.replace('$&', () => from))
  }, source)
}

export async function packVenue() {
  const { revision, sha256 } = JSON.parse(readFileSync(pin, 'utf8'))
  const visitor = visitorFiles(readFileSync(archive), sha256)
  const work = mkdtempSync(join(tmpdir(), 'pgmaps-venue-'))
  try {
    writeFileSync(join(work, 'campus.mjs'), visitor['campus.js'])
    writeFileSync(join(work, 'list.mjs'), await bundle('venue/list.ts', false))
    const load = (name) => import(pathToFileURL(join(work, name)).href)
    const { campus } = await load('campus.mjs')
    const { venueList } = await load('list.mjs')
    const worker = strFromU8(visitor[Object.keys(visitor).find((name) => name.startsWith('assets/route.worker-'))])
    const venue = venueList(campus, worker, sha256)

    const files = { ...visitor, 'campus.js': strToU8(withBearing(withDrawRoute(strFromU8(visitor['campus.js'])))) }
    files['venue.js'] = await bundle('venue/open.ts', true)
    files['venue.json'] = strToU8(JSON.stringify(venue) + '\n')
    const sources = json('logos/sources.json')
    const logos = [...new Set(venue.places.flatMap((place) => place.logo ?? []))].sort()
    const drawn = {}
    for (const name of logos) {
      const kinds = ['svg', 'webp', 'png']
      const kind = kinds.find((ext) => {
        try {
          files[`logos/${name}.${ext}`] = readFileSync(join(indoor, 'logos', `${name}.${ext}`))
          return true
        } catch {
          return false
        }
      })
      if (!kind) throw Error('No logo called ' + name)
      drawn[name] = { file: `logos/${name}.${kind}`, source: sources[name] }
    }
    files['LICENSE-PGMaps'] = readFileSync(join(root, 'LICENSE'))
    files['LICENSE-GeoToolkit'] = readFileSync(join(root, 'packages/geo-toolkit/LICENSE'))
    const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)))
    const bytes = zipSync(sorted, { level: 9, mtime: new Date(2000, 0, 1) })
    return {
      bytes,
      venue,
      receipt: {
        format: venue.format,
        version: venue.version,
        sha256: digest(bytes),
        visitor: { revision, sha256 },
        network: campus.manifest.revision,
        logos: drawn,
      },
    }
  } finally {
    rmSync(work, { recursive: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const to = resolve(process.argv[2] ?? 'build/venue')
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  const { bytes, venue, receipt } = await packVenue()
  mkdirSync(to, { recursive: true })
  writeFileSync(join(to, 'venue.zip'), bytes)
  // Which commit it is of. One with changes beside it says so, since nobody else can make that package again.
  const pgmaps =
    git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--', 'src/pages', 'scripts') ? '-changed' : '')
  writeFileSync(join(to, 'venue-source.json'), JSON.stringify({ pgmaps, ...receipt }, null, 2) + '\n')
  process.stdout.write(
    `${venue.places.length} places, ${venue.climbs.length} lifts, stairs and ramps, ${(bytes.length / 1e6).toFixed(1)} MB\n`,
  )
}
