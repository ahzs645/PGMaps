import { describe, expect, it } from 'vitest'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { mapColours } from '@/lib/mapApps/colours'
import type { Place } from '@/lib/mapApps/places'
import { strFromU8, unzipSync } from 'fflate'
import { resultCsv, resultWorkbook } from '../src/features/map/tableExport'
import { EMPTY_STATE, parseAppState, serializeAppState, withTableLayout } from '../src/storage/state'
import { displayedColumns, resultTable, tableInView, tableSelection, tableSources } from '@/lib/mapApps/resultTable'
import { nextSortDirection } from '@/lib/mapApps/table'
import { resultGridLayout, rowFields } from '../src/features/map/resultGridLayout'

const base: Place = { title: 'Example', layer: 'Food', detail: [] }
function visit(date: string, n: number) {
  return { date, findings: Array<string>(n).fill('Finding'), critical: n, other: 0, rating: 'Low' }
}
describe('tables follow the map', () => {
  it('keeps layer and legend choices stable when the extent has no matches and scopes exports', () => {
    const rows: Place[] = [
      {
        ...base,
        title: 'Cafe North',
        geometry: { type: 'Point', coordinates: [-122, 54] },
        dining: { rating: 'High' } as Place['dining'],
      },
      {
        ...base,
        title: 'Cafe South',
        geometry: { type: 'Point', coordinates: [-122, 51] },
        dining: { rating: 'Low' } as Place['dining'],
      },
      {
        ...base,
        title: 'Cafe East',
        geometry: { type: 'Point', coordinates: [-122, 54] },
        dining: { rating: 'Low' } as Place['dining'],
      },
    ]
    const legend = mapColours('food', rows, { kind: 'hazard' })
    const all = resultTable(rows, rows, legend)
    const visible = tableInView(all, [-123, 53, -121, 55])
    const groups = tableSources(visible, legend)
    expect(groups.filter((g) => g.kind === 'layer')).toEqual([])
    const low = groups.find((g) => g.label === 'Low')!
    expect(low).toMatchObject({ count: 1, kind: 'band', symbol: 'point' })
    const selected = tableSelection(visible, 'cafe', low)
    expect(selected.map((r) => r.place.title)).toEqual(['Cafe East'])
    expect(resultCsv(selected, displayedColumns(all))).not.toMatch(/South|North/)
    const multi = resultTable([rows[0], { ...rows[1], layer: 'Parks' }], [])
    const empty = tableInView(multi, [0, 0, 1, 1])
    const choices = tableSources(empty)
    expect(choices.map((g) => [g.label, g.count])).toEqual([
      ['Food', 0],
      ['Parks', 0],
    ])
    expect(tableSelection(multi, '', choices[1]).map((r) => r.place.layer)).toEqual(['Parks'])
  })
  it('scopes search and export to features overlapping the open map, preserving unlocated records in All', () => {
    const places: Place[] = [
      { ...base, title: 'Edge', geometry: { type: 'Point', coordinates: [-123, 54] } },
      {
        ...base,
        title: 'Trail',
        geometry: {
          type: 'LineString',
          coordinates: [
            [-124, 54],
            [-121, 54],
          ],
        },
      },
      { ...base, title: 'Elsewhere', geometry: { type: 'Point', coordinates: [-120, 54] } },
      { ...base, title: 'Unknown' },
    ]
    const all = resultTable(places, places)
    const visible = tableInView(all, [-123, 53, -122, 55])
    expect(visible.columns).toBe(all.columns)
    expect(visible.rows.map((r) => r.place)).toEqual(places.slice(0, 2))
    const rows = tableSelection(visible, 'trail', 'Food')
    expect(rows.map((r) => r.place)).toEqual([places[1]])
    expect(resultCsv(visible.rows, displayedColumns(visible))).not.toMatch(/Elsewhere|Unknown/)
    expect(tableInView(all, [0, 0, 1, 1]).rows).toHaveLength(0)
    expect(all.rows).toHaveLength(4)
  })

  it('fits whole fields beside the pinned name at phone, tablet and larger text sizes', () => {
    const places: Place[] = [
      {
        ...base,
        facts: { inspections: [visit('1-May-2025', 3)] },
        geometry: { type: 'Point', coordinates: [-122, 54] },
      },
    ]
    const table = resultTable(places, places, mapColours('food', places))
    const fields = displayedColumns(table)
    for (const width of [320, 375, 390, 430, 768, 1194, 1440]) {
      for (const scale of [1, 1.3, 1.75]) {
        const { fitted, ranges, step } = resultGridLayout(fields, width, scale)
        expect(fitted.map((c) => c.index)).toEqual(fields.map((c) => c.index))
        expect(fitted[0].width + step).toBe(width)
        for (const { start, end } of ranges) {
          expect(fitted.slice(start, end + 1).reduce((sum, c) => c.width + sum, 0)).toBe(step)
        }
        if (scale === 1 && width <= 430) expect(ranges[0]).toEqual({ start: 1, end: 2 })
      }
    }
    const phone = resultGridLayout(fields, 390, 1)
    expect(resultGridLayout(fields, 750, 1).ranges[0]).toEqual({ start: 1, end: 5 })
    expect(phone.ranges[1]).toEqual({ start: 3, end: 4 })
    expect(resultGridLayout(fields.slice(0, 1), 390, 1)).toMatchObject({ width: 390, ranges: [] })
    expect(resultGridLayout(fields, 1440, 1).ranges).toHaveLength(1)
    expect(
      resultGridLayout(displayedColumns(table, { first: 'details', hidden: ['critical'] }), 390, 1).fitted[1].id,
    ).toBe('details')
  })

  it('explains a missing visit once and keeps zero, missing source data and unreported critical counts separate', () => {
    const places = [[], [visit('2-May-2025', 0)], [{ ...visit('1-May-2025', 1), critical: null }]].map(
      (inspections) => ({ ...base, facts: { inspections } }),
    )
    const table = resultTable([...places, base], places, mapColours('food', places))
    const layout = resultGridLayout(displayedColumns(table), 390, 1)
    expect(table.rows[0].cells.slice(1, 4)).toEqual([null, null, 0])
    expect(table.rows[0].missing?.violations).toBe('No inspection')
    expect(rowFields(layout, table.rows[0].missing)[1].width).toBe(layout.step)
    const wide = resultGridLayout(displayedColumns(table), 750, 1)
    const merged = rowFields(wide, table.rows[0].missing)
    expect(merged[1].width).toBe(wide.fitted[1].width + wide.fitted[2].width)
    expect(merged[2]).toBe(wide.fitted[3])
    expect(table.rows[1].cells.slice(1, 3)).toEqual([0, 0])
    expect(table.rows[2].cells.slice(1, 3)).toEqual([1, null])
    for (const row of table.rows.slice(1)) expect(rowFields(layout, row.missing)).toBe(layout.fitted)
    expect(resultCsv(table.rows, displayedColumns(table))).not.toContain('No inspection')
  })
  it('keeps the full feed period after filtering and distinguishes zero from missing', () => {
    const visible = [[visit('1-May-2025', 12), visit('30-Apr-2025', 7)], [], [visit('4-Oct-2025', 0)]].map(
      (inspections) => ({ ...base, facts: { inspections } }),
    )
    const domain = [...visible, { ...base, facts: { inspections: [visit('30-Apr-2026', 1)] } }]
    const colours = mapColours('food', visible, undefined, domain)
    const table = resultTable(visible, domain, colours)
    expect(table.rows[0].cells.slice(1, 5)).toEqual([12, 12, 1, '2025-05-01'])
    expect(table.rows.map((row) => row.color)).toEqual(colours.keys.map((key) => key.color))
    expect(tableSelection(table, '', '', { index: 1, direction: 'asc' }).map((r) => r.cells[1])).toEqual([0, 12, null])
    expect(tableSelection(table, '', '', { index: 1, direction: 'desc' }).map((r) => r.cells[1])).toEqual([12, 0, null])
    expect(nextSortDirection('desc')).toBeNull()
  })
  it('searches across columns within one layer and keeps the original selectable record', () => {
    const stop = { ...base, title: 'Central', layer: 'Stops', facts: { stop: '9012' } }
    const table = resultTable([stop, base], [stop, base])
    const rows = tableSelection(table, '9012 cent', 'Stops')
    expect(rows).toHaveLength(1)
    expect(rows[0].place).toBe(stop)
    expect(tableSelection(table, 'cent', 'Food')).toHaveLength(0)
    expect(table.rows.every((row) => row.cells.length === table.columns.length)).toBe(true)
  })
  it('uses raw active metric values for numeric sorting and safe CSV export', () => {
    const data = [2.9, 2.12, null].map((pm25) => ({
      ...base,
      layer: 'Stations',
      title: '=Station',
      facts: { station: { network: 'Local', id: '1', pm25 } },
    }))
    const table = resultTable(data, data, mapColours('air', data))
    const rows = tableSelection(table, '', '', { index: 1, direction: 'asc' })
    expect(rows.map((row) => row.cells[1])).toEqual([2.12, 2.9, null])
    const csv = toCsv(
      table.columns.map(({ label }, index) => ({
        header: label,
        value: (row: (typeof rows)[number]) => row.cells[index],
      })),
      rows,
      { bom: true },
    )
    expect(csv).toContain("'=Station")
    expect(csv).toContain('µg/m³')
  })
})

describe('table layouts and sharing', () => {
  const data = [
    { ...base, title: 'First', facts: { stop: 'HIDDEN' } },
    { ...base, title: 'Second', facts: { stop: '1234' } },
  ]
  const table = resultTable(data, data)
  it('keeps name pinned, searches visible columns, drops a hidden sort and exports only the selection', () => {
    const reordered = displayedColumns(table, { hidden: ['name'], first: 'details' })
    expect(reordered.map((c) => c.id)).toEqual(['name', 'details', 'stop-id'])
    const columns = displayedColumns(table, { hidden: ['stop-id'] })
    expect(tableSelection(table, 'hidden', '', undefined, columns)).toEqual([])
    const rows = tableSelection(table, '', '', { index: 1, direction: 'asc' }, columns)
    expect(rows.map((r) => r.place)).toEqual(data)
    expect(resultCsv(rows, columns)).not.toContain('HIDDEN')
  })
  it('restores saved columns independently for each map and layer, ignoring invalid IDs', () => {
    let state = withTableLayout(EMPTY_STATE, 'explorer', 'Stops', {
      hidden: ['name', 'stop-id', '!bad'],
      first: 'stop-id',
    })
    state = withTableLayout(state, 'food', '', { hidden: [], first: 'critical' })
    state = withTableLayout(state, 'explorer', '', { hidden: ['details'] })
    const saved = parseAppState(serializeAppState(state))
    expect(saved.tableLayouts).toEqual([
      { map: 'explorer', layer: 'Stops', hidden: ['stop-id'] },
      { map: 'food', layer: '', hidden: [], first: 'critical' },
      { map: 'explorer', layer: '', hidden: ['details'] },
    ])
    expect(withTableLayout(saved, 'explorer', '', { hidden: [] }).tableLayouts).toEqual(saved.tableLayouts?.slice(0, 2))
  })
  it('writes all rows with typed numbers, blank cells, Excel-safe text and visible column order', async () => {
    const columns = displayedColumns(table, { hidden: ['stop-id'], first: 'details' })
    const rows = Array.from({ length: 810 }, (_, i) => ({
      place: base,
      cells: ['=2+3 & <é> 🌲', 'HIDDEN', i === 1 ? null : i],
    }))
    let pauses = 0
    const parts = await resultWorkbook(rows, columns, 'A/B:*?', async () => {
      pauses++
    })
    const bytes = new Uint8Array(parts.reduce((s, c) => s + c.length, 0))
    let offset = 0
    for (const p of parts) {
      bytes.set(p, offset)
      offset += p.length
    }
    const files = unzipSync(bytes)
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
    expect(strFromU8(files['xl/workbook.xml'])).toContain('name="A B"')
    expect(pauses).toBeGreaterThan(0)
    expect(sheet).toContain('=2+3 &amp; &lt;é&gt; 🌲')
    expect(sheet).not.toMatch(/<f>|HIDDEN|r="B3"/)
    expect(sheet).toContain('<c r="B2"><v>0</v>')
    expect(sheet).toContain('<c r="B811"><v>809</v>')
    expect(sheet).toContain('autoFilter ref="A1:B811"')
    expect(sheet).toContain('state="frozen"')
  })
})
