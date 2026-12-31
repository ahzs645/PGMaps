import { describe, expect, it } from 'vitest'
import type { Frame } from './geometry'
import { isLayerBorneOut, layerModel } from './layers'
import { sectionFaults, sectionHoles, sectionLines, SECTION_COLUMNS, type SectionLine } from './sections'

const frame: Frame = { longitude: -122, latitude: 53, level: 1000, shift: 0 }
const top = (section: string, south: number, name: string, up: (east: number) => number): SectionLine => ({
  section,
  kind: 'top',
  name,
  points: [0, 200, 400].map((east) => [east, up(east), south]),
})
/** Three sections 50 m apart over two beds that dip to the east. */
const drawn = [0, 50, 100].flatMap((south) => [
  top(`${south} N`, south, 'Shale', (east) => 90 - east / 10),
  top(`${south} N`, south, 'Greywacke', (east) => 60 - east / 10),
])

describe('traced cross sections', () => {
  it('reads the lines of one report', () => {
    const at = Object.fromEntries(SECTION_COLUMNS.map((name, index) => [name, index]))
    const rows = [
      ['7', 'A', '1', 'top', 'Shale', '-122', '53', '1010'],
      ['7', 'A', '1', 'top', 'Shale', '-121.99', '53', '1000'],
      ['7', 'A', '2', 'top', 'Alone', '-122', '53', '1010'],
      ['7', 'A', '3', 'top', 'Broken', '-122', '', '1010'],
      ['8', 'A', '1', 'top', 'Other', '-122', '53', '1010'],
    ]
    const [line, ...rest] = sectionLines({ rows, at }, '7', frame)
    expect(rest).toEqual([])
    expect(line).toMatchObject({ section: 'A', name: 'Shale' })
    expect(line.points[0][1]).toBe(10)
    expect(line.points[1][0]).toBeCloseTo(670, -1)
  })
  it('makes layers of beds only sections name, and hides a whole section to check them', () => {
    const { layers } = layerModel(sectionHoles(drawn), 150)
    expect(layers.map(({ name }) => name)).toEqual(['Shale', 'Greywacke'])
    expect(layers[0].check).toMatchObject({ holes: 0, sections: 3, tested: 3 })
    expect(layers[0].check.miss).toBeLessThan(3)
    expect(isLayerBorneOut(layers[0].check)).toBe(false)
  })
  it('fits a plane to a fault seen in several sections', () => {
    const seen = [0, 50, 100].map(
      (south): SectionLine => ({
        section: `${south}`,
        kind: 'fault',
        name: 'Main',
        points: [
          [100, 100, south],
          [200, 0, south],
        ],
      }),
    )
    const [fault, ...rest] = sectionFaults(seen)
    expect(rest).toEqual([])
    expect(fault.slope).toMatchObject({ dip: expect.closeTo(45, 1), toward: expect.closeTo(90, 1), how: 'sections' })
    expect(fault.pieces[0].at[0]).toBeCloseTo(100, 1)
    const [alone] = sectionFaults(seen.slice(0, 1))
    expect(alone.slope).toMatchObject({ dip: expect.closeTo(45, 1), toward: expect.closeTo(90, 1) })
  })
})
