import { int, list, strictObject, text } from '@/lib/jsonGuards'
import type { CityData, XY } from '../sceneData'

/** A symbol summarizes records in an area. The client never receives individual fixture points. */
export const cellSize = 25
export const fixtureKinds = ['hydrants', 'catchBasins', 'covers'] as const
export type FixtureKind = (typeof fixtureKinds)[number]
export const fixtureStyle = {
  hydrants: { label: 'Hydrants', colour: '#ff776d', description: 'City hydrant inventory' },
  catchBasins: { label: 'Catch basins', colour: '#68dbf7', description: 'City catch basin inventory' },
  covers: {
    label: 'Cover sites',
    colour: '#edd18d',
    description: 'Combined City manhole inventories. Cover visibility is unverified.',
  },
} as const satisfies Record<FixtureKind, { label: string; colour: string; description: string }>

type Frame = Pick<CityData, 'origin' | 'bounds' | 'asOf'>
type FixtureLayer = { records: number; cells: number[] }
export interface FixtureSheet extends Frame {
  checked: string
  step: number
  layers: Record<FixtureKind, FixtureLayer>
}

/** West and north are zero in the grid. A point on the east or south boundary belongs to the last cell. */
export function fixtureGrid([west, north, east, south]: Frame['bounds']) {
  const columns = (east - west) / cellSize
  const rows = (south - north) / cellSize
  const count = columns * rows
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1 || count > 1000000) {
    throw Error('Invalid fixture grid.')
  }
  return {
    count,
    cell([x, z]: XY) {
      if (!(x >= west && x <= east && z >= north && z <= south)) return null
      const col = Math.min(columns - 1, Math.floor((x - west) / cellSize))
      const row = Math.min(rows - 1, Math.floor((z - north) / cellSize))
      return col + columns * row
    },
    centre(cell: number): XY {
      int(cell, 'Fixture cell', 0, count - 1)
      return [west + ((cell % columns) + 0.5) * cellSize, north + (Math.floor(cell / columns) + 0.5) * cellSize]
    },
  }
}

export function readFixtures(frame: Frame, raw: unknown): FixtureSheet {
  const sheet = strictObject(raw, 'Street fixtures', ['origin', 'bounds', 'asOf', 'step', 'checked', 'layers'])
  const matches = (value: unknown, expected: number[]) =>
    list(value, 'Fixture frame', expected.length, expected.length).every((n, i) => n === expected[i])
  const { origin, bounds, asOf } = frame
  if (
    sheet.asOf !== asOf ||
    sheet.step !== cellSize ||
    !matches(sheet.origin, origin) ||
    !matches(sheet.bounds, bounds)
  ) {
    throw Error('The city and fixture grid do not match.')
  }
  const checked = text(sheet.checked, 'Fixture inventory date', 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checked)) throw Error('Invalid fixture inventory date.')
  const grid = fixtureGrid(bounds)
  const data = strictObject(sheet.layers, 'Fixture categories', fixtureKinds)
  const layers = {} as FixtureSheet['layers']
  for (const kind of fixtureKinds) {
    const layer = strictObject(data[kind], kind, ['records', 'cells'])
    const records = int(layer.records, 'Fixture records', 1, 1000000)
    const cells = list(layer.cells, 'Fixture cells', Math.min(records, grid.count), 1).map((v) =>
      int(v, 'Fixture cell', 0, grid.count - 1),
    )
    if (cells.some((v, i) => i > 0 && v <= cells[i - 1])) throw Error('Fixture cells must be unique and sorted.')
    layers[kind] = { records, cells }
  }
  return { origin, bounds, asOf, checked, step: cellSize, layers }
}

/** Allocate one point per occupied cell, including shared cells. A bit per class drives the colour bands. */
export function fixtureMarkers(sheet: FixtureSheet) {
  const grid = fixtureGrid(sheet.bounds)
  const mask = new Uint8Array(grid.count)
  fixtureKinds.forEach((kind, i) => {
    for (const cell of sheet.layers[kind].cells) mask[cell] |= 1 << i
  })
  const markers: { at: XY; mask: number }[] = []
  mask.forEach((bits, i) => {
    if (bits) markers.push({ at: grid.centre(i), mask: bits })
  })
  return markers
}

/** Missing or stale optional data disables just the street fixture controls. */
export function optionalFixtures(frame: Frame, raw: unknown): FixtureSheet | undefined {
  try {
    return readFixtures(frame, raw)
  } catch {
    return undefined
  }
}
