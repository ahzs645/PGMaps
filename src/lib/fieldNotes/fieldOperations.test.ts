import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import initSqlJs from 'sql.js'
import { writeGeoPackage } from '../gis/geoPackage'
import { layersFromGeoJson } from '../gis/layers'
import { gisCollection } from './interchange'
import { zipSync } from 'fflate'
import { answer, fillForm, formError, fromRows, toRows, type Submission } from './forms'
import { readNotes, serializeNotes, type FieldNote } from './notebook'
import { incomingCopies } from './revisions'
import { inventory, newAssets } from './project'
import { checkDeparture } from './departure'
import { gridOffset, gridReading } from './elevationGrid'
import { bundleProject, openProjectFile, projectCamera, type PaperMap } from './projectMaps'
import { readPackage, unpackGeometry } from './packageReader'
import { readShapefiles } from './shapefileReader'
import { writeShapefile } from '../gis/shapefile'

const at = '2026-10-10T12:00:00Z'
const pin: FieldNote = { id: 'p', kind: 'point', at, note: '', points: [[1, 1]], title: 'Station' }
const form = fromRows(
  'visit',
  'Visit',
  'site | Site | related*\nday | UTC | recorded*\ngps | GPS | accuracy\nw | Width | number\nd | Depth | number\narea | Area | calculated | w * d\nratio | Ratio | calculated | area / d',
)
describe('Field capture', () => {
  it('derives read-only answers, clears unavailable values and never carries answers into a new form', () => {
    expect(fromRows(form.id, form.title, toRows(form))).toEqual(form)
    let s: Submission = fillForm({ form, answers: { site: 'p' } }, { at, source: 'gps', accuracyM: 0 })
    s = answer(answer(s, form.fields[3], '2.5'), form.fields[4], '3')
    expect(s.answers).toEqual({ site: 'p', day: '2026-10-10', gps: 0, w: 2.5, d: 3, area: 7.5, ratio: 2.5 })
    expect(formError(s)).toBeUndefined()
    expect(formError({ ...s, answers: { ...s.answers, ratio: 9 } })).toMatch(/Recalculate/)
    expect(fillForm(s, { at, source: 'map', accuracyM: 3 }).answers.gps).toBeUndefined()
    expect(answer(s, form.fields[4], '0').answers).toMatchObject({ area: 0 })
    expect(answer(s, form.fields[4], '0').answers.ratio).toBeUndefined()
    expect(answer(s, form.fields[4], '').answers.area).toBeUndefined()
    expect(fillForm({ form: s.form, answers: {} }, { at }).answers).toEqual({ day: '2026-10-10' })
    expect(() => fromRows('bad', 'Bad', 'a | X | calculated | fn()')).toThrow()
    expect(() => fromRows('bad', 'Bad', 'a | X | calculated | b + b\nb | B | number')).toThrow()
  })
  it('keeps relations in full files and remaps them when keeping both team copies', () => {
    const child = { ...pin, id: 'c', submission: fillForm({ form, answers: { site: 'p' } }, { at }) }
    const notes = readNotes(serializeNotes([pin, child]))
    const copies = incomingCopies(notes, ['p'], () => 'other')
    expect(copies[1].submission?.answers.site).toBe('other')
    expect(notes[1].submission?.answers.site).toBe('p')
    expect(checkDeparture({ ...newAssets(), notes: [child], forms: [] }).problems.join()).toMatch(/missing related/)
  })
})
const map = (west: number, east: number): PaperMap => ({
  kind: 'geotiff',
  name: 'Grid ' + west,
  registration: {
    page: 1,
    crs: 'EPSG:4326',
    errorM: 0,
    corners: [
      [west, 2],
      [east, 2],
      [east, 0],
      [west, 0],
    ],
  },
  image: new Uint8Array([255, 216, 255, 192, 0, 11, 8, 0, 128, 0, 128, 1, 1, 17, 0, 255, 217]),
})
it('retains elevation values, holes and sampled resolution in a project and rejects a truncated grid', () => {
  const grid = {
    width: 128,
    height: 128,
    west: 0,
    north: 2,
    epsg: 4326,
    dx: 2 / 128,
    dy: 2 / 128,
    min: 0,
    max: 120,
    missing: 1,
    reduced: true,
    unit: 'm',
  }
  const cells = new Float32Array(128 * 128)
  cells.set([120, NaN])
  const sheet = { ...map(0, 2), elevation: { grid, bytes: new Uint8Array(cells.buffer) } }
  const project = { ...newAssets(), maps: [sheet], activeMap: 0, forms: [], notes: [] }
  const roundTrip = openProjectFile(bundleProject(project))
  expect(projectCamera({ ...roundTrip, camera: { lng: 12, lat: 1, z: 13 } })).toBeUndefined()
  const inside = { lng: 1, lat: 1, z: 13 }
  expect(projectCamera({ ...roundTrip, camera: inside })).toEqual(inside)
  expect(checkDeparture(roundTrip).summary).toContain('1 elevation grid')
  const saved = roundTrip.maps![0] as PaperMap
  expect(saved.elevation?.grid).toEqual(grid)
  const view = new DataView(saved.elevation!.bytes.buffer, saved.elevation!.bytes.byteOffset)
  expect(gridReading(grid, view.getFloat32(gridOffset(grid, 0.01, 1.99)!, true))).toBe('Sampled elevation 120.00 m')
  expect(gridReading(grid, view.getFloat32(gridOffset(grid, 0.02, 1.99)!, true))).toMatch(/No elevation/)
  expect(gridOffset(grid, 2, 2)).toBeUndefined()
  sheet.elevation.bytes = sheet.elevation.bytes.subarray(1)
  expect(() => bundleProject(project)).toThrow()
})
describe('Offline readiness', () => {
  const route: FieldNote = {
    ...pin,
    id: 'r',
    kind: 'line',
    title: 'Access',
    points: [
      [1, 1],
      [4, 1],
    ],
  }
  const project = { ...newAssets(), maps: [map(0, 2), map(2, 5)], activeMap: 0, forms: [], notes: [pin, route] }
  it('uses every map, tests between vertices and verifies device copies and required items', () => {
    const reopened = openProjectFile(bundleProject(project))
    expect(checkDeparture(reopened).problems).toEqual([])
    expect(checkDeparture({ ...project, maps: [map(0, 2), map(3, 5)] }).problems.join()).toContain('Access')
    const missing = checkDeparture({ ...project, notes: [], maps: [] }, inventory(project)).problems.join()
    expect(missing).toContain('Station')
    expect(missing).toContain('Access')
    expect(missing).toContain('Grid 0')
    expect(checkDeparture(project, [], [], () => false).problems).toHaveLength(2)
    expect(checkDeparture(project, [], [{ label: 'Culvert', points: [[5.1, 1]] }]).problems.join()).toContain('Culvert')
    expect(checkDeparture({ ...project, activeMap: -1 }).problems.join()).toMatch(/Select/)
  })
  it('uses actual quadrilaterals instead of rectangular extents', () => {
    const sheet = map(0, 2)
    sheet.registration.corners = [
      [0, 1],
      [1, 2],
      [2, 1],
      [1, 0],
    ]
    expect(
      checkDeparture({ ...project, maps: [sheet], notes: [{ ...pin, points: [[0.2, 0.2]] }] }).problems.join(),
    ).toContain('Station')
  })
})
function geometry() {
  const bytes = new Uint8Array(29),
    v = new DataView(bytes.buffer)
  bytes.set([71, 80, 0, 1, 0, 0, 0, 0, 1, 1])
  v.setInt32(4, 3005, true)
  v.setFloat64(13, 1_000_000, true)
  v.setFloat64(21, 0, true)
  return bytes
}
describe('Shared GIS imports', () => {
  it('remaps inspections across two real GeoPackage tables and rejects a missing parent', async () => {
    const SQL = await initSqlJs({
      wasmBinary: new Uint8Array(
        readFileSync(new URL('../../../node_modules/sql.js/dist/sql-wasm.wasm', import.meta.url)),
      ).buffer,
    })
    const line: FieldNote = {
      ...pin,
      kind: 'line',
      id: 'road',
      points: [
        [1, 1],
        [1, 2],
      ],
    }
    const visit = { ...pin, submission: fillForm({ form, answers: { site: line.id, w: 3, d: 4 } }, { at }) }
    const { layers } = layersFromGeoJson(gisCollection([visit, line]), { name: 'field_notes' })
    const db = new SQL.Database(writeGeoPackage(SQL, layers).bytes)
    try {
      let i = 0
      const read = (names: string[]) =>
        readPackage(
          async (sql) => {
            const result = db.exec(sql)[0]
            return result?.values.map((row) => Object.fromEntries(result.columns.map((c, j) => [c, row[j]]))) ?? []
          },
          () => 'copy' + i++,
          at,
          [form],
          async () => names,
        )
      const notes = await read(['field_notes_lines', 'field_notes_points'])
      const child = notes.find((n) => n.kind === 'point')!
      expect(child.submission?.answers).toMatchObject({ area: 12, site: notes.find((n) => n.kind === 'line')!.id })
      await expect(read(['field_notes_points'])).rejects.toThrow(/matching record/)
      expect(await read(['field_notes_lines'])).toHaveLength(1)
    } finally {
      db.close()
    }
  })
  it('only queries selected tables and transforms BC Albers without mutating the source', async () => {
    const bytes = geometry()
    const log: string[] = []
    const query = async (sql: string) => {
      log.push(sql)
      if (sql.includes('application_id')) return [{ application_id: 0x47504b47 }]
      if (sql.includes('sqlite_master'))
        return ['gpkg_contents', 'gpkg_spatial_ref_sys', 'gpkg_geometry_columns', 'sites', 'other'].map((name) => ({
          name,
        }))
      if (sql.includes('JOIN'))
        return ['sites', 'other'].map((t, i) => ({
          t,
          c: 'shape',
          s: 3005,
          z: 0,
          m: 0,
          org: 'EPSG',
          epsg: i ? 99999 : 3005,
          geom: 'POINT',
        }))
      if (sql.includes('FROM "sites"')) return [{ shape: bytes, score: 3 }]
      return []
    }
    const notes = await readPackage(
      query,
      () => 'id',
      at,
      [],
      async (layers) => {
        expect(layers[1].problem).toMatch(/Unsupported/)
        return ['sites']
      },
    )
    expect(log.some((s) => s.includes('FROM "other"'))).toBe(false)
    expect(notes[0].points[0][0]).toBeCloseTo(-126, 6)
    expect(notes[0].points[0][1]).toBeCloseTo(45, 6)
    expect(notes[0].submission?.answers.field_0).toBe(3)
    expect(() => unpackGeometry(bytes)).toThrow()
    expect(
      await readPackage(
        query,
        () => 'id',
        at,
        [],
        async () => [],
      ),
    ).toEqual([])
  })
  it('opens only selected Shapefiles and keeps numeric columns', async () => {
    const files = (name: string) =>
      writeShapefile({
        name,
        type: 'point',
        fields: [{ name: 'SCORE', type: 'N', length: 4 }],
        features: [{ point: [-122, 53], attributes: { SCORE: 12 } }],
      })
    const data = zipSync({ ...files('East'), ...files('West') })
    const notes = await readShapefiles(
      data,
      () => 'id',
      at,
      async () => ['East'],
    )
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({ points: [[-122, 53]], submission: { answers: { field_0: 12 } } })
    const broken = files('East')
    delete broken['East.prj']
    await expect(readShapefiles(zipSync(broken), () => 'id', at)).rejects.toThrow(/prj/)
  })
})
