/**
 * Finds the trees in two LiDAR surveys of an area, says which stood, went and came, and gives each a number that lasts.
 *
 *   PYTHON=/path/with/laspy npm run trees:build -- south-fort-george
 *
 * The first run downloads about 500 MB from LidarBC. The method and its limits: docs/tree-change.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { findTrees, USUAL, type FindOptions, type Grid } from '../../src/lib/treeChange/detect'
import { compare, FATES, matchTrees, type Fate } from '../../src/lib/treeChange/match'
import { numberTrees, type Numbered } from '../../src/lib/treeChange/numbers'
import type { TreeArea } from '../../src/lib/treeChange/types'
import { accepted, type Visit } from '../../src/lib/visits/visits'
import { readFeatures, root } from '../city-access/inputs'
import { utm } from '../sidewalks/ground'
import { blockedCells, readSheet } from './grids'

type AreaConfig = {
  id: string
  name: string
  city: string
  release: string
  sheet: string
  zone: number
  surveys: [number, number]
  minHeight: number
  /** Buildings, street lights and bridges: nothing on or beside one is a tree. */
  notTrees: Parameters<typeof blockedCells>[0]
  /** A crown where a smaller share of returns than this comes from a split pulse is a roof or a lorry. */
  mostlyOneReturn: number
  /** A square metre where fewer returns than this are over 2 m has a wire over it and not leaves. */
  thin: number
  /** Square metres under which a crown is a pole or a twig. */
  smallest: number
  checked: TreeArea['checked']
  /** The city's own list of trees, to see how many are found. */
  parkTrees: string
}

/** One setting changed at a time, both ways, to see how far the counts move. */
const OTHERS: { find?: Partial<FindOptions>; slack?: number; most?: number }[] = [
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

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
const quantile = (values: number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]

/** Accepted visits that say which tree they were to. */
function readVisited(city: string): TreeArea['visits'] {
  const path = join(import.meta.dirname, 'visits', `${city}.json`)
  if (!existsSync(path)) return []
  return accepted(JSON.parse(readFileSync(path, 'utf8')) as Visit[]).flatMap(({ at, answers }) => {
    const number = Number(String(answers.tree ?? '').replace(/\D/g, ''))
    if (!number) return []
    const species = String(answers.species ?? '').trim()
    return [{ number, on: at.slice(0, 10), found: String(answers.found), ...(species && { species }) }]
  })
}

async function buildArea(config: AreaConfig) {
  const started = Date.now()
  const { frame, bare, surveys } = await readSheet(config.sheet, config.surveys)
  const projection = utm(config.zone)
  const blocked = await blockedCells(config.notTrees, frame, projection, config.id)
  const place = (x: number, y: number) =>
    projection.inverse([frame.west + x, frame.north - y]).map((value) => round(value, 6)) as [number, number]

  // The surveys disagree by a centimetre or two on the same bare ground, so each is levelled to one ground.
  const levelled = surveys.map(({ top, ground, several, high }) => {
    const off = [...ground.keys()].flatMap((i) =>
      Number.isNaN(ground[i]) || Number.isNaN(bare[i]) ? [] : [ground[i] - bare[i]],
    )
    const level = quantile(off, 0.5)
    const grid: Grid = { ...frame, cells: top.map((z, i) => (high[i] < config.thin ? 0 : z - bare[i] - level)) }
    return { grid, several }
  })
  const find = ({ grid, several }: (typeof levelled)[number], options: FindOptions) =>
    findTrees(grid, blocked, options).filter(
      ({ cells }) =>
        cells.length >= config.smallest &&
        cells.reduce((sum, cell) => sum + (several[cell] || 0), 0) >= config.mostlyOneReturn * cells.length,
    )
  const usual: FindOptions = { ...USUAL, minHeight: config.minHeight }
  const run = ({ find: change, slack, most }: (typeof OTHERS)[number] = {}) => {
    const [before, after] = levelled.map((survey) => ({
      trees: find(survey, { ...usual, ...change }),
      grid: survey.grid,
    }))
    return { before, after, changes: compare(before, after, { slack, most }) }
  }
  const { before, after, changes } = run()
  const tally = (list: { fate: Fate }[], fate: Fate) => list.filter((one) => one.fate === fate).length
  const runs = [changes, ...OTHERS.map((other) => run(other).changes)]

  // The newer survey's place, height and width where there is one.
  const spots = changes.map(({ before: b, after: a }) => (a >= 0 ? after.trees[a] : before.trees[b]))
  const ledgerPath = join(import.meta.dirname, 'numbers', `${config.city}.json`)
  const ledger: Numbered[] = existsSync(ledgerPath)
    ? (JSON.parse(readFileSync(ledgerPath, 'utf8')) as (number | string)[][]).map(
        ([number, x, y, width, since, seen]) => ({ number, x, y, width, since, seen }) as Numbered,
      )
    : []
  const numbered = numberTrees(
    ledger,
    spots.map(({ x, y, width }) => ({ x: frame.west + x, y: frame.north - y, width })),
    config.release,
  )
  mkdirSync(join(import.meta.dirname, 'numbers'), { recursive: true })
  writeFileSync(
    ledgerPath,
    `[\n${numbered.ledger
      .map(({ number, x, y, width, since, seen }) =>
        JSON.stringify([number, round(x), round(y), round(width), since, seen]),
      )
      .join(',\n')}\n]\n`,
  )

  const [first, second] = levelled.map(({ grid }) => grid.cells)
  let [looked, was, is, lost, gained] = [0, 0, 0, 0, 0]
  for (let i = 0; i < first.length; i++) {
    if (blocked[i] || Number.isNaN(first[i]) || Number.isNaN(second[i])) continue
    const [then, now] = [first[i] >= config.minHeight, second[i] >= config.minHeight]
    looked++
    if (then) was++
    if (now) is++
    if (then && !now) lost++
    if (now && !then) gained++
  }
  const parks = readFeatures(config.parkTrees)
    .map(({ geometry }) => (geometry as GeoJSON.Point).coordinates as [number, number])
    .map((point) => projection.forward(point))
    .map(([x, y]) => ({ x: x - frame.west, y: frame.north - y, width: 0 }))
    .filter(({ x, y }) => x > 5 && y > 5 && x < frame.width - 5 && y < frame.height - 5)
  const near = matchTrees(
    parks,
    after.trees.map(({ x, y }) => ({ x, y, width: 0 })),
    1.25,
  )
  const apart = [...surveys[0].ground.keys()].flatMap((i) => {
    const gap = surveys[1].ground[i] - surveys[0].ground[i]
    return Number.isNaN(gap) ? [] : [gap]
  })
  const middle = quantile(apart, 0.5)
  const [west, south] = place(0, frame.height)
  const [east, north] = place(frame.width, 0)
  const area: TreeArea = {
    schema: 'tree-change-v1',
    area: config.id,
    name: config.name,
    release: config.release,
    surveys: config.surveys,
    sheet: config.sheet,
    bbox: [west, south, east, north],
    canopy: {
      share: [round(was / looked, 4), round(is / looked, 4)],
      lost: round(lost / 10000),
      gained: round(gained / 10000),
      hectares: round(looked / 10000),
    },
    counts: Object.fromEntries(
      FATES.map((fate) => {
        const all = runs.map((list) => tally(list, fate))
        return [fate, { usual: all[0], least: Math.min(...all), most: Math.max(...all) }]
      }),
    ) as TreeArea['counts'],
    runs: OTHERS.length,
    parkTrees: { listed: parks.length, found: near.filter((tree) => tree >= 0).length },
    checked: config.checked,
    ground: {
      middle: round(middle, 3),
      most: round(
        quantile(
          apart.map((gap) => Math.abs(gap - middle)),
          0.9,
        ),
        3,
      ),
    },
    visits: readVisited(config.city),
    trees: {
      number: numbered.numbers,
      point: spots.map(({ x, y }) => place(x, y)),
      before: changes.map(({ before: b }) => (b < 0 ? null : round(before.trees[b].height))),
      after: changes.map(({ after: a }) => (a < 0 ? null : round(after.trees[a].height))),
      width: spots.map(({ width }) => round(width)),
      fate: changes.map(({ fate }) => fate),
    },
  }
  const out = join(root, 'public/data/trees')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${config.id}.json`), `${JSON.stringify(area)}\n`)
  console.log(JSON.stringify({ ...area, trees: spots.length }, null, 1))
  console.log(
    `${ledger.length} numbers before, ${numbered.ledger.length} now, ${round((Date.now() - started) / 1000)} s`,
  )
}

for (const id of process.argv.slice(2))
  await buildArea(JSON.parse(readFileSync(join(import.meta.dirname, 'areas', `${id}.json`), 'utf8')) as AreaConfig)
