import { samplePlan } from '../../block-planning/plan'
import { describe, expect, it } from 'vitest'
import type { Mill } from '@/lib/forestry/mills'
import type { AtlasRoad } from '@/lib/forestry/roadAtlas'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { addBlock, setEntry } from '../../block-planning/edits'
import { selection } from '../selection'
import { accessOf, lineAt, roadNetwork } from './access'
import { bridgesText, connectionText, haulRoute, linkText, toArrange, wayIn } from './accessWords'
import { connectBlocks } from './connect'
import { FACTS_VERSION, neverRead, type BlockFacts } from './facts'

// A degree of latitude is about 111 km, so 0.01 is about 1.1 km.
const square = (lng: number, lat: number, size = 0.004): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [lng, lat],
      [lng + size, lat],
      [lng + size, lat + size],
      [lng, lat + size],
      [lng, lat],
    ],
  ],
})
const block = square(-122, 54)
const road = (id: number, kind: AtlasRoad['kind'], surface: string, line: AtlasRoad['line'], name?: string) => ({
  id,
  kind,
  surface,
  line,
  ...(name ? { name } : {}),
})
// The atlas splits a road where another joins it.
const highway = [
  road(1, 'highway', 'paved', [[-122.2, 53.8], [-122.05, 53.8]], 'Hwy 16'), // prettier-ignore
  road(5, 'highway', 'paved', [[-122.05, 53.8], [-121.8, 53.8]], 'Hwy 16'), // prettier-ignore
]
const forestRoad = road(2, 'fsr', 'loose', [[-122.05, 53.8], [-122.05, 54.05]], 'Beaver FSR') // prettier-ignore
const mill = (id: string, town: string, lng: number): Mill => ({
  id,
  company: 'Sawmill Ltd.',
  town,
  makes: ['lumber'],
  lng,
  lat: 53.8,
  confirmed: true,
})
const mills = [mill('w', 'Westville', -122.2), mill('e', 'Eastville', -121.8)]
const read = (roads: AtlasRoad[]) => accessOf(block, roadNetwork(roads), roads, mills)

describe('getting to a block', () => {
  it('builds to the nearest road that leads out and follows it to the nearest mill', () => {
    const access = read([...highway, forestRoad])
    expect(access.road).toMatchObject({ name: 'Beaver FSR', kind: 'fsr' })
    expect(access.road!.metres).toBeGreaterThan(3000)
    expect(access.road!.metres).toBeLessThan(3500)
    expect(access.mills.map((m) => m.town)).toEqual(['Westville', 'Eastville'])
    expect(access.mills[0].km).toBeLessThan(access.mills[1].km)
    expect(access.mills[0].heading).toBe('south')
    expect(haulRoute(access.mills[0])).toBe('Loaded trucks leave to the south, then Beaver FSR, Hwy 16.')
  })

  it('names a closer road that leads nowhere or is grown in, but never builds to it', () => {
    const lost = road(3, 'resource', 'rough', [[-122.01, 54], [-122.01, 54.01]]) // prettier-ignore
    const old = road(4, 'resource', 'overgrown', [[-122.05, 54.002], [-122.005, 54.002]]) // prettier-ignore
    const access = read([...highway, forestRoad, lost, old])
    expect(access.road?.name).toBe('Beaver FSR')
    const said = wayIn(access).join(' ')
    expect(said).toContain('the map does not join it to a highway')
    expect(said).toContain('mapped as grown in')
  })

  it('says the way out is not known rather than guessing', () => {
    const access = read([road(3, 'resource', 'rough', [[-122.01, 54], [-122.01, 54.01]])]) // prettier-ignore
    expect(access.road).toBeUndefined()
    expect(access.mills).toEqual([])
    expect(wayIn(access)[0]).toMatch(/way out is not known/)
    expect(toArrange(access)).toHaveLength(1)
  })

  it('gives the load limits on the way, and only those', () => {
    const roads = [...highway, forestRoad]
    const at = (lat: number, tonnes?: number, extra = {}) => ({
      name: 'Otter Creek',
      culvert: false,
      road: 'BEAVER FSR',
      at: [-122.0502, lat] as [number, number],
      ...(tonnes === undefined ? {} : { tonnes }),
      ...extra,
    })
    const said = (structures: Parameters<typeof accessOf>[5]) =>
      bridgesText(accessOf(block, roadNetwork(roads), roads, mills, undefined, structures).mills[0])
    expect(said(undefined)).toBeUndefined()
    // Up the road past the block, and off to the side.
    expect(said([at(54.04, 5), { ...at(53.9, 5), at: [-122.04, 53.9] }])).toMatch(/^No ministry bridge/)
    // The register rounds 63.5 t down.
    expect(said([at(53.9, 63), at(53.95, 91)])).toBe(
      'All 2 ministry bridges and large culverts along it are rated for a loaded highway truck.',
    )
    expect(said([at(53.9, 30, { inspected: 2023 }), at(53.95, 91), at(53.85)])).toBe(
      'The Otter Creek bridge on Beaver FSR has no load limit on record and the Otter Creek bridge on Beaver FSR is rated for 30 t (inspected 2023). A loaded highway truck can weigh 63.5 t.',
    )
  })

  it('finds the drawn road a block would join, and none when the point is on no road', () => {
    const access = read([...highway, forestRoad])
    const line = lineAt(access.roads, access.road!.at)!
    expect(line.every(([lng]) => Math.abs(lng + 122.05) < 0.001)).toBe(true)
    expect(lineAt(access.roads, [-121, 54])).toBeUndefined()
  })
})

describe('joining the blocks', () => {
  const start = samplePlan()
  const schedule = start.reviewSchedule
  const base = { ...start, blocks: [] as typeof start.blocks }
  const plan = [
    { name: 'Near', lng: -122.04, year: 2032 },
    { name: 'Far', lng: -122.03, year: 2028 },
  ].reduce((p, b) => {
    const { plan: next, id } = addBlock(p, b.name, square(b.lng, 54))
    return setEntry(next, schedule, id, { year: b.year, shape: next.blocks.at(-1)!.shapes[0].id })
  }, base)
  const facts = plan.blocks.map((b) => {
    const { geometry } = selection(plan, b.id, schedule)!.shape
    const roads = [...highway, forestRoad]
    return {
      blockId: b.id,
      version: FACTS_VERSION,
      footprint: shapeSignature(geometry),
      missing: [],
      access: accessOf(geometry, roadNetwork(roads), roads, mills),
    } as unknown as BlockFacts
  })

  it('runs one road through the near block to the far one, in time for the earlier cut', () => {
    const joined = connectBlocks(plan, schedule, facts)
    expect(joined.links.map((l) => [l.name, l.through])).toEqual([
      ['Near', undefined],
      ['Far', 'Near'],
    ])
    expect(joined.metres).toBeLessThan(joined.apart)
    expect(linkText(joined.links[0])).toMatch(/Build it by 2028, when Far beyond it is cut/)
    expect(connectionText(joined)).toContain('Building to each block on its own would take')
  })

  it('reaches a block with no reading of its own through one that has one, and lists what is left', () => {
    expect(connectBlocks(plan, schedule, facts.slice(0, 1)).links).toHaveLength(2)
    const none = connectBlocks(plan, schedule, [])
    expect(none.links).toEqual([])
    expect(none.unknown).toEqual(['Near', 'Far'])
  })

  it('puts a road the planner chose in place of the straight line, and counts a shared one once', () => {
    const geometry = { type: 'LineString' as const, coordinates: [[-122.05, 54], [-122.045, 54.002], [-122.04, 54.002]] } // prettier-ignore
    const chosen = { name: 'Spur 1', project: 'Design', geometry }
    const [near, far] = plan.blocks
    const one = connectBlocks(plan, schedule, facts, new Map([[near.id, chosen]]))
    const [first, second] = one.links
    expect(first).toMatchObject({ name: 'Near', metres: 0, own: { name: 'Spur 1' } })
    expect(second).toMatchObject({ name: 'Far', through: 'Near' })
    expect(one.designed).toBeCloseTo(first.own!.metres)
    expect(connectionText(one)).toMatch(/The roads? you chose come/)
    expect(wayIn(facts[0].access!, first)[0]).toMatch(/^By the road you chose for it, /)
    expect(toArrange(facts[0].access!, first.own)).toContain(
      'A crossing for each stream the road meets, sized on the ground.',
    )
    const both = connectBlocks(plan, schedule, facts, new Map([near, far].map((b) => [b.id, chosen])))
    expect(both.designed).toBeCloseTo(one.designed)
    expect(both.metres).toBe(0)
    // A road is known even where the maps round the block were not read.
    expect(connectBlocks(plan, schedule, [], new Map([[near.id, chosen]])).unknown).toEqual([])
  })

  it('knows a record kept before roads were read, but not one where they could not be', () => {
    const { access, ...older } = facts[0]
    expect(access).toBeDefined()
    const land = { water: { split: {}, drawnM: 500 }, deferrals: {}, hazard: {}, relief: {}, stands: {} }
    const read = { ...older, ...land, published: [] } as unknown as BlockFacts
    expect(neverRead(read)).toEqual(['access'])
    expect(neverRead({ ...read, missing: [{ part: 'access', why: '' }] })).toEqual([])
    // Surveys, published blocks, treated stands and bridges all came at once.
    expect(neverRead({ ...facts[0], ...land } as unknown as BlockFacts)).toEqual([
      'neighbours',
      'published',
      'treated',
      'access',
    ])
    // Water, deferrals and hazard came later, one by one.
    expect(neverRead({ ...read, access, deferrals: undefined, hazard: undefined })).toEqual(['deferrals', 'hazard'])
    // How streams split a block, its slope and its stands came after that.
    const before = {
      ...read,
      access,
      water: {},
      land: {},
      relief: undefined,
      stands: undefined,
    } as unknown as BlockFacts
    expect(neverRead(before)).toEqual(['water', 'relief', 'inventory'])
    expect(neverRead({ ...before, missing: [{ part: 'relief', why: '' }] })).toEqual(['water', 'inventory'])
  })
})
