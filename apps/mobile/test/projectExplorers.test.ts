import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sceneLayers } from '@/lib/mapApps/projectScene'
import { areaTableColumns, fillTemplate } from '@/maps/project-areas/areaModel'
import { focusLegend, focusViews } from '@/maps/project-areas/focusLegendModel'
import { readFocusedArea } from '@/maps/project-areas/useFocusTiles'
import { chapterViews, projectBook } from '../src/projects/book'
import { SceneSources } from '../src/projects/sources'
import { resultCsv, resultWorkbook } from '../src/features/map/tableExport'
import { displayedColumns } from '@/lib/mapApps/resultTable'
import { areaDrill, areaLayer, areaTable } from '../src/projects/areaData'
import { reader } from '../src/maps/source'
import { readIndex, readOutline, focusGround } from '../src/projects/areaReader'
import { footprintsUrl } from '@/lib/lidar/lidarBcFootprints'

const book = projectBook(
  JSON.parse(
    readFileSync(new URL('../../../public/data/projects/bcts-operating-areas-lidar.json', import.meta.url), 'utf8'),
  ),
)!
const workspace = book.project!.workspace
if (workspace?.type !== 'area-explorer') throw Error('Missing area explorer')
const level = workspace.levels[0]
const focus = level.focus!
const style = sceneLayers(book, book.scenes[0], chapterViews(book, 0)[0].ids)[0]

// Synthetic rectangles at BC latitudes. Never save a live operating boundary.
function rectangle(share: number): GeoJSON.Polygon {
  const east = -123 + 0.03 * share
  return {
    type: 'Polygon',
    coordinates: [
      [
        [-123, 54],
        [east, 54],
        [east, 54.03],
        [-123, 54.03],
        [-123, 54],
      ],
    ],
  }
}
function collection(...rows: [number, Record<string, unknown>][]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: rows.map(([width, properties]) => ({ type: 'Feature', geometry: rectangle(width), properties })),
  }
}
const full = async () => collection([1, {}])
const signal = new AbortController().signal
const tiles = collection([0.4, { OBJECTID: 1, year: 2021, density: 8 }])
const index: typeof fetch = async (_, init) =>
  Response.json(init?.method === 'POST' ? tiles : collection([0.7, { YEAR_: 2021 }]))

it('keeps class visibility, hatch, table columns, numeric percentages and row selection in step', async () => {
  const source = collection(
    [1, { BCTS_OA_SYSID: 1, name: 'One', pointcloud_pct: 40, flown_unavailable_pct: 30, coverage_band: '25–50%' }],
    [0.5, { BCTS_OA_SYSID: 2, name: 'Two', pointcloud_pct: 0, flown_unavailable_pct: 0, coverage_band: 'None' }],
  )
  const filtered = areaLayer(workspace, level, source, style, { 'hide:None': '1' })
  expect(filtered.source?.features.map((f) => f.properties?.name)).toEqual(['One'])
  expect(filtered.area?.hatchIds).toEqual(['1'])
  expect(filtered.legend?.map((e) => e.label)).not.toContain('No point cloud')
  const table = areaTable(filtered.area!)
  expect(table.columns.map((c) => c.label)).toEqual(areaTableColumns(level).map((c) => c.header))
  expect(table.rows).toHaveLength(1)
  expect(table.rows[0].cells[0]).toBe('One')
  expect(table.rows[0].cells[table.columns.findIndex((c) => c.id === 'pointcloud_pct')]).toBe(40)
  const columns = displayedColumns(table)
  const csv = resultCsv(table.rows, columns)
  expect(csv).toContain('Under a point cloud (%)')
  expect(csv).toContain('One')
  expect(csv).not.toContain('Two')
  const chunks = await resultWorkbook(table.rows, columns, level.label, async () => {})
  expect(Buffer.concat(chunks).subarray(0, 2).toString()).toEqual('PK')
  expect(areaLayer(workspace, level, source, style, { hatch: 'off', query: 'One' }).area?.hatchIds).toEqual([])
})

it('drills from a business area with no tile definition into only its operating areas', () => {
  const parent = workspace.levels[1]
  const source = collection([1, { [parent.idProperty]: 'AAA', name: 'Area A', code: 'AAA', coverage_band: '25–50%' }])
  const panel = areaLayer(workspace, parent, source, style, {}).area!
  expect(panel.level.focus).toBeUndefined()
  const drill = areaDrill(workspace, panel, panel.rows[0])!
  expect(chapterViews(book, 0).some((v) => v.ids.includes(drill.id))).toBe(true)
  const children = collection(
    [0.4, { BCTS_OA_SYSID: 1, name: 'In area', business_area_code: 'AAA' }],
    [0.3, { BCTS_OA_SYSID: 2, name: 'Elsewhere', business_area_code: 'BBB' }],
  )
  const opened = areaLayer(workspace, level, children, style, drill.filters)
  expect(opened.area?.from).toBe('Area A')
  expect(opened.area?.rows.map((r) => r.name)).toEqual(['In area'])
})

it('cuts the full outline and produces the same three focus views, years, density and gap shares as web', async () => {
  const data = await readFocusedArea(focus, rectangle(0.5), 'outline', full, signal, index)
  const native = await readFocusedArea(focus, rectangle(0.5), 'outline', full, signal, index, focusGround)
  expect(native.state.ground).toEqual(data.state.ground)
  expect(data.shape).toEqual(rectangle(1))
  expect(data.state.ground?.flownPct).toBeCloseTo(30, 1)
  expect(data.state.ground?.unflownPct).toBeCloseTo(30, 1)
  expect(focusViews(data.state).map((v) => v.label)).toEqual(['Listed', 'Flown', 'Density'])
  const model = focusLegend(focus, data.state, data.tiles, 'flights')
  expect(model.classes[0]).toMatchObject({ label: '2021', detail: '70.0%' })
  expect(model.gaps.map((g) => g.detail)).toEqual(['30.0%', '30.0%'])
  expect(model.sections).toHaveLength(2)
  expect(focusLegend(focus, data.state, data.tiles, 'density').classes).toHaveLength(1)
})

it('keeps the tile view on truncated footprint reads and refuses empty outlines and cancelled selections', async () => {
  const truncated: typeof fetch = async (_, init) =>
    Response.json(init?.method === 'POST' ? tiles : { ...collection(), exceededTransferLimit: true })
  const data = await readFocusedArea(focus, rectangle(1), null, full, signal, truncated)
  expect(data.state).toMatchObject({ ground: null, groundError: true })
  expect(focusViews(data.state).map((v) => v.value)).toEqual(['tiles', 'density'])
  await expect(
    readFocusedArea(focus, rectangle(1), 'outline', async () => collection(), signal, index),
  ).rejects.toThrow('outline')
  await expect(readFocusedArea(focus, rectangle(1), null, full, AbortSignal.abort(), index)).rejects.toThrow(
    'Cancelled',
  )
})

it.runIf(process.env.PGMAPS_LIVE_PROJECT_VIEWS === '1')(
  'reads Alberni through the Field source adapter and focuses it with the shared web overlay',
  async () => {
    const r = reader(signal)
    const [paint] = await new SceneSources(book).load(r, [style], undefined, { query: 'Alberni' })
    const row = paint.area!.rows.findIndex((r) => r.name === 'Alberni')
    expect(row).toBeGreaterThanOrEqual(0)
    const outline = fillTemplate(focus.outline!, [paint.area!.rows[row].properties], { encode: true })
    const shape = paint.source!.features[row].geometry
    if (shape.type !== 'Polygon' && shape.type !== 'MultiPolygon') throw Error('Missing area')
    const reads: string[] = []
    const data = await readFocusedArea(
      focus,
      shape,
      outline,
      readOutline,
      signal,
      (url, init) => {
        reads.push(String(url))
        return readIndex(url, init)
      },
      focusGround,
    )
    expect(reads).toContain(footprintsUrl(data.shape))
    expect(data.state.tiles).toBeGreaterThan(0)
    expect(data.state.groundError).toBe(false)
    expect(data.state.ground?.pieces.length).toBeGreaterThan(0)
    expect(focusViews(data.state)).toHaveLength(3)
  },
  60000,
)
