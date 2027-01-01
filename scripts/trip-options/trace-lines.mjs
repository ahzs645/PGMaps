/* global console, fetch, setTimeout, URLSearchParams */
/**
 * Redraws the lines of a trip along the tracks, roads and footpaths of OpenStreetMap, which is what the map under them
 * is drawn from (docs/trip-options.md, "Lines on the map").
 *
 *   node scripts/trip-options/trace-lines.mjs <trip-options.json> --cache <folder> [--out <file>]
 *
 * It asks Overpass for whole squares of a map grid and does the rest here, so no address, hotel or name of the
 * trip leaves this computer. Answers are kept in the cache folder. Paths keep their number and position.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { apart, graphOf, lengthOf, metres, simplify, traceRide, traceWalk, unfold } from './trace-core.mjs'

// Its Asian database. For a trip elsewhere use the one of that part of the world (src/lib/osm/squares.ts).
const OVERPASS = 'https://ovp.dresel.systems/api-as/interpreter'
const CREDIT = {
  title: 'OpenStreetMap (tracks, roads and paths of the lines)',
  url: 'https://www.openstreetmap.org/copyright',
}

/** How much longer a metre of a street counts to somebody on foot. */
const ON_FOOT = {
  footway: 1,
  pedestrian: 1,
  path: 1.05,
  steps: 1.15,
  corridor: 1.1,
  living_street: 1,
  residential: 1.05,
  cycleway: 1.1,
  unclassified: 1.05,
  tertiary: 1.1,
  service: 1.15,
  secondary: 1.15,
  primary: 1.2,
  trunk: 1.4,
  track: 1.2,
  elevator: 1.5,
}
const BY_ROAD = {
  trunk: 1,
  primary: 1,
  secondary: 1,
  tertiary: 1.05,
  unclassified: 1.1,
  residential: 1.2,
  service: 1.6,
  living_street: 1.6,
}
const link = (name = '') => name.replace(/_link$/, '')
const shut = ({ access, foot }) =>
  (access === 'no' || access === 'private') && !/yes|designated|permissive/.test(foot ?? '')

const KINDS = {
  rail: {
    query: 'way["railway"~"^(rail|subway|light_rail|monorail|tram|narrow_gauge)$"]',
    size: 0.1,
    graph: (ways) => graphOf(ways, ({ service }) => (service ? 3 : 1)),
  },
  road: {
    query:
      'way["highway"~"^(trunk|primary|secondary|tertiary|unclassified|residential|service|living_street)(_link)?$"]',
    size: 0.05,
    graph: (ways) =>
      graphOf(
        ways,
        (tags) => (tags.access === 'private' ? 0 : BY_ROAD[link(tags.highway)]),
        ({ oneway, junction }) => (oneway === '-1' ? -1 : oneway === 'yes' || junction === 'roundabout' ? 1 : 0),
      ),
  },
  foot: {
    query: 'way["highway"]["highway"!~"^(motorway|motorway_link|construction|proposed|raceway)$"]["area"!="yes"]',
    size: 0.02,
    graph: (ways) =>
      graphOf(ways, (tags) => (shut(tags) || tags.foot === 'no' ? 0 : (ON_FOOT[link(tags.highway)] ?? 0))),
  },
}

/** The squares a line passes, with one step of room around it. */
function squaresOf(lines, size, room) {
  const squares = new Set()
  for (const line of lines)
    for (let i = 0; i < line.length; i += 1) {
      const [a, b] = [line[Math.max(0, i - 1)], line[i]]
      const parts = Math.max(1, Math.ceil(metres(a, b) / 500))
      for (let part = 0; part <= parts; part += 1)
        for (const dx of [-room, room])
          for (const dy of [-room, room])
            squares.add(
              [a[0] + ((b[0] - a[0]) * part) / parts + dx, a[1] + ((b[1] - a[1]) * part) / parts + dy]
                .map((value) => Math.floor(value / size + 1e-9))
                .join(),
            )
    }
  return [...squares].sort()
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
async function ask(query, cache) {
  const file = join(cache, `${createHash('sha256').update(query).digest('hex').slice(0, 16)}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).elements
  for (let turn = 0; ; turn += 1) {
    const answer = await fetch(OVERPASS, {
      method: 'POST',
      headers: { 'User-Agent': 'line-tracer/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
    }).catch((error) => ({ ok: false, status: error.message }))
    const text = answer.ok ? await answer.text() : ''
    // It answers 200 with a remark when it ran out of time, and what came with it is not the whole square.
    if (text && !/"remark":\s*"runtime error/.test(text)) {
      writeFileSync(file, text)
      return JSON.parse(text).elements
    }
    if (turn === 5) throw Error(`Overpass did not answer: ${answer.status}`)
    await wait(8000 * (turn + 1))
  }
}

async function waysFor(kind, lines, cache) {
  const { query, size } = KINDS[kind]
  const squares = squaresOf(lines, size, kind === 'rail' ? 0.004 : 0.005)
  const found = new Map()
  const GROUP = kind === 'rail' ? 12 : 6
  for (let i = 0; i < squares.length; i += GROUP) {
    const boxes = squares.slice(i, i + GROUP).map((square) => {
      const [x, y] = square.split(',').map(Number)
      return `${query}(${[y, x, y + 1, x + 1].map((value) => (value * size).toFixed(2)).join()});`
    })
    const ways = await ask(`[out:json][timeout:170];(${boxes.join('')});out body geom;`, cache)
    for (const way of ways) found.set(way.id, way)
    console.error(`${kind}: ${Math.min(i + GROUP, squares.length)} of ${squares.length} squares, ${found.size} ways`)
  }
  return [...found.values()]
}

/** What carries a step: a boat keeps the line it has, for nobody maps water as streets. */
const carrier = ({ mode, vehicle }) =>
  mode === 'walk'
    ? 'foot'
    : vehicle === 'bus' || vehicle === 'car'
      ? 'road'
      : vehicle === 'boat' || vehicle === 'plane'
        ? null
        : 'rail'

export async function traceTrip(trip, cache) {
  mkdirSync(cache, { recursive: true })
  const kinds = new Map()
  const names = new Map()
  for (const { steps } of [...trip.journeys, ...(trip.work?.journeys ?? [])])
    for (const step of steps)
      if (step.path !== undefined) {
        // One line can be walked in one journey and be the stub of a ride in another: a ride's own shape decides.
        const kind = carrier(step)
        if (!kinds.has(step.path) || kind !== 'foot') kinds.set(step.path, kind)
        if (step.mode === 'ride') names.set(step.path, step.line ?? step.label)
      }
  const paths = [...trip.paths]
  const report = []
  for (const kind of ['rail', 'road', 'foot']) {
    const mine = [...kinds]
      .filter(([index, of]) => of === kind && trip.paths[index]?.length > 1)
      .map(([index]) => index)
    if (!mine.length) continue
    const graph = KINDS[kind].graph(
      await waysFor(
        kind,
        mine.map((index) => trip.paths[index]),
        cache,
      ),
    )
    for (const index of mine) {
      const before = trip.paths[index]
      const straight = metres(before[0], before[before.length - 1])
      const found =
        kind === 'foot'
          ? traceWalk(graph, before[0], before[before.length - 1])
          : traceRide(graph, before, { called: names.get(index), byName: kind === 'rail' })
      const shape = found && simplify(found.line, kind === 'rail' ? 1 : 0.7)
      const line = shape && (kind === 'rail' ? unfold(shape) : shape).map((point) => point.map((v) => +v.toFixed(6)))
      const row = {
        index,
        kind,
        name: names.get(index) ?? 'walk',
        km: +(lengthOf(before) / 1000).toFixed(2),
        now: line ? +(lengthOf(line) / 1000).toFixed(2) : null,
        points: line?.length ?? 0,
        straight: Math.round(straight),
        // How far the points there were lie from the new line, which for a ride should be almost nothing.
        off: line ? Math.round(apart(before, line)) : null,
        on: found?.names,
      }
      report.push(row)
      if (line && line.length > 1) paths[index] = line
    }
  }
  const sources = trip.sources ?? []
  return {
    trip: {
      ...trip,
      paths,
      sources: sources.some(({ title }) => title === CREDIT.title) ? sources : [...sources, CREDIT],
    },
    report,
  }
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { cache: { type: 'string' }, out: { type: 'string' }, report: { type: 'string' } },
  })
  if (!positionals[0] || !values.cache)
    throw Error('Use: trace-lines.mjs <trip-options.json> --cache <folder> [--out <file>]')
  const { trip, report } = await traceTrip(JSON.parse(readFileSync(positionals[0], 'utf8')), values.cache)
  if (values.report) writeFileSync(values.report, JSON.stringify(report))
  const lost = report.filter(({ now }) => now === null)
  console.log(`${report.length - lost.length} of ${report.length} lines traced`)
  for (const { index, name } of lost) console.log(`  kept as it was: ${index} ${name}`)
  writeFileSync(values.out ?? positionals[0], JSON.stringify(trip))
}
