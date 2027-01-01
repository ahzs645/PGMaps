import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { describeWalk } from '@/pages/dev-indoor-maps/visitorTrip'
import type { Campus, Visitor } from '@/pages/dev-indoor-maps/campus'
import { entranceThreshold, minimumHallway, reviewEntrances } from '@/pages/dev-indoor-maps/entrances'
import { fitCampus, original } from '@/pages/dev-indoor-maps/alignment'
import { searchCampus } from '@/pages/dev-indoor-maps/campusJourney'
import { outdoorRoute } from '@/pages/dev-indoor-maps/outdoorVisibility'
import { floorMesh } from '@/pages/dev-indoor-maps/floorMesh'
import { pointed } from '@/pages/dev-indoor-maps/floorOverlay'
import { storeyElevation } from '@/pages/dev-indoor-maps/mapFloors'
import { floorMatrix } from '../src/indoor/meshCamera'
import { floorPick, nearbyRooms, routeBadges } from '../src/indoor/floorInteractions'
import { drawingColours, drawnColour } from '@/pages/dev-indoor-maps/presentation'
import { groundReader, networkSlopes, STEEPEST_WALKED } from '@/pages/dev-indoor-maps/campusGround'
import grid from '@/pages/dev-indoor-maps/campus-ground.json'
import { facilityPlace } from '@/pages/dev-indoor-maps/facilityRoutes'
import { remainingStop, returnWalk } from '@/pages/dev-indoor-maps/routeHelp'
import { resumeInstruction } from '@/pages/dev-indoor-maps/instructionLink'
import { readRoute, routeParams } from '@/pages/dev-indoor-maps/routeLink'
import { indoorPhoneLink, readIndoorLink } from '@/lib/mapApps/links'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import { checkWalk, campusData, itinerary, loadCampus, located, openLink, solve } from '../src/indoor/campus'
import {
  floorGroups,
  instructionLink,
  levelTitle,
  matchesCampus,
  slopeChart,
  stepAngle,
  stepView,
  type RouteInput,
} from '../src/indoor/model'
import {
  indoorEntry,
  isIndoorDefault,
  miniDefault,
  readDefaultMap,
  readRecentMaps,
  shownRecents,
  withRecent,
} from '../src/indoor/catalogue'
import { EMPTY_STATE, parseAppState, serializeAppState } from '../src/storage/state'
import {
  floorScene,
  nativeFloor,
  nativeRoute,
  numberedRoom,
  visitorDrawing,
  visitorNumbers,
} from '../src/indoor/nativeFloor'
import { journeyFloors } from '@/pages/dev-indoor-maps/tripShape'
import { findModelRooms, placeDescription } from '@/pages/dev-indoor-maps/modelNumbers'
import { searchMapPlaces } from '@/pages/dev-indoor-maps/placeSearch'
import { levels, type FacilityLevel } from '@/pages/dev-indoor-maps/facilityRoutes'
import { floors, isMainFloor } from '../src/indoor/model'
import { visitorModule } from '../src/indoor/visitor'
import { campusOffices } from '../src/indoor/offices'
import { campusMarks } from '../src/indoor/marks'
import { campusWalks } from '../src/indoor/walks'
import { leavingChoices } from '../src/indoor/leaving'
import { campusStats, readStatsPacket } from '@/pages/dev-indoor-maps/campusStats'
import { plainMarks } from '@/pages/dev-indoor-maps/campusMarks'
import { campus as network, room, view as packagedView, worker } from '@/pages/dev-indoor-maps/visitorNetwork.testing'

it('keeps the UNBC worker scripts local and all six verified drawings readable on a Release file origin', () => {
  const archive = readFileSync(new URL('../../../scripts/indoor-maps/visitor.zip', import.meta.url))
  const scripts: string[] = []
  const { source } = visitorModule(
    archive,
    (_, mime) => {
      scripts.push(mime)
      return 'blob:local/' + scripts.length
    },
    'file:',
  )
  expect(scripts).toEqual(['text/javascript', 'text/javascript'])
  const drawings = [...source.matchAll(/data:application\/octet-stream;base64,([\w+/=]+)/g)]
  expect(drawings).toHaveLength(6)
  const hash = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
  const files = Object.entries(unzipSync(archive)).filter(([name]) => name.endsWith('.bin'))
  expect(drawings.map(([, bytes]) => hash(Buffer.from(bytes, 'base64'))).sort()).toEqual(
    files.map(([, data]) => hash(data)).sort(),
  )
})

describe('the floor popover', () => {
  const names = (view: Parameters<typeof floorGroups>[0]) =>
    floorGroups(view).map((g) => [g.title, ...g.floors.map((f) => levelTitle(f.level) + (f.selected ? '*' : ''))])

  it('lists the building on show, highest floor first, and the main building from outdoors', () => {
    const main = ['Main building', 'Floor 4', 'Floor 3', 'Floor 2', 'Floor 1', 'Basement']
    expect(names({ mode: '3d', level: '2' })).toEqual([main.map((n) => (n === 'Floor 2' ? n + '*' : n))])
    expect(names({ mode: 'plan', level: '14-1' })).toEqual([['Northern Sport Centre', 'Upper', 'Main', 'Lower*']])
    expect(names({ mode: 'campus', level: '14-1' })).toEqual([main])
  })

  it('lists only the floors a trip crosses, with the step that reaches each', () => {
    const steps = [
      { message: 'a', level: '1' },
      { message: 'b', level: '2' },
      { message: 'c' },
      { message: 'd', level: '14-2' },
      { message: 'e', level: '14-2' },
    ] as const
    const trip = { steps: [...steps], guide: [], notices: [], warnings: [], distance: '', extent: [], link: '' }
    expect(floorGroups({ mode: '3d', level: '1', trip }).map((g) => g.floors.map((f) => [f.level, f.step]))).toEqual([
      [
        ['2', 1],
        ['1', 0],
      ],
      [['14-2', 3]],
    ])
  })
})

describe('UNBC visitor in Field', () => {
  let campus: ReturnType<typeof loadCampus>
  let drawings: Record<string, Uint8Array>
  const signal = new AbortController().signal
  // These tests use the real directory and walking graph. Only a campus
  // hallway request needs a mounted WebGL visitor and its route worker.
  const view = {
    directions: () => {
      throw Error('Unexpected hallway request')
    },
  } as unknown as Visitor
  beforeAll(async () => {
    const archive = readFileSync(new URL('../../../scripts/indoor-maps/visitor.zip', import.meta.url))
    expect(createHash('sha256').update(archive).digest('hex')).toBe(pin.sha256)
    const assets: string[] = []
    const assetsBundle = visitorModule(archive, (bytes, mime) => {
      expect(bytes.length).toBeGreaterThan(0)
      assets.push(mime)
      return 'blob:local/' + assets.length
    })
    const { source, notices, routeWorker } = assetsBundle
    drawings = assetsBundle.drawings
    expect(routeWorker).toMatch(/^blob:local/)
    expect(assets.filter((m) => m === 'text/javascript')).toHaveLength(2)
    expect(assets.filter((m) => m === 'application/octet-stream')).toHaveLength(6)
    expect(source).not.toContain('assets/')
    expect(notices.length).toBeGreaterThan(0)
    const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
    const module = (await import(/* @vite-ignore */ url)) as { campus: Campus }
    campus = loadCampus(module.campus)
  })

  it('opens the campus catalogue from the signed outline without starting WebGL', () => {
    const data = campusData(campus, visitorDrawing(drawings.campus))
    expect(data.buildings.map((b) => b.id)).toEqual(expect.arrayContaining(['07', '14', '11', 'P01']))
    expect(data.buildings.find((b) => b.id === '07')?.floors).toContain('1')
    const roofs = data.paths.features.filter((f) => f.properties?.kind === 'roof')
    expect(roofs.length).toBeGreaterThan(1)
    expect(roofs.every((f) => f.geometry.type === 'MultiPolygon' && f.geometry.coordinates.length > 0)).toBe(true)
    const facilities = data.paths.features.filter((f) => f.properties?.kind === 'building' && f.properties.height)
    expect(facilities.map((f) => f.properties?.height)).toEqual([15.09, 7.12])
  })

  it('assigns the same floor to a Field outdoor line and its tap target', () => {
    const { features } = campusData(campus, visitorDrawing(drawings.campus)).paths
    for (const [trail, level] of [
      ['W17', 1],
      ['W26', 2],
      ['W27', 2],
      ['W25', 3],
    ] as const) {
      const edge = campus.network.walks.edges.find((e) => e.sourceRoute === trail)!
      const at = campus.network.point(edge.to)
      const target = features.find((f) => f.properties?.edge === edge.id)
      const strokes = features.filter(
        (f) => f.properties?.kind === 'walk' && f.geometry.type === 'LineString' && f.geometry.coordinates.includes(at),
      )
      expect(target?.properties?.level, trail).toBe(level)
      expect(
        strokes.some((f) => f.properties?.level === level),
        trail,
      ).toBe(true)
    }
  })

  it.each([
    ['05-003', '05-143', 'lift'],
    ['05-010', '05-130', 'lift'],
    ['09-104', '09-218-1', 'lift'],
    ['05-S001', '05-143', 'stairs'],
    ['05-S003', '05-S103', 'stairs'],
    ['09-S101', '09-S201', 'stairs'],
    ['09-S102', '09-S202', 'stairs'],
  ] as const)('connects %s and %s by %s on separate native levels', async (number, upper, move) => {
    const from = located(numberedRoom(campus, 'B', number)!)
    const to = located(numberedRoom(campus, '1', upper)!)
    const input: RouteInput = { from, to, profile: move === 'lift' ? 'nosteps' : 'walk', outside: false, lift: false }
    const trip = await solve(campus, view, input, signal)
    const reverse = await solve(campus, view, { ...input, from: to, to: from }, signal)
    const forward = nativeRoute(await journeyFloors(trip, undefined, signal))
    const back = nativeRoute(await journeyFloors(reverse, undefined, signal))
    expect(forward.lines.map((l) => l.level)).toEqual(['B', '1'])
    expect(forward.steps[1]?.arrival?.level).toBe('1')
    expect(back.steps[1]?.arrival?.level).toBe('B')
    expect(back.lines).toEqual([...forward.lines].reverse().map((l) => ({ ...l, path: [...l.path].reverse() })))
    const route = itinerary(trip, input)
    expect(route.guide[1].move).toBe(move)
    expect(route.warnings.join(' ')).toMatch(/permission/)
    expect(readRoute(campus, route.link)?.from.name).toBe(number)
    const results = searchMapPlaces(campus, number.replace('-', ' '))
    if (move === 'stairs') expect(results.map((r) => r.name)).not.toContain(number)
    else expect(results[0].name).toBe(number)
    await expect(solve(campus, view, { ...input, profile: 'strict' }, signal)).rejects.toThrow(/verified/)
  })

  it('uses the basement corridor within 09 and the upper floor between Library lobbies', async () => {
    const at = (id: string) => located(numberedRoom(campus, 'B', id)!)
    const input: RouteInput = { from: at('09-117'), to: at('09-104'), profile: 'walk', outside: false, lift: false }
    const same = await solve(campus, view, input, signal)
    expect(same.steps.map((s) => s.floor)).toEqual(['B'])
    // The lower door faces away from the main corridor. Go around the shaft via the east door.
    expect(same.metres).toBeCloseTo(4.14 + 5.75 + 4.14, 2)
    const directions = vi.fn(async () => ({
      metres: 55,
      line: [],
      steps: [{ floor: '1' as const, message: 'Follow the corridor' }],
      warnings: [],
      show: vi.fn(),
    }))
    const across = await solve(
      campus,
      { directions },
      { ...input, profile: 'nosteps', from: at('05-003'), to: at('05-010') },
      signal,
    )
    expect(directions).toHaveBeenCalledWith(
      numberedRoom(campus, '1', '05-143')!.key,
      numberedRoom(campus, '1', '05-130')!.key,
      'nosteps',
      signal,
    )
    expect(across.steps.filter((s) => s.arrival).map((s) => s.arrival?.storey)).toEqual(['1', 'B'])
    expect(across.steps.filter((s) => s.message.includes('stairs'))).toHaveLength(0)
    expect(across.metres).toBeGreaterThan(55)
  })

  it('keeps lower room numbers, unverified lifts and the existing basement together in Field', () => {
    const bytes = readFileSync(new URL('../../../src/pages/dev-indoor-maps/floor-details-B.bin', import.meta.url))
    const scene = floorScene(campus, 'B', drawings, bytes)
    const map = nativeFloor(scene)
    expect(scene.lifts.filter((l) => l.uncertain)).toHaveLength(3)
    for (const id of ['05', '09', '10']) {
      expect(campus.manifest.buildings?.find((b) => b.id === id)?.floors).toContain('B')
      expect(Object.keys(map.anchors).some((n) => n.startsWith(id + '-'))).toBe(true)
    }
    expect(numberedRoom(campus, 'B', '05-007')).toBeUndefined()
    expect(map.anchors['05-007']).toBeDefined()
    expect(searchMapPlaces(campus, 'Library lower').some((p) => p.name === '05-010')).toBe(true)
  })

  it('keeps native split levels, individual stair treads, doors and optional theatre geometry', () => {
    const bytes = readFileSync(new URL('../../../src/pages/dev-indoor-maps/floor-details-1.bin', import.meta.url))
    const scene = floorScene(campus, '1', drawings, bytes)
    const flat = nativeFloor(scene)
    const stepped = nativeFloor(scene, true)
    const features = (JSON.parse(flat.source) as GeoJSON.FeatureCollection).features
    const heights = (colour: string) =>
      new Set(features.filter((f) => f.properties?.colour === colour).map((f) => f.properties?.height))
    expect(heights(drawingColours.wallTop).size).toBeGreaterThan(1)
    expect(heights(drawingColours.walkway).size).toBeGreaterThan(1)
    expect(heights(drawingColours.treads).size).toBeGreaterThan(50)
    expect(heights(drawingColours.opening).size).toBeGreaterThan(0)
    expect(stepped.source).not.toBe(flat.source)
    expect(stepped.source.length).toBeLessThan(2_000_000)
    expect(stepped.anchors).toEqual(flat.anchors)
    expect(stepped.bounds).toEqual(flat.bounds)
    const room = (id: string) => ({ properties: { kind: 'room', id } })
    const at = (x: number, z: number) => {
      const point: GeoJSON.Point = { type: 'Point', coordinates: scene.frame.at(x, z) }
      return features.filter(
        ({ geometry }) =>
          (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') && booleanPointInPolygon(point, geometry),
      )
    }
    const office = scene.frame.at(28.395, -3.655)
    expect(floorPick(flat, at(28.395, -3.655), office)).toBe('07-116')
    expect(at(58.416, 126.38).some((f) => f.properties?.kind === 'wall')).toBe(true)
    expect(at(56.35, 126.95).some((f) => f.properties?.kind === 'wall')).toBe(false)
    // The first 04 lift stop belongs to the raised slab, with a clear lobby.
    expect(at(-30.98, -19.533).some((f) => f.properties?.kind === 'wall')).toBe(true)
    expect(at(-28.013, -17.977).some((f) => f.properties?.kind === 'wall')).toBe(false)
    expect(at(53.507, 18.175).some((f) => f.properties?.kind === 'wall')).toBe(true)
    expect(at(51.201, 16.393).some((f) => f.properties?.kind === 'wall')).toBe(false)
    // The plain wall in place of the 07-750 post, where its corner stood, and the adjacent double door.
    expect(at(12.2, 11.45).some((f) => f.properties?.kind === 'wall')).toBe(true)
    expect(at(11.918, 11.817).some((f) => f.properties?.kind === 'wall')).toBe(false)
    expect(at(12.446, 12.748).some((f) => f.properties?.kind === 'wall')).toBe(false)
    expect(at(12.446, 12.748).some((f) => f.properties?.colour === drawingColours.opening)).toBe(true)
    expect(
      at(38.4, -65.1).some((f) => f.properties?.colour === drawingColours.stairs && f.properties.height === 4),
    ).toBe(true)
    for (const [x, z] of [
      [20.86, -56.32],
      [21.5, -54.19],
      [34.08, -60.17],
      [34.7, -58.04],
      [36.972, -85.697],
      [45.942, -89.181],
      [54.437, -78.695],
      [38.655, -74.106],
      [5.608, 91.126],
      [-7.613, 45.686],
    ]) {
      expect(at(x, z).some((f) => f.properties?.colour === drawingColours.opening)).toBe(true)
    }
    const point = flat.anchors['07-253']
    expect(floorPick(flat, [room('07-252'), room('07-253')], point)).toBe('07-253')
    expect(floorPick(flat, [room('07-253'), { properties: { kind: 'label', id: '07-252' } }], point)).toBe('07-252')
    const [id, unlisted] = Object.entries(flat.unlisted)[0]
    expect(floorPick(flat, [room(id)], unlisted.at)).toBe(id)
    expect(numberedRoom(campus, '1', id)).toBeUndefined()
    const near = nearbyRooms(flat, { lines: [{ level: '1', path: [point] }], thresholds: [], steps: [] })
    expect(near).toContain('07-253')
    expect(near).not.toContain('10-1000')
  })

  it('uses the shared cutaway matrix for drawing, room taps and transfer labels after camera motion', () => {
    const bytes = readFileSync(new URL('../../../src/pages/dev-indoor-maps/floor-details-1.bin', import.meta.url))
    const scene = floorScene(campus, '1', drawings, bytes)
    const layer = floorMesh(scene, () => ({ clientWidth: 393, clientHeight: 852 }))
    // Record the draw calls without a GPU. The buffers, projection and hit tests
    // are the same ones as in the packaged document.
    const draw = vi.fn()
    const gl = new Proxy(
      { getProgramParameter: () => true, drawElements: draw },
      {
        get: (target, name) => Reflect.get(target, name) ?? (() => ({})),
      },
    ) as unknown as WebGL2RenderingContext
    const book = scene.labels.find((label) => label.id === '07-240')!
    expect(layer.project(book.at, 393, 852)).toBeNull()
    layer.upload(gl)
    for (const bearing of [0, 42, -107]) {
      const matrix = floorMatrix(
        { center: scene.frame.at(20, 96), pitch: 42, bearing, zoom: 19, pixelRatio: 1, anchor: [205, 437] },
        393,
        852,
      )
      layer.draw(gl, matrix, -storeyElevation('1'), 1, { theatre: 'flat', gates: 1 })
      const [x, y] = layer.project(book.at, 393, 852)!
      const floors = [{ scene, layer }]
      const box = { x0: x - 8, x1: x + 8, y0: y - 8, y1: y + 8 }
      expect(pointed([], floors, { x, y })).toMatchObject({ room: '07-240', storey: '1' })
      expect(pointed([{ box, drawn: true, hit: { go: '2' } }], floors, { x, y })).toEqual({ go: '2' })
      expect(pointed([{ box, drawn: false, hit: { go: '2' } }], floors, { x, y })).toMatchObject({ room: '07-240' })
    }
    expect(draw).toHaveBeenCalled()
    layer.dispose(gl)
    expect(layer.project(book.at, 393, 852)).toBeNull()
  })

  it.each([...floors, ...(Object.keys(levels) as FacilityLevel[])])(
    'draws %s with the web floor geometry, room labels and alignment',
    (level) => {
      const bytes = isMainFloor(level)
        ? readFileSync(new URL('../../../src/pages/dev-indoor-maps/floor-details-' + level + '.bin', import.meta.url))
        : undefined
      const scene = floorScene(campus, level, drawings, bytes)
      const map = nativeFloor(scene)
      const { features } = JSON.parse(map.source) as GeoJSON.FeatureCollection
      const rooms = features.filter((f) => f.properties?.kind === 'room')
      for (const f of features) {
        if (f.geometry.type !== 'MultiPolygon') continue
        expect(
          f.geometry.coordinates.every((polygon) =>
            polygon.every(
              (ring) => ring.length >= 4 && ring[0][0] === ring.at(-1)?.[0] && ring[0][1] === ring.at(-1)?.[1],
            ),
          ),
        ).toBe(true)
      }
      expect(map.source.length).toBeLessThan(2_000_000)
      expect(rooms).toHaveLength(scene.rooms.size)
      const lockers = rooms.filter((r) => r.properties?.lockerRange)
      expect(lockers).toHaveLength(level === '1' ? 27 : 0)
      if (level === '1') {
        const [bank] = findModelRooms(visitorNumbers(campus), 'locker 701')
        const feature = lockers.find((r) => r.properties?.id === bank.number)!
        expect(feature.properties).toMatchObject({
          lockerRange: '697–754',
          building: '07',
          colour: drawingColours.lockers,
          dark: drawnColour(drawingColours.lockers, true),
        })
        const label = features.find((f) => f.properties?.kind === 'label' && f.properties.id === bank.number)
        expect(label?.properties?.text).toBe('Lockers')
        expect(map.titles[bank.number]).toBe('Lockers')
        expect(floorPick(map, [feature], map.anchors[bank.number])).toBe(bank.number)
        expect(numberedRoom(campus, level, bank.number)).toBeUndefined()
      }
      if (level === '4') {
        for (const [id, x, z] of [
          ['10-4076', 0.699, -171.675],
          ['10-4078', -2.159, -161.541],
        ] as const) {
          const area = rooms.find((r) => r.properties?.id === id)!.geometry
          if (area.type !== 'Polygon') throw Error('Missing washroom surface')
          expect(booleanPointInPolygon({ type: 'Point', coordinates: scene.frame.at(x, z) }, area)).toBe(true)
        }
        const wallAt = (x: number, z: number) =>
          features.some(
            ({ geometry, properties }) =>
              properties?.kind === 'wall' &&
              geometry.type === 'MultiPolygon' &&
              booleanPointInPolygon({ type: 'Point', coordinates: scene.frame.at(x, z) }, geometry),
          )
        // The closed wall outline at 08-426 must leave a void in plan.
        expect(wallAt(4.2, -78.74)).toBe(true)
        expect(wallAt(3.778, -80.287)).toBe(false)
        // Stair end wall, doorway, west lift back and washroom vestibule.
        expect(wallAt(-24.24, -143.945)).toBe(true)
        expect(wallAt(-21.49, -150.81)).toBe(false)
        expect(wallAt(3.717, -168.596)).toBe(true)
        expect(wallAt(24.97, -160.95)).toBe(true)
      }
      if (level === '3') {
        const room = rooms.find((f) => f.properties?.id === '06-352')!.geometry
        if (room.type !== 'Polygon') throw Error('Missing 06-352 surface')
        const inside = (x: number, z: number) =>
          booleanPointInPolygon({ type: 'Point', coordinates: scene.frame.at(x, z) }, room)
        expect(inside(-31, 134.2)).toBe(true)
        expect(inside(-27.8, 134.8)).toBe(true)
        expect(inside(-26, 134.8)).toBe(false)
      }
      if (isMainFloor(level)) {
        expect([...Object.keys(map.anchors), ...Object.keys(map.footprints)].filter((id) => id.includes('-S'))).toEqual(
          [],
        )
      }
      if (level === '14-2') {
        expect(rooms.find((r) => r.properties?.id === '14-268')?.properties?.height).toBe(0.6)
        expect(rooms.every((r) => r.properties?.height === 0.6)).toBe(true)
      }
      if (level === '14-1') {
        for (const id of ['14-102', '14-104', '14-142'])
          expect(rooms.find((r) => r.properties?.id === id)?.properties?.height).toBe(0.015)
        expect(rooms.filter((r) => r.properties?.height === 0.6)).toHaveLength(12)
      }
      if (level === '14-3') expect(rooms.every((r) => r.properties?.height === 0.015)).toBe(true)
      expect(features.some((f) => f.properties?.kind === 'wall')).toBe(true)
      expect(features.some((f) => f.properties?.kind === 'surface')).toBe(true)
      expect(Object.keys(map.anchors)).toHaveLength(scene.labels.filter((item) => !item.caption).length)
      expect(map.bounds[0]).toBeGreaterThan(-122.82)
      expect(map.bounds[2]).toBeLessThan(-122.8)
      expect(map.bounds[1]).toBeGreaterThan(53.88)
      expect(map.bounds[3]).toBeLessThan(53.9)
      if (level === '2') {
        for (const id of ['07-212', '07-238'])
          expect(features.some((f) => f.properties?.text === id + '\nUpper entrances' && !f.properties.id)).toBe(true)
        const seating = features.filter(
          (f) => f.properties?.kind === 'surface' && f.properties.colour === drawingColours.rooms.teaching,
        )
        expect(seating).toHaveLength(1)
        expect(seating[0].properties?.dark).toBe(drawnColour(drawingColours.rooms.teaching, true))
        const auditorium = seating[0].geometry
        if (auditorium.type !== 'MultiPolygon') throw Error('Missing Agora theatre surfaces')
        const inside = (x: number, z: number) =>
          booleanPointInPolygon({ type: 'Point', coordinates: scene.frame.at(x, z) }, auditorium)
        expect(inside(-12.68, 53.4)).toBe(true)
        expect(inside(-2.8, 87.35)).toBe(true)
        expect(inside(-8.233, 58.142)).toBe(true)
        expect(inside(-7.131, 82.592)).toBe(true)
        expect(inside(-10.63, 68.32)).toBe(false)
        expect(inside(-12, 63)).toBe(false)
        const stepped = JSON.parse(nativeFloor(scene, true).source) as GeoJSON.FeatureCollection
        for (const colour of ['#f7af52', '#f9bd6a', '#fed58b']) {
          expect(stepped.features.some((f) => f.properties?.colour === colour)).toBe(true)
          expect(features.some((f) => f.properties?.colour === colour)).toBe(false)
        }
      }
      if (level === '1') {
        for (const id of ['05-135C', '05-116'])
          expect(rooms.find((r) => r.properties?.id === id)?.properties?.colour).toBe(drawingColours.rooms.other)
        for (const id of ['07-212', '07-238'])
          expect(rooms.find((r) => r.properties?.id === id)?.properties?.colour).toBe(drawingColours.rooms.teaching)
        expect(map.anchors['04-124']).toBeUndefined()
        expect(map.footprints['04-124']).toBeUndefined()
        expect(map.titles['04-124']).toBeUndefined()
        expect(features.some((f) => f.properties?.text === 'Rotunda' && !f.properties.id)).toBe(true)
        const book = numberedRoom(campus, level, '07-240')!
        expect(book.name).toBe('07-240')
        expect(map.footprints['07-253']).toBe(map.footprints['07-252'])
        expect(map.titles['07-240']).toBe('Bookstore · 07-240')
        expect(map.titles['07-253']).toBe('Printing Office · 07-253')
        expect(map.titles['07-100']).toBe('Entrance / exit · 07-100')
        expect(map.titles['08-156']).toBe('Entrance / exit · 08-156')
        expect(rooms.find((f) => f.properties?.id === '07-751')?.properties?.colour).toBe('#dfb6bd')
        expect(features.some((f) => f.properties?.kind === 'surface' && f.properties.colour === '#dfb6bd')).toBe(true)
        for (const id of ['07-240', '07-253']) {
          const room = rooms.find((r) => r.properties?.id === id)?.properties
          expect(room?.chosen).not.toEqual(room?.colour)
          expect(room?.chosenDark).not.toEqual(room?.dark)
        }
        expect(features.some((f) => f.properties?.text === 'Bookstore')).toBe(true)
        expect(rooms.find((f) => f.properties?.id === '07-240')?.properties?.colour).toBe('#eab9d4')
        expect(numberedRoom(campus, level, 'cell-1')).toBeUndefined()
        expect(() => floorScene(campus, '2', drawings, bytes)).toThrow(/Rebuild/)
      }
    },
  )

  it('finds the two exterior vestibules by purpose and retains their existing indoor keys', () => {
    for (const term of ['vestibule', 'outdoor access', 'exit']) {
      const found = searchMapPlaces(campus, term)
      for (const [i, id] of ['07-100', '08-156'].entries()) {
        const door = campus.directory.pick(id, '1')!
        expect(found[i]).toEqual(door)
        expect(placeDescription(door)).toBe('Vestibule · Exterior entrance and exit')
      }
    }
  })

  it('shares the Printing Office entrance, model numbers and aliases without inventing routes', () => {
    expect(searchMapPlaces(campus, '04-S102')).toEqual([])
    expect(searchMapPlaces(campus, '04-124')).toEqual([])
    expect(searchMapPlaces(campus, '07-301')[0]).toMatchObject({ name: '07-301' })
    const entrance = searchMapPlaces(campus, 'Printing Office')
    expect(entrance).toMatchObject([{ name: '07-252' }])
    const rooms = visitorNumbers(campus)
    const [location] = findModelRooms(rooms, '03-1059')
    expect(location.number).toBe('03-1058')
    expect(placeDescription(location)).toContain('Directions unavailable')
    expect(numberedRoom(campus, location.floor, location.number)).toBeUndefined()
  })

  it('finds the offices, services and people of the web page, each at its room', () => {
    const offices = campusOffices(campus, visitorNumbers(campus), located)
    const named = (query: string) => offices.lookup(query).offices.map((row) => row.name)
    expect(named('coffee')).toEqual(expect.arrayContaining(['Good Earth Coffeehouse', 'Degrees Coffee Co.']))
    const [counselling] = offices.lookup('Counselling').offices
    expect(counselling).toMatchObject({ name: 'Counselling Services', person: false })
    expect(counselling.detail).toContain('05-168')
    const at = counselling.place ?? counselling.location
    expect(at).toBeDefined()
    // The room itself then says who is there.
    expect(offices.here('1/05-168').rows.map((row) => row.name)).toContain('Counselling Services')
    expect(offices.lookup('').offices).toEqual([])
    const kinds = offices.browse()
    expect(kinds.map((kind) => kind.title)).toContain('Library study rooms')
    expect(kinds.every((kind) => kind.rows.length)).toBe(true)
  })
  it('leads to the hallway in front of a bank of lockers, and books a study room', () => {
    const offices = campusOffices(campus, visitorNumbers(campus), located)
    const { way } = offices.here('1/Lockers 697–754')
    expect(way).toMatchObject({ floor: '1', description: 'The hallway in front' })
    // The search says the same, so a locker can also be the start or the end of a trip.
    const [bank] = findModelRooms(visitorNumbers(campus), 'locker 701').map(offices.found)
    expect(bank.way).toEqual(way)
    expect(placeDescription(bank, !!bank.way)).toBe('Building 07')
    const room = offices.here('2/05-243').rows.find((row) => row.booking)
    expect(room?.url).toContain('libcal.com/space/11258')
  })
  const figures = () =>
    campusStats(
      readStatsPacket(
        readFileSync(new URL('../../../src/pages/dev-indoor-maps/campus-stats.bin', import.meta.url)),
        campus.manifest,
      ),
    )
  it('finds the marks of the web page, each on the map, and says where directions to one end', () => {
    const marks = campusMarks(campus, located)
    const [aed] = marks.search('AED')
    expect(aed).toMatchObject({ id: 'aed-07', level: '1', detail: 'Building 07 · Floor 1' })
    expect(Math.abs(aed.place[0] + 122.814) + Math.abs(aed.place[1] - 53.892)).toBeLessThan(0.003)
    // Its own room needs no walking figures. One without a room does.
    expect(marks.measured(aed)).toBe(false)
    expect(marks.here(aed.id)).toMatchObject({ way: { name: '07-207' }, note: 'Directions end at 07-207.' })
    const sport = marks.marks.find((mark) => mark.id === 'aed-14')!
    expect(marks.measured(sport)).toBe(true)
    const stats = figures()
    expect(marks.found(sport, stats).way).toBeDefined()
    expect(marks.here(sport.id, stats).note).toMatch(/^Directions end at .+, about \d+ m from it\.$/)
    // A help phone ends on the closest path. Nobody is led to a muster point.
    const phone = marks.search('help phone')[0]
    expect(marks.found(phone).way).toHaveProperty('coordinate')
    const muster = marks.marks.find((mark) => mark.kind === 'assembly-point')!
    expect(marks.here(muster.id, stats)).toEqual({ rows: [], way: undefined, note: 'Directions never lead here.' })
    // The map leaves the many out until they are asked for.
    const shown = (safety: boolean) => plainMarks(marks.marks, undefined, safety).map((mark) => mark.kind)
    expect(shown(false)).not.toContain('emergency-phone')
    expect(shown(true)).toContain('emergency-phone')
    expect(shown(true)).not.toContain('road-sign')
  })
  it('gives the closest places from a room or a mark, and a colour for the rooms, as the web page does', () => {
    const stats = figures()
    const { marks } = campusMarks(campus, located)
    const walks = campusWalks(campus, stats, visitorNumbers(campus), marks, located)
    const asked = { profile: 'walk' as const, dark: false }
    const rows = walks.closest({ ...asked, place: '1/07-240' })!
    expect(rows.map((row) => row.kind)).toEqual(['washroom', 'exit', 'lift', 'stairs'])
    const own = stats.rooms.find((r) => r.storey === '2' && r.number === '05-243')!
    const [near] = stats.nearest(own, 'washroom', 'walk', 1)!
    const [washroom] = walks.closest({ ...asked, place: '2/05-243' })!
    expect(washroom.title).toContain('Washroom · ' + Math.round(near.metres) + ' m')
    expect(washroom.way).toHaveProperty('coordinate')
    expect(walks.closest({ ...asked, place: 'mark/aed-07' })).toHaveLength(4)
    expect(walks.closest({ ...asked, place: 'mark/help-phone-lot-a-east' })).toBeUndefined()
    expect(walks.closest({ ...asked, place: '1/nowhere' })).toBeUndefined()
    const colours = walks.colours({ ...asked, colour: 'washroom' })!
    expect(colours.rooms.find((r) => r.level === '2')!.colours.length).toBeGreaterThan(50)
    expect(colours.legend[0].label).toMatch(/^Under \d+ m$/)
    // The fills name the rooms the floor draws. The drawing has no outline for a few listed rooms.
    const drawn = nativeFloor(
      floorScene(
        campus,
        '2',
        drawings,
        readFileSync(new URL('../../../src/pages/dev-indoor-maps/floor-details-2.bin', import.meta.url)),
      ),
    )
    const lost = colours.rooms.find((r) => r.level === '2')!.colours.filter(([id]) => !drawn.footprints[id])
    expect(lost.length).toBeLessThan(20)
  })
  it('plans a trip for the time a link asks for, and passes the time back', async () => {
    const [from, to] = [room('07-231'), room('03-3030')].map(located)
    const door = {
      id: 'd',
      name: 'the door by 03-3030',
      at: { room: '03-3030' },
      hours: { week: { mon: [['08:00', '17:00']] as [string, string][] } },
    }
    const at = (time: string) => ({ from, to, profile: 'walk' as const, outside: false, lift: false, at: time })
    const packaged = { worker, rules: { links: [], doors: [door], areas: [] } }
    // Monday in the day, and at night.
    const open = await solve(network, packagedView, at('2027-01-11T10:00'), signal, packaged)
    const shut = await solve(network, packagedView, at('2027-01-11T21:00'), signal, packaged)
    expect(itinerary(shut, at('2027-01-11T21:00')).notices).not.toEqual(itinerary(open, at('2027-01-11T10:00')).notices)
    const { link } = itinerary(open, at('2027-01-11T10:00'))
    expect(new URLSearchParams(link).get('at')).toBe('2027-01-11T10:00')
    const opened = openLink({ ...campus, modelRooms: [] }, readIndoorLink(indoorPhoneLink(link))!)
    expect(opened).toMatchObject({ route: { at: '2027-01-11T10:00' } })
    const choices = leavingChoices('2027-01-11T10:10', new Date('2027-01-10T20:00:00Z'))
    expect(choices.days.slice(0, 2).map((d) => d.label)).toEqual(['Today', 'Mon, Jan 11'])
    expect(choices.times.map((t) => t.value)).toContain('10:10')
  })
  it('uses the same sign, services, accessible entrance choices and handoff as the web page', async () => {
    const here = { ...campus, modelRooms: visitorNumbers(campus) }
    const directory = campusOffices(campus, here.modelRooms, located)
    const clinic = directory.lookup('Medical Clinic').offices[0].place!
    expect(clinic).toMatchObject({ name: '05-161' })
    expect(directory.service(clinic)).toMatchObject({
      details: expect.stringContaining('unconfirmed'),
      destination: 'Medical Clinic · 05-161',
    })
    expect(directory.lookup('bookstore').offices.map((o) => o.name)).not.toContain('UNBC Bookstore')
    expect(directory.lookup('library').offices[0]).toMatchObject({
      name: 'Geoffrey R. Weller Library',
      place: { name: '05-136' },
    })
    expect(directory.lookup('library').roomFirst).toBe(false)
    expect(directory.lookup('bookstore').roomFirst).toBe(true)
    expect(directory.lookup('05-161').roomFirst).toBe(true)
    expect(directory.lookup('7 240').places).toMatchObject([{ name: '07-240' }])
    expect(directory.lookup('04-313')).toMatchObject({
      places: [],
      mapOnly: expect.stringContaining('Directions unavailable'),
    })
    expect(directory.lookup('libary').suggestion).toBe('Library')
    const input: RouteInput = {
      from: campus.network.anchor('P01'),
      to: clinic,
      outside: false,
      lift: false,
      profile: 'walk',
      shelter: true,
    }
    const trip = itinerary(await solve(campus, packagedView, input, signal, { worker }), input)
    expect(trip.overview?.outsideMetres).toBeCloseTo(92.6, 1)
    expect(trip.alternative?.doors).toEqual(['05-165'])
    const link = indoorPhoneLink(
      instructionLink(trip, 2) + '&out=lift:Lift+10+West&out=stairs:07-1&exclude=07-276&out=door:wrong',
    )
    const opened = openLink(here, readIndoorLink(link)!)
    expect(opened).toMatchObject({
      index: 2,
      stepRef: expect.any(String),
      route: { shelter: true, excluded: ['07-276'], closed: [{ lift: 'Lift 10 West' }, { stairs: '07-1' }] },
    })
    const preview = checkWalk(campus, { ...input, to: directory.lookup('07240').places[0] }, '?from=06-201&floor=2')
    expect(preview.input).toMatchObject({ from: { name: '06-201' }, to: { name: '07-240' }, shelter: true })
    expect(describeWalk(await solve(campus, packagedView, preview.input, signal, { worker })).summary).toMatch(
      /^15.0 m/,
    )
    expect(() => checkWalk(campus, input, '?from=06-201&floor=1')).toThrow()
    expect(checkWalk(campus, input, { door: '05-165' }).input.excluded).toEqual(['05-165'])
    expect(input.excluded).toBeUndefined()
  })
  it('keeps a checked washroom stop across Field links and omits completed stops on the way back', async () => {
    const input: RouteInput = {
      from: located(room('07-240')),
      to: located(room('10-1060')),
      profile: 'nosteps',
      outside: false,
      lift: false,
    }
    const preview = checkWalk(campus, input, { washroom: true })
    const stop = await solve(campus, packagedView, preview.input, signal, { worker })
    const trip = itinerary(stop, preview.input)
    const saved = openLink({ ...campus, modelRooms: [] }, readIndoorLink(indoorPhoneLink(instructionLink(trip, 1)))!)
    expect(saved).toMatchObject({ route: { stop: trip.stop!.key, profile: 'nosteps' }, index: 1 })
    if (saved?.type !== 'opened' || !saved.route) throw Error('Trip link did not open.')
    const restored = await solve(campus, packagedView, saved.route, signal, { worker })
    expect(restored.metres).toBe(stop.metres)
    expect(resumeInstruction(itinerary(restored, saved.route).guide, saved.index, saved.stepRef)).toBe(1)
    expect(remainingStop(trip.stop, trip.stop!.index)).toBeUndefined()
    const reversed = { ...saved.route, ...returnWalk(input.from, input.to) }
    expect(reversed.profile).toBe('nosteps')
    const back = await solve(campus, packagedView, reversed, signal, { worker })
    expect(back.stop).toBeUndefined()
    expect(back.steps.some((step) => /Take .*stairs/i.test(step.message))).toBe(false)
  })
  it('represents a personal lift exclusion separately from a posted outage and respects both after reopening', async () => {
    const input: RouteInput = {
      from: located(room('10-2014')),
      to: located(room('10-3012')),
      profile: 'walk',
      outside: false,
      lift: false,
    }
    const regular = itinerary(await solve(campus, packagedView, input, signal, { worker }), input)
    const lift = regular.guide.find((step) => step.lift === 'Lift 10 West')
    expect(lift?.landings?.map((landing) => landing.label)).toEqual(['Floor 2', 'Floor 3'])
    const change = checkWalk(campus, input, { lift: 'Lift 10 West' })
    const trip = itinerary(await solve(campus, packagedView, change.input, signal, { worker }), change.input)
    expect(trip.detour).toContain('You chose to avoid Lift 10 West')
    const link = readIndoorLink(indoorPhoneLink(trip.link))!
    const saved = openLink({ ...campus, modelRooms: [] }, link)
    if (saved?.type !== 'opened' || !saved.route) throw Error('Missing route')
    const reopened = await solve(campus, packagedView, saved.route, signal, { worker })
    expect(reopened.detour).toContain('This link avoids Lift 10 West')
    expect(reopened.metres).toBeCloseTo(127.5, 1)
    expect((await solve(campus, packagedView, input, signal, { worker })).metres).toBeCloseTo(46.6, 1)
  })
  it('reopens a library visit using only validated relative times', () => {
    const controls = 'view=study&studyFor=30&arriveIn=10'
    const query = readIndoorLink(
      indoorPhoneLink(controls + '&accessible=1&large=1&booking=11258&out=lift:West&profile=walk&at=2026-07-24T10:00'),
    )!
    expect(query).toBe(controls)
    expect(openLink({ ...campus, modelRooms: [] }, query)).toEqual({ type: 'openStudy' })
    expect(readIndoorLink(indoorPhoneLink('view=study&studyFor=300&arriveIn=10'))).toBe('view=study')
    expect(readIndoorLink(indoorPhoneLink('view=study&studyFor=45&arriveIn=-5'))).toBe('view=study&studyFor=45')
    expect(readIndoorLink(indoorPhoneLink('from=P01&view=study&studyFor=60'))).toBe('from=P01')
    expect(readIndoorLink(indoorPhoneLink('simulation=1&view=study&studyFor=60'))).toBe('simulation=1')
  })
  it('opens a simulation separately from directions and drops visitor details', () => {
    const controls = 'simulation=1&building=sport&floor=14-3&scenario=fire&look=stacked&mode=rooms&minute=810'
    const query = readIndoorLink(
      indoorPhoneLink(controls + '&booking=1&from=P01&to=05-161&out=lift:West&stop=1&profile=walk'),
    )!
    expect(query).toBe(controls)
    expect(openLink({ ...campus, modelRooms: [] }, query)).toEqual({ type: 'openSimulation', query: controls })
    expect(readIndoorLink(indoorPhoneLink('from=P01&mode=people&scenario=busy&minute=620'))).toBe('from=P01')
  })
  it('opens a link from the web page on the same place, start or trip', () => {
    const here = { ...campus, modelRooms: visitorNumbers(campus) }
    const opened = (search: string) => openLink(here, readIndoorLink(indoorPhoneLink(search))!)
    expect(opened('?room=05-168&floor=1&view=offices')).toMatchObject({ type: expect.stringMatching(/pick|location/) })
    expect(opened('?from=07-240&floor=1')).toMatchObject({ type: 'opened', from: { name: '07-240' } })
    expect(opened('?from=07-240&floor=1')).not.toHaveProperty('route')
    const from = located(campus.directory.pick('10-1000', '1')!)
    const to = campus.network.anchor('P01')
    const link = routeParams('', { from, to, profile: 'walk', via: true, excluded: new Set(['07-276']), index: 2 })
    expect(opened('?' + link)).toMatchObject({
      type: 'opened',
      index: 2,
      route: { from, to: { id: to.id }, outside: true, lift: false, excluded: ['07-276'] },
    })
    expect(readIndoorLink('pgmaps-field-dev://indoor')).toBe('')
    expect(readIndoorLink('pgmaps-field://indoor?room=%3Cscript%3E&q=me')).toBe('')
    expect(readIndoorLink('pgmaps-field://map/food')).toBeUndefined()
  })
  it('plans under the rules and in the plain steps the web page uses', async () => {
    const [from, to] = [room('07-231'), room('03-3030')].map(located)
    const input = { from, to, profile: 'walk' as const, outside: false, lift: false }
    const unruled = { worker, rules: { links: [], doors: [], areas: [] } }
    const before = await solve(network, packagedView, input, signal, unruled)
    const after = await solve(network, packagedView, input, signal, { worker })
    // The doorway by 03-3030 joins two hallways that the packaged network leaves apart.
    expect(before.metres - after.metres).toBeGreaterThan(100)
    expect(itinerary(after, input).notices).toEqual([])
    const door = { id: 'd', name: 'the door by 03-3030', at: { room: '03-3030' }, access: 'emergency' as const }
    const shut = await solve(network, packagedView, input, signal, {
      worker,
      rules: { ...unruled.rules, doors: [door] },
    })
    expect(itinerary(shut, input).notices).toEqual(['The door by 03-3030 is for emergencies only.'])
  })
  it('uses the published places, search and projection in the native catalogue', () => {
    expect(matchesCampus('UNBC indoor')).toBe(true)
    expect(matchesCampus('trails and parks')).toBe(false)
    const data = campusData(campus, {
      positions: new Float32Array(),
      indices: new Uint32Array(),
      colors: new Uint8Array(),
      labels: [],
    })
    expect(data.count).toBe(1551)
    expect(data.examples.flat().every((p) => p.coordinate.every(Number.isFinite))).toBe(true)
    const bookstore = located(searchCampus(campus, 'Bookstore')[0])
    expect(bookstore).toMatchObject({ name: '07-240', floor: '1' })
    expect(data.examples[1][1]).toEqual(bookstore)
    expect(bookstore.coordinate[0]).toBeCloseTo(-122.814, 2)
    expect(bookstore.coordinate[1]).toBeCloseTo(53.89, 2)
  })

  function sport(): RouteInput {
    return {
      from: facilityPlace(campus.network, '14-206')!,
      to: facilityPlace(campus.network, '14-304')!,
      profile: 'nosteps',
      outside: false,
      lift: false,
    }
  }
  it('projects the Sport Centre trip one floor at a time without drawing across a transfer', async () => {
    const trip = await solve(campus, view, sport(), signal)
    const route = nativeRoute(await journeyFloors(trip, undefined, signal))
    expect(route.lines.map((line) => line.level)).toEqual(['14-2', '14-3'])
    expect(route.steps[1]?.path).toHaveLength(1)
    expect(route.lines[0].path[0][0]).toBeCloseTo(-122.81, 2)
    expect(routeBadges('14-2', route)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'A' }),
        expect.objectContaining({ label: '↑ To Upper level', go: '14-3' }),
      ]),
    )
    expect(routeBadges('14-2', route).some((badge) => badge.key === 'end')).toBe(false)
    expect(routeBadges('14-3', route).some((badge) => badge.key === 'start')).toBe(false)
    expect(routeBadges('1', route)).toHaveLength(0)
    expect(routeBadges('11-1', route)).toHaveLength(0)
  })

  it('joins the west court stair on the same tread when Field switches levels', async () => {
    const trip = await solve(
      campus,
      view,
      {
        ...sport(),
        from: facilityPlace(campus.network, '14-104')!,
        to: facilityPlace(campus.network, '14-312')!,
        profile: 'walk',
      },
      signal,
    )
    const route = nativeRoute(await journeyFloors(trip, undefined, signal))
    const step = route.steps[1]!
    expect(route.lines.map((line) => line.level)).toEqual(['14-1', '14-3'])
    expect(step.path.length).toBeGreaterThan(2)
    expect(step.arrival?.level).toBe('14-3')
    expect(step.arrival?.path[0]).toEqual(step.path.at(-1))
    expect(route.lines[0].path.slice(-step.path.length)).toEqual(step.path)
    expect(route.lines[1].path.slice(0, step.arrival?.path.length)).toEqual(step.arrival?.path)
    expect(routeBadges('14-1', route)).toContainEqual(
      expect.objectContaining({ label: '↑ To Upper level', go: '14-3' }),
    )
  })

  it('retries the next entrance when the preferred hallway is closed and never routes on an estimate', async () => {
    const entries = reviewEntrances(campus, fitCampus(original))
    const first = entries.find((e) => e.room === '06-201')!
    const next = entries.find((e) => e.room === '07-201')!
    expect(minimumHallway(campus.network, next.door.key, first.room)).toBeGreaterThan(0)
    expect(minimumHallway(campus.network, 'unknown', first.room)).toBe(0)
    const directions = vi.fn<Visitor['directions']>().mockRejectedValue(Error('Hallway closed'))
    const input = {
      ...sport(),
      from: campus.network.anchor('P01'),
      to: located(next.door),
      profile: 'walk' as const,
      excluded: entries.filter((e) => e !== first && e !== next).map((e) => e.room),
    }
    const result = await solve(campus, { directions }, input, signal)
    expect(directions).toHaveBeenCalledExactlyOnceWith(first.door.key, next.door.key, 'walk', signal)
    expect(result.overview?.doors.map((d) => d.name)).toEqual([next.room])
    expect(result.overview?.indoorMetres).toBe(0)
    // The shorter trace crosses the building footprint. Use the exterior detour.
    const outside = campus.network.walkBetween(input.from, next.stop, true)!
    expect(outside.metres).toBeGreaterThan(campus.network.walkBetween(input.from, next.stop)!.metres)
    expect(result.metres).toBeCloseTo(outside.metres + next.gap)
  })
  it(
    'walks each entrance in either direction along the reviewed threshold, including a direct trip with no hallway',
    { timeout: 20_000 },
    async () => {
      const data = campusData(campus, visitorDrawing(drawings.campus))
      expect(data.paths.features.filter((f) => f.properties?.kind === 'approach')).toHaveLength(31)
      expect(data.paths.features.filter((f) => f.properties?.edge)).toHaveLength(campus.network.walks.edges.length)
      expect(data.paths.features.filter((f) => f.properties?.kind === 'walk').length).toBeLessThan(
        campus.network.walks.edges.length,
      )
      const entries = reviewEntrances(campus, fitCampus(original))
      const lounge = entries.filter((e) => e.indoorRoom === '07-217')
      expect(lounge.map((e) => e.room).sort()).toEqual(['07-217 north', '07-217 south'])
      for (const e of entries) {
        const from = located(e.door),
          to = e.stop
        const input = { ...sport(), from, to, profile: 'walk' as const }
        const a = await solve(campus, view, input, signal)
        const b = await solve(campus, view, { ...input, from: to, to: from }, signal)
        const threshold = entranceThreshold(e)
        expect(a.overview?.approaches).toEqual([
          { points: e.approach, levels: [e.floor], passage: threshold && { threshold, exit: true } },
        ])
        expect(b.overview?.approaches).toEqual([
          { points: [...e.approach].reverse(), levels: [e.floor], passage: threshold && { threshold, exit: false } },
        ])
        if (threshold) {
          const selected = { main: e.floor, '14': '14-2', '11': '11-1' } as const
          const ground = e.approach.slice(threshold.points.length)
          for (const trip of [a, b]) {
            const index = trip === a ? trip.steps.length - 1 : 0
            const route = outdoorRoute(trip.overview!, selected, index)
            expect(route.joins).toEqual([{ threshold, ground: ground[0], active: true }])
            expect(route.groundSection).toEqual(trip === a ? ground : [...ground].reverse())
          }
        }
        expect(a.metres).toBeCloseTo(e.gap + e.stairMetres)
        expect(b.metres).toBeCloseTo(e.gap + e.stairMetres)
        expect(a.steps.at(-1)?.crossing?.direction).toBe('Exit')
        expect(b.steps[0].crossing?.direction).toBe('Enter')
        expect(a.overview!.extent[0]).toEqual(e.hallTip)
        expect(b.overview!.extent.at(-1)).toEqual(e.hallTip)
        expect(a.overview!.extent.at(-1)).toEqual(e.stop.coordinate)
        expect(b.overview!.extent[0]).toEqual(e.stop.coordinate)
        if (e.room === '07-276') {
          expect(a.steps[a.overview!.doors[0].index].floor).toBe('2')
          expect(b.steps[b.overview!.doors[0].index].floor).toBe('2')
          expect(e).toMatchObject({ trail: 'L18', floor: '2', door: { name: '07-216', floor: '1' } })
          expect(b.steps.map((s) => s.floor)).toEqual([undefined, '2', '1'])
          expect(itinerary(b, { ...input, from: to, to: from }).guide[1]).toMatchObject({ move: 'stairs', to: '1' })
          expect(itinerary(a, input).guide[1].move).toBe('stairs')
          expect(b.overview!.indoorMetres).toBeCloseTo(e.stairMetres)
          const down = nativeRoute(await journeyFloors(b, undefined, signal))
          const up = nativeRoute(await journeyFloors(a, undefined, signal))
          expect(down.lines.map((l) => l.level)).toEqual(['2', '1'])
          expect(up.lines).toEqual([...down.lines].reverse().map((l) => ({ ...l, path: [...l.path].reverse() })))
          expect(down.lines[0].path.at(-1)).toEqual(down.lines[1].path[0])
          expect(down.thresholds).toHaveLength(1)
          expect(down.thresholds[0].level).toBe('2')
          expect(down.thresholds[0].path[0]).toEqual(down.lines[0].path[0])
          expect(down.thresholds[0].path).toHaveLength(3)
          expect(routeBadges('2', down).map((badge) => badge.label)).toEqual(['↓ To Floor 1'])
          expect(routeBadges('1', down).map((badge) => badge.label)).toEqual(['B', '↑ From Floor 2'])
          expect(routeBadges('3', down)).toEqual([])
          for (const main of ['1', '2', '3'] as const) {
            const visible = outdoorRoute(b.overview!, { main, '14': '14-2', '11': '11-1' }, 0)
            expect(visible.start).toBe(main === '2')
            expect(visible.doors.map((d) => d.name)).toEqual(main === '2' ? ['07-276'] : [])
            expect(visible.section).toEqual(main === '2' ? [...e.approach].reverse() : undefined)
            if (main !== '2') expect(visible.paths).toEqual([])
          }
        } else {
          expect(a.steps[a.overview!.doors[0].index].crossing?.direction).toBe('Exit')
          expect(b.steps[b.overview!.doors[0].index].crossing?.direction).toBe('Enter')
        }
        if (e.room === '10-B500') {
          expect(e).toMatchObject({ floor: 'B', trail: 'W32', height: -2.2 })
          expect(b.warnings).toContainEqual(expect.stringContaining('service drive'))
        }
        const excluded = [e.room]
        if (e.indoorRoom === '07-217') {
          const other = lounge.find((entry) => entry !== e)!
          expect(other.door.key).toBe(e.door.key)
          const alternate = await solve(campus, view, { ...input, excluded }, signal)
          expect(alternate.overview?.approaches).toEqual([
            {
              points: other.approach,
              levels: [other.floor],
              passage: { threshold: entranceThreshold(other), exit: true },
            },
          ])
          expect(alternate.overview?.doors[0].name).toBe(other.room)
          expect(alternate.steps[0].crossing?.room).toBe(other.room)
          excluded.push(other.room)
        }
        await expect(solve(campus, view, { ...input, excluded }, signal)).rejects.toThrow(
          'No supported indoor approach',
        )
        for (const profile of ['nosteps', 'strict'] as const)
          await expect(solve(campus, view, { ...input, profile }, signal)).rejects.toThrow('Outdoor grades')
      }
    },
  )
  it('keeps the local Building 10 corridor separate when a trip also needs the L16 transfer', async () => {
    const entries = reviewEntrances(campus, fitCampus(original))
    const entry = (name: string) => entries.find((e) => e.room === name)!
    const lab = entry('04-238')
    const exit = entry('08-156')
    const basement = entry('10-B500')
    const allowed = [lab, exit, basement]
    const excluded = entries.filter((e) => !allowed.includes(e)).map((e) => e.room)
    const directions = vi.fn<Visitor['directions']>(async (a, b) => {
      const at = (key: string): [number, number] => {
        const stop = [lab, exit].find((e) => e.door.key === key)
        if (!stop) throw Error('Wrong hallway')
        return [stop.x, stop.z]
      }
      return {
        metres: 120,
        line: [at(a), at(b)],
        steps: [{ floor: '2', message: 'Follow the hall' }],
        warnings: [],
        show: vi.fn(),
      }
    })
    const trail = campus.network.anchor('L16')
    const room = located(basement.door)
    for (const [from, to] of [
      [trail, room],
      [room, trail],
    ]) {
      const input = { ...sport(), from, to, excluded, profile: 'walk' as const }
      const trip = await solve(campus, { directions }, input, signal)
      const doors = allowed.map((e) => e.room)
      expect(trip.overview?.doors.map((door) => door.name)).toEqual(from === trail ? doors : doors.reverse())
      expect(trip.overview?.walks).toHaveLength(2)
      await expect(
        solve(campus, { directions }, { ...input, excluded: [...excluded, lab.room] }, signal),
      ).rejects.toThrow('No supported indoor approach')
    }
    expect(directions).toHaveBeenCalledTimes(2)
  })
  it('honours excluded entrances for both the visitor and the Sport Centre and preserves them on the web', async () => {
    const data = campusData(campus, visitorDrawing(drawings.campus))
    expect(data.entranceError).toBeUndefined()
    const excluded = data.entrances.map((row) => row.room)
    expect(excluded).toHaveLength(30)
    expect(excluded).not.toContain('07-211')
    expect(excluded).toEqual(
      expect.arrayContaining([
        '06-201',
        '07-217 north',
        '07-217 south',
        '10-B500',
        '04-238',
        '04-260',
        '04-S202',
        '05-200',
        '08-260',
        '06-388',
        '10-1314',
        '07-100',
        '08-156',
        '09-270',
        '14-200',
      ]),
    )
    const [from, to] = data.examples[1]
    const input = { ...sport(), from, profile: 'walk' as const, excluded }
    await expect(solve(campus, view, { ...input, to }, signal)).rejects.toThrow('All entrances are excluded')
    await expect(solve(campus, view, input, signal)).rejects.toThrow('Sport Centre approach is excluded')
    const allowed = { ...input, excluded: excluded.filter((id) => id !== '14-200') }
    const trip = itinerary(await solve(campus, view, allowed, signal), allowed)
    expect(readRoute(campus, instructionLink(trip, 1))?.excluded).toEqual(new Set(allowed.excluded))
    // A journey entirely within the same facility does not cross a closed entrance.
    expect((await solve(campus, view, { ...sport(), excluded }, signal)).steps.length).toBeGreaterThan(1)
  })

  it('picks and follows the same rounded Trail 07 line in both directions on the campus map', async () => {
    const { network } = campus
    const features = campusData(campus, visitorDrawing(drawings.campus)).paths.features
    const bend = network.curves.get('e0102')!
    const target = features.find((f) => f.properties?.edge === 'e0102')
    expect(target?.geometry).toEqual({ type: 'LineString', coordinates: bend })
    expect(
      features.some(
        (f) =>
          f.properties?.kind === 'walk' && f.geometry.type === 'LineString' && f.geometry.coordinates.includes(bend[1]),
      ),
    ).toBe(true)
    const from = network.anchor('L07')
    const to = network.onEdge('e0102', bend.at(-1)!)
    const input = { ...sport(), from, to, profile: 'walk' as const }
    const a = await solve(campus, view, input, signal)
    const b = await solve(campus, view, { ...input, from: to, to: from }, signal)
    expect(a.overview?.drawnWalks).toEqual([{ points: bend, levels: [] }])
    expect(b.overview?.drawnWalks).toEqual([{ points: [...bend].reverse(), levels: [] }])
    expect(a.overview?.walks).toEqual([[from.coordinate, to.coordinate]])
    expect(a.metres).toBeCloseTo(b.metres)
  })
  it('draws and picks the same five-way crossing and three-way fork as the web map', async () => {
    const { network } = campus
    const targets = campusData(campus, visitorDrawing(drawings.campus)).paths.features.filter(
      (f) => f.properties?.kind === 'walk-target',
    )
    for (const [node, count] of [
      ['n0103', 5],
      ['n0112', 3],
    ] as const) {
      const joint = network.point(node)
      const arms = targets.filter(
        (f) =>
          f.geometry.type === 'LineString' &&
          (f.geometry.coordinates[0] === joint || f.geometry.coordinates.at(-1) === joint),
      )
      expect(arms).toHaveLength(count)
      for (const arm of arms) expect(network.onEdge(arm.properties!.edge, joint).node).toBe(node)
    }
    const from = network.onEdge('e0096', network.point('n0096'))
    const to = network.onEdge('e0093', network.point('n0099'))
    const trip = await solve(campus, view, { ...sport(), from, to, profile: 'walk' }, signal)
    expect(trip.overview?.walks).toEqual([[from.coordinate, network.point('n0103'), to.coordinate]])
    expect(readRoute(campus, '?from=n0097&to=e0322@0.5')).toMatchObject({
      from: { node: 'n0096' },
      to: { node: 'n0112' },
    })
  })
  it('profiles only the outdoor path and keeps routing independent of terrain availability', async () => {
    const bytes = readFileSync(new URL('../../../src/pages/dev-indoor-maps/campus-ground.bin', import.meta.url))
    const height = groundReader(grid, bytes)
    const { lines } = networkSlopes(campus.network, height)
    expect(lines.features.some((f) => f.properties.slope === 'steep')).toBe(true)
    const input = { ...sport(), from: campus.network.anchor('P01'), profile: 'walk' as const, lift: true }
    const journey = await solve(campus, view, input, signal)
    const trip = itinerary(journey, input, height)
    const withoutGrid = itinerary(journey, input)
    expect(withoutGrid.slope).toBeUndefined()
    expect(withoutGrid.steps).toEqual(trip.steps)
    expect(withoutGrid.link).toEqual(trip.link)
    expect(trip.slope!.measured).toBeGreaterThan(0)
    expect(trip.slope!.metres).toBeLessThan(journey.metres)
    const chart = slopeChart(JSON.parse(JSON.stringify(trip.slope)))!
    expect(chart.first[chart.initial]).toEqual(trip.slope!.steepest!.height)
    expect(chart.first.at(-1)).toEqual(trip.slope!.points.at(-1)!.height)
    expect(chart.maximum - chart.minimum).toBeGreaterThanOrEqual(6)
    expect(slopeChart(itinerary(journey, input, () => null).slope!)).toBeUndefined()
    expect(itinerary(await solve(campus, view, sport(), signal), sport(), height).slope).toBeUndefined()
    const steepest = { ...trip.slope!.points[0], grade: 55 }
    expect(slopeChart({ ...trip.slope!, steepest })?.caption).toContain('over ' + STEEPEST_WALKED + '%')
  })

  it('preserves the transfer, warning and selected instruction through a web share', async () => {
    const input = sport()
    const trip = itinerary(await solve(campus, view, input, signal), input)
    expect(trip.steps.map((s) => s.level)).toEqual(['14-2', '14-2', '14-3'])
    expect(trip.steps[1].message).toContain('elevator')
    expect(trip.steps[1].facility?.transfer).toBeTruthy()
    expect(trip.warnings.join(' ')).toContain('reception')
    expect(stepView(trip, undefined, 'plan')).toBe('plan')
    expect(readRoute(campus, instructionLink(trip, 1))).toMatchObject({
      index: 1,
      profile: 'nosteps',
      from: { id: '14-206' },
      to: { id: '14-304' },
    })
    expect(readRoute(campus, instructionLink(trip))?.index).toBeUndefined()
  })

  it('switches to the campus path and back into the preferred floor view', async () => {
    const input = { ...sport(), from: campus.network.anchor('P01'), profile: 'walk' as const, lift: true }
    const trip = itinerary(await solve(campus, view, input, signal), input)
    const reception = trip.steps.findIndex((s) => s.level === '14-2')
    expect(reception).toBeGreaterThan(0)
    expect(stepView(trip, undefined, '3d')).toBe('campus')
    expect(stepView(trip, reception - 1, 'plan')).toBe('campus')
    expect(trip.overview?.sections[reception - 1]).toBeTruthy()
    expect(stepView(trip, reception, 'plan')).toBe('plan')
    expect(stepView(trip, reception, '3d')).toBe('3d')
    expect(trip.steps.at(-1)?.level).toBe('14-3')
  })

  it('walks from above and shows only a change of floor in 3D', async () => {
    const input = { ...sport(), from: campus.network.anchor('P01'), profile: 'walk' as const, lift: true }
    const trip = itinerary(await solve(campus, view, input, signal), input)
    const angled = trip.guide.flatMap((step, i) =>
      stepAngle(trip, i) === '3d' ? [[step.move, step.storey, step.to]] : [],
    )
    expect(angled).toEqual([['lift', '14-2', '14-3']])
    expect(trip.guide).toHaveLength(trip.steps.length)
    expect(trip.guide.at(-1)).toMatchObject({ move: 'arrive', at: 1 })
  })

  it('rejects unverified accessible routes and respects cancellation', async () => {
    const input = sport()
    await expect(solve(campus, view, { ...input, from: campus.network.anchor('P01') }, signal)).rejects.toThrow(
      'unverified',
    )
    await expect(
      solve(
        campus,
        view,
        { ...input, from: facilityPlace(campus.network, '11-121')!, to: facilityPlace(campus.network, '11-201')! },
        signal,
      ),
    ).rejects.toThrow('No stair-free connection')
    await expect(solve(campus, view, input, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('UNBC in the Maps catalogue', () => {
  const mini = '65603588-09a2-4350-8242-aa881920ab32'
  const validMini = (key: string) => key === mini

  it('names the card from the shared presentation and is found by search', () => {
    expect(indoorEntry).toMatchObject({ id: 'unbc', title: 'UNBC campus', topic: 'Indoor maps' })
    for (const search of ['', 'UNBC', 'indoor maps', 'campus rooms', 'sport centre'])
      expect(matchesCampus(search)).toBe(true)
    for (const search of ['food', 'unbc food']) expect(matchesCampus(search)).toBe(false)
  })

  it('keeps the indoor map as a launch map and drops what it does not know', () => {
    expect(readDefaultMap({ indoor: 'unbc' }, validMini)).toEqual({ indoor: 'unbc' })
    expect(readDefaultMap({ indoor: 'sfu' }, validMini)).toBeUndefined()
    expect(readDefaultMap({ mini, indoor: 'unbc' }, validMini)).toEqual({ mini })
    expect(readDefaultMap('food', validMini)).toBe('food')
    expect(readDefaultMap('unbc', validMini)).toBeUndefined()
    expect(isIndoorDefault({ indoor: 'unbc' })).toBe(true)
    expect(isIndoorDefault('explorer')).toBe(false)
    expect(miniDefault({ indoor: 'unbc' })).toBeUndefined()
    expect(miniDefault({ mini })).toBe(mini)
    const saved = { ...EMPTY_STATE, defaultMap: { indoor: 'unbc' as const } }
    expect(parseAppState(serializeAppState(saved)).defaultMap).toEqual({ indoor: 'unbc' })
  })

  it('records visits once, newest first, and never lists the map on screen', () => {
    expect(readRecentMaps(['unbc', 'food', 'unbc', 'nowhere', 3, 'transit', 'parks', 'ev', 'crime'])).toEqual([
      'unbc',
      'food',
      'transit',
      'parks',
      'ev',
    ])
    expect(readRecentMaps('unbc')).toEqual([])
    const recent = withRecent(withRecent(['food', 'unbc', 'transit'], 'explorer'), 'unbc')
    expect(recent).toEqual(['unbc', 'explorer', 'food', 'transit'])
    expect(withRecent(['a', 'b', 'c', 'd', 'e'] as never, 'unbc')).toHaveLength(5)
    expect(shownRecents(recent, { inField: false, indoor: true, active: 'explorer' })).toEqual([
      'explorer',
      'food',
      'transit',
    ])
    expect(shownRecents(recent, { inField: false, indoor: false, active: 'explorer' })).toEqual([
      'unbc',
      'food',
      'transit',
    ])
    expect(shownRecents(recent, { inField: true, indoor: false, active: 'explorer' })).toEqual(recent)
    const stored = parseAppState(serializeAppState({ ...EMPTY_STATE, recentMaps: recent })).recentMaps
    expect(stored).toEqual(recent)
  })
})
