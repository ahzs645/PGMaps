import { describe, expect, it } from 'vitest'
import { isClear, NO_PADDING, paddingForSheets, shiftedPoint } from './sheetPadding'

const phone = { width: 390, height: 664 }
const sheet = { top: 64, right: 0, bottom: 340, left: 0 }

describe('keeping the map clear of sheets', () => {
  it('takes the covered edges as padding, and gives back the same one when nothing changed', () => {
    const next = paddingForSheets(NO_PADDING, sheet, phone)
    expect(next).toEqual(sheet)
    expect(paddingForSheets(next, { ...sheet, bottom: 340.4 }, phone)).toBe(next)
  })
  it('leaves the map alone under a sheet pulled right up', () => {
    expect(paddingForSheets(sheet, { ...sheet, bottom: 580 }, phone)).toBe(sheet)
  })
  it('knows whether a point ends up under the sheet', () => {
    const lands = (y: number) => shiftedPoint({ x: 200, y }, NO_PADDING, sheet)
    expect(lands(332)).toEqual({ x: 200, y: 194 })
    expect(isClear(lands(332), sheet, phone)).toBe(true)
    expect(isClear(lands(600), sheet, phone)).toBe(false)
  })
})
