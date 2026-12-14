import { describe, expect, it } from 'vitest'
import { ColourTableError, colourAt, parseColourTable, sampleColourTable } from './colourTable'

// Shapes of real wxtools.org files (Ben's BR, NWS Chicago, Classic GRLevelX, GR2Analyst), shortened.
const GRADIENT = `# colorscale for DBZ
TABLE BY someone
Product: BR
Units: DBZ
Step: 5

Color4: -10 0 0 0 0
Color:  10 106  90 205
Color:  20 34 139  34
Color:  70 138 143 255`

describe('parseColourTable', () => {
  it('reads the header and the stops, skipping comments and a free-text credit line', () => {
    const table = parseColourTable(GRADIENT)
    expect(table.product).toBe('BR')
    expect(table.units).toBe('DBZ')
    expect(table.step).toBe(5)
    expect(table.stops.map((stop) => stop.value)).toEqual([-10, 10, 20, 70])
    expect(table.stops[0]).toEqual({ value: -10, from: [0, 0, 0, 0], to: 'next' })
  })

  it('reads a second colour, solid stops, lower-case keys and stops written high to low', () => {
    const table = parseColourTable(`product:BR
units:   dBZ
RF: 64 64 64
color: 35 249 237 4  251 131 2
SolidColor: 50 255 0 0
color: 20 1 249 0 0 96 1`)
    expect(table.stops.map((stop) => stop.value)).toEqual([20, 35, 50])
    expect(table.stops[0].to).toEqual([0, 96, 1, 255])
    expect(table.stops[2].to).toBeNull()
    expect(table.ignored).toEqual(['RF: 64 64 64'])
  })

  it('names the line it cannot read', () => {
    expect(() => parseColourTable('Color: 10 1 2')).toThrow(/Line 1: color takes a value and 3 or 6/)
    expect(() => parseColourTable('Color: ten 1 2 3')).toThrow(ColourTableError)
    expect(() => parseColourTable('Product: BR\nUnits: dBZ')).toThrow(/no Color/)
  })
})

describe('colourAt', () => {
  const table = parseColourTable(GRADIENT)

  it('draws nothing below the first stop and holds the last stop above it', () => {
    expect(colourAt(table, -20)).toBeNull()
    expect(colourAt(table, 70)).toEqual([138, 143, 255, 255])
    expect(colourAt(table, 95)).toEqual([138, 143, 255, 255])
  })

  it('runs a gradient to the next stop, alpha included', () => {
    expect(colourAt(table, 0)).toEqual([53, 45, 103, 128])
    expect(colourAt(table, 15)).toEqual([70, 115, 120, 255])
  })

  it('runs to a stop’s own second colour, and holds a solid one', () => {
    const own = parseColourTable('Color: 0 0 0 0 100 100 100\nSolidColor: 10 9 9 9\nColor: 20 1 1 1')
    expect(colourAt(own, 5)).toEqual([50, 50, 50, 255])
    expect(colourAt(own, 19.9)).toEqual([9, 9, 9, 255])
  })
})

describe('sampleColourTable', () => {
  it('samples evenly, clear where the table draws nothing', () => {
    expect(sampleColourTable(parseColourTable(GRADIENT), -20, 70, 4)).toEqual([
      'transparent',
      'rgb(106 90 205)',
      'rgb(76 141 122)',
      'rgb(138 143 255)',
    ])
  })
})
