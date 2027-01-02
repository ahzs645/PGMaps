import { describe, expect, it } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { parseKmlText } from '@/lib/geoFileImport'
import { siteDxf, siteKml } from './siteDrawing'
import { siteModel } from './siteModel'
import { streetDxf } from './street/drawing'
import { makeZone, presetProfile } from './street/profile'
import { createStudy } from './study'
import type { LngLat, SiteBuilding, UrbanScenario } from './types'

/** Read the emitted model-space entities, keeping repeated x and y group codes in order. */
function entities(text: string) {
  const lines = text.split('\r\nENTITIES\r\n')[1].split('\r\n')
  const records = []
  for (let i = 0; lines[i + 1] !== 'ENDSEC'; ) {
    const type = lines[i + 1]
    i += 2
    const groups: Record<string, string[]> = {}
    while (i < lines.length && lines[i] !== '0') {
      ;(groups[lines[i]] ??= []).push(lines[i + 1])
      i += 2
    }
    records.push({
      type,
      layer: groups[8][0],
      closed: groups[70]?.[0] === '1',
      points: groups[10].map((x, j) => [Number(x), Number(groups[20][j])]),
      radius: groups[40]?.map(Number)[0],
    })
  }
  return records
}

const centre: LngLat = [-122, 54]
const rectangle = (x: number, size: number) => siteRectangle(offsetPoint(centre, x, 0), size, size).coordinates[0]
const building: SiteBuilding = {
  id: 'hall',
  name: 'Hall',
  source: 'City of Prince George',
  heightM: null,
  floors: null,
  use: null,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[rectangle(0, 20), rectangle(0, 8)], [rectangle(45, 20)]],
  },
}
const street = presetProfile()
const fixed = presetProfile('Park Lane', 'Greenway')
const scenario: UrbanScenario = {
  site: { type: 'Polygon', coordinates: [rectangle(0, 100), rectangle(-30, 5)] },
  baseline: [building],
  proposed: [{ ...building, id: 'new' }],
  floorHeightM: 3.2,
  fixedStreets: [{ corridor: [centre, offsetPoint(centre, 0, 30)], profile: fixed }],
  corridor: [centre, offsetPoint(centre, 28, 0)],
}

describe('site KML', () => {
  it('opens in the geographic importer with escaped labels, multipart outlines, holes and clipped areas', () => {
    const name = "Joe's <Hall> & Café"
    const imported = { ...scenario, baseline: [{ ...building, name }] }
    const text = siteKml(createStudy(imported), imported, street, true)
    expect(text).toContain('Joe&apos;s &lt;Hall&gt; &amp; Café')
    expect(text).not.toContain('<Hall>')
    const { collection, skipped } = parseKmlText(text)
    expect(skipped).toBe(0)
    const [boundary, first, ...rest] = collection.features
    expect(boundary.properties?.name).toBe('Site boundary')
    expect(boundary.geometry).toMatchObject({ type: 'Polygon', coordinates: expect.any(Array) })
    expect(first.properties).toMatchObject({ name, source: 'City of Prince George' })
    expect(Number(first.properties?.footprintM2)).toBeCloseTo(636)
    expect(first.geometry.type).toBe('MultiPolygon')
    if (first.geometry.type !== 'MultiPolygon') throw Error('Expected the multipart footprint')
    expect(first.geometry.coordinates.map((polygon) => polygon.length)).toEqual([2, 1])
    expect(rest).toHaveLength(0)
  })

  it('exports all placed bands with the active building scenario', () => {
    const text = siteKml(createStudy(scenario), scenario, street, false)
    const { collection } = parseKmlText(text)
    expect(collection.features[1].properties).toMatchObject({ id: 'new', scenario: 'Proposed' })
    const bands = collection.features.filter((f) => f.properties?.studioLayer === 'street-band')
    expect(bands.filter((f) => f.properties?.segment === 1)).toHaveLength(fixed.bands.length)
    expect(bands.filter((f) => f.properties?.segment === 2)).toHaveLength(street.bands.length)
    expect(text).toContain('Street 1 · Park Lane · Tree row')
  })
})

describe('site plan DXF', () => {
  it('keeps southwest origin, cutouts, multipart footprints and whole intersecting buildings', () => {
    const study = createStudy(scenario)
    const text = siteDxf(study, scenario, street, true)
    expect(text).toContain(`WGS84 origin (longitude, latitude): ${study.bounds[0]}, ${study.bounds[1]}`)
    expect(text).toContain('City of Prince George - Open Data')
    const drawing = entities(text)
    expect(drawing.map((e) => e.layer)).toEqual([
      'SITE',
      'SITE_HOLES',
      'BUILDING_EXISTING',
      'BUILDING_EXISTING_HOLES',
      'BUILDING_EXISTING',
    ])
    expect(drawing.every((e) => e.closed && e.points.length === 4)).toBe(true)
    expect(drawing[0].points[0]).toEqual([0, 0])
    expect(drawing[0].points[2][1]).toBeCloseTo(100)
    expect(drawing[4].points[2][0]).toBeCloseTo(105)
  })

  it('uses all fixed and live streets and skips removed buildings in the proposal', () => {
    const drawing = entities(siteDxf(createStudy(scenario), scenario, street, false))
    expect(drawing.filter((e) => e.layer.startsWith('BUILDING_')).map((e) => e.layer)).toEqual([
      'BUILDING_ADDED',
      'BUILDING_ADDED_HOLES',
      'BUILDING_ADDED',
    ])
    expect(drawing.filter((e) => e.layer === 'STREET_1_BANDS')).toHaveLength(fixed.bands.length)
    expect(drawing.filter((e) => e.layer === 'STREET_2_BANDS')).toHaveLength(street.bands.length)
    const [first, second] = drawing.filter((e) => !e.closed)
    expect(first.layer).toBe('STREET_1_CENTRELINE')
    expect(first.points[1][1]).toBeCloseTo(80)
    expect(second.points[1][0]).toBeCloseTo(78)
  })

  it('retains placed street geometry in DXF and OBJ after clearing the live corridor', () => {
    const saved = { ...scenario, corridor: null }
    const study = createStudy(saved)
    const drawing = entities(siteDxf(study, saved, street, false))
    expect(drawing.filter((e) => e.layer === 'STREET_1_BANDS')).toHaveLength(fixed.bands.length)
    const obj = siteModel(study, saved, street, false)
    expect(obj.match(/^o Street_/gm)).toHaveLength(fixed.bands.length)
    expect(obj).toContain('Park Lane')
    expect(siteModel(study, saved, street, true)).not.toContain('o Street_')
  })
})

describe('street DXF', () => {
  const profile = {
    ...street,
    width: 5,
    length: 20,
    bands: [makeZone('walk'), makeZone('drive')],
    utilities: [{ kind: 'water' as const, fraction: 0.5, depth: 1.6 }],
  }
  profile.bands[0].blocks.push({ kind: 'trees', start: 4, length: 3 })

  it('separates the target width from occupied width and preserves the station, crossing and block extents', () => {
    const drawing = entities(streetDxf(profile, 'plan', 5))
    const points = (name: string) => drawing.find((e) => e.layer === name)!.points
    expect(points('RIGHT_OF_WAY')[2]).toEqual([5, 20])
    expect(points('SECTION_CUT')).toEqual([
      [0, 5],
      [6.25, 5],
    ])
    expect(points('BLOCK_TREES')).toEqual([
      [0, 4],
      [3, 4],
      [3, 7],
      [0, 7],
    ])
    expect(points('CROSSWALK')[2]).toEqual([6.25, 17.5])
    expect(points('ZONE_DRIVE')[2]).toEqual([6.25, 20])
  })

  it('cuts through blocks with true levels, utility depths and façade heights', () => {
    const drawing = entities(streetDxf(profile, 'section', 5))
    expect(drawing.find((e) => e.layer === 'UTILITY_WATER')).toMatchObject({
      type: 'CIRCLE',
      points: [[2.5, -1.6]],
      radius: 0.18,
    })
    expect(drawing.find((e) => e.layer === 'BLOCK_TREES')?.points).toEqual([
      [0, 0.15],
      [3, 0.15],
    ])
    expect(drawing.filter((e) => e.layer === 'FACADE')[1].points).toEqual([
      [8.25, 0],
      [8.25, 6],
    ])
    expect(entities(streetDxf(profile, 'section', 7)).some((e) => e.layer === 'ZONE_WALK')).toBe(true)
  })

  it('rejects empty drawings and cuts beyond the street', () => {
    expect(() => streetDxf({ ...profile, bands: [] }, 'plan', 0)).toThrow(/zone/)
    expect(() => streetDxf(profile, 'section', 21)).toThrow(/cut/)
  })
})
