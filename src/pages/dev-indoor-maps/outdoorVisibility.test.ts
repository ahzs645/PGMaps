import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paletteContrast } from '@pgmaps/geo-toolkit/scales/paletteScale'
import type { OutdoorLine, Overview } from './campusJourney'
import { deckWalk } from './deckWalk'
import { drawOverlay, labelFades, type OverlayState } from './floorOverlay'
import type { FloorLine, FloorScene } from './mapFloors'
import { outdoorLevels, outdoorRoute, outdoorRuns, pathCeiling } from './outdoorVisibility'
import { createWalking } from './walking'

const read = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const network = createWalking(read('./trails.json'), read('./campus-paths.json'), read('./approaches.json'))
const levels = outdoorLevels(network)
const runs = outdoorRuns(network, levels)
const { edges } = network.walks

describe('floor selection on a route through a building', () => {
  const trip: Overview = {
    indoor: [],
    walks: [],
    drawnWalks: [
      {
        points: [
          [0, 0],
          [1, 0],
        ],
        levels: ['2'],
      },
      {
        points: [
          [4, 0],
          [5, 0],
        ],
        levels: ['1'],
      },
    ],
    approaches: [
      {
        points: [
          [1, 0],
          [2, 0],
        ],
        levels: ['2'],
      },
      {
        points: [
          [3, 0],
          [4, 0],
        ],
        levels: ['1'],
      },
    ],
    doors: [
      { name: 'Entry', storey: '2', coordinate: [2, 0], index: 1 },
      { name: 'Exit', storey: '1', coordinate: [3, 0], index: 4 },
    ],
    sections: {
      0: {
        points: [
          [0, 0],
          [1, 0],
        ],
        levels: ['2'],
      },
    },
    extent: [],
    indoorMetres: 1,
    outsideMetres: 4,
  }

  it.each([false, true])('hands just the final leg to the floor once it has drawn, exit=%s', (exit) => {
    const line: OutdoorLine = {
      points: [
        [2, 0],
        [1.8, 0],
        [1.5, 0],
        [1.25, 0],
        [1, 0],
      ],
      levels: ['2'],
      passage: {
        exit,
        threshold: {
          storey: '2',
          points: [
            [2, 0, 0.1],
            [1.8, 0, 0.1],
            [1.5, 0, 0.1],
          ],
        },
      },
    }
    if (!exit) line.points.reverse()
    const crossing = { ...trip, approaches: [line], sections: { 1: line } }
    const floors = { main: '2', '14': '14-2', '11': '11-1' } as const
    for (const full of [outdoorRoute(crossing, undefined, 1), outdoorRoute(crossing, floors, 1, null)]) {
      expect(full.paths.at(-1)).toEqual(line.points)
      expect(full.groundSection).toEqual(line.points)
      expect(full.joins).toEqual([])
    }
    const selected = outdoorRoute(crossing, floors, 1)
    expect(selected.paths.at(-1)).toEqual(
      exit
        ? [
            [1.25, 0],
            [1, 0],
          ]
        : [
            [1, 0],
            [1.25, 0],
          ],
    )
    expect(selected.groundSection).toEqual(selected.paths.at(-1))
    expect(selected.section).toEqual(line.points)
    expect(selected.joins).toEqual([{ threshold: line.passage!.threshold, ground: [1.25, 0], active: true }])
    expect(outdoorRoute(crossing, floors).joins[0].active).toBe(false)
    expect(outdoorRoute(crossing, { ...floors, main: '1' }, 1).joins).toEqual([])
  })

  it('joins the projected ground and raised sill on each frame, including the active step', () => {
    const threshold: FloorLine = {
      storey: '2',
      points: [
        [620, 478, 0.1],
        [567, 478, 0.1],
      ],
    }
    const ink: number[][][] = []
    const context = {
      clearRect: () => {
        ink.length = 0
      },
      beginPath: () => ink.push([]),
      moveTo: (x: number, y: number) => ink.at(-1)!.push([x, y]),
      lineTo: (x: number, y: number) => ink.at(-1)!.push([x, y]),
      stroke: () => {},
    } as unknown as CanvasRenderingContext2D
    const join = { threshold, ground: [466, 463] as [number, number], active: false }
    let tilt = 0
    const state: OverlayState = {
      scale: 1,
      dark: false,
      scene: { storey: '2', labels: [], frame: { put: (x: number, y: number) => [x, y, 0] } } as unknown as FloorScene,
      layer: { room: () => undefined, project: ([x, y]) => [x, y + tilt] },
      projectGround: ([x, y]) => [x, y - tilt],
      route: {
        floors: { stretches: [], thresholds: [threshold], steps: [] },
        joins: [join],
        colour: '#8851ca',
        current: '#00a3ff',
      },
    }
    const draw = () => drawOverlay(context, 1280, 900, [state], labelFades())
    draw()
    expect(ink).toContainEqual([
      [466, 463],
      [567, 478],
    ])
    tilt = 7
    draw()
    expect(ink).toContainEqual([
      [466, 456],
      [567, 485],
    ])
    expect(ink).toContainEqual([
      [620, 485],
      [567, 485],
    ])
    join.active = true
    draw()
    expect(ink.at(-1)).toEqual([
      [620, 485],
      [567, 485],
      [466, 456],
    ])
  })

  function transfer(dark: boolean, step?: number) {
    let background = ''
    const labels: { text: string; contrast: number }[] = []
    let dash: number[] = []
    let line: number[][] = []
    const drawn: { dash: number[]; line: number[][] }[] = []
    const context = {
      clearRect: () => {},
      save: () => {},
      restore: () => (dash = []),
      setLineDash: (to: number[]) => (dash = to),
      beginPath: () => (line = []),
      moveTo: (x: number, y: number) => line.push([x, y]),
      lineTo: (x: number, y: number) => line.push([x, y]),
      stroke: () => line.length && drawn.push({ dash, line }),
      measureText: () => ({ width: 40 }),
      roundRect: () => {},
      arc: () => {},
      fill: () => (background = String(context.fillStyle)),
      fillText: (text: string) =>
        labels.push({ text, contrast: paletteContrast(String(context.fillStyle), background) }),
    } as unknown as CanvasRenderingContext2D
    const stretch = (storey: '2' | '3', y: number): FloorLine => ({
      storey,
      points: [
        [0, y, 0],
        [90, y, 0],
      ],
    })
    const state: OverlayState = {
      scale: 1,
      dark,
      scene: {
        storey: '2',
        labels: [],
        frame: { put: (x: number, y: number) => [x, y, 0] },
      } as unknown as FloorScene,
      layer: { room: () => undefined, project: ([x, y]) => [x, y] },
      projectGround: ([x, y]) => [x, y],
      route: {
        floors: { stretches: [stretch('2', 10), stretch('3', 20)], thresholds: [], steps: [] },
        joins: [],
        step,
        colour: '#8851ca',
        current: '#00a3ff',
      },
    }
    drawOverlay(context, 1280, 900, [state], labelFades())
    return { labels, linesAt: (y: number) => drawn.filter((one) => one.line[0][1] === y) }
  }

  it('goes on with a broken line where the whole route is on another floor, and not during a step', () => {
    const { linesAt } = transfer(false)
    expect(linesAt(20).map((one) => one.dash)).toEqual([
      [7, 7],
      [7, 7],
    ])
    expect(linesAt(10).every((one) => !one.dash.length)).toBe(true)
    expect(transfer(false, 0).linesAt(20)).toEqual([])
  })

  it.each([false, true])('keeps the floor switch legible on the drawn chip (dark mode %s)', (dark) => {
    const label = transfer(dark).labels.find(({ text }) => text.includes('To Floor 3'))
    expect(label?.contrast).toBeGreaterThanOrEqual(4.5)
  })

  it('shows each walk with its own entrance, endpoint and active section', () => {
    const view = (main: '1' | '2' | '3') => outdoorRoute(trip, { main, '14': '14-2', '11': '11-1' }, 0)
    expect(view('2')).toMatchObject({
      paths: [trip.drawnWalks[0].points, trip.approaches[0].points],
      doors: [trip.doors[0]],
      start: true,
      end: false,
      section: trip.sections[0].points,
    })
    expect(view('1')).toMatchObject({
      paths: [trip.drawnWalks[1].points, trip.approaches[1].points],
      doors: [trip.doors[1]],
      start: false,
      end: true,
      section: undefined,
    })
    expect(view('3')).toMatchObject({ paths: [], doors: [], start: false, end: false, section: undefined })
    expect(outdoorRoute(trip).paths).toHaveLength(4)
  })
})

describe('outdoor paths in a campus cutaway', () => {
  it('shows a branch with its entrance and keeps it on higher floors', () => {
    for (const [trail, floor] of [
      ['W17', 1],
      ['W23', 1],
      ['W24', 2],
      ['W25', 3],
      ['W26', 2],
      ['W27', 2],
      ['W28', 1],
      ['W29', 0],
      ['W30', 0],
      ['W31', 0],
      ['W32', 0],
      ['W33', 2],
      ['W34', 1],
      ['W35', 1],
      ['W36', 2],
      ['W37', 2],
      ['W38', 1],
    ] as const) {
      const branch = edges.filter((e) => e.sourceRoute === trail)
      expect(new Set(branch.map((e) => levels.get(e.id))), trail).toEqual(new Set([floor]))
      expect(new Set(runs.filter((r) => r.id === trail).map((r) => r.level)), trail).toEqual(new Set([floor]))
    }
    expect((['B', '1', '2', '3', '4', undefined, '14-1', '11-1'] as const).map(pathCeiling)).toEqual([
      0, 1, 2, 3, 4, 4, 4, 4,
    ])
  })
  it('keeps shared through paths on the basement and hides the final original spur only', () => {
    for (const id of ['e0001', 'e0034', 'e0049', 'e0234', 'e0289', 'e0308']) expect(levels.get(id), id).toBe(0)
    expect(levels.get('e0075')).toBe(1)
    expect(levels.get('e0235')).toBe(2)
  })
  it('agrees with each 3D segment and retains one matching tap target per drawn edge', () => {
    const { segments } = deckWalk(network)!
    for (const id of segments.keys()) expect(levels.get(id), id).toBe(2)
    expect(levels.size).toBe(edges.length)
    const drawn = outdoorRuns(network, levels, segments)
    for (const edge of edges) {
      if (segments.has(edge.id)) continue
      const a = network.point(edge.from)
      const b = network.point(edge.to)
      const lines = drawn.filter(
        (r) =>
          r.id === (edge.sourceRoute ?? edge.assumptionId) && r.coordinates.includes(a) && r.coordinates.includes(b),
      )
      expect(
        lines.map((r) => r.level),
        edge.id,
      ).toEqual([levels.get(edge.id)])
    }
  })
  it('leaves routes through hidden approaches available to directions', () => {
    const { anchor, walkBetween } = network
    const trip = walkBetween(anchor('W25'), anchor('P01'))!
    expect(trip.steps.some((s) => s.id === 'W25')).toBe(true)
    expect(runs.filter((r) => r.level <= pathCeiling('2')).some((r) => r.id === 'W25')).toBe(false)
    expect(walkBetween(anchor('W25'), anchor('P01'))?.drawn).toEqual(trip.drawn)
  })
})
