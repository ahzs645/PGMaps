import { describe, expect, it } from 'vitest'
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import {
  canopyClassColors,
  canopyClassesWith,
  canopyPaletteParam,
  CANOPY_SHEET_COLORS,
  DEFAULT_CANOPY_COLOURING,
  parseCanopyColouring,
  parseCanopyPalette,
  sampleRamp,
} from './canopyColouring'

describe('canopy colouring', () => {
  it('keeps the sheet classes by default and recolours them from a ramp', () => {
    const ramps = (id: string) => (id === 'greys' ? ['#000000', '#ffffff'] : undefined)
    expect(canopyClassColors(DEFAULT_CANOPY_COLOURING, ramps)).toEqual(CANOPY_SHEET_COLORS)
    const greys = canopyClassColors({ ramp: 'greys' }, ramps)
    expect(greys[0]).toBe('#000000')
    expect(greys.at(-1)).toBe('#ffffff')
    expect(canopyClassColors({ ramp: 'greys', reverse: true }, ramps)[0]).toBe('#ffffff')
    expect(canopyClassColors({ ramp: 'unknown' }, ramps)).toEqual(CANOPY_SHEET_COLORS)
    expect(sampleRamp(['#000000', '#ffffff'], 3)[1]).toBe('#808080')
  })

  it('shares one class list per colours and the sheet list for the sheet colours', () => {
    expect(canopyClassesWith(CANOPY_SHEET_COLORS)).toBe(CANOPY_HEIGHT_CLASSES)
    const colors = sampleRamp(['#000000', '#ffffff'], CANOPY_SHEET_COLORS.length)
    const classes = canopyClassesWith(colors)
    expect(canopyClassesWith([...colors])).toBe(classes)
    expect(classes[0].color).toBeNull()
    expect(classes[1].color).toBe('#000000')
  })

  it('carries colours in a tile URL and reads a stored choice', () => {
    const param = canopyPaletteParam(CANOPY_SHEET_COLORS)
    expect(param.startsWith('ff7f7f-4ce600')).toBe(true)
    expect(parseCanopyPalette(param)).toEqual(CANOPY_SHEET_COLORS.map((c) => c.toLowerCase()))
    expect(parseCanopyPalette('ff0000')).toBeNull()
    expect(parseCanopyColouring({ ramp: 'viridis', reverse: true })).toEqual({ ramp: 'viridis', reverse: true })
    expect(parseCanopyColouring({ ramp: 3 })).toEqual(DEFAULT_CANOPY_COLOURING)
    expect(parseCanopyColouring(null)).toEqual(DEFAULT_CANOPY_COLOURING)
  })
})
