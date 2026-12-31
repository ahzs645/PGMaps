/**
 * All that stands outdoors on campus, for the first-person view: the closed buildings, what stands round them and the
 * ground, from the same drawings and lists as the map. No DOM and no map.
 */
import { gunzipSync } from 'fflate'
import { fitCampus, original } from '../alignment'
import { bumpThing, isBump } from '../bumpPieces'
import grid from '../campus-ground.json'
import type { CampusMark } from '../campusMarks'
import { closedWith, type Materials } from '../closedBuildings'
import { groundReader } from '../campusGround'
import { curbThings, type CampusCurbs } from '../curbPieces'
import type { WallDoor } from '../exteriorDoors'
import { fenceThing, type FencedArea } from '../fencePieces'
import { gradedHeight, gradeGrid, readGrade } from '../groundLimits'
import { groundTones, pavingTones, type GroundTones } from '../groundTones'
import { shellVertices, storeyElevation, venueFrame, type Venue } from '../mapFloors'
import { markThings } from '../markThings'
import { lngLat } from '../mercator'
import { standingVertices, walls } from '../outdoorPieces'
import { emptyShell, withOutside } from '../outside'
import { outsideOf, seasonalGroups } from '../outsideGroups'
import { sceneryThings } from '../sceneryPieces'
import { signThing, stands } from '../signPieces'
import type { XY } from '../solids'
import standingGrounds from '../standing-grounds.json'
import { SPORT_SKIRT } from '../sportCentre'
import { thingVertices, type StandingThing } from '../standing'
import { treeThing, type CampusTrees } from '../treePieces'
import { cutGround, type GroundShape } from './cutGround'
import { campusMetres, type Part } from './part'

export interface GroundFiles {
  /** `campus-ground.bin` and `campus-grade.bin`, as they are stored. */
  survey: Uint8Array
  grade: Uint8Array
}
export type Shapes = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { kind: string; name?: string }>

/** How far the survey's nearest reading stands in for one that is missing, in its own cells of 2 m. */
const FILL = 16

/** A cell under a roof takes its nearest reading, so the ground goes on up to a wall. */
function filled(bytes: Uint8Array) {
  const { columns, rows } = grid
  const cells = new Uint16Array(bytes.slice().buffer)
  let edge = [...cells.keys()].filter((i) => cells[i])
  for (let ring = 0; ring < FILL; ring++) {
    const next: number[] = []
    for (const i of edge)
      for (const j of [i % columns ? i - 1 : -1, (i + 1) % columns ? i + 1 : -1, i - columns, i + columns])
        if (j >= 0 && j < columns * rows && !cells[j]) {
          cells[j] = cells[i]
          next.push(j)
        }
    edge = next
  }
  return new Uint8Array(cells.buffer)
}

/** The frame of the main drawing, in which all of the first-person view stands. */
export const mainFrame = venueFrame('main', fitCampus(original))
export const metres = campusMetres(mainFrame)
export const placeOf = (x: number, z: number): XY =>
  lngLat([mainFrame.origin[0] + x * mainFrame.metre, mainFrame.origin[1] + z * mainFrame.metre])

/** The survey's north-west and south-east corners, x and z. */
export const groundBox = [
  metres.at([grid.west, grid.north]),
  metres.at([grid.west + grid.columns * grid.step[0], grid.north - grid.rows * grid.step[1]]),
] as const

const cellOf = (x: number, z: number) => {
  const [lng, lat] = placeOf(x, z)
  return [
    Math.floor((lng - gradeGrid.west) / gradeGrid.step[0]),
    Math.floor((gradeGrid.north - lat) / gradeGrid.step[1]),
  ]
}

/** Metres from a wall's middle to where the survey no longer mixes its foot with its top: its cells are 2 m across. */
const CLEAR = 2.6
/** The ground changes from foot to top this far behind the middle, inside the wall. */
const HIDDEN = 0.45
/** The walls that hold up a hill, by the line of their middle. */
const holding = walls.map(({ at: [lng, lat], toward, back, tops }) => {
  const from = metres.at([lng, lat])
  const turn = (toward * Math.PI) / 180
  const north = 1 / 111250
  const ahead = metres.at([
    lng + (Math.sin(turn) * north) / Math.cos((lat * Math.PI) / 180),
    lat + Math.cos(turn) * north,
  ])
  const size = Math.hypot(ahead[0] - from[0], ahead[1] - from[1])
  const along: XY = [(ahead[0] - from[0]) / size, (ahead[1] - from[1]) / size]
  const front: XY = [-along[1], along[0]]
  return {
    along,
    front,
    from: [from[0] - front[0] * back, from[1] - front[1] * back] as XY,
    length: tops.at(-1)![0],
  }
})
/** A place beside such a wall, moved out from it on its own side. */
function clearOfWalls(place: XY): XY {
  const [x, z] = metres.at(place)
  for (const { from, along, front, length } of holding) {
    const [dx, dz] = [x - from[0], z - from[1]]
    const far = dx * along[0] + dz * along[1]
    const out = dx * front[0] + dz * front[1]
    if (far < 0 || far > length || Math.abs(out) > CLEAR) continue
    const move = (out > -HIDDEN ? CLEAR : -CLEAR) - out
    return placeOf(x + front[0] * move, z + front[1] * move)
  }
  return place
}

/** The height of the ground at a place, shaped to the buildings as the map draws it. NaN past the survey. */
export function walkGround({ survey, grade }: GroundFiles) {
  const plain = groundReader(grid, filled(survey))
  const limits = readGrade(grade)
  const at = (spot: XY) => {
    const place = clearOfWalls(spot)
    const height = plain(place)
    return height === null ? NaN : gradedHeight(limits, place[0], place[1], height)
  }
  return {
    at,
    /** Whether a wall stands or a building set a limit to it within a square, `size` metres across to the south-east. */
    shaped: (x: number, z: number, size: number) => {
      const beside = ({ from, along, length }: (typeof holding)[number]) =>
        Math.hypot(x + size / 2 - from[0] - (along[0] * length) / 2, z + size / 2 - from[1] - (along[1] * length) / 2) <
        length / 2 + CLEAR + size
      if (holding.some(beside)) return true
      const [i, j] = cellOf(x - 0.5, z - 0.5)
      const [k, l] = cellOf(x + size + 0.5, z + size + 0.5)
      for (let row = Math.max(0, j); row <= Math.min(gradeGrid.rows - 1, l); row++)
        for (let column = Math.max(0, i); column <= Math.min(gradeGrid.columns - 1, k); column++) {
          const cell = row * gradeGrid.columns + column
          if (limits.low[cell] || limits.high[cell]) return true
        }
      return false
    },
  }
}
export type WalkGround = ReturnType<typeof walkGround>

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
/** The kinds of `campus-roads.json` whose colour has another name. */
const toneOf: Record<string, keyof GroundTones> = { road: 'asphalt', parking: 'asphalt', crossing: 'bar', white: 'bar' }
/** The colour of a kind of ground, with those of `groundPaint.ts`. */
export function groundColour(kind: string, look: 'simple' | 'real', dark = false) {
  const theme = dark ? 'dark' : 'light'
  const paving = pavingTones[theme]
  const laid: Record<string, string> = {
    // The map's are pale, for names to be read on them. From eye level they would look dry.
    ...(look === 'real' &&
      !dark && {
        ...{ grass: '#93ad62', woods: '#7c935c', garden: '#8aa55f', bed: '#7d9555' },
        ...{ gravel: '#aaa494', track: '#a89d85' },
        ...{ road: '#8f8d8a', parking: '#8f8d8a', asphalt: '#949289' },
      }),
    ...paving,
    ...{ pavers16: paving.pavers, 'pavers-15': paving.pavers, pavers0: paving.grey },
    ...{ yellow: dark ? '#a98f3c' : '#e2bd4b', joint: dark ? '#4b4842' : '#948e81' },
  }
  return laid[kind] ?? groundTones[look][theme][toneOf[kind] ?? (kind as keyof GroundTones)]
}

/** The ground, a part for each kind that it is made of. */
export function groundParts(
  ground: WalkGround,
  shapes: Shapes,
  look: 'simple' | 'real',
  dark = false,
  /** Of `groundPaint.ts`. */
  paint: readonly GroundShape[] = [],
): Part[] {
  const own = shapes.features.flatMap(({ geometry, properties: { kind } }): GroundShape[] =>
    (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).map((rings) => ({
      kind,
      rings: rings.map((ring) => ring.map(metres.at)),
    })),
  )
  const [a, b] = groundBox
  const { positions, kinds } = cutGround({
    shapes: [...own, ...paint],
    height: (x, z) => ground.at(placeOf(x, z)),
    shaped: ground.shaped,
    box: [a[0] + 2, b[0] - 2, a[1] + 2, b[1] - 2],
  })
  const counts = new Map<string, number>()
  for (const kind of kinds) counts.set(kind, (counts.get(kind) ?? 0) + 1)
  return [...counts].map(([kind, count]) => {
    const colour = rgb(groundColour(kind, look, dark))
    const part = {
      id: 'ground-' + kind,
      ground: kind,
      positions: new Float32Array(9 * count),
      colours: new Float32Array(9 * count),
    }
    let at = 0
    kinds.forEach((other, i) => {
      if (other !== kind) return
      part.positions.set(positions.subarray(9 * i, 9 * i + 9), at)
      at += 9
    })
    for (let i = 0; i < part.colours.length; i++) part.colours[i] = colour[i % 3]
    return part
  })
}
/** The same as one part. */
export function groundPart(...input: Parameters<typeof groundParts>): Part {
  const parts = groundParts(...input)
  const all = (list: Float32Array[]) => {
    const out = new Float32Array(list.reduce((sum, { length }) => sum + length, 0))
    let at = 0
    for (const one of list) {
      out.set(one, at)
      at += one.length
    }
    return out
  }
  return { id: 'ground', positions: all(parts.map((p) => p.positions)), colours: all(parts.map((p) => p.colours)) }
}

/** The closed buildings, the small ones round them, and everything the map stands on the ground. */
export function standingParts(
  ground: WalkGround,
  {
    doors,
    materials,
    marks = [],
    fences = [],
    curbs,
    trees,
    signs = true,
  }: {
    doors: readonly WallDoor[]
    /** With them, the buildings are in their real materials. */
    materials?: Materials
    marks?: readonly CampusMark[]
    fences?: readonly FencedArea[]
    curbs?: CampusCurbs
    trees?: CampusTrees
    signs?: boolean
  },
  dark = false,
): Part[] {
  const look = materials ? 'real' : 'simple'
  const closed = closedWith(JSON.stringify(doors), materials)
  const parts: Part[] = []
  const venues: Record<Venue, { base: number; foot: number }> = {
    main: { base: grid.floor1, foot: storeyElevation('B') - 2 },
    '11': { base: storeyElevation('11-1'), foot: storeyElevation('11-1') - 2 },
    '14': { base: storeyElevation('14-1'), foot: storeyElevation('14-1') - SPORT_SKIRT },
  }
  const shell = (
    id: string,
    drawing: Parameters<typeof shellVertices>[0],
    venue: Venue,
    from: { base: number; foot: number },
    more?: Pick<Part, 'months' | 'passed'>,
  ) => {
    const frame = venueFrame(venue, fitCampus(original))
    const vertices = shellVertices(drawing, frame, dark, from)
    const surface =
      materials && 'surface' in drawing
        ? materials.paintMaterials(vertices, drawing as never, dark, from.foot - from.base)
        : undefined
    parts.push({
      ...metres.part(id, vertices, frame),
      ...(surface && { surface: { values: surface.values, table: surface.table } }),
      ...more,
    })
  }
  for (const venue of ['main', '11', '14'] as const)
    shell('building-' + venue, (materials && closed.real?.[venue]) || closed.simple[venue], venue, venues[venue])
  const site = withOutside(emptyShell(), outsideOf('site'), look)
  shell('site', materials?.dressShell(site, 'main') ?? site, 'main', venues.main)
  for (const group of seasonalGroups) {
    const own = withOutside(emptyShell(), [group], look)
    shell('season-' + group.id, materials?.dressShell(own, 'main') ?? own, 'main', venues.main, {
      months: group.months,
      passed: true,
    })
  }
  parts.push(metres.part('outdoor', standingVertices(mainFrame, dark, standingGrounds, 0.3), mainFrame))
  const things = (id: string, list: readonly StandingThing[]) => {
    const heights = list
      .flatMap(({ places }) => places)
      .map((place) => ground.at([...place]))
      .map((height) => (Number.isNaN(height) ? undefined : height))
    if (list.length) parts.push(metres.part(id, thingVertices(mainFrame, dark, list, heights, 0.3), mainFrame))
  }
  things('things', [
    ...markThings(marks, look),
    ...sceneryThings(look),
    ...(signs ? [...marks.filter(stands).map(signThing), ...fences.map(fenceThing)] : []),
  ])
  things('curbs', [
    ...(curbs?.curbs.flatMap((curb) => curbThings(curb, look, dark)) ?? []),
    ...marks.filter(isBump).map((mark) => bumpThing(mark, look, dark)),
  ])
  if (trees)
    things(
      'trees',
      trees.trees.map((tree) => treeThing(tree, look)),
    )
  return parts
}
/** For what is stored zipped. */
export const unzipped = (bytes: Uint8Array) => gunzipSync(bytes)
