import { describe, expect, it } from 'vitest'
import { geometryBounds, polygonAreaMeters } from '@pgmaps/geo-toolkit/calculations'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { exportProjectJson, parseProjectJson } from '@pgmaps/geo-toolkit/projects'
import type { ImportedCollection } from '@/lib/geoFileImport'
import {
  buildingFeatures,
  footprintImport,
  inventoryCsv,
  olderStudioProjects,
  streetFeatures,
  studioCodec,
  studioFeatures,
  type StudioProject,
} from './project'
import { applyStreetProfile } from './street/placements'
import { presetProfile } from './street/profile'
import { createStudy, inventoryNote } from './study'
import { styledBuildings } from './style'
import type { LngLat, SiteBuilding, UrbanScenario } from './types'
import { readBuildings, readFootprint, readScenario, readSite } from './validation'

const centre: LngLat = [12, 49]
const rect = (width: number, depth: number, east = 0, north = 0) =>
  siteRectangle(offsetPoint(centre, east, north), width, depth)
const building: SiteBuilding = {
  id: 'barn',
  name: 'East block',
  geometry: rect(20, 10),
  source: 'Measured',
  use: 'Residential',
  heightM: 9.5,
  floors: null,
  year: 1991,
  groundM: 0,
}
const scenario: UrbanScenario = {
  site: rect(100, 80),
  baseline: [building],
  proposed: [{ ...building, heightM: 16 }],
  floorHeightM: 3.2,
  corridor: [centre, offsetPoint(centre, 0, 35)],
}
const project: StudioProject = {
  format: 'urban-studio-v1',
  name: 'Our plan',
  street: presetProfile(),
  colorMode: 'change',
  scenario,
}
function file(geometry: GeoJSON.Geometry, properties: GeoJSON.GeoJsonProperties = {}): ImportedCollection {
  return {
    name: 'Blocks',
    skipped: 0,
    collection: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry, properties }] },
  }
}

describe('Urban studio projects', () => {
  it('round-trips paired inventories, street placement, raw attributes and style independently', () => {
    const portable = exportProjectJson(project, studioCodec)
    expect(portable.filename).toBe('Our_plan.json')
    const loaded = parseProjectJson(portable.content, studioCodec)
    expect(loaded).toEqual(project)
    expect(loaded.scenario.baseline[0]).not.toBe(loaded.scenario.proposed[0])
    expect(loaded.scenario.baseline[0].floors).toBeNull()
    expect(loaded.scenario.baseline[0].groundM).toBe(0)
    expect(studioFeatures(createStudy(loaded.scenario), loaded.scenario, loaded.street, true).features).toHaveLength(2)
  })
  it('round-trips named boundaries, rejects ambiguous ones and keeps older projects unchanged', () => {
    const areas = [
      { name: 'Campus', site: scenario.site },
      { name: 'West', site: rect(40, 42, -10) },
    ]
    const portable = exportProjectJson({ ...project, areas }, studioCodec)
    expect(parseProjectJson(portable.content, studioCodec)).toEqual({ ...project, areas })
    expect(() => parseProjectJson(JSON.stringify({ ...project, areas: [...areas, areas[0]] }), studioCodec)).toThrow()
    const empty = exportProjectJson({ ...project, areas: [] }, studioCodec)
    expect(parseProjectJson(empty.content, studioCodec)).toEqual(project)
  })
  it('keeps pinned bands independent of the editor, exporting each segment once', () => {
    const fixed = { corridor: scenario.corridor!, profile: presetProfile('Water Street') }
    const multiple = readScenario({ ...scenario, fixedStreets: [fixed] })
    const exported = exportProjectJson({ ...project, scenario: multiple }, studioCodec)
    const loaded = parseProjectJson(exported.content, studioCodec)
    const next = { ...project.street, bands: project.street.bands.slice(0, 2) }
    const { features } = streetFeatures(loaded.scenario, next)
    expect(features).toHaveLength(fixed.profile.bands.length + 2)
    expect(new Set(features.map((f) => f.properties?.id)).size).toBe(features.length)
    expect(features[0].properties).toMatchObject({ segment: 1, name: 'Water Street' })
    expect(features[features.length - 1].properties).toMatchObject({ segment: 2, name: project.street.name })
    expect(streetFeatures({ ...multiple, corridor: null }, next).features).toEqual(features.slice(0, -2))
    expect(() => readScenario({ ...scenario, fixedStreets: [...Array(21)].fill(fixed) })).toThrow(/20 streets/)
    for (const bad of [
      null,
      { ...fixed, corridor: null },
      { ...fixed, profile: { ...fixed.profile, bands: [] } },
      { ...fixed, profile: {} },
    ]) {
      expect(() => readScenario({ ...multiple, fixedStreets: [bad] })).toThrow()
    }
  })
  it('fits one or all profiles in a single edit and never partially applies an infeasible fit', () => {
    const original = [26, 28].map((width, i) => ({
      corridor: scenario.corridor!,
      profile: { ...presetProfile('Way ' + i), width },
    }))
    const fitted = applyStreetProfile(original, project.street, 'all', true)!
    expect(fitted.map((p) => p.profile.name)).toEqual(['Way 0', 'Way 1'])
    fitted.forEach(({ profile }, i) =>
      expect(profile.bands.reduce((sum, b) => sum + b.width, 0)).toBeCloseTo(original[i].profile.width),
    )
    const selected = applyStreetProfile(original, project.street, 1, false)!
    expect(selected[0]).toBe(original[0])
    expect(selected[1].profile.width).toBe(project.street.width)
    const small = { ...original[1], profile: { ...original[1].profile, width: 1 } }
    expect(applyStreetProfile([original[0], small], project.street, 'all', true)).toBeNull()
    expect(original[0].profile.bands).toEqual(project.street.bands)
  })
  it('preserves whole-floor uses in projects, editable geographic exports and formula-safe tables', () => {
    const ranges = [{ first: 1, last: 1, use: 'Commercial' }]
    const mixed = { ...building, floors: 4, floorUses: ranges }
    const parsed = readScenario({ ...scenario, baseline: [{ ...building, floors: 4 }], proposed: [mixed] })
    const loaded = parseProjectJson(
      exportProjectJson({ ...project, scenario: parsed }, studioCodec).content,
      studioCodec,
    )
    expect(loaded.scenario.proposed[0].floorUses).toEqual(ranges)
    const study = createStudy(parsed)
    const data = studioFeatures(study, parsed, project.street, false)
    const footprint = data.features.find((f) => f.properties?.studioLayer === 'building')
    expect(footprint?.properties).toMatchObject({
      change: 'edited',
      groundUse: 'Commercial',
      use: 'Residential',
      floorUses: ranges,
    })
    const imported = footprintImport({ name: 'Mixed', collection: data, skipped: 0 }, 3.2)
    expect(imported.scenario.proposed[0].floorUses).toEqual(ranges)
    expect(inventoryCsv(study, parsed, false)).toContain('""first"":1')
    const legend = styledBuildings(study, parsed, false, 'use').legend
    expect(legend.type === 'categories' && legend.items.map((item) => item.label)).toEqual([
      'Commercial',
      'Residential',
    ])
    for (const floorUses of [null, '3', [null], [...ranges, ...ranges], [{ first: 1, last: 5, use: 'Mall' }]]) {
      expect(() => readBuildings([{ ...mixed, floorUses }])).toThrow()
    }
  })
  it('isolates names and preserves previous storage if a proposed save fails validation', () => {
    const records = new Map<string, string>()
    const store = olderStudioProjects({
      getItem: (key) => records.get(key) ?? null,
      setItem: (key, value) => records.set(key, value),
    })
    const second = { ...project, name: 'Second site' }
    store.save(project)
    store.save(second)
    expect(store.save({ ...project, colorMode: 'use' }).map((p) => p.name)).toEqual([project.name, second.name])
    expect(() => store.save({ ...second, name: ' ' })).toThrow(/project name/)
    expect(store.read()).toMatchObject([{ colorMode: 'use' }, second])
    expect(store.remove(second.name)).toHaveLength(1)
    expect(store.read()[0].name).toBe(project.name)
  })
  it('rejects unknown schemas, invalid display modes and damaged street data', () => {
    expect(() => studioCodec.parse({ ...project, format: 'another' })).toThrow(/Urban studio/)
    expect(() => studioCodec.parse({ ...project, colorMode: 'toString' })).toThrow(/colour/)
    expect(() => studioCodec.parse({ ...project, street: { ...project.street, bands: [{}] } })).toThrow()
    expect(() => studioCodec.parse({ ...project, scenario: { ...scenario, floorHeightM: 0 } })).toThrow(
      /floor-to-floor/,
    )
  })
  it('rejects repeated ids, impossible dimensions, invalid coordinates, oversized inputs and bad corridors', () => {
    expect(() => readBuildings([building, { ...building, id: ' barn ' }])).toThrow(/unique/)
    expect(() => readBuildings([{ ...building, floors: 1.1 }])).toThrow(/whole number/)
    expect(() => readBuildings(new Array(1001))).toThrow(/1,000/)
    expect(() => readBuildings([{ ...building, heightM: NaN }])).toThrow(/height/)
    expect(() => readSite(rect(20001, 100))).toThrow(/20 km/)
    expect(() =>
      readFootprint({
        type: 'Polygon',
        coordinates: [
          [
            [182, 0],
            [181, 0],
            [182, 1],
            [182, 0],
          ],
        ],
      }),
    ).toThrow(/WGS84/)
    expect(() =>
      readFootprint({
        type: 'Polygon',
        coordinates: [
          [
            [1, 1],
            [2, 1],
            [1, 2],
            [1, 3],
          ],
        ],
      }),
    ).toThrow(/Close each/)
    expect(() => readFootprint({ type: 'Polygon', coordinates: [new Array(2001).fill(centre)] })).toThrow(/2,000/)
    expect(() => readScenario({ ...scenario, corridor: [centre, centre] })).toThrow(/street/)
    expect(() =>
      readScenario({
        ...scenario,
        corridor: [
          [179.999, 0],
          [-179.999, 0],
        ],
      }),
    ).toThrow()
  })
  it('preserves a known baseline in immutable edits and revalidates changed records', () => {
    const checked = readScenario(scenario)
    const edited = readScenario({ ...checked, proposed: [...checked.proposed, { ...building, id: 'other' }] }, checked)
    expect(edited.baseline).toBe(checked.baseline)
    expect(edited.proposed[0]).toBe(checked.proposed[0])
    expect(edited.site).toBe(checked.site)
    expect(() => readScenario({ ...edited, proposed: [{ ...edited.proposed[0], name: '\n' }] }, edited)).toThrow(/name/)
  })
})

describe('Study area and local import', () => {
  it('clips the metric at the site edge and courtyard while preserving whole source geometry', () => {
    const site = rect(100, 100)
    site.coordinates.push(rect(10, 10).coordinates[0])
    const partial = { ...building, id: 'partial', geometry: rect(20, 10, 50) }
    const excluded = { ...building, id: 'excluded', geometry: rect(5, 5) }
    const original = [building, partial, excluded]
    const study = createStudy({ ...scenario, site: readSite(site), baseline: original, proposed: original })
    expect(study.areaM2).toBeCloseTo(9900, 3)
    expect(study.baseline.map((b) => b.id)).toEqual(['barn', 'partial'])
    for (const b of study.proposed) expect(b.footprintM2).toBeCloseTo(100, 4)
    expect(study.proposed[1].geometry).toBe(partial.geometry)
    expect(polygonAreaMeters(study.proposed[1].geometry)).toBeCloseTo(200, 4)
    expect(study.proposed).toBe(study.baseline)
  })
  it('disallows intersecting rings, exterior holes, nested holes, or overlapping parts', () => {
    const a = rect(40, 40).coordinates[0],
      hole = rect(18, 18).coordinates[0]
    const polygon = (...coordinates: GeoJSON.Position[][]) => readFootprint({ type: 'Polygon', coordinates })
    expect(() => polygon(a, rect(10, 10, 19).coordinates[0])).toThrow(/cross/)
    expect(() => polygon(a, rect(10, 10, 55).coordinates[0])).toThrow(/inside/)
    expect(() => polygon(a, hole, rect(5, 5).coordinates[0])).toThrow(/overlap/)
    expect(() => readFootprint({ type: 'MultiPolygon', coordinates: [[a], [hole]] })).toThrow(/overlap/)
    expect(() =>
      readFootprint({ type: 'MultiPolygon', coordinates: [[a], [rect(10, 10, 70).coordinates[0]]] }),
    ).not.toThrow()
  })
  it('reads common aliases, nulls and numeric strings and counts unsuitable features', () => {
    const data = file(rect(20, 10), {
      name: 'Centre',
      'building:levels': '3',
      year_built: '1990',
      'building:use': 'Civic',
      height: ' 10.5 ',
    })
    data.skipped = 2
    data.collection.features.push(
      ...file({ type: 'Point', coordinates: centre }).collection.features,
      ...file(rect(200, 200), { studioLayer: 'study' }).collection.features,
      ...file(rect(10, 10, 40), { height: '' }).collection.features,
    )
    const imported = footprintImport(data, 3.2)
    expect(imported.skipped).toBe(4)
    expect(imported.scenario.baseline).toMatchObject([
      { name: 'Centre', heightM: 10.5, floors: 3, use: 'Civic', source: 'Imported · Blocks', year: 1990 },
      { heightM: null, floors: null, year: null, use: null },
    ])
    expect(imported.scenario.proposed).toBe(imported.scenario.baseline)
    expect(() => footprintImport(file(rect(10, 10), { height: '15 ft' }), 3)).toThrow(/height/)
    expect(() => footprintImport(file({ type: 'Point', coordinates: centre }), 3)).toThrow(/building polygons/)
  })
  it('limits padding on a wide inventory without discarding valid outer edges', () => {
    const wide = rect(19000, 100)
    const { site } = footprintImport(file(wide), 3.2).scenario
    const [w, , e] = geometryBounds(site)!
    const [west, , east] = geometryBounds(wide)!
    expect(w).toBeLessThanOrEqual(west)
    expect(e).toBeGreaterThanOrEqual(east)
    expect(() => readSite(site)).not.toThrow()
    expect(() => footprintImport(file(rect(21000, 100)), 3.2)).toThrow(/20 km/)
  })
  it('describes a designed inventory accurately when the original site is empty', () => {
    expect(inventoryNote({ ...scenario, baseline: [] })).toContain('Design only')
    expect(inventoryNote({ ...scenario, baseline: [], proposed: [] })).toContain('Blank')
  })
})

describe('Urban studio output', () => {
  it('keeps edits and removals separate and proposals free of deleted geometry', () => {
    const proposal = { ...building, id: 'new', name: '=A1+B2', heightM: null, floors: 4, year: null }
    const design = { ...scenario, proposed: [proposal] }
    const study = createStudy(design)
    expect(buildingFeatures(study, design, true)[0].properties).toMatchObject({
      change: 'removed',
      heightM: 9.5,
      displayFloors: 3,
    })
    const after = buildingFeatures(study, design, false)
    expect(after).toHaveLength(1)
    expect(after[0].properties).toMatchObject({
      change: 'added',
      heightM: null,
      displayHeightM: 12.8,
      displayFloors: 4,
    })
    const csv = inventoryCsv(study, design, false)
    expect(csv).toContain('"\'=A1+B2"')
    expect(csv).not.toContain('East block')
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const geo = studioFeatures(study, design, project.street, false)
    const reimported = footprintImport({ name: 'Copy', collection: geo, skipped: 0 }, 3.2)
    expect(reimported.scenario.baseline).toMatchObject([{ heightM: null, floors: 4, name: proposal.name }])
    expect(reimported.skipped).toBe(project.street.bands.length + 1)
  })
  it('exports the full occupied street along its centreline only on the proposed site', () => {
    const study = createStudy(scenario)
    const parts = streetFeatures(scenario, project.street)
    expect(parts.features).toHaveLength(project.street.bands.length)
    const area = parts.features.reduce((sum, f) => sum + polygonAreaMeters(f.geometry), 0)
    expect(area).toBeCloseTo(35 * 24, 1)
    const original = studioFeatures(study, scenario, project.street, true)
    expect(original.features.every((f) => f.properties?.studioLayer !== 'street-band')).toBe(true)
    expect(streetFeatures({ ...scenario, corridor: null }, project.street).features).toEqual([])
  })
  it('uses a common legend and explicit missing category across two inventories', () => {
    const design = {
      ...scenario,
      proposed: [...scenario.proposed, { ...building, id: '2', heightM: null, floors: null }],
    }
    const study = createStudy(design)
    const before = styledBuildings(study, design, true, 'height')
    const after = styledBuildings(study, design, false, 'height')
    expect(after.legend).toEqual(before.legend)
    expect(after.legend).toMatchObject({ type: 'numeric', missing: true })
    expect(after.data.features[1].properties?.displayHeightM).toBeNull()
    expect(after.data.features[0].properties?.color).not.toBe(after.data.features[1].properties?.color)
    expect(styledBuildings(study, design, true, 'change').data.features[0].properties?.change).toBe('edited')
  })
})

describe('Import field aliases and site measurement', () => {
  it('preserves DBF case variants, exact keys, zeroes, and the failing record number', () => {
    const data = file(rect(12, 14), {
      NAME: 'Library',
      HEIGHT_M: '12.5',
      FLOORS: '3',
      USE: 'Community',
      GROUNDM: '0',
      YEAR_BUILT: '1990',
    })
    data.collection.features.push(
      ...file(rect(8, 6, 30), { heightM: '11', HEIGHT_M: 9, floors: '  ', FLOORS: '2', Use: 'Public' }).collection
        .features,
    )
    const { scenario } = footprintImport(data, 3)
    expect(scenario.baseline).toMatchObject([
      { name: 'Library', heightM: 12.5, floors: 3, use: 'Community', groundM: 0, year: 1990 },
      { heightM: 11, floors: 2, use: 'Public' },
    ])
    data.collection.features.push(...file(rect(8, 6, 70), { FLOORS: '2.75' }).collection.features)
    expect(() => footprintImport(data, 3)).toThrow(/floors on feature 3/)
  })

  it.each([54, 84.9])('uses one area scale across a tall site at %s° north', (lat) => {
    const origin: LngLat = [12, lat]
    const convert = (xy: number[]) => offsetPoint(origin, xy[0], xy[1] - 9500)
    const polygon = (points: number[][]): GeoJSON.Polygon => ({
      type: 'Polygon',
      coordinates: [[...points, points[0]].map(convert)],
    })
    const site = polygon([
      [0, 0],
      [19000, 0],
      [0, 19000],
    ])
    const cuts = [
      polygon([
        [0, 0],
        [19000, 0],
        [9500, 9500],
        [0, 9500],
      ]),
      polygon([
        [0, 9500],
        [9500, 9500],
        [0, 19000],
      ]),
    ]
    const baseline = cuts.map((geometry, i) => ({ ...building, id: 'part-' + i, geometry }))
    const result = createStudy({ ...scenario, site, baseline, proposed: baseline, corridor: null })
    const sum = result.proposed.reduce((s, b) => s + b.footprintM2, 0)
    expect(sum / result.areaM2).toBeCloseTo(1, 10)
  })
})
