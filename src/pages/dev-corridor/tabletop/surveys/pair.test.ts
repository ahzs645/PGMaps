import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Grid, NodeXY } from '../catalogue'
import { checkedPair, surveyAt, surveySection, surveySources, type SurveyFile } from './pair'

const grid: Grid = JSON.parse(readFileSync(new URL('../grids/milligan.json', import.meta.url), 'utf8'))
const data: SurveyFile = JSON.parse(readFileSync(new URL('./milligan.json', import.meta.url), 'utf8'))
const pair = checkedPair(grid, data)

describe('Mount Milligan survey overlap', () => {
  it('uses the existing projected grid and masks both visits to wholly supported blocks', () => {
    expect(pair.nativeCommon).toBe(559448)
    expect(pair.fullBlocks).toBe(3783)
    expect(pair.older).toMatchObject({
      epsg: 3157,
      west: 433005,
      north: 6110445,
      step: 12,
      rows: 247,
      columns: 275,
      survey: 2021,
      supported: 544752,
      total: 9781200,
    })
    expect(pair.newer.survey).toBe(2025)
    const coverage = pair.older.dm.flatMap((v, i) => (v === null ? [] : [i]))
    expect(coverage).toHaveLength(pair.fullBlocks)
    expect(pair.newer.dm.flatMap((v, i) => (v === null ? [] : [i]))).toEqual(coverage)
    expect(coverage.every((i) => pair.newer.dm[i] === grid.dm[i] && i % grid.columns < 31)).toBe(true)
    expect(surveySources.older.range).toContain('2021')
    expect(surveySources.newer.range).toContain('2025')
    expect(surveySources.datum).toContain('CGVD2013')
  })

  it('preserves unknowns even at partial blocks where the 2025 plate has heights', () => {
    const partial = 73 * grid.columns + 5 // 49 of 144 native cells are shared here.
    expect(grid.dm[partial]).not.toBeNull()
    expect(surveyAt(pair, [5, 73])).toBeNull()
    expect(surveyAt(pair, [0, 73])).toEqual({ older: 1275.9, newer: 1276 })
    expect(surveyAt(pair, [0, 72.9])).toBeNull()
    expect(surveyAt(pair, [0, 72])).toBeNull()
    expect(surveyAt(pair, [NaN, 115])).toBeNull()
    expect(surveyAt(pair, [150, 119])).toBeNull()
    expect(
      surveySection(pair, [
        [50, 110],
        [70, 110],
      ]),
    ).toBeNull()
  })

  it('uses the same unraised terrain triangles for both visits', () => {
    // Half way along the plate diagonal between (13,151) and (12,152).
    const onEdge = surveyAt(pair, [12.5, 151.5])!
    expect(onEdge.older).toBeCloseTo((1128.3 + 1129.8) / 2, 8)
    expect(onEdge.newer).toBeCloseTo((1129 + 1130.4) / 2, 8)
    expect(surveyAt(pair, [10, 81])).toEqual({ older: 1274.1, newer: 1274.2 })
    expect(surveyAt(pair, [10, 229])).toEqual({ older: 1408.3, newer: 1408.1 })
  })

  it('follows the same stations on the default section and a shorter cross-section', () => {
    const full = surveySection(pair)!
    expect(full.older.length).toBe(1776)
    expect(full.newer.covered).toBe(full.older.length)
    expect(full.older.covered).toBe(full.older.length)
    expect(full.older.points.map((p) => p.x)).toEqual(full.newer.points.map((p) => p.x))
    const cross = surveySection(pair, [
      [6, 115],
      [18, 115],
    ])!
    expect(cross.older.points).toHaveLength(13)
    expect(cross.newer.length).toBe(144)
    expect(cross.older.points[0]).toEqual({ at: [6, 115], x: 0, y: 1104.7 })
    expect(cross.newer.points[12]).toEqual({ at: [18, 115], x: 144, y: 1103.7 })
  })

  it('breaks both lines at the same gap without inventing a rise or a grade', () => {
    const path: NodeXY[] = [
      [25, 110],
      [25, 150],
    ]
    const { older, newer } = surveySection(pair, path)!
    for (const profile of [older, newer]) {
      expect(profile.covered).toBeLessThan(profile.length)
      expect(profile.points.find((p) => p.at[1] === 125)?.y).toBeNull()
      expect(profile.grade).toBeNull()
      expect(profile.rise).toBeNull()
    }
    expect(older.points.map((p) => p.y === null)).toEqual(newer.points.map((p) => p.y === null))
  })

  it('rejects a shifted, relabelled, missing or changed active surface', () => {
    for (const patch of [
      { site: 'willow' as const },
      { west: grid.west + 1 },
      { survey: 2024 },
      { tiles: grid.tiles.slice(1) },
    ]) {
      expect(() => checkedPair({ ...grid, ...patch }, data)).toThrow()
    }
    const i = data.runs[0][0]
    for (const z of [null, grid.dm[i]! + 1]) {
      const changed = { ...grid, dm: grid.dm.slice() }
      changed.dm[i] = z
      expect(() => checkedPair(changed, data)).toThrow()
    }
  })

  it('rejects overlaps, row wraps, malformed heights and incomplete runs', () => {
    const first = data.runs[0]
    const bad: SurveyFile['runs'] = [
      [first[0] - 1, first[1], first[2]],
      [first[0], [NaN], first[2].slice(0, 1)],
      [first[0], [], []],
      [first[0], first[1], first[2].slice(1)],
    ]
    for (const row of bad) expect(() => checkedPair(grid, { ...data, runs: [row, ...data.runs.slice(1)] })).toThrow()
    expect(() => checkedPair(grid, { ...data, runs: [first, ...data.runs] })).toThrow()
    expect(() => checkedPair(grid, { ...data, runs: data.runs.slice(1) })).toThrow()
  })
})
