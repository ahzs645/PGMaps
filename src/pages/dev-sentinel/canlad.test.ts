import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeCanlad, extent, summarizeCanlad } from './canlad'
import { makeExamples } from './examples'

const { outlines } = makeExamples(
  JSON.parse(readFileSync(new URL('./delta.generated.json', import.meta.url), 'utf8')),
  JSON.parse(readFileSync(new URL('./pg.generated.json', import.meta.url), 'utf8')),
)

const grid = decodeCanlad(readFileSync(new URL('./canlad.png', import.meta.url)))
const polygon = (id: string) => outlines.features.find((f) => f.properties?.id === id)!.geometry as GeoJSON.Polygon

describe('Local CanLaD polygon summaries', () => {
  it('matches an independent 30 m Lambert centre count inside the B.C. fire perimeter', () => {
    // The latest start-year raster and the annual maps have different meanings.
    expect(summarizeCanlad(grid, polygon('fire'))).toEqual({
      total: 1319,
      fire: [
        { year: 2023, count: 257 },
        { year: 2022, count: 62 },
        { year: 2020, count: 1 },
      ],
      harvest: [{ year: 2022, count: 200 }],
    })
  })
  it('keeps holes and combines dated class 5 harvests with ordinary clearing by year', () => {
    const opening = polygon('overlap')
    expect(opening.coordinates.length).toBe(3)
    const result = summarizeCanlad(grid, opening)!
    expect(result.total).toBe(4030)
    expect(result.harvest).toEqual([
      { year: 2024, count: 4 },
      { year: 2023, count: 75 },
      { year: 2022, count: 1578 },
      { year: 2021, count: 25 },
      { year: 2020, count: 17 },
      { year: 2019, count: 1 },
    ])
  })
  it('includes edge cells, but never substitutes insect onset for an unknown harvest date', () => {
    const result = summarizeCanlad(grid, { type: 'Polygon', coordinates: [[...extent, extent[0]]] })!
    expect(result.total).toBe(256 * 512)
    expect(result.fire.reduce((sum, v) => sum + v.count, 0)).toBe(1576)
    // Of the 1200 combined events, 3 are missing an end date in the source.
    expect(result.harvest.reduce((sum, v) => sum + v.count, 0)).toBe(28857 + 1197)
  })
  it('distinguishes a sub-cell area from a selection partly outside the crop', () => {
    const [x, y] = polygon('fire').coordinates[0][0]
    expect(
      summarizeCanlad(grid, {
        type: 'Polygon',
        coordinates: [
          [
            [x, y],
            [x + 0.00001, y],
            [x, y - 0.00001],
            [x, y],
          ],
        ],
      }),
    ).toEqual({ total: 0, fire: [], harvest: [] })
    const ring = polygon('fire').coordinates[0].slice()
    ring[1] = [extent[0][0] - 0.001, extent[0][1]]
    expect(summarizeCanlad(grid, { type: 'Polygon', coordinates: [ring] })).toBeNull()
  })
})
