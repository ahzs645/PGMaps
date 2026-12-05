import { describe, expect, it } from 'vitest'
import { buildPlanLegend, PLAN_CONTEXT_STYLES, type PlanLegendSources } from './planLegendModel'
import { createDemoProject } from './terrain'

const line = (properties: Record<string, unknown> = {}): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [-122.7, 53.9],
      [-122.71, 53.91],
    ],
  },
  properties,
})
const point = (properties: Record<string, unknown> = {}): GeoJSON.Feature => ({
  ...line(properties),
  geometry: { type: 'Point', coordinates: [-122.7, 53.9] },
})
const area = (properties: Record<string, unknown> = {}): GeoJSON.Feature => ({
  ...line(properties),
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [-122.7, 53.9],
        [-122.71, 53.91],
        [-122.71, 53.9],
        [-122.7, 53.9],
      ],
    ],
  },
})
const fc = (...features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const sources = (patch: Partial<PlanLegendSources> = {}): PlanLegendSources => ({
  roads: fc(),
  context: fc(),
  corridor: fc(),
  formation: fc(),
  edges: fc(),
  ditches: fc(),
  cable: fc(),
  structures: fc(),
  draft: fc(),
  section: fc(),
  ticks: fc(),
  ...patch,
})
const build = (data: PlanLegendSources, patch: Partial<Parameters<typeof buildPlanLegend>[0]> = {}) =>
  buildPlanLegend({
    sources: data,
    alignments: createDemoProject().alignments,
    maxGradePercent: 12,
    terrainOnly: false,
    showEarthwork: true,
    ...patch,
  })
const entries = (result: ReturnType<typeof build>) => result.flatMap((section) => section.entries)

describe('plan legend follows rendered data', () => {
  it('includes actual alternate-road colours and every present context kind without inventing unused road states', () => {
    const project = createDemoProject()
    const other = project.alignments[1]
    const result = entries(
      build(
        sources({
          roads: fc(line({ selected: true, color: '#d97706' }), line({ id: other.id, color: other.color })),
          context: fc(
            line({ kind: 'stream' }),
            line({ kind: 'existing-road' }),
            area({ kind: 'harvest' }),
            area({ kind: 'avoid' }),
          ),
        }),
      ),
    )
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: expect.any(String), color: other.color, shape: 'line' }),
        expect.objectContaining({ label: 'Harvest areas', color: PLAN_CONTEXT_STYLES.harvest.color, shape: 'area' }),
        expect.objectContaining({ label: 'Existing roads', shape: 'dashed-line' }),
        expect.objectContaining({ label: 'Review areas', shape: 'area' }),
        expect.objectContaining({ label: 'Streams', shape: 'dashed-line' }),
      ]),
    )
    expect(result.some((entry) => entry.label === 'No terrain under it' || entry.label.startsWith('Over '))).toBe(false)
    const emptyLine = { ...line({ id: other.id }), geometry: { type: 'LineString' as const, coordinates: [] } }
    expect(build(sources({ roads: fc(emptyLine) }))).toEqual([])
  })
  it('tracks active grade states and drops terrain-dependent earthwork styles when that layer is hidden', () => {
    const data = sources({
      roads: fc(line({ selected: true, color: '#dc2626' }), line({ selected: true, color: '#9ca3af' })),
      corridor: fc(area({ color: '#3b82f6', beyond: false }), area({ color: '#dc2626', beyond: true })),
      formation: fc(area()),
      edges: fc(line()),
      ditches: fc(line()),
    })
    const all = entries(build(data, { maxGradePercent: 9 }))
    expect(all.map((entry) => entry.label)).toContain('Over 9% grade')
    expect(all.map((entry) => entry.label)).toContain('Mostly fill')
    expect(all.map((entry) => entry.label)).not.toContain('Mostly cut')
    expect(build(data, { showEarthwork: false }).map((section) => section.id)).not.toContain('earthwork')
    expect(build(data, { terrainOnly: true }).map((section) => section.id)).not.toContain('earthwork')
    expect(entries(build(data, { terrainOnly: true })).some((entry) => entry.label === 'Terrain transect')).toBe(true)
  })
  it('groups repeated supply paths by their actual style while distinguishing loaded, return and reused routes', () => {
    const data = sources({
      overlay: fc(
        line({ kind: 'complete-cost-path', pathRole: 'access', color: '#0f766e' }),
        line({ kind: 'complete-cost-path', pathRole: 'loaded', color: '#ca8a04', label: 'Pit A' }),
        line({ kind: 'complete-cost-path', pathRole: 'loaded', color: '#ca8a04', label: 'Pit B' }),
        line({ kind: 'complete-cost-path', pathRole: 'return', color: '#9333ea' }),
        point({ kind: 'fsr-target', color: '#0284c7' }),
        line({ kind: 'reviewed-existing-road', label: 'Reviewed section', color: '#0284c7' }),
        line({ kind: 'live-route-preview', color: '#e11d48' }),
        area({ label: 'Polygon not rendered by the exploration layer', color: '#000000' }),
      ),
    })
    const result = entries(build(data))
    expect(result).toHaveLength(6)
    expect(result.filter((entry) => entry.label === 'Loaded material haul')).toEqual([
      expect.objectContaining({ color: '#ca8a04', shape: 'dashed-line' }),
    ])
    expect(result.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([
        'Reused access route',
        'Empty return route',
        'FSR connection target',
        'Live route preview',
      ]),
    )
    expect(build(sources())).toEqual([])
  })
  it('covers drainage, structures and cable styles, including all warnings and selected markers', () => {
    const result = entries(
      build(
        sources({
          drainage: fc(
            line({ role: 'stream-existing' }),
            line({ role: 'stream-design' }),
            line({ role: 'diversion' }),
            point({ role: 'pond' }),
            point({ role: 'low-point' }),
            point({ role: 'other-review' }),
          ),
          structures: fc(
            line({ color: '#0284c7' }),
            line({ color: '#d97706' }),
            line({ color: '#e11d48', selected: true }),
          ),
          cable: fc(line()),
        }),
        { cableSupports: true, cableCursor: true },
      ),
    )
    expect(result.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([
        'Existing-ground drainage',
        'Design-surface drainage',
        'Redirected flow',
        'New ponding',
        'Cross-drain candidate',
        'Drainage review point',
        'Culvert',
        'Culvert · review flags',
        'Selected culvert',
        'D-line / cable',
        'Yarder / tailhold',
        'D-line position',
      ]),
    )
    expect(result.find((entry) => entry.label === 'Existing-ground drainage')?.shape).toBe('dashed-line')
    expect(result.find((entry) => entry.label === 'Redirected flow')?.color).toBe('#dc2626')
  })
  it('explains drawing and landing-screen symbols only while present', () => {
    const data = sources({
      overlay: fc(
        line({ kind: 'radial-spoke', status: 'clear', color: '#15803d' }),
        line({ kind: 'radial-spoke', status: 'conflict', color: '#dc2626' }),
        line({ kind: 'radial-spoke', status: 'unknown', color: '#6b7280' }),
        point({ kind: 'radial-center', color: '#7c3aed' }),
        point({ kind: 'radial-spoke', color: '#be185d' }),
        point({ kind: 'peg-preview', color: '#e11d48' }),
      ),
      section: fc(line()),
      ticks: fc(line()),
    })
    const labels = entries(
      build(data, {
        selection: true,
        draftPoints: true,
        editing: true,
        insertControls: true,
        crossingMarkers: true,
        curveLabels: true,
        curveHandle: true,
      }),
    ).map((entry) => entry.label)
    expect(labels).toEqual(
      expect.arrayContaining([
        'Selected station',
        'Station ticks',
        'Selected road feature',
        'Stream crossing review',
        'Horizontal curve radius',
        'Horizontal control points',
        'Drag to bend the road',
        "Drag to change the curve's radius",
        'Drawing preview',
        'Landing',
        'Selected spoke position',
        'Proposed peg',
      ]),
    )
    expect(labels.filter((label) => label.startsWith('Landing spoke'))).toHaveLength(3)
    expect(entries(build(sources())).map((entry) => entry.label)).not.toContain('Drawing preview')
  })
})

describe('plan legend with the road coloured by grade class', () => {
  it('names each class colour shown by its own label', () => {
    const result = build(
      sources({
        roads: fc(
          line({ selected: true, color: '#16a34a', legendLabel: 'Grade 0–6 %' }),
          line({ selected: true, color: '#dc2626', legendLabel: 'Over the 12 % limit' }),
          line({ selected: true, color: '#9ca3af' }),
        ),
      }),
    )
    expect(entries(result).map((entry) => entry.label)).toEqual([
      'Grade 0–6 %',
      'Over the 12 % limit',
      'No terrain under it',
    ])
  })
})

describe('plan legend with the road coloured by cost', () => {
  it('lists ranked segments in rank order, the other roads under their own heading, and names the heading', () => {
    const alternative = createDemoProject().alignments[0]
    const result = build(
      sources({
        roads: fc(
          line({ selected: false, id: alternative.id, color: '#0ea5e9' }),
          line({ selected: true, color: '#3b528b', legendLabel: '2–4×', legendOrder: 3 }),
          line({ selected: true, color: '#9ca3af', legendLabel: 'Unknown', legendOrder: 6 }),
          line({ selected: true, color: '#fde725', legendLabel: 'Under', legendOrder: 0 }),
          line({ selected: true, color: '#3b528b', legendLabel: '2–4×', legendOrder: 3 }),
        ),
      }),
      { roadsHeading: { title: 'Cost per metre', description: 'Whole estimate · road average $410/m' } },
    )
    const roads = result.find((section) => section.id === 'roads')!
    expect(roads.title).toBe('Cost per metre')
    expect(roads.description).toBe('Whole estimate · road average $410/m')
    expect(roads.entries.map((entry) => entry.id)).toEqual(['active-#fde725', 'active-#3b528b', 'active-#9ca3af'])
    expect(roads.entries.map((entry) => entry.label)).toEqual(['Under', '2–4×', 'Unknown'])
    const others = result.find((section) => section.id === 'other-roads')!
    expect(others.title).toBe('Other roads')
    expect(others.entries.map((entry) => entry.id)).toEqual([`alternative-${alternative.id}`])
  })

  it("draws ramp segments as the heading's ramp, with no entry of their own", () => {
    const ramp = { colors: ['#fde725', '#440154'], ticks: [{ label: 'low' }, { label: 'high' }], ariaLabel: 'Cost' }
    const result = build(
      sources({
        roads: fc(
          line({ selected: true, color: '#aed744', legendRamp: true }),
          line({ selected: true, color: '#3b528b', legendRamp: true }),
        ),
      }),
      { roadsHeading: { title: 'Cost per metre', ramp } },
    )
    const roads = result.find((section) => section.id === 'roads')!
    expect(roads.ramp).toBe(ramp)
    expect(roads.entries).toEqual([])
  })

  it('keeps feature order and the plain heading without ranks', () => {
    const result = build(
      sources({ roads: fc(line({ selected: true, color: '#dc2626' }), line({ selected: true, color: '#d97706' })) }),
    )
    const roads = result.find((section) => section.id === 'roads')!
    expect(roads).toMatchObject({ title: 'Active road' })
    expect(roads.description).toBeUndefined()
    expect(roads.entries.map((entry) => entry.color)).toEqual(['#dc2626', '#d97706'])
  })
})

describe('plan legend with attribute shading', () => {
  it('lists the ranges in their intervals’ order, no value last, after the other display entries', () => {
    const band = (interval: number, legendLabel: string, color: string) =>
      line({ role: 'band', interval, legendLabel, color, legendShape: 'line' })
    const result = build(
      sources({
        display: fc(
          band(2, '3 to 4.5%', '#555500'),
          band(-1, 'Grade: unknown', '#9ca3af'),
          line({ role: 'line', legendLabel: 'Slope stakes', color: '#a16207' }),
          band(0, '0 to 1.5%', '#8e8e00'),
          band(1, '1.5 to 3%', '#717100'),
          band(2, '3 to 4.5%', '#555500'),
        ),
      }),
    )
    const labels = entries(result).map((entry) => entry.label)
    expect(labels.slice(labels.indexOf('Slope stakes'))).toEqual([
      'Slope stakes',
      '0 to 1.5%',
      '1.5 to 3%',
      '3 to 4.5%',
      'Grade: unknown',
    ])
  })
})
