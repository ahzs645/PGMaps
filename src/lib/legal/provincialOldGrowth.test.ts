import { describe, expect, it } from 'vitest'
import order from '../../../packages/legal-rules/rules/bc/provincial/non-spatial-old-growth-order.json'

/** The 2004 provincial non-spatial old growth order's tables, transcribed as data. */
const units = order.landscapeUnits.units as {
  id: number
  name: string
  emphasis: string
  page: number
  districts?: string[]
}[]
const unit = (id: number) => units.find((u) => u.id === id)
const row = (table: number, zone: string, note?: RegExp) =>
  order.retention.tables
    .find((t) => t.table === table)!
    .rows.find((r) => r.zone === zone && (!note || note.test((r as { note?: string }).note ?? '')))

describe('provincial non-spatial old growth order, as transcribed', () => {
  it('keeps every row of Appendix 1, Table 1 once, with its printed emphasis and page', () => {
    expect(units).toHaveLength(852)
    expect(new Set(units.map((u) => u.id)).size).toBe(852)
    for (const u of units) {
      expect(['Low', 'Intermediate', 'High', 'Multiple'], `${u.id}`).toContain(u.emphasis)
      expect(u.page).toBeGreaterThanOrEqual(7)
      expect(u.page).toBeLessThanOrEqual(15)
    }
    // Names that wrap onto a second printed line are joined.
    expect(unit(1657)).toMatchObject({ name: 'Lower Morkill/Cushing', emphasis: 'Intermediate' })
    expect(unit(1765)).toMatchObject({ name: 'South Germansen - Upper Manson', emphasis: 'High' })
    expect(unit(1167)).toMatchObject({ name: 'Sloquet-High', emphasis: 'High' })
  })

  it('places the Omineca units in their districts, from DataBC’s landscape unit layer', () => {
    const inDistrict = (code: string) => units.filter((u) => u.districts?.includes(code)).length
    expect(inDistrict('DPG')).toBe(79)
    expect(inDistrict('DMK')).toBe(79)
    expect(inDistrict('DVA')).toBe(80)
    expect(unit(1529)).toMatchObject({ name: 'Dome', emphasis: 'High', districts: ['DPG'] })
    expect(unit(1666)).toMatchObject({ name: 'McBride-Dunster', emphasis: 'Low', districts: ['DPG'] })
    expect(units.filter((u) => !u.districts)).toHaveLength(110)
  })

  it('keeps Tables 1–4 and Appendix 3 as printed', () => {
    expect(row(3, 'SBS')).toEqual({
      zone: 'SBS',
      oldOverYears: 140,
      moreThanPercent: { low: 11, intermediate: 11, high: 16 },
    })
    expect(row(1, 'ESSF')?.moreThanPercent).toEqual({ low: 19, intermediate: 19, high: 28 })
    expect(row(3, 'BWBS', /deciduous/)?.oldOverYears).toBe(100)
    expect(row(3, 'BWBS', /coniferous/)?.oldOverYears).toBe(140)
    const ndt = Object.fromEntries(order.naturalDisturbanceTypes.units.map((u) => [u.bec, u.ndt]))
    expect(ndt).toMatchObject({ SBSwk1: 2, SBSmk1: 3, ESSFwk1: 1, ICHvk2: 1, SBSvk: 2, ESSFmvp: 5 })
    for (const u of order.naturalDisturbanceTypes.units) expect([1, 2, 3, 4, 5]).toContain(u.ndt)
  })
})
