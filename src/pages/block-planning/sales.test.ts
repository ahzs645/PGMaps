import { describe, expect, it } from 'vitest'
import type { Polygon } from 'geojson'
import { addBlock } from './edits'
import { importBlocks, importedSales } from './imports'
import { emptyPlan, parsePlan } from './plan'
import {
  addSale,
  firstCutYear,
  groupByLicence,
  licensedBlocks,
  offerLabel,
  offerYear,
  removeSale,
  setBlockSale,
  updateSale,
} from './sales'

const square = (west: number): Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, 54],
      [west + 0.004, 54],
      [west + 0.004, 54.004],
      [west, 54.004],
      [west, 54],
    ],
  ],
})
const file = (...rows: Record<string, unknown>[]) => ({
  type: 'FeatureCollection',
  features: rows.map((properties, i) => ({ type: 'Feature', properties, geometry: square(-122.5 + i / 100) })),
})
const plan = () =>
  ['North', 'South', 'East'].reduce((p, name, i) => addBlock(p, name, square(-122.5 + i / 100)).plan, emptyPlan(2026))
const again = (p: unknown) => parsePlan(JSON.parse(JSON.stringify(p)))

describe('timber sales', () => {
  it('keeps a block in one sale and reads back from a saved plan', () => {
    const p = plan()
    const [north, south] = p.blocks.map((b) => b.id)
    const first = addSale(p, [north, south])
    const second = addSale(first.plan, [south])
    expect(second.plan.sales?.map((s) => s.name)).toEqual(['Sale 1', 'Sale 2'])
    expect(second.plan.blocks.map((b) => b.sale)).toEqual([first.id, second.id, undefined])
    const offered = updateSale(second.plan, second.id, { name: 'A98765', offer: { fiscal: 2027, quarter: 'Q4' } })
    expect(again(offered)).toEqual(offered)
    expect(() => updateSale(offered, first.id, { name: ' a98765 ' })).toThrow('already called')
    expect(updateSale(offered, second.id, { offer: null }).sales?.[1]).toEqual({ id: second.id, name: 'A98765' })
  })

  it('leaves a plan as it was once its last sale is removed', () => {
    const p = plan()
    const made = addSale(p, [p.blocks[0].id])
    expect(removeSale(made.plan, made.id)).toEqual(p)
  })

  it('refuses a plan whose block names a sale it does not hold', () => {
    const p = addSale(plan(), []).plan
    expect(() => again({ ...p, blocks: p.blocks.map((b) => ({ ...b, sale: 'gone' })) })).toThrow(/sale/)
    expect(() => setBlockSale(p, [p.blocks[0].id], 'gone')).toThrow('not in the plan')
  })

  it('counts fiscal years from April, as the province’s sales schedule does', () => {
    expect(offerLabel({ fiscal: 2027, quarter: 'Q1' })).toBe('Q1 2026/27')
    expect(offerYear({ fiscal: 2027, quarter: 'Q1' })).toBe(2026)
    expect(offerYear({ fiscal: 2027, quarter: 'Q4' })).toBe(2027)
    expect(firstCutYear({ fiscal: 2027, quarter: 'Q2' })).toBe(2026)
    expect(firstCutYear({ fiscal: 2027, quarter: 'Q3' })).toBe(2027)
    expect(offerLabel({ fiscal: 2100, quarter: 'Q2' })).toBe('Q2 2099/00')
  })
})

describe('licence numbers in an imported file', () => {
  const rows = file(
    { ID: 1, BLOCK_ID: 'SUM101', LICENCE_ID: 'A98765', HARVEST_YE: 2027 },
    { ID: 2, BLOCK_ID: 'SUM102', LICENCE_ID: 'A98765' },
    { ID: 3, BLOCK_ID: 'SUM103', LICENCE_ID: 'A98766' },
  )

  it('are kept but not called sales, since a forest licence has one too', () => {
    const { plan: next, added, assumed } = importBlocks(emptyPlan(2026), rows, 'blocks.geojson')
    // Only the first has a year in the file. The rest are said to be assumed.
    expect(assumed).toBe(added.length - 1)
    expect(next.sales).toBeUndefined()
    expect(next.blocks.map((b) => b.name)).toEqual(['SUM101', 'SUM102', 'SUM103'])
    // HARVEST_YE is HARVEST_YEAR as a shapefile stores it.
    expect(next.schedules.find((s) => s.id === next.reviewSchedule)!.entries[next.blocks[0].id].year).toBe(2027)
    expect(importedSales(next, added)).toBe('Kept licence numbers A98765, A98766.')
    const grouped = groupByLicence(next)
    expect(grouped.sales?.map((s) => s.name)).toEqual(['A98765', 'A98766'])
    expect(licensedBlocks(grouped)).toEqual([])
    expect(again(grouped)).toEqual(grouped)
  })

  it('group the blocks for somebody who plans sales, joining a sale already there', () => {
    const start = addSale(emptyPlan(2026), [], 'a98766').plan
    const { plan: next, added } = importBlocks(start, rows, 'blocks.geojson', true)
    expect(next.sales?.map((s) => s.name)).toEqual(['a98766', 'A98765'])
    expect(importedSales(next, added)).toBe('Grouped into timber sales A98765, a98766.')
  })

  it('group the blocks when the file itself gives an auction date', () => {
    const { plan: next } = importBlocks(
      emptyPlan(2026),
      file({ BLOCK: 'One', LICENCE_ID: 'A1', AUCTION_FI: 2027, AUCTION_QU: 'Q3' }, { BLOCK: 'Two', LICENCE_ID: 'B2' }),
      'sales.geojson',
    )
    expect(next.sales).toMatchObject([{ name: 'A1', offer: { fiscal: 2027, quarter: 'Q3' } }])
    expect(next.blocks.map((b) => b.licence)).toEqual(['A1', 'B2'])
  })
})
