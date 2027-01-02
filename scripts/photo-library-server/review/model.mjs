/**
 * Writes what `look.py` needs to hold photos against the indoor campus model without a browser:
 *
 *   node scripts/photo-library-server/review/model.mjs <folder outside the repository> [--floor outdoors,1,2,3] [--photos id,…] [--no-pictures]
 *
 *   cameras.json   each placed flat photo on these floors as the page itself sees it: `M` takes the drawing's metres (x, height over
 *                  Floor 1, z, 1) to the camera, `K` takes that to shares of the picture, with the shift of the lens in it
 *   floor-1.f32    the triangles that the walk draws with that floor open, nine numbers each, in the same metres
 *   floor-1.rgb    their colours, and floor-1.json their parts and materials
 *   pictures/      the photos, 480 pixels, as the server keeps them. Not with `--no-pictures`: link the folder of another run there
 *
 * `outdoors` is the closed buildings with what `outside/` adds. Its parts are named after what `outside/` calls them,
 * the residences and the power plant too. The ground, trees and lamps are not in it. `14-1`, `14-2` and `14-3` are the
 * levels of the Northern Sport Centre, and `11-1` and `11-2` those of the lab, in the same metres.
 *
 * With `--cameras <file>`, a file as `photo-corrections move` takes, it writes only `moved.json` into that folder: those photos as they
 * would stand after the move, for `look.py … --cameras <folder>/moved.json`.
 *
 * For `place.py`, which finds a photo that has no camera: `--full id,…` also fetches these photos in full into `full/`, and `--solved` turns
 * what `place.py` worked out into `solved-moves.json`, as `photo-corrections move` takes it. Each needs its `text` before it is sent.
 *
 * The model is the one of this checkout, edits and all. It reads from the photo server and never writes to it.
 */
/* global fetch */
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync, unzipSync } from 'fflate'
import { createServer } from 'vite'
import { inRepository } from '../corrections.mjs'

const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const PAGE = '/src/pages/dev-indoor-maps/'
const file = (name) => readFileSync(path.join(REPOSITORY, PAGE, name))
const json = (name) => JSON.parse(file(name))
/** Pictures asked for at the same time. */
const AT_ONCE = 8

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    floor: { type: 'string', default: '1' },
    photos: { type: 'string' },
    cameras: { type: 'string' },
    full: { type: 'string' },
    solved: { type: 'boolean', default: false },
    'no-pictures': { type: 'boolean', default: false },
  },
})
const [folder] = positionals
if (!folder) throw Error('Name a folder to write to.')
if (inRepository(folder)) throw Error('Choose a folder outside the repository: photos never go into it.')
try {
  process.loadEnvFile(path.join(REPOSITORY, '.env.local'))
} catch {
  // The address can be in the environment as well.
}
const server = process.env.PHOTO_SERVER_NAME
if (!server) throw Error('Name the photo server as PHOTO_SERVER_NAME in .env.local.')
const base = `${/^https?:/.test(server) ? server.replace(/\/$/, '') : `https://${server}`}/photo-library/unbc/`
const ask = async (to) => {
  const answer = await fetch(base + to)
  if (!answer.ok) throw Error(`${to}: ${answer.status}`)
  return answer
}
const floors = values.floor.split(',')
await mkdir(folder, { recursive: true })

const vite = await createServer({
  root: REPOSITORY,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  resolve: {
    alias: {
      '@pgmaps/geo-toolkit': path.join(REPOSITORY, 'packages/geo-toolkit/src'),
      '@': path.join(REPOSITORY, 'src'),
    },
  },
})
try {
  const load = (name) => vite.ssrLoadModule(name.startsWith('/') ? name : PAGE + name)
  const [frames, storeys] = await Promise.all(['walk/venueFrames.ts', 'walk/storeys.ts'].map(load))
  const zero = storeys.zeroOf('1')

  const { photos } = await (await ask('records')).json()
  if (values.solved) {
    const ENDS = '.solved.json'
    const answers = readdirSync(path.join(folder, 'full')).filter((name) => name.endsWith(ENDS))
    const solved = Object.fromEntries(
      answers.map((name) => [
        name.slice(0, -ENDS.length),
        JSON.parse(readFileSync(path.join(folder, 'full', name), 'utf8')),
      ]),
    )
    const moves = await movesOf(solved, photos, load, frames, zero)
    await writeFile(path.join(folder, 'solved-moves.json'), JSON.stringify(moves, null, 1))
    console.log(`${moves.length} cameras in solved-moves.json`)
  } else if (values.cameras) {
    const moves = new Map(JSON.parse(readFileSync(values.cameras, 'utf8')).map((move) => [move.id, move]))
    const list = photos.flatMap((photo) => {
      const move = moves.get(photo.id)
      return move ? [{ ...photo, camera: move.camera, level: move.level ?? photo.level }] : []
    })
    await writeFile(path.join(folder, 'moved.json'), JSON.stringify(await camerasOf(list, load, frames, zero)))
    console.log(`${list.length} of ${moves.size} cameras`)
  } else {
    const named = values.photos?.split(',')
    const list = photos.filter(
      ({ id, camera, pano, level }) =>
        camera &&
        !pano &&
        floors.includes(level ?? 'outdoors') &&
        (!named || named.some((start) => id.startsWith(start))),
    )
    await writeFile(path.join(folder, 'cameras.json'), JSON.stringify(await camerasOf(list, load, frames, zero)))
    console.log(`${list.length} photos`)
    await Promise.all([
      ...floors.map((floor) =>
        floor === 'outdoors' ? outdoors(load, frames, zero) : model(floor, load, frames, zero),
      ),
      ...(values['no-pictures'] ? [] : [pictures(list)]),
      ...(values.full ? [inFull(values.full.split(','), photos)] : []),
    ])
  }
} finally {
  await vite.close()
}

async function camerasOf(list, load, frames, zero) {
  const [{ cameraFromEye }, { spot }, { lineView }, { surfaceCamera }] = await Promise.all(
    ['campusPhoto.ts', 'campusShot.ts', 'photos/closer/lineLook.ts', '/src/lib/photoMatching/surfaceProjection.ts'].map(load), // prettier-ignore
  )
  const none = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
  return Object.fromEntries(
    list.map((photo) => {
      const { id, name, camera, level, check, how, fix, taken, width, height } = photo
      const view = lineView(cameraFromEye({ width, height, exif: none }, spot(camera), camera))
      const { pixel, transform } = surfaceCamera(view)
      const to = (x, up, z) => {
        const [east, south] = frames.campusSpot('main', [x, z])
        return transform(east, up + zero, south)
      }
      // Straight all the way, so four points tell it.
      const [o, x, y, z] = [to(0, 0, 0), to(1, 0, 0), to(0, 1, 0), to(0, 0, 1)]
      const M = [0, 1, 2].map((i) => [x[i] - o[i], y[i] - o[i], z[i] - o[i], o[i]])
      const [middle, right, down] = [pixel([0, 0, 1]), pixel([1, 0, 1]), pixel([0, 1, 1])]
      const [w, h] = [view.pose.width, view.pose.height]
      const K = [middle[0] / w, (right[0] - middle[0]) / w, middle[1] / h, (down[1] - middle[1]) / h]
      return [id, { name, level, check, how, taken, asked: !!fix, width, height, M, K }]
    }),
  )
}

/** The same way back: the longitude, latitude and angles of cameras that are known in the drawing's metres. */
async function movesOf(solved, photos, load, frames, zero) {
  const degrees = (radians) => (radians * 180) / Math.PI
  const anglesOf = ([right, , ahead]) => {
    const bearing = Math.atan2(ahead[0], -ahead[2])
    const level = [Math.cos(bearing), 0, Math.sin(bearing)]
    const over = [0, 1, 2].map((i) => level[(i + 1) % 3] * ahead[(i + 2) % 3] - level[(i + 2) % 3] * ahead[(i + 1) % 3])
    // The rows of `M` have a fourth number, which is not part of the direction.
    const dot = (a, b) => b.reduce((sum, n, i) => sum + n * a[i], 0)
    return [bearing, Math.asin(ahead[1]), Math.atan2(dot(right, over), dot(right, level))].map(degrees)
  }
  const eyeOf = (M) => [0, 1, 2].map((i) => -M.reduce((sum, row) => sum + row[i] * row[3], 0))
  const moves = []
  for (const [id, { eye, turn, hfov, level, mirrored }] of Object.entries(solved)) {
    const photo = photos.find((one) => one.id === id)
    if (!photo || mirrored) {
      console.log(`Left out: ${id}, ${photo ? 'a mirrored picture' : 'not in the library'}`)
      continue
    }
    const [bearing, pitch, roll] = anglesOf(turn)
    const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: zero, bearing, pitch, roll, hfov }
    // The page's own arithmetic says where such a camera stands; what is missing is put right until nothing is.
    for (let round = 0; round < 6; round++) {
      const { M } = (await camerasOf([{ ...photo, camera }], load, frames, zero))[id]
      const [at, [b, p, r]] = [eyeOf(M), anglesOf(M)]
      const [x, up, z] = eye.map((n, i) => n - at[i])
      const [[ox, oz], [tx, tz]] = [[0, 0], [x, z]].map((spot) => frames.campusSpot('main', spot)) // prettier-ignore
      camera.lng += (tx - ox) / (111_320 * Math.cos((camera.lat * Math.PI) / 180))
      camera.lat -= (tz - oz) / 111_320
      camera.altitudeMeters += up
      camera.bearing += ((bearing - b + 540) % 360) - 180
      camera.pitch += pitch - p
      camera.roll += roll - r
      if (round === 5 && !(Math.hypot(x, up, z) < 0.05)) throw Error(`${id}: ${Math.hypot(x, up, z).toFixed(2)} m off`)
    }
    camera.bearing = (camera.bearing + 360) % 360
    const short = (n, to) => Number(n.toFixed(to))
    for (const [key, n] of Object.entries(camera)) camera[key] = short(n, key === 'lng' || key === 'lat' ? 7 : 2)
    moves.push({ id, name: photo.name, camera, level, how: 'Points paired with the model', text: '' })
  }
  return moves
}

/** Photos as they were put in the library, for `place.py`. */
async function inFull(starts, photos) {
  await mkdir(path.join(folder, 'full'), { recursive: true })
  for (const start of starts) {
    const found = photos.filter(({ id, name }) => id.startsWith(start) || name === start)
    if (found.length !== 1) throw Error(`${found.length || 'No'} photos are ${start}.`)
    const [{ id, name, width, height }] = found
    await writeFile(path.join(folder, 'full', id), Buffer.from(await (await ask(`files/${id}`)).arrayBuffer()))
    await writeFile(path.join(folder, 'full', `${id}.json`), JSON.stringify({ name, width, height }))
    console.log(`${id.slice(0, 8)} ${name}`)
  }
}

/** The floors of the main buildings as the page loads them. */
function mainFloors(areas, toolkit) {
  const tiles = unzipSync(new Uint8Array(readFileSync(path.join(REPOSITORY, 'scripts/indoor-maps/visitor.zip'))), {
    filter: ({ name }) => /^assets\/[1-4B]-.*\.bin$/.test(name),
  })
  return Object.fromEntries(
    ['B', '1', '2', '3', '4'].map((name) => {
      const tile = tiles[Object.keys(tiles).find((entry) => entry.startsWith(`assets/${name}-`))]
      const details = areas.readDetails(
        new Uint8Array(file(`floor-details-${name}.bin`)),
        createHash('sha256').update(tile).digest('hex'),
      )
      return [name, { ...toolkit.decodeOpenIndoorDrawing(gunzipSync(tile)), details }]
    }),
  )
}
/** The levels of the Northern Sport Centre (14-1 to 14-3) and the Forestry Laboratory (11-1, 11-2). */
function facilityLevels({ readFacilityFloors }) {
  const { buildings } = readFacilityFloors(json('facility-cells.json'))
  return Object.fromEntries(buildings.flatMap(({ floors: all }) => all.map((level) => [level.id, level])))
}

async function model(floor, load, frames, zero) {
  const [areas, toolkit, materials, closedBuildings, walking, indoors, visitorFloors, { palette }, { venueOf }] =
    await Promise.all(
      ['roomAreas.ts', '/packages/geo-toolkit/src/indoor/index.ts', 'buildingMaterials.ts', 'closedBuildings.ts', 'walking.ts', 'walk/indoors.ts', 'visitorFloors.ts', 'indoorPalette.ts', 'mapFloors.ts'].map(load), // prettier-ignore
    )
  const network = walking.createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json'))
  const doors = closedBuildings.floorDoors(network)
  const venue = venueOf(floor)
  const drawings = venue === 'main' ? mainFloors(areas, toolkit) : facilityLevels(visitorFloors)
  const closed = closedBuildings.closedFaces(doors, materials, venue)
  const parts = indoors.indoorParts({
    ...{ floor, drawings, closed, doors: JSON.parse(doors), inner: json('room-windows.json') },
  })
  const words = ['', ...Object.keys(palette)]
  const [at, colours, facts] = [[], [], { part: [], material: [], names: [], materials: words }]
  for (const { id, positions, colours: tint, surface } of parts) {
    facts.names.push(id)
    for (let i = 0; i < positions.length; i += 9) {
      for (const k of [0, 3, 6]) {
        const [x, z] = frames.drawnSpot('main', [positions[i + k], positions[i + k + 2]])
        at.push(x, positions[i + k + 1] - zero, z)
      }
      colours.push(tint?.[i] ?? 0.8, tint?.[i + 1] ?? 0.8, tint?.[i + 2] ?? 0.8)
      facts.part.push(facts.names.length - 1)
      facts.material.push(surface ? Math.round(surface.values[i + 2]) : 0)
    }
  }
  await keep(floor, at, colours, facts)
}

async function outdoors(load, frames, zero) {
  const [closedBuildings, materials, walking, outside, { storeyElevation }] = await Promise.all(
    ['closedBuildings.ts', 'buildingMaterials.ts', 'walking.ts', 'outside.ts', 'mapFloors.ts'].map(load),
  )
  const doors = closedBuildings.closedDoors(
    walking.createWalking(json('trails.json'), json('campus-paths.json'), json('approaches.json')),
  )
  const names = ['the drawing', 'outside/', 'Enhanced Forestry Laboratory', 'Northern Sport Centre']
  const [at, colours, facts] = [[], [], { part: [], material: [], names, materials: [] }]
  const put = (corners, name, part, own = materials.materialColour(name, false)) => {
    if (!facts.materials.includes(name)) facts.materials.push(name)
    at.push(...corners.flat())
    colours.push(...own)
    facts.part.push(part)
    facts.material.push(facts.materials.indexOf(name))
  }
  // The laboratory and the Sport Centre are drawn in metres of their own, over their lowest floor.
  for (const [venue, name] of [
    ['main', 0],
    ['11', 2],
    ['14', 3],
  ]) {
    // prettier-ignore
    const { positions, indices, colors, material, own } = closedBuildings.closedFaces(doors, materials, venue)
    const up = venue === 'main' ? 0 : storeyElevation(`${venue}-1`) - zero
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [...indices.slice(i, i + 3)].map((k) => {
        const [x, h, z] = positions.slice(k * 3, k * 3 + 3)
        const [east, south] = venue === 'main' ? [x, z] : frames.drawnSpot('main', frames.campusSpot(venue, [x, z]))
        return [east, h + up, south]
      })
      // The floors of these two, which show from nowhere outdoors, have a colour and no material.
      const of = material(indices[i])
      const tint = of ? undefined : [0, 1, 2].map((k) => colors[indices[i] * 3 + k] / 255)
      put(corners, of || 'floor', indices[i] >= (own?.first ?? Infinity) ? 1 : name, tint)
    }
  }
  // What stands by itself on the site.
  for (const name of readdirSync(path.join(REPOSITORY, PAGE, 'outside'))) {
    for (const group of (json(`outside/${name}`).groups ?? []).filter(({ on }) => on === 'site')) {
      for (const part of group.parts) {
        // `look.py` leaves out what is called glass, which is for the glass indoors.
        names.push(`${group.id}: ${part.what}`.replace(/glass/gi, 'glazing'))
        for (const { corners, material: of } of outside.outsideFaces(part, 'real')) {
          const spots = corners.map(([t, u, h]) => {
            const [x, z] = outside.toPlan(group, [t, u])
            return [x, h, z]
          })
          for (let i = 2; i < spots.length; i++) put([spots[0], spots[i - 1], spots[i]], of, names.length - 1)
        }
      }
    }
  }
  await keep('outdoors', at, colours, facts)
}

async function keep(floor, at, colours, facts) {
  const out = (end, bytes) => writeFile(path.join(folder, `floor-${floor}.${end}`), bytes)
  await out('f32', Buffer.from(Float32Array.from(at).buffer))
  await out('rgb', Buffer.from(Float32Array.from(colours).buffer))
  await out('json', JSON.stringify(facts))
  console.log(`Floor ${floor}: ${at.length / 9} triangles in ${facts.names.length} parts`)
}

async function pictures(list) {
  await mkdir(path.join(folder, 'pictures'), { recursive: true })
  const wanted = list.filter(({ id }) => !existsSync(path.join(folder, 'pictures', `${id}.webp`)))
  const next = async () => {
    for (let photo = wanted.pop(); photo; photo = wanted.pop()) {
      const bytes = Buffer.from(await (await ask(`pictures/${photo.id}`)).arrayBuffer())
      await writeFile(path.join(folder, 'pictures', `${photo.id}.webp`), bytes)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
}
