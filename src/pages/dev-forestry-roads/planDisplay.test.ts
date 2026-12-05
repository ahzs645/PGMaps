import { describe, expect, it } from 'vitest'
import { analyzeRoad, offsetCoordinate } from './engine'
import {
  activeConfiguration,
  assignToClass,
  BUILT_IN_CONFIGURATION_ID,
  BUILT_IN_STYLES,
  classLabelsShown,
  classRank,
  DEFAULT_PLAN_ATTRIBUTE,
  generateIntervals,
  intervalIndex,
  moveClass,
  parsePlanDisplay,
  planDisplayIsEmpty,
  rampAnchors,
  resolveComponent,
  resolveLabels,
  resolveShading,
  uniqueName,
  withComponentStyle,
  withConfiguration,
  withoutClass,
  withoutConfiguration,
  withLabelFormat,
  labelSettings,
  parsePlanDisplay as parseDisplay,
  type PlanDisplayConfiguration,
  type PlanDisplaySettings,
} from './planDisplay'
import {
  attributeBand,
  availableCodes,
  codeLine,
  codePairStrips,
  cutFillZones,
  materialRegions,
  roadDisplayGeometry,
  sectionZones,
  slopeStakeLines,
  stationCodePoints,
  styledRoadFeatures,
} from './planDisplayFeatures'
import { resolveRoadStyles } from './planDisplay'
import { parseProject, serializeProject } from './project'
import { createDemoProject } from './terrain'
import type { Alignment, Coordinate, RoadSettings } from './types'

const origin: Coordinate = [-122.8, 53.9]
const settings: RoadSettings = {
  stationInterval: 10,
  crossSectionHalfWidth: 30,
  maxGradePercent: 12,
  minRadius: 25,
  cutRate: 2,
  fillRate: 3,
  surfacingRate: 4,
  clearingRate: 0.5,
  shrinkFactor: 0.8,
}
function road(id = 'r1', layers?: Alignment['template']['layers']): Alignment {
  return {
    id,
    name: `Road ${id}`,
    color: '#16817a',
    points: [
      { id: 'a', coordinate: origin, radiusM: 0 },
      { id: 'b', coordinate: offsetCoordinate(origin, 0, 100), radiusM: 0 },
    ],
    vertical: [
      { id: 'v0', chainage: 0, elevation: 100, curveLength: 0 },
      { id: 'v1', chainage: 100, elevation: 103, curveLength: 0 },
    ],
    template: {
      leftWidth: 3,
      rightWidth: 3,
      crossfallPercent: 2,
      cutSlope: 1,
      fillSlope: 1.5,
      ditchWidth: 1,
      ditchDepth: 0.4,
      surfaceDepth: 0.2,
      ...(layers ? { layers } : {}),
    },
    overrides: [],
  }
}
/** A sidehill: the ground rises to the east (the road's right looking north), 25 % across the road. */
const metresEast = (lng: number) => (lng - origin[0]) * 111320 * Math.cos((origin[1] * Math.PI) / 180)
const sidehill = {
  elevationAt: (lng: number, lat: number) => 100 + 0.25 * metresEast(lng) + 0.03 * ((lat - origin[1]) * 111320),
}

describe('plan display model', () => {
  it('resolves built-in, configuration and class looks in that order, a value left out inheriting', () => {
    const config: PlanDisplayConfiguration = {
      id: 'c1',
      name: 'Plan',
      styles: { selected: { 'road-edges': { color: '#ff0000' } } },
      classStyles: { k: { selected: { 'road-edges': { width: 2 } }, labels: false } },
    }
    const plain = resolveComponent(config, undefined, 'road-edges', 'selected')
    expect(plain.style.color).toBe('#ff0000')
    expect(plain.style.width).toBe(BUILT_IN_STYLES.selected['road-edges'].width)
    expect(plain.sources.color).toBe('configuration')
    const inClass = resolveComponent(config, 'k', 'road-edges', 'selected')
    expect(inClass.style).toMatchObject({ color: '#ff0000', width: 2 })
    expect(inClass.sources.width).toBe('class')
    // Other roads keep only their centreline unless asked.
    expect(resolveComponent(config, 'k', 'road-edges', 'nonSelected').visible).toBe(false)
    expect(classLabelsShown(config, 'k')).toBe(false)
    expect(classLabelsShown(config, undefined)).toBe(true)
    expect(resolveLabels(config)).toMatchObject({ stations: true, sizePt: 6, background: 'box' })
  })

  it('sets and clears looks so an empty look inherits again', () => {
    let config: PlanDisplayConfiguration = { id: 'c1', name: 'Plan' }
    config = withComponentStyle(config, null, 'nonSelected', 'road-edges', { visible: true, color: '#00ff00' })
    expect(resolveComponent(config, undefined, 'road-edges', 'nonSelected')).toMatchObject({
      visible: true,
      style: { color: '#00ff00' },
    })
    config = withComponentStyle(config, null, 'nonSelected', 'road-edges', {})
    expect(config).toEqual({ id: 'c1', name: 'Plan' })
    config = withComponentStyle(config, 'k', 'selected', 'centreline', { dash: 'dashed' })
    expect(config.classStyles?.k.selected?.centreline?.dash).toBe('dashed')
    config = withComponentStyle(config, 'k', 'selected', 'centreline', undefined)
    expect(config.classStyles).toBeUndefined()
  })

  it('keeps a road in one class, moves classes and drops a removed class from every configuration', () => {
    let s: PlanDisplaySettings = {
      classes: [
        { id: 'a', name: 'Mainline', alignmentIds: ['r1'] },
        { id: 'b', name: 'Spur', alignmentIds: [] },
      ],
      configurations: [{ id: 'c', name: 'C', classStyles: { b: { labels: false } } }],
    }
    s = assignToClass(s, ['r1', 'r2'], 'b')
    expect(s.classes!.map((c) => c.alignmentIds)).toEqual([[], ['r1', 'r2']])
    expect(classRank(s, 'r2')).toBe(1)
    expect(classRank(s, 'nobody')).toBe(2)
    s = moveClass(s, 'b', -1)
    expect(s.classes!.map((c) => c.id)).toEqual(['b', 'a'])
    s = withoutClass(s, 'b')
    expect(s.classes!.map((c) => c.id)).toEqual(['a'])
    expect(s.configurations![0].classStyles).toBeUndefined()
  })

  it('adds, renames and removes configurations; the plan falls back to PGMaps’ own', () => {
    let s = withConfiguration(undefined, { id: 'x', name: 'Cut and fill' })
    s = { ...s, activeId: 'x' }
    expect(activeConfiguration(s).name).toBe('Cut and fill')
    expect(uniqueName(['Cut and fill'], 'Cut and fill')).toBe('Cut and fill (2)')
    s = withoutConfiguration(s, 'x')
    expect(activeConfiguration(s).id).toBe(BUILT_IN_CONFIGURATION_ID)
    expect(planDisplayIsEmpty({ configurations: [] })).toBe(true)
  })

  it('reads a project file’s plan display strictly, dropping only what no longer exists', () => {
    const parsed = parsePlanDisplay(
      {
        classes: [
          { id: 'a', name: 'Main', alignmentIds: ['r1', 'gone'] },
          { id: 'b', name: 'Spur', alignmentIds: ['r1', 'r2'] },
        ],
        configurations: [
          {
            id: 'c',
            name: 'Material',
            classStyles: { a: { selected: { formation: { visible: false } } }, old: { labels: false } },
            shading: { mode: 'material', materials: [{ layer: 'base', visible: false }] },
            codeLines: [{ code: 'left-formation-edge', style: { color: '#123456' } }],
          },
        ],
        activeId: 'missing',
      },
      ['r1', 'r2'],
    )
    expect(parsed.classes!.map((c) => c.alignmentIds)).toEqual([['r1'], ['r2']])
    expect(Object.keys(parsed.configurations![0].classStyles!)).toEqual(['a'])
    expect(parsed.activeId).toBeUndefined()
    expect(() =>
      parsePlanDisplay({ configurations: [{ id: 'c', name: 'X', styles: { selected: { kerb: {} } } }] }, []),
    ).toThrow(/unknown road component/)
    expect(() =>
      parsePlanDisplay(
        {
          configurations: [
            { id: 'c', name: 'X', shading: { mode: 'attribute', intervals: [{ min: 2, max: 1, color: '#000000' }] } },
          ],
        },
        [],
      ),
    ).toThrow(/end above/)
  })

  it('generates RoadEng-style intervals and classifies values with the top interval closed', () => {
    const intervals = generateIntervals(-6, 9, 10, ['#ffff00', '#000000'])
    expect(intervals).toHaveLength(10)
    expect(intervals[0]).toEqual({ min: -6, max: -4.5, color: '#ffff00' })
    expect(intervals[9]).toMatchObject({ min: 7.5, max: 9, color: '#000000' })
    expect(intervalIndex(intervals, -4.5)).toBe(1)
    expect(intervalIndex(intervals, 9)).toBe(9)
    expect(intervalIndex(intervals, 9.01)).toBe(-1)
    expect(intervalIndex(intervals, null)).toBe(-1)
    expect(rampAnchors('viridis').length).toBeGreaterThan(2)
    expect(() => generateIntervals(1, 1, 3, [])).toThrow()
  })

  it('round-trips through the project file and a project without it writes nothing', () => {
    const demo = createDemoProject()
    expect(parseProject(demo).planDisplay).toBeUndefined()
    const id = demo.alignments[0].id
    const planDisplay: PlanDisplaySettings = {
      classes: [{ id: 'main', name: 'Proposed mainline', alignmentIds: [id] }],
      configurations: [{ id: 'c1', name: 'Cut and fill', shading: { mode: 'cut-fill', basis: 'prepared' } }],
      activeId: 'c1',
    }
    const read = parseProject(JSON.parse(serializeProject({ ...demo, planDisplay })))
    expect(read.planDisplay).toEqual(planDisplay)
    // A road removed from the project leaves its class.
    const without = parseProject({
      ...demo,
      planDisplay: { classes: [{ id: 'k', name: 'K', alignmentIds: ['gone'] }] },
    })
    expect(without.planDisplay?.classes?.[0].alignmentIds).toEqual([])
  })
})

describe('a class’s own label format', () => {
  const base: PlanDisplayConfiguration = { id: 'c', name: 'C', labels: { sizePt: 8, background: 'halo' } }
  it('reads over the configuration’s, value by value, and only for its own roads', () => {
    const config = withLabelFormat(base, 'spur', { sizePt: 10, color: '#ff0000' })
    expect(resolveLabels(config, 'spur')).toMatchObject({ sizePt: 10, background: 'halo', color: '#ff0000' })
    expect(resolveLabels(config, 'main')).toMatchObject({ sizePt: 8, background: 'halo' })
    expect(resolveLabels(config).color).toBeUndefined()
    expect(labelSettings(config, 'spur')).toEqual({ sizePt: 10, background: 'halo', color: '#ff0000' })
  })
  it('keeps no value equal to what it inherits, so it follows a later change', () => {
    const config = withLabelFormat(base, 'spur', { sizePt: 8, background: 'box' })
    expect(config.classStyles?.spur?.labelFormat).toEqual({ background: 'box' })
    const cleared = withLabelFormat(config, 'spur', { background: 'halo' })
    expect(cleared.classStyles).toBeUndefined()
    // The configuration's own format drops values equal to PGMaps' default.
    expect(withLabelFormat(base, null, { sizePt: 6 }).labels).toBeUndefined()
  })
  it('survives the project file and keeps the class’s labels switch beside it', () => {
    const config = withLabelFormat({ ...base, classStyles: { spur: { labels: false } } }, 'spur', { sizePt: 11 })
    const parsed = parseDisplay(
      { classes: [{ id: 'spur', name: 'Spur', alignmentIds: [] }], configurations: [config] },
      [],
    )
    expect(parsed.configurations?.[0].classStyles?.spur).toEqual({ labels: false, labelFormat: { sizePt: 11 } })
  })
})

describe('plan display geometry', () => {
  const analysis = analyzeRoad(road(), sidehill, settings)

  it('finds cut uphill and fill downhill in the same section', () => {
    const middle = analysis.stations.find((s) => s.chainage === 50)!
    const zones = sectionZones(middle)!
    expect(zones.kinds).toEqual(['fill', 'cut'])
    // The ground crosses the design between the two catch points, near the centreline.
    expect(zones.breaks[1]).toBeGreaterThan(zones.breaks[0])
    expect(zones.breaks[1]).toBeLessThan(zones.breaks[2])
    expect(Math.abs(zones.breaks[1])).toBeLessThan(3)
  })

  it('draws both cut and fill along a sidehill road, never only the larger one', () => {
    const features = cutFillZones(analysis.stations)
    const kinds = new Set(features.map((f) => f.properties!.kind))
    expect(kinds).toEqual(new Set(['cut', 'fill']))
    const intervals = analysis.stations.length - 1
    expect(features.length).toBe(intervals * 2)
  })

  it('leaves a gap where a section has no ground rather than joining across it', () => {
    const holed = {
      elevationAt: (lng: number, lat: number) =>
        (lat - origin[1]) * 111320 > 45 && (lat - origin[1]) * 111320 < 55 ? NaN : sidehill.elevationAt(lng, lat),
    }
    const gapped = analyzeRoad(road(), holed, settings)
    const missing = gapped.stations.filter((s) => !s.complete).map((s) => s.chainage)
    expect(missing.length).toBeGreaterThan(0)
    for (const f of cutFillZones(gapped.stations)) expect(missing).not.toContain((f.properties!.chainage as number) - 5)
    // Slope stakes break at the gap: two runs.
    expect(slopeStakeLines(gapped.stations).filter((f) => f.properties!.side === 'left').length).toBe(2)
  })

  it('follows a section code through the stations and fills between two codes', () => {
    const points = stationCodePoints(analysis, road().template)
    const codes = availableCodes(points)
    expect(codes[0]).toBe('left-daylight')
    expect(codes).toContain('centreline')
    expect(codes).toContain('right-formation-edge')
    expect(codeLine(analysis.stations, points, 'right-formation-edge')).toHaveLength(1)
    const strips = codePairStrips(analysis.stations, points, 'centreline', 'right-formation-edge')
    expect(strips).toHaveLength(analysis.stations.length - 1)
    expect(codePairStrips(analysis.stations, points, 'centreline', 'no-such-code')).toEqual([])
  })

  it('draws each surfacing course over its footprint, the sloped course narrower', () => {
    const layered = road('r2', [
      { id: 'sg', name: 'Subbase', side: 'both', depthM: 0.3 },
      { id: 'srf1', name: 'Surface', side: 'both', depthM: 0.1, sideSlope: 2 },
    ])
    const result = analyzeRoad(layered, sidehill, settings)
    const regions = materialRegions(result, layered.template)
    const layers = new Set(regions.map((f) => f.properties!.layer))
    expect(layers).toEqual(new Set(['sg', 'srf1']))
    // Bottom course first, so the top one draws over it.
    expect(regions[0].properties!.layer).toBe('sg')
  })

  it('colours an attribute band from values read at the stations, half an interval each side', () => {
    const intervals = generateIntervals(0, 6, 3, ['#ffff00', '#000000'])
    const band = attributeBand(analysis.stations, 'grade', intervals)
    expect(band).toHaveLength((analysis.stations.length - 1) * 2)
    // The profile rises 3 m in 100 m: every station reads 3 %, the middle interval.
    expect(new Set(band.map((f) => f.properties!.interval))).toEqual(new Set([1]))
  })

  it('styles roads without rebuilding geometry, and leaves the analysis untouched', () => {
    const before = JSON.stringify(analysis)
    const template = road().template
    const geometry = roadDisplayGeometry(analysis, template)
    expect(roadDisplayGeometry(analysis, template)).toBe(geometry)
    const formation = geometry.formation()
    const configuration: PlanDisplayConfiguration = {
      id: 'c',
      name: 'Zones',
      shading: { mode: 'cut-fill' },
      styles: { selected: { 'slope-stakes': { visible: true }, formation: { color: '#00ff00' } } },
    }
    const input = {
      alignmentId: 'r1',
      roadColor: '#16817a',
      selected: true,
      analysis,
      template,
      styles: resolveRoadStyles(configuration, undefined, 'selected'),
      configuration,
      shading: configuration.shading!,
      reach: 30,
      rank: 0,
    }
    const styled = styledRoadFeatures(input)
    expect(geometry.formation()).toBe(formation)
    expect(styled.formation[0].properties).toMatchObject({ color: '#00ff00', alignmentId: 'r1' })
    expect(styled.display.some((f) => f.properties?.legendLabel === 'Slope stakes')).toBe(true)
    expect(
      new Set(styled.display.filter((f) => f.properties?.role === 'fill').map((f) => f.properties!.legendLabel)),
    ).toEqual(new Set(['Cut', 'Fill']))
    // A non-selected road with the built-in looks draws nothing beyond its centreline.
    const other = styledRoadFeatures({
      ...input,
      selected: false,
      configuration: { id: 'x', name: 'x' },
      shading: { mode: 'dominant' },
      styles: resolveRoadStyles({ id: 'x', name: 'x' }, undefined, 'nonSelected'),
    })
    expect([...other.corridor, ...other.formation, ...other.edges, ...other.ditches, ...other.display]).toEqual([])
    expect(JSON.stringify(analysis)).toBe(before)
  })
})

describe('attribute shading with no field chosen', () => {
  it('reads the field the dialog shows first, so what is shown is what is drawn', () => {
    const configuration = {
      id: 'c',
      name: 'C',
      shading: { mode: 'attribute' as const, intervals: [{ min: 0, max: 1, color: '#000000' }] },
    }
    expect(resolveShading(configuration).attribute).toBe(DEFAULT_PLAN_ATTRIBUTE)
    const chosen = { ...configuration, shading: { ...configuration.shading, attribute: 'radius' as const } }
    expect(resolveShading(chosen).attribute).toBe('radius')
    expect(resolveShading({ id: 'd', name: 'D' })).toEqual({ mode: 'dominant' })
  })
})
