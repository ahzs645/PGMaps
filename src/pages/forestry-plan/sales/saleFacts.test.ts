import { describe, expect, it } from 'vitest'
import { readShapeFeatures } from '../../dev-forestry/shapeImport'
import { volumeInSummary } from '../../dev-forestry-volume/exportFiles'
import { addBlock, addSale, setEntry, updateSale } from '../../block-planning/edits'
import { importBlocks } from '../../block-planning/imports'
import { emptyPlan } from '../../block-planning/plan'
import type { Given } from '../answers'
import type { Topic, Verdict } from '../rulings'
import { selection, type Note } from '../selection'
import { salesCsv, salesShapefile } from './files'
import { againstTarget, fiscalTotals, m3, saleRows, undatedText, yearText } from './saleFacts'

const ring = (west: number, wide = 0.004) => [
  [west, 54],
  [west + wide, 54],
  [west + wide, 54.004],
  [west, 54.004],
  [west, 54],
]
const shapes: (GeoJSON.Polygon | GeoJSON.MultiPolygon)[] = [
  { type: 'Polygon', coordinates: [ring(-122.5)] },
  { type: 'MultiPolygon', coordinates: [[ring(-122.48, 0.006)], [ring(-122.47, 0.002)]] },
  { type: 'Polygon', coordinates: [ring(-122.45)] },
]
let plan = emptyPlan(2026)
const ids = shapes.map((shape, i) => {
  const made = addBlock(plan, `B${i + 1}`, shape)
  plan = setEntry(made.plan, made.plan.reviewSchedule, made.id, { year: 2026 + i })
  return made.id
})
const sale = addSale(plan, ids.slice(0, 2), 'A98765')
plan = updateSale(sale.plan, sale.id, { offer: { fiscal: 2028, quarter: 'Q1' } })
const scheduleId = plan.reviewSchedule
const volume = (id: string, words: string): Note => ({
  tool: 'timber-volume',
  pick: selection(plan, id, scheduleId)!.pick,
  summary: words,
  date: '22/12/2026, 08:30',
})
const answer = (topic: Topic, verdict: Verdict) => ({ topic, label: topic, verdict, words: '' }) as unknown as Given
const answers = new Map([
  [ids[0], [answer('beside', 'short'), answer('permits', 'settle')]],
  [ids[1], [answer('beside', 'meets'), answer('permits', 'settle')]],
])
const notes = [volume(ids[0], '9,947 m³ over 11.60 ha · Net.'), volume(ids[1], '8,000 m³ over 23.20 ha · Net.')]

describe('a timber sale under one schedule', () => {
  it('adds up its blocks and lists what is left, what falls short first', () => {
    const [row] = saleRows(plan, scheduleId, notes, answers)
    expect(row).toMatchObject({ volume: 17_947, unmeasured: [], years: '2026–2027', verdict: 'short' })
    expect(row.open.map((o) => [o.topic, o.short.length, o.settle.length])).toEqual([
      ['beside', 1, 0],
      ['permits', 0, 2],
    ])
    expect(row.warnings).toEqual(['B1 is cut before the sale is offered in 2027.'])
  })

  it('says a total is a minimum while a block has no volume', () => {
    const [row] = saleRows(plan, scheduleId, notes.slice(0, 1), answers)
    expect(row.unmeasured).toEqual(['B2'])
    expect(m3(row.volume, row.unmeasured.length, row.blocks.length)).toBe('at least 9,947')
    expect(m3(0, 2, 2)).toBe('—')
    const [year] = fiscalTotals([row])
    expect(year).toMatchObject({ fiscal: 2028, sales: 1, unmeasured: 1 })
    expect(againstTarget(year, 20_000)).toBe('up to 10,053 m³ short of your 20,000 m³ target')
    expect(yearText(year, 20_000)).toMatch(
      /^1 sale · 2 blocks, [\d.]+ ha · at least 9,947 m³, with no volume yet for 1 block · up to 10,053 m³ short/,
    )
    expect(yearText(fiscalTotals(saleRows(plan, scheduleId, [], answers))[0], 20_000)).toMatch(/ha · no volume yet$/)
    expect(againstTarget({ ...year, unmeasured: 0 }, 9_000)).toBe('947 m³ over your target')
  })

  it('leaves out a block the schedule does not cut, and sales with no offer date', () => {
    const uncut = setEntry(plan, scheduleId, ids[1], undefined)
    const [row] = saleRows(uncut, scheduleId, notes, answers)
    expect(row.uncut).toEqual(['B2'])
    expect(row.blocks).toHaveLength(1)
    const undated = saleRows(updateSale(plan, sale.id, { offer: null }), scheduleId, notes, answers)
    expect(fiscalTotals(undated)).toEqual([])
    // A year with nothing offered between two that have offers is a gap to see.
    const [sold] = saleRows(plan, scheduleId, [], answers)
    const later = {
      ...sold,
      sale: { ...sold.sale, offer: { ...sold.sale.offer!, fiscal: sold.sale.offer!.fiscal + 2 } },
    }
    const years = fiscalTotals([sold, later])
    expect(years.map((y) => y.sales)).toEqual([1, 0, 1])
    expect(yearText(years[1], 20_000)).toBe('Nothing offered against your 20,000 m³ target')
    expect(undatedText(undated)).toBe('Not in any year, with no offer date: A98765.')
  })

  it('reads a volume only from a summary that states one', () => {
    expect(volumeInSummary('9,947 m³ over 36.00 ha · Net.')).toBe(9947)
    expect(volumeInSummary('No stand here.')).toBeUndefined()
    expect(volumeInSummary(undefined)).toBeUndefined()
  })
})

describe('the sale as files', () => {
  const rows = saleRows(plan, scheduleId, notes, answers)

  it('writes a row a block with what is left on it', () => {
    const [head, first, second, ...rest] = salesCsv(rows, 'Proposed').trim().split(/\r?\n/)
    expect(head).toContain('volume_m3_inventory')
    expect(first).toContain('"A98765","Q1 2027/28","B1","Proposed","2026"')
    expect(first).toContain('Does not meet')
    expect(second).toContain('B2')
    expect(rest).toEqual([])
  })

  it('writes a shapefile this planner reads back as the same sale, with the columns adding up', async () => {
    const parts = Object.entries(salesShapefile(rows, 'A98765')).map(
      ([name, data]) => new File([data as Uint8Array<ArrayBuffer>], name),
    )
    const { features } = await readShapeFeatures(parts)
    const column = (key: string) => features.reduce((sum, f) => sum + Number(f.properties?.[key]), 0)
    expect(features).toHaveLength(3)
    expect(column('VOLUME_M3')).toBe(17_947)
    expect(column('GROSS_HA')).toBeCloseTo(rows[0].hectares, 1)
    const { plan: back } = importBlocks(emptyPlan(2026), { type: 'FeatureCollection', features }, 'A98765.zip')
    expect(back.sales).toMatchObject([{ name: 'A98765', offer: { fiscal: 2028, quarter: 'Q1' } }])
    expect(back.blocks.map((b) => b.name)).toEqual(['B1', 'B2', 'B2'])
    expect(back.schedules.find((s) => s.id === back.reviewSchedule)!.entries[back.blocks[2].id].year).toBe(2027)
  })
})
