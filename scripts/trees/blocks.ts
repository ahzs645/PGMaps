import { readFileSync } from 'node:fs'
import { isMainThread, parentPort, workerData } from 'node:worker_threads'
import { findTrees, USUAL, type FindOptions } from '../../src/lib/treeChange/detect'
import { markShapes } from '../../src/lib/treeChange/mask'
import { compare, FATES, type Fate } from '../../src/lib/treeChange/match'
import { dropWires } from '../../src/lib/treeChange/wires'
import { onEveryCore } from '../lib/every-core'
import { readBox, type Box, type CityTrees, type Placed, type SheetFrame } from './grids'

/** Metres to a side. Trees are looked for this much further out, so a crown across an edge is whole in both blocks. */
export const BLOCK = 1000
const MARGIN = 40
/** Metres to a side of the squares canopy is added up in: a hectare. */
export const SQUARE = 100

/** One setting changed at a time, both ways, to see how far the counts move. */
export const OTHERS: { find?: Partial<FindOptions>; slack?: number; most?: number }[] = [
  { find: { minHeight: 4 } },
  { find: { minHeight: 5 } },
  { find: { reach: 0.7 } },
  { find: { reach: 1.4 } },
  { find: { smooth: 0.5 } },
  { find: { smooth: 1.5 } },
  { slack: 0.7 },
  { slack: 1.5 },
  { most: 0.5 },
  { most: 0.9 },
]

type Setup = { config: CityTrees; sheets: (SheetFrame & { levels: number[] })[]; shapes: string }
/** Files of shapes, by what they are for. */
export type Shapes = { blocked: Placed[]; town: Placed[] }
export type Corner = { west: number; north: number }
export type FoundTree = { x: number; y: number; width: number; before: number | null; after: number | null; fate: Fate }
/** Square metres looked at in both surveys, under trees in each, and lost and gained between them. */
export type Square = Corner & { looked: number; was: number; is: number; lost: number; gained: number }
export type BlockResult = { trees: FoundTree[]; squares: Square[]; runs: number[][] }

export const workBlocks = (setup: Setup, corners: Corner[], onDone: (done: number) => void) =>
  onEveryCore<Corner, BlockResult>(import.meta.url, setup, corners, { onDone })

function workBlock({ config, sheets }: Setup, shapes: Shapes, { west, north }: Corner): BlockResult {
  const side = BLOCK + 2 * MARGIN
  const box: Box = { west: west - MARGIN, north: north + MARGIN, width: side, height: side }
  const read = [0, 1].map((which) => readBox(config.id, sheets, config.surveys, which, box))
  const heights = dropWires(read, box)
  const surveys = read.map(({ several, high }, which) => ({
    several,
    grid: { width: side, height: side, cells: heights[which].map((top, i) => (high[i] < config.thin ? 0 : top)) },
  }))
  const marked = (placed: Placed[]) => {
    const mask = new Uint8Array(side * side)
    for (const { lines, filled, reach, box: around } of placed) {
      if (around[0] > box.west + side || around[2] < box.west || around[1] > box.north || around[3] < box.north - side)
        continue
      const local = lines.map((line) => line.map(([x, y]): [number, number] => [x - box.west, box.north - y]))
      markShapes(mask, box, [{ lines: local, filled }], reach)
    }
    return mask
  }
  const [blocked, town] = [marked(shapes.blocked), marked(shapes.town)]
  const find = ({ grid, several }: (typeof surveys)[number], options: FindOptions) =>
    findTrees(grid, blocked, options).filter(
      ({ cells }) =>
        cells.length >= config.smallest &&
        cells.reduce((sum, cell) => sum + several[cell], 0) >= config.mostlyOneReturn * cells.length,
    )
  const usual: FindOptions = { ...USUAL, minHeight: config.minHeight }
  const inside = (x: number, y: number) =>
    x >= MARGIN &&
    x < MARGIN + BLOCK &&
    y >= MARGIN &&
    y < MARGIN + BLOCK &&
    town[Math.floor(y) * side + Math.floor(x)] > 0
  const found = (change?: Partial<FindOptions>) =>
    surveys.map((survey) => ({ trees: find(survey, { ...usual, ...change }), grid: survey.grid }))
  const usually = found()
  const run = ({ find: change, slack, most }: (typeof OTHERS)[number] = {}) => {
    const [before, after] = change ? found(change) : usually
    return compare(before, after, { slack, most }).flatMap(({ before: b, after: a, fate }) => {
      // The newer survey's place and width where there is one.
      const { x, y, width } = a >= 0 ? after.trees[a] : before.trees[b]
      if (!inside(x, y)) return []
      return [{ x, y, width, before: before.trees[b]?.height ?? null, after: after.trees[a]?.height ?? null, fate }]
    })
  }
  const changes = run()
  const tally = (list: { fate: Fate }[]) => FATES.map((fate) => list.filter((one) => one.fate === fate).length)
  // Settings only matter to the count of trees with numbers, and deep woods have none.
  const runs = [tally(changes), ...OTHERS.map((other) => (changes.length ? tally(run(other)) : FATES.map(() => 0)))]

  // Canopy is what belongs to a tree, so a new roof is not counted as leaves.
  const canopies = usually.map(({ trees, grid }) => {
    const canopy = new Uint8Array(side * side)
    for (const { cells } of trees) for (const cell of cells) if (grid.cells[cell] >= config.minHeight) canopy[cell] = 1
    return canopy
  })
  const squares: Square[] = []
  for (let row = 0; row < BLOCK / SQUARE; row++)
    for (let column = 0; column < BLOCK / SQUARE; column++) {
      const square: Square = {
        west: west + column * SQUARE,
        north: north - row * SQUARE,
        looked: 0,
        was: 0,
        is: 0,
        lost: 0,
        gained: 0,
      }
      for (let y = 0; y < SQUARE; y++)
        for (let x = 0; x < SQUARE; x++) {
          const i = (MARGIN + row * SQUARE + y) * side + MARGIN + column * SQUARE + x
          if (blocked[i] || Number.isNaN(surveys[0].grid.cells[i]) || Number.isNaN(surveys[1].grid.cells[i])) continue
          const [then, now] = [canopies[0][i], canopies[1][i]]
          square.looked++
          square.was += then
          square.is += now
          if (then && !now) square.lost++
          if (now && !then) square.gained++
        }
      squares.push(square)
    }
  return {
    trees: changes.map((tree) => ({ ...tree, x: box.west + tree.x, y: box.north - tree.y })),
    squares,
    runs,
  }
}

if (!isMainThread) {
  const setup = workerData as Setup
  const shapes = JSON.parse(readFileSync(setup.shapes, 'utf8')) as Shapes
  parentPort!.on('message', ({ index, job }: { index: number; job: Corner }) => {
    parentPort!.postMessage({ index, result: workBlock(setup, shapes, job) })
  })
}
