import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { planQuestion } from './intent'
import { tidyParkName } from './sources'
import { letterOf, runPlan, type ToolContext } from './tools'
import type { AskMemory, AskReply, Position } from './types'

const TOWNS: Record<string, { at: Position; region: string; country: string }> = {
  'Prince George': { at: [-122.75, 53.92], region: 'CA-BC', country: 'ca' },
  Vancouver: { at: [-123.12, 49.28], region: 'CA-BC', country: 'ca' },
  Kamloops: { at: [-120.34, 50.68], region: 'CA-BC', country: 'ca' },
}
const town = (name: string) => {
  const { at, region, country } = TOWNS[name]
  return {
    name,
    lon: String(at[0]),
    lat: String(at[1]),
    addresstype: 'city',
    boundingbox: [at[1] - 0.1, at[1] + 0.1, at[0] - 0.1, at[0] + 0.1].map(String),
    address: { 'ISO3166-2-lvl4': region, country_code: country },
  }
}
const box = (x: number, y: number, size: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
})
const requests: { url: URL; body?: URLSearchParams }[] = []

/** The public services, as small as the tools can tell. */
const fetchStub = vi.fn(async (input: string, init?: RequestInit) => {
  const url = new URL(input)
  requests.push({ url, body: init?.body as URLSearchParams | undefined })
  const json = (value: unknown) => new Response(JSON.stringify(value))
  if (url.host === 'nominatim.openstreetmap.org') {
    const q = url.searchParams.get('q')!
    if (q === 'hotel')
      return json([
        { ...town('Prince George'), name: 'Far Inn', lat: '53.925' },
        { ...town('Prince George'), name: 'Near Inn', extratags: { website: 'javascript:alert(1)' } },
      ])
    if (q.toLowerCase() === 'vancouver')
      return json([{ ...town('Vancouver'), name: 'Vancouver Island', addresstype: 'island' }, town('Vancouver')])
    return json(TOWNS[q] ? [town(q)] : [])
  }
  if (url.host === 'router.project-osrm.org') {
    const stops = url.pathname
      .split('/')
      .pop()!
      .split(';')
      .map((stop) => stop.split(',').map(Number))
    const legs = stops.slice(1).map(() => ({ distance: 400_000, duration: 14_400 }))
    return json({
      code: 'Ok',
      routes: [
        {
          distance: 400_000 * legs.length,
          duration: 14_400 * legs.length,
          legs,
          geometry: { type: 'LineString', coordinates: stops },
        },
      ],
      waypoints: stops.map((location) => ({ location })),
    })
  }
  if (url.host === 'api.open511.gov.bc.ca')
    return json({
      events: [
        {
          id: 'on',
          event_type: 'CONSTRUCTION',
          severity: 'MAJOR',
          description: 'Bridge work from Highway 97, In Quesnel to In Kersley. Until Friday.',
          roads: [{ name: 'Highway 97' }],
          geography: { type: 'Point', coordinates: [-122.935, 51.6] },
        },
        {
          id: 'off',
          event_type: 'CONSTRUCTION',
          severity: 'MINOR',
          geography: { type: 'Point', coordinates: [-116, 50] },
        },
      ],
    })
  // Parks: Yoho filed in two parts.
  return json({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { NAME_E: 'YOHO NATIONAL PARK OF CANADA', O_AREA_HA: 1000 },
        geometry: box(-116, 51, 0.2),
      },
      {
        type: 'Feature',
        properties: { NAME_E: 'YOHO NATIONAL PARK OF CANADA', O_AREA_HA: 500 },
        geometry: box(-117, 51, 0.1),
      },
      {
        type: 'Feature',
        properties: { NAME_E: 'Glacier National Park', O_AREA_HA: 1200 },
        geometry: box(-118, 51, 0.2),
      },
    ],
  })
})

const words = (reply: AskReply) =>
  reply.blocks
    .flatMap((block) => (block.type === 'text' ? [block.parts] : block.items))
    .map((parts) => parts.map(({ text }) => text).join(''))
    .join('\n')

async function talk(...questions: string[]) {
  let memory: AskMemory = {}
  let last!: AskReply
  for (const question of questions) {
    const context: ToolContext = {
      fetch: fetchStub as unknown as typeof fetch,
      memory,
      view: { center: [-123, 54], bounds: [-139, 48, -114, 60] },
      onStep: () => {},
    }
    last = await runPlan(planQuestion(question, memory), context)
    memory = last.memory
  }
  return last
}

describe('runPlan', () => {
  // The place search waits a second between requests.
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 400 })
    requests.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('measures a drive to the city, not the island of the same name', async () => {
    const reply = await talk('how far is it from Prince George to Vancouver')
    expect(words(reply)).toContain('From Prince George, BC to Vancouver, BC is about 400 km by road, roughly 4 h.')
    expect(reply.annotations).toHaveLength(1)
    expect(reply.annotations![0].label).toBe('Vancouver, BC · 400 km · 4 h')
  })

  it('compares a detour with the drive before it, leg by leg', async () => {
    const reply = await talk(
      'Prince George to Vancouver',
      'how far would it be if I went through Kamloops vs the original route?',
    )
    expect(words(reply)).toContain('Going through Kamloops is 400 km more and 4 h more.')
    expect(reply.annotations!.map(({ letter }) => letter)).toEqual(['A', 'B', 'C'])
    const [, first, second] = reply.annotations!.map(({ geometry }) => (geometry as GeoJSON.LineString).coordinates)
    expect(first[first.length - 1]).toEqual(second[0])
    // The drive to compare with next is still the direct one.
    expect(reply.memory.route!.legs).toHaveLength(1)
  })

  it('joins a park filed in parts and letters a set in one colour', async () => {
    const reply = await talk('what are all the national parks in BC?')
    expect(words(reply)).toBe(
      'British Columbia has 2 national parks:\nGlacier National Park · 12 km²\nYoho National Park · 15 km²',
    )
    expect(new Set(reply.annotations!.map(({ colour }) => colour)).size).toBe(1)
    expect(reply.annotations![1].geometry.type).toBe('MultiPolygon')
    expect(requests[0].body!.get('where')).toContain('LOC = 2')
  })

  it('lists only the road work beside the route, and turns the layer on', async () => {
    const reply = await talk('Prince George to Vancouver', 'is there any construction along the way?')
    expect(words(reply)).toMatch(/^Yes, 1 construction site along the way/)
    expect(words(reply)).toContain('bridge work from Quesnel to Kersley')
    expect(reply.layers).toEqual({ construction: true })
  })

  it('lists what a layer reports around a town, whatever the route', async () => {
    const near = await talk('Prince George to Vancouver', 'any construction near Kamloops?')
    expect(words(near)).toContain('No construction sites within 50 km of Kamloops, BC.')
    expect(near.annotations).toBeUndefined()
    const all = await talk('Prince George to Vancouver', 'is there any construction in BC?')
    expect(words(all)).toContain('2 construction sites in B.C. right now')
  })

  it('sorts places by distance and drops a link that is not a web page', async () => {
    const reply = await talk('places to stay near Prince George')
    expect(reply.annotations!.map(({ name }) => name)).toEqual(['Near Inn', 'Far Inn'])
    expect(JSON.stringify(reply.blocks)).not.toContain('javascript')
  })

  it('says so when it needs a route, cannot find a place or has no source', async () => {
    await expect(talk('as the crow flies?')).rejects.toThrow('I need a route for that')
    await expect(talk('where is Xyzzy')).rejects.toThrow('couldn’t find'.replace('’', "'"))
    expect(words(await talk('what about tolls?'))).toContain('no free live source for tolls')
  })
})

it('tidies park names', () => {
  expect(tidyParkName('DUNE ZA KEYIH PARK [A.K.A. FROG-GATAGA PARK]')).toBe('Dune Za Keyih Park')
  expect(tidyParkName("TS'IL?OS PARK")).toBe("Ts'ilʔos Park")
  expect(tidyParkName('Glacier National Park Of Canada')).toBe('Glacier National Park')
})

it('letters past Z', () => {
  expect([0, 25, 26, 52].map(letterOf)).toEqual(['A', 'Z', 'AA', 'BA'])
})
