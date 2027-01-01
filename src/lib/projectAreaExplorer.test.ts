import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { normalizeAreaExplorerWorkspace } from './projectAreaExplorer'

const level = (extra: Record<string, unknown> = {}) => ({
  id: 'areas',
  label: 'Areas',
  data: '/data/areas.geojson',
  idProperty: 'id',
  nameProperty: 'name',
  colourBy: [
    { id: 'c', label: 'Coverage', property: 'band', classes: [{ value: 'All', label: 'All', color: '#123456' }] },
  ],
  fields: [{ property: 'pct', label: 'Share', format: 'percent' }],
  ...extra,
})

const workspace = (levels: unknown[]) => ({
  type: 'area-explorer',
  schema: 'area-explorer-v1',
  map: { center: [-124, 54], zoom: 5 },
  levels,
})

describe('normalizeAreaExplorerWorkspace', () => {
  it('reads a level with its defaults', () => {
    const read = normalizeAreaExplorerWorkspace(workspace([level()]))!
    expect(read.map).toEqual({ center: [-124, 54], zoom: 5, minZoom: 3, maxZoom: 15 })
    const [areas] = read.levels
    expect(areas.fields[0]).toEqual({ property: 'pct', label: 'Share', format: 'percent', table: true, card: true })
    expect(areas.sort).toEqual({ property: 'name', direction: 'asc' })
    expect(areas.colourBy[0].otherColor).toBe('#94a3b8')
  })

  it('keeps hectares beside a percentage and a total beside a count, each on its own format only', () => {
    const read = (field: Record<string, unknown>) =>
      normalizeAreaExplorerWorkspace(workspace([level({ fields: [{ property: 'a', label: 'A', ...field }] })]))!
        .levels[0].fields[0]
    expect(read({ format: 'percent', amount: 'a_ha' }).amount).toBe('a_ha')
    expect(read({ format: 'number', of: 'all' }).of).toBe('all')
    expect(read({ format: 'text', amount: 'a_ha', of: 'all' })).not.toHaveProperty('amount')
    expect(read({ format: 'percent', of: 'all' })).not.toHaveProperty('of')
  })

  it('refuses a workspace without a usable level, or with two levels of one id', () => {
    expect(normalizeAreaExplorerWorkspace(workspace([]))).toBeUndefined()
    expect(normalizeAreaExplorerWorkspace(workspace([level({ fields: [] })]))).toBeUndefined()
    expect(normalizeAreaExplorerWorkspace(workspace([level(), level()]))).toBeUndefined()
    expect(normalizeAreaExplorerWorkspace({ ...workspace([level()]), schema: 'area-explorer-v2' })).toBeUndefined()
  })

  it('reads data only from this site or HTTPS', () => {
    expect(normalizeAreaExplorerWorkspace(workspace([level({ data: 'http://example.com/a.json' })]))).toBeUndefined()
    expect(normalizeAreaExplorerWorkspace(workspace([level({ data: '//example.com/a.json' })]))).toBeUndefined()
    expect(normalizeAreaExplorerWorkspace(workspace([level({ data: 'https://example.com/a.json' })]))).toBeDefined()
  })

  it('keeps link templates only when they fill to this site or HTTPS', () => {
    const read = normalizeAreaExplorerWorkspace(
      workspace([
        level({
          links: [
            { label: 'Here', href: '/dev/lidar/coverage/?name={name}' },
            { label: 'Script', href: 'javascript:alert({name})' },
          ],
          focus: { type: 'lidarbc-tiles', outline: 'https://maps.gov.bc.ca/q?where=ID%3D{id}' },
        }),
      ]),
    )!
    expect(read.levels[0].links.map((l) => l.label)).toEqual(['Here'])
    expect(read.levels[0].focus).toEqual({
      type: 'lidarbc-tiles',
      product: 'pointcloud',
      gapLabel: 'No tile listed',
      outline: 'https://maps.gov.bc.ca/q?where=ID%3D{id}',
    })
  })

  it('splits a focused gap only when both parts are named', () => {
    const flown = (value: unknown) =>
      normalizeAreaExplorerWorkspace(workspace([level({ focus: { type: 'lidarbc-tiles', flown: value } })]))!.levels[0]
        .focus!.flown
    expect(flown({ label: 'Flown', unflownLabel: 'Not flown' })).toEqual({ label: 'Flown', unflownLabel: 'Not flown' })
    expect(flown({ label: 'Flown' })).toBeUndefined()
    expect(flown(undefined)).toBeUndefined()
  })

  it('reads in parts only an ArcGIS query, 2 to 12 of them', () => {
    const query = 'https://maps.gov.bc.ca/arcgis/rest/services/x/MapServer/24/query?where=1%3D1&f=geojson'
    const parts = (extra: Record<string, unknown>) =>
      normalizeAreaExplorerWorkspace(workspace([level(extra)]))!.levels[0].parts
    expect(parts({ data: query, parts: 6 })).toBe(6)
    expect(parts({ data: query, parts: 1 })).toBeUndefined()
    expect(parts({ data: query, parts: 13 })).toBeUndefined()
    expect(parts({ data: query, parts: 2.5 })).toBeUndefined()
    expect(parts({ parts: 6 })).toBeUndefined()
  })

  it('drops a drill to a level the package does not hold', () => {
    const drill = { level: 'missing', property: 'code', value: 'code', label: 'Open' }
    const read = normalizeAreaExplorerWorkspace(workspace([level({ drill })]))!
    expect(read.levels[0].drill).toBeUndefined()
  })

  it('drops a hatch whole when a condition cannot be read', () => {
    const hatch = (value: unknown) => {
      const [colouring] = level().colourBy
      return normalizeAreaExplorerWorkspace(workspace([level({ colourBy: [{ ...colouring, hatch: value }] })]))!
        .levels[0].colourBy[0].hatch
    }
    const good = { label: 'Both', color: '#f59e0b', where: [{ property: 'pct', min: 1 }] }
    expect(hatch(good)).toEqual(good)
    expect(hatch({ ...good, value: { property: 'pct', format: 'percent' } })).toEqual({
      ...good,
      value: { property: 'pct', format: 'percent' },
    })
    expect(hatch({ ...good, where: [...good.where, { property: 'gap' }] })).toBeUndefined()
    expect(hatch({ ...good, where: [] })).toBeUndefined()
    expect(hatch({ ...good, color: 'amber' })).toBeUndefined()
    expect(hatch(undefined)).toBeUndefined()
  })

  it('keeps a focus view it knows', () => {
    const view = (focusView: unknown) =>
      normalizeAreaExplorerWorkspace(workspace([level({ colourBy: [{ ...level().colourBy[0], focusView }] })]))!
        .levels[0].colourBy[0].focusView
    expect(view('density')).toBe('density')
    expect(view('rainbow')).toBeUndefined()
  })

  it('reads the BCTS LiDAR package', () => {
    const pkg = JSON.parse(readFileSync('public/data/projects/bcts-operating-areas-lidar.json', 'utf8'))
    const read = normalizeAreaExplorerWorkspace(pkg.workspace)!
    expect(read.levels.map((l) => l.id)).toEqual(['operating-areas', 'business-areas'])
    expect(read.levels[1].drill?.level).toBe('operating-areas')
    expect(read.levels[0].focus?.outline).toContain('{oa_id}')
    expect(read.levels.map((l) => l.parts)).toEqual([6, 6])
  })
})
