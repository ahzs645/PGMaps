import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Campus, Visitor } from '@/pages/dev-indoor-maps/campus'
import { searchCampus } from '@/pages/dev-indoor-maps/campusJourney'
import { facilityPlace } from '@/pages/dev-indoor-maps/facilityRoutes'
import { readRoute } from '@/pages/dev-indoor-maps/routeLink'
import pin from '@/pages/dev-indoor-maps/visitor.json'
import { campusData, itinerary, loadCampus, located, solve } from '../src/indoor/campus'
import { instructionLink, matchesCampus, stepView, type RouteInput } from '../src/indoor/model'
import { visitorModule } from '../src/indoor/visitor'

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
    expect(data.count).toBe(1508)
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
