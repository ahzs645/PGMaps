import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Campus, Visitor } from '@/pages/dev-indoor-maps/campus'
import { searchCampus } from '@/pages/dev-indoor-maps/campusJourney'
import { facilityPlace } from '@/pages/dev-indoor-maps/facilityRoutes'
import { readRoute } from '@/pages/dev-indoor-maps/routeLink'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import { campusData, itinerary, loadCampus, located, solve } from '../src/indoor/campus'
import {
  floorGroups,
  instructionLink,
  levelTitle,
  matchesCampus,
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
import { visitorModule } from '../src/indoor/visitor'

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
    const trip = { steps: [...steps], guide: [], warnings: [], distance: '', extent: [], link: '' }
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
    const { source, notices } = visitorModule(archive, (bytes, mime) => {
      expect(bytes.length).toBeGreaterThan(0)
      assets.push(mime)
      return 'blob:local/' + assets.length
    })
    expect(assets.filter((m) => m === 'text/javascript')).toHaveLength(2)
    expect(assets.filter((m) => m === 'application/octet-stream')).toHaveLength(6)
    expect(source).not.toContain('assets/')
    expect(notices.length).toBeGreaterThan(0)
    const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
    const module = (await import(/* @vite-ignore */ url)) as { campus: Campus }
    campus = loadCampus(module.campus)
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
    expect(data.count).toBe(1516)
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
