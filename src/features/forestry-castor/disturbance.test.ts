import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  analyseDisturbance,
  DEFAULT_DISTURBANCE_OPTIONS,
  DISTURBANCE_METRICS,
  isRoad,
  type DisturbanceCell,
} from './disturbance'
import { DEFAULT_DISTURBANCE_REPORT_OPTIONS, castorDisturbanceReport, disturbanceRun } from './disturbanceReport'
import { runCastor } from './engine'
import { castorConfig, createExampleProject } from './inputs'
import { NearestSet } from './nearest'

const cell = (x: number, y: number, values: Partial<DisturbanceCell> = {}): DisturbanceCell => ({
  x,
  y,
  areaHa: 1,
  compartment: 'A',
  habitat: 'all',
  treed: true,
  inBlock: false,
  roadType: null,
  roadStatus: null,
  permanent: false,
  ...values,
})

/** A square grid of 100 m cells; `centre` gets the given values. */
function square(size: number, centre: Partial<DisturbanceCell>) {
  const middle = (size - 1) / 2
  const cells: DisturbanceCell[] = []
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++)
      cells.push(cell(col * 100, row * 100, row === middle && col === middle ? centre : {}))
  return cells
}

describe('disturbanceCastor distAnalysis', () => {
  it('buffers a single road cell by distance between cell centres', () => {
    const cells = square(5, { roadType: 1, roadStatus: 0 })
    const { groups } = analyseDisturbance(cells, { elapsedYears: 0, age: cells.map(() => 100) })
    // Lattice points within 2.5 cells of the centre: 21; the whole 5 x 5 within 5 cells.
    expect(groups[0].cells).toMatchObject({ road50: 1, road250: 21, road500: 25, road750: 25, cut20: 0 })
    expect(groups[0].totalCells).toBe(25)
  })

  it("keeps upstream's strict c20r buffers, where 500 m exactly is outside", () => {
    // 11 x 11 grid: 81 lattice points have a² + b² <= 25, 12 of them exactly 25 (5 cells = 500 m).
    const cells = square(11, { inBlock: true })
    const age = cells.map((_, i) => (i === 60 ? 10 : 100))
    const upstream = analyseDisturbance(cells, { elapsedYears: 0, age }).groups[0].cells
    expect(upstream).toMatchObject({ cut20: 1, c40r500: 81, c80r500: 81, c20r500: 69, c10_40r500: 81 })
    const consistent = analyseDisturbance(
      cells,
      { elapsedYears: 0, age },
      {
        ...DEFAULT_DISTURBANCE_OPTIONS,
        consistentBuffers: true,
      },
    ).groups[0].cells
    expect(consistent.c20r500).toBe(81)
  })

  it('recovers roads after the recovery age unless roadtype is 0', () => {
    const options = DEFAULT_DISTURBANCE_OPTIONS
    const spur = cell(0, 0, { roadType: 1, roadStatus: 0 })
    expect(isRoad(spur, 39, options)).toBe(true)
    expect(isRoad(spur, 40, options)).toBe(false)
    expect(isRoad(cell(0, 0, { roadType: 0 }), 500, options)).toBe(true)
    // NULL roadtype with a status still counts (upstream `roadtype IS NULL`); NULL status never does.
    expect(isRoad(cell(0, 0, { roadStatus: 10 }), 20, options)).toBe(true)
    expect(isRoad(cell(0, 0, { roadType: 1 }), 0, options)).toBe(false)
    const permanent = cell(0, 0, { permanent: true })
    expect(isRoad(permanent, 0, options)).toBe(false)
    expect(isRoad(permanent, 0, { ...options, countPermanent: true })).toBe(true)
  })

  it('leaves cells without critical habitat out of every count but still uses them as sources', () => {
    const cells = [cell(0, 0, { habitat: null, roadType: 0 }), cell(200, 0), cell(1000, 0)]
    const { groups, roadDistance } = analyseDisturbance(cells, { elapsedYears: 0, age: [1, 1, 1] })
    expect(groups).toHaveLength(1)
    expect(groups[0].cells).toMatchObject({ road50: 0, road250: 1, road750: 1 })
    expect(Array.from(roadDistance)).toEqual([0, 200, 1000])
  })

  it('matches the independent SQLite + brute-force reference built from the pinned R source', () => {
    const fixture = JSON.parse(
      readFileSync(
        new URL('../../../scripts/forestry-castor/disturbance-reference/disturbance-reference.json', import.meta.url),
        'utf8',
      ),
    ) as {
      recovery: number
      cells: Record<string, Array<number | string | null>>
      states: Array<{
        elapsed: number
        ages: Array<number | null>
        rows: Array<Record<string, number | string | null>>
        dist: number[]
        roadDistance: number[]
      }>
    }
    const c = fixture.cells
    const cells = c.pixelid.map(
      (_, i): DisturbanceCell => ({
        x: c.x[i] as number,
        y: c.y[i] as number,
        areaHa: 1,
        compartment: c.compartid[i] as string,
        habitat: c.critical_hab[i] as string | null,
        treed: c.treed[i] === 1,
        inBlock: (c.blockid[i] as number) > 0,
        roadType: c.roadtype[i] as number | null,
        roadStatus: c.roadstatus[i] as number | null,
        permanent: (c.perm_dist[i] as number) > 0,
      }),
    )
    let compared = 0
    for (const state of fixture.states) {
      const result = analyseDisturbance(
        cells,
        { elapsedYears: state.elapsed, age: state.ages },
        {
          ...DEFAULT_DISTURBANCE_OPTIONS,
          recoveryYears: fixture.recovery,
        },
      )
      expect(result.groups.map((g) => [g.compartment, g.habitat])).toEqual(
        state.rows.map((row) => [row.compartment, row.critical_hab]),
      )
      for (const [index, row] of state.rows.entries()) {
        const group = result.groups[index]
        expect(group.totalCells).toBe(row.total_area ?? 0)
        // Upstream leaves a group's count NA when no cell meets it; PGMaps reports 0.
        for (const metric of DISTURBANCE_METRICS) {
          expect(group.cells[metric], `${state.elapsed} ${row.compartment} ${row.critical_hab} ${metric}`).toBe(
            row[metric] ?? 0,
          )
          compared++
        }
      }
      expect(Array.from(result.distance, (d) => Math.round(d * 10) / 10)).toEqual(state.dist)
      expect(Array.from(result.roadDistance, (d) => Math.round(d * 10) / 10)).toEqual(state.roadDistance)
    }
    expect(compared).toBe(3 * 4 * DISTURBANCE_METRICS.length)
  })

  it('reports each period of a Castor run, with harvest raising early-cutblock disturbance', () => {
    const project = createExampleProject()
    const config = castorConfig(project, { periods: 4 })
    const result = runCastor(project, config)
    const report = castorDisturbanceReport(disturbanceRun(result, project), {
      ...DEFAULT_DISTURBANCE_REPORT_OPTIONS,
      habitatZone: 'watershed',
      cutblockBasis: 'harvested',
    })
    expect(new Set(report.rows.map((row) => row.period))).toEqual(new Set([0, 1, 2, 3, 4]))
    const cut20 = (period: number) =>
      report.rows.filter((row) => row.period === period).reduce((sum, row) => sum + row.cut20Ha, 0)
    expect(cut20(0)).toBe(0)
    expect(cut20(4)).toBeGreaterThan(0)
    expect(cut20(4)).toBeLessThanOrEqual(result.summary.harvestedAreaHa)
    expect(report.notes.some((note) => note.includes('no roads'))).toBe(true)
  })
})

describe('NearestSet', () => {
  it('agrees with a brute-force search', () => {
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 1000
    const xs = Array.from({ length: 300 }, random)
    const ys = Array.from({ length: 300 }, random)
    const set = new NearestSet(xs, ys)
    for (let k = 0; k < 200; k++) {
      const x = random()
      const y = random()
      const brute = Math.min(...xs.map((px, i) => Math.hypot(px - x, ys[i] - y)))
      expect(set.distance(x, y)).toBeCloseTo(brute, 9)
    }
  })
})
