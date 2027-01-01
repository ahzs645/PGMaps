import { readFile } from 'node:fs/promises'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { MapLineLayer } from '@/components/ui/map-layers'
import { downloadText } from '@/lib/download'
import { CIVIC_BOUNDS, loadCivic, loadRoofs, ROOF_BOUNDS } from '../data'
import { boundsPolygon, createStudy } from '../study'
import type { Corridor, DrawRequest, LngLat, SiteBuilding } from '../types'
import { exportSightline, sightlineFeatures } from './features'
import { useSightlines } from './index'
import { sightlineProfile } from './profile'

vi.mock('@/components/ui/map-layers', () => ({ MapLineLayer: () => null, MapCircleLayer: () => null }))
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }))

const centre: LngLat = [-122.8, 53.9]
const point = (x: number, y = 0) => offsetPoint(centre, x, y)
const site = siteRectangle(centre, 120, 80)
const ray: Corridor = [point(-50), point(50)]
const block: SiteBuilding = {
  id: 'A',
  name: 'House',
  source: 'Test',
  use: null,
  geometry: siteRectangle(centre, 20, 10),
  heightM: 5,
  floors: null,
}
const unknown = { ...block, heightM: null }
const estimated = { ...unknown, floors: 2 }
function study(baseline: SiteBuilding[], proposed = baseline, area = site) {
  return createStudy({ site: area, baseline, proposed, floorHeightM: 3, corridor: null })
}

describe('flat-ground building sightlines', () => {
  it.each([
    ['campus', ROOF_BOUNDS, 7, 'blocked'],
    ['civic', CIVIC_BOUNDS, 2, 'unknown'],
  ] as const)('checks the 400 m eastbound line through the %s example', async (key, bounds, crossed, status) => {
    const file = await readFile(
      key === 'civic'
        ? new URL('../../../../public/data/citypg/civic_facility_buildings.geojson', import.meta.url)
        : new URL('../../dev-lidar/buildings.generated.city.jsonl', import.meta.url),
    )
    vi.stubGlobal('fetch', async () => new Response(file))
    const records = await (key === 'civic' ? loadCivic() : loadRoofs())
    const [w, s, e, n] = bounds
    const middle: LngLat = [(w + e) / 2, (s + n) / 2]
    const line: Corridor = [offsetPoint(middle, -200, 0), offsetPoint(middle, 200, 0)]
    const result = sightlineProfile(study(records, records, boundsPolygon(bounds)), line, 1.6, 1.6)
    expect(result).toMatchObject({ headingDeg: 90, inSiteM: expect.closeTo(400), partial: false })
    expect(result.existing).toMatchObject({ crossed, status })
    if (key === 'campus') expect(result.existing.firstBlocker?.blocked?.fromM).toBeCloseTo(40.88, 1)
    else expect(result.existing.unresolved).toBe(2)
  })

  it('finds rising and falling rays that meet a roof inside the footprint', () => {
    const model = study([block])
    const descending = sightlineProfile(model, ray, 10, 0)
    expect(descending.existing).toBe(descending.proposed)
    expect(descending.existing.firstBlocker?.blocked).toEqual({ fromM: expect.closeTo(50), toM: expect.closeTo(60) })
    const rising = sightlineProfile(model, ray, 1, 9)
    expect(rising.proposed.firstBlocker?.blocked).toEqual({ fromM: expect.closeTo(40), toM: expect.closeTo(50) })
    expect(sightlineProfile(model, ray, 6, 6).proposed.status).toBe('none')
    expect(sightlineProfile(model, ray, 5, 5).proposed.hits[0].unknown).toBe('roof-contact')
    expect(sightlineProfile(model, [point(-30, 5), point(30, 5)], 1, 1).proposed.hits[0].unknown).toBe('wall')
  })

  it('detects a centimetre-wide obstruction, bounds both endpoints and orders overlapping blockers', () => {
    const wall = { ...block, id: 'B', geometry: siteRectangle(point(-5), 0.01, 5), heightM: 15 }
    const model = study([block, wall])
    const result = sightlineProfile(model, ray, 10, 0)
    expect(result.proposed.firstBlocker).toMatchObject({
      id: 'B',
      blocked: { fromM: expect.closeTo(44.995, 5), toM: expect.closeTo(45.005, 5) },
    })
    const inside = sightlineProfile(model, [point(0), point(2)], 1, 1)
    expect(inside.existing.firstBlocker?.blocked).toEqual({ fromM: 0, toM: inside.lengthM })
  })

  it('assesses only the in-site portions and avoids a clear result through gaps or empty inputs', () => {
    const mask = siteRectangle(centre, 120, 80)
    mask.coordinates.push(siteRectangle(centre, 8, 20).coordinates[0])
    const model = study([block], [], mask)
    const result = sightlineProfile(model, ray, 8, 8)
    expect(result.inSiteM).toBeCloseTo(92)
    expect(result.existing).toMatchObject({ status: 'unknown', crossed: 1 })
    expect(result.existing.hits).toHaveLength(2)
    expect(result.proposed.status).toBe('empty')
    const outside = sightlineProfile(model, [point(1), point(3)], 1, 1)
    expect(outside.existing).toMatchObject({ status: 'outside', crossed: 0, hits: [] })
    expect(sightlineProfile(model, [point(-80), point(20)], 1, 1).existing.status).toBe('blocked')
  })

  it('keeps absent and estimated heights distinct and exports both scenarios in metres', () => {
    const result = sightlineProfile(study([unknown], [estimated]), ray, 1.6, 1.6)
    expect(result.existing).toMatchObject({ status: 'unknown', unresolved: 1, estimated: 0 })
    expect(result.proposed).toMatchObject({ status: 'blocked', unresolved: 0, estimated: 1 })
    const rows = sightlineFeatures(result, 'existing').features
    expect(rows.some((f) => f.properties?.kind === 'blocked')).toBe(false)
    expect(rows.some((f) => f.properties?.unresolved_reason === 'missing-height')).toBe(true)
    const data = exportSightline(result)
    expect(data.metadata).toMatchObject({ distance_m: expect.closeTo(100), heading_deg_clockwise_from_north: 90 })
    const obstruction = data.features.find((f) => f.properties?.kind === 'blocked')
    expect(obstruction?.properties).toMatchObject({ scenario: 'proposed', height_m: 6, estimated: true })
    expect(obstruction?.geometry.coordinates).toEqual([point(-10), point(10)])
  })

  it('rejects invalid heights and distances beyond the local range', () => {
    const model = study([])
    expect(() => sightlineProfile(model, ray, 0, 1)).toThrow()
    expect(() => sightlineProfile(model, ray, 1, -1)).toThrow()
    expect(() => sightlineProfile(model, [point(0), point(0.7)], 1, 1)).toThrow(/20 km/)
    expect(() => sightlineProfile(model, [point(0), point(21000)], 1, 1)).toThrow(/20 km/)
  })
})

const model = study([unknown], [estimated])
const onDraw = vi.fn<(request: DrawRequest) => void>()
function Probe({ active = true, baseline = false } = {}) {
  const { panel, layers } = useSightlines({ study: model, active, baseline, onDraw })
  return (
    <>
      {panel}
      {layers}
    </>
  )
}
let view: ReactTestRenderer
afterEach(() => {
  if (view) act(() => view.unmount())
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('draws, updates and clears the active overlay while exporting the complete comparison', () => {
  act(() => {
    view = create(<Probe />)
  })
  const click = (name: string) =>
    act(() =>
      view.root
        .findAllByType('button')
        .find((b) => b.props['aria-label'] === name || b.children.includes(name))!
        .props.onClick(),
    )
  const lines = () => view.root.findAllByType(MapLineLayer)
  const kinds = () => lines()[0].props.data.features.map((f: GeoJSON.Feature) => f.properties?.kind)
  expect(lines()).toHaveLength(0)
  click('Sightlines')
  click('Draw sightline')
  expect(onDraw.mock.calls[0][0].tool).toBe('sightline')
  act(() => onDraw.mock.calls[0][0].onFinish(ray))
  expect(kinds()).toContain('blocked')
  act(() => view.update(<Probe baseline />))
  expect(kinds()).toContain('unresolved')
  act(() => view.update(<Probe />))
  const target = () => view.root.findAllByType('input').find((node) => node.props['aria-label'] === 'Target height')!
  act(() => target().props.onChange({ target: { value: '20' } }))
  act(() => target().props.onBlur())
  expect(kinds()).not.toContain('blocked')
  click('Swap endpoints')
  click('Export sightline GeoJSON')
  const [text, file] = vi.mocked(downloadText).mock.calls[0]
  expect(file).toBe('urban-sightline.geojson')
  expect(JSON.parse(text).metadata).toMatchObject({
    heading_deg_clockwise_from_north: 270,
    target_height_m: 20,
    results: [{ status: 'unknown' }, { status: 'none' }],
  })
  click('Clear sightline')
  expect(lines()).toHaveLength(0)
  act(() => view.update(<Probe active={false} />))
  expect(view.toJSON()).toBeNull()
})
