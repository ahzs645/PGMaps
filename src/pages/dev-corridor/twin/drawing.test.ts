import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { circleRing, metresBetween, nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { displayScale } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { answer } from './ask'
import { contours } from './build'
import { stageOf } from './CaseCard'
import { nested } from './drawing'
import { crossingsOf, exposureOf, frontOf, linesOf, runOf } from './exposure'
import { pipeShape, ruler } from './pipeLayers'
import { byRisk } from './Overview'
import { hang } from './powerLayers'
import { buildTwin, type TwinData } from './sites'
import { droneModel, excavatorModel, haulTruckModel, pickupModel } from '../vehicles'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const twin = buildTwin({
  shuswap: read('./data/shuswap.json'),
  coldwater: read('./data/coldwater.json'),
  shelley: read('./data/shelley.json'),
  study: read('../prince-george.json'),
  sample: read('../lidar-sample.json'),
  history: read('../fire-history.json'),
  structures: read('./data/structures.json'),
  robson: read('./data/robson.json'),
  land: read('./data/land.json'),
  storms: read('./data/storms.json'),
  forecast: read('./data/forecast.json'),
  images: {},
} as TwinData)
const site = (id: string) => twin.sites.find((item) => item.id === id)!

describe('lines drawn at any zoom', () => {
  it('adds things between the ones already there, and takes none away', () => {
    let last = { stride: Infinity, between: 0 }
    for (let zoom = 9; zoom <= 18; zoom += 0.05) {
      const step = nested(0.1 * 2 ** (zoom - 9), 26)
      expect(step.between).toBeGreaterThanOrEqual(0)
      expect(step.between).toBeLessThanOrEqual(1)
      if (step.stride === last.stride) expect(step.between).toBeGreaterThanOrEqual(last.between)
      else if (last.stride !== Infinity) {
        // A stride only halves once everything between has come in, so the swap changes nothing.
        expect(step.stride).toBe(last.stride / 2)
        expect(last.between).toBeGreaterThan(0.95)
        expect(step.between).toBeLessThan(0.05)
      }
      last = step
    }
    expect(last.stride).toBe(1)
  })

  const line = site('shuswap').lines.find((item) => item.supports)!
  const height = Math.max(...line.supports!.route.map((support) => support.height))
  /** Ridges and valleys a real corridor crosses. */
  const terrain = ([lng, lat]: readonly [number, number]) => 600 + 120 * Math.sin(lng * 300) * Math.cos(lat * 260)
  const strung = (zoom: number) => {
    const latitude = line.path[0][1]
    const metresAPixel = (40_075_016.686 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom)
    const { route } = line.supports!
    const spacing = route[route.length - 1].metres / (route.length - 1) / metresAPixel
    const scale = displayScale(height, 34, latitude, zoom, 20)
    return { metresAPixel, scale, ...hang(line.id, line.supports!, { scale, ...nested(spacing, 26) }, terrain) }
  }

  it('strings an unbroken line from the first support to the last, clear of the ground on its way', () => {
    for (const zoom of [10, 11.3, 12.6, 14, 15.5, 17]) {
      const { wires, drawn, scale } = strung(zoom)
      expect(drawn[0].index).toBe(0)
      expect(drawn[drawn.length - 1].index).toBe(line.supports!.route.length - 1)
      const band = wires.filter((wire) => wire.band === 0)
      band.slice(1).forEach((wire, i) => expect(metresBetween(wire.a as never, band[i].b as never)).toBeLessThan(0.1))
      // Near life size the wires hang as recorded, and these made-up ridges are not the ones the real towers stand on.
      if (scale <= 1.5) continue
      const buried = wires.filter(({ b }) => b[2] < terrain([b[0], b[1]]))
      expect(buried.length / wires.length, `zoom ${zoom}`).toBeLessThan(0.03)
    }
  })

  it('moves by less than a few pixels over a small step of zoom', () => {
    for (let zoom = 10; zoom < 16; zoom += 0.31) {
      const [a, b] = [strung(zoom), strung(zoom + 0.01)]
      const at = (wires: typeof a.wires, metres: number) =>
        wires
          .filter((wire) => wire.band === 0)
          .reduce((best, wire) => (Math.abs(wire.metres - metres) < Math.abs(best.metres - metres) ? wire : best))
      for (const { metres } of line.supports!.route.filter((_, i) => i % 9 === 4)) {
        const height = (wires: typeof a.wires) => {
          const wire = at(wires, metres)
          return (wire.a[2] + wire.b[2]) / 2 - terrain([wire.a[0], wire.a[1]])
        }
        const jump = Math.abs(height(a.wires) - height(b.wires)) / a.metresAPixel
        expect(jump, `zoom ${zoom.toFixed(2)}, ${metres.toFixed(0)} m`).toBeLessThan(6)
      }
    }
  })

  it('steps one pipe over another and takes it down at a river', () => {
    const coldwater = site('coldwater')
    const pipe = coldwater.lines.find((item) => item.id === 'trans-mountain')!
    const crossings = crossingsOf(coldwater).filter((item) => item.line === pipe.id)
    const over = crossings.find((item) => item.kind === 'pipe')!
    const river = crossings.find((item) => item.kind === 'river')!
    const shape = pipeShape({ site: coldwater }, pipe, 2)
    expect(shape.height(over.along)).toBeGreaterThan(shape.lift * 1.5)
    expect(shape.height(river.along)).toBeLessThan(shape.lift / 2)
    expect(shape.under(river.along)).toBe(true)
  })

  it('builds vehicles that stand on the ground at their real size', () => {
    for (const [build, low, high] of [
      [droneModel, 0.7, 1.4],
      [pickupModel, 5, 6.2],
      [excavatorModel, 8, 10],
      [() => haulTruckModel().chassis, 11, 14],
    ] as const) {
      const { positions } = build().attributes as unknown as { positions: { value: Float32Array } }
      const along = Array.from(positions.value).filter((_, i) => i % 3 === 1)
      const long = Math.max(...along) - Math.min(...along)
      expect(long).toBeGreaterThan(low)
      expect(long).toBeLessThan(high)
      expect(positions.value.every(Number.isFinite)).toBe(true)
    }
  })
})

describe('what a condition threatens', () => {
  const shuswap = site('shuswap')
  const fire = shuswap.conditions.find((item) => item.id === 'fire-5l072')!

  it('marks both circuits where the fire comes, and only there', () => {
    const now = exposureOf(shuswap, fire, 'medium', 0)
    expect(new Set(now.map((item) => item.line))).toEqual(new Set(linesOf(shuswap, fire.asset).map((line) => line.id)))
    expect(now.every((item) => item.level === 'medium')).toBe(true)
    const day = exposureOf(shuswap, fire, 'medium', 24)
    expect(day.some((item) => item.level === 'high')).toBe(true)
    expect(exposureOf(shuswap, fire, 'low', 24)).toEqual([])
  })

  it('takes red to mean the edge is within the high-risk distance of the line', () => {
    const ring = shuswap.fire!.outlineAt(24)
    const [stretch] = exposureOf(shuswap, fire, 'medium', 24).filter((item) => item.level === 'high')
    const front = frontOf(shuswap, fire.asset, ring)!
    expect(front.distance).toBeLessThanOrEqual(fire.rule.high * 1000)
    expect(front.along).toBeGreaterThan(stretch.from - 400)
  })

  it('has the likelier ground inside the less likely', () => {
    const [sure, even, rare] = shuswap.fire!.spreadAt(0, 24)
    expect([sure.share, even.share, rare.share]).toEqual([0.9, 0.5, 0.1])
    const centre = shuswap
      .fire!.outlineAt(0)
      .reduce(([x, y], p, _, all) => [x + p[0] / all.length, y + p[1] / all.length], [0, 0])
    const reach = (ring: typeof sure.ring) =>
      ring.reduce((sum, point) => sum + metresBetween(centre as never, point), 0)
    expect(reach(sure.ring)).toBeLessThanOrEqual(reach(even.ring))
    expect(reach(even.ring)).toBeLessThanOrEqual(reach(rare.ring))
    const rings = [100, 200, 300, 400].map((radius) => circleRing([-120, 50], radius, 24))
    const [a, , c] = contours(rings)
    expect(metresBetween([-120, 50], a.ring[0])).toBeCloseTo(100, 0)
    expect(metresBetween([-120, 50], c.ring[0])).toBeCloseTo(400, 0)
  })

  it('follows one point of the edge where the fire runs furthest', () => {
    const rings = [0, 6, 24].map((hours) => shuswap.fire!.outlineAt(hours))
    const run = runOf(rings)
    expect(run).toHaveLength(3)
    run.forEach((point, i) => expect(rings[i]).toContainEqual(point))
  })

  it('puts the digger as far from the pipe as the report says', () => {
    for (const place of ['coldwater', 'shelley-2024']) {
      const here = site(place)
      const dig = here.conditions.find((item) => item.kind === 'digging')!
      const { path } = here.lines.find((line) => line.asset === dig.asset && line.kind === 'pipe')!
      expect(nearestOnLine(dig.point, path).distance).toBeCloseTo(dig.series[0][1], 0)
    }
  })

  it('finds each meeting of two pipes once', () => {
    const list = crossingsOf(site('coldwater'))
    const pipes = list.filter((item) => item.kind === 'pipe')
    expect(pipes.length).toBeGreaterThan(2)
    expect(new Set(pipes.map((item) => item.line)).size).toBe(1)
    const line = site('coldwater').lines.find((item) => item.id === pipes[0].line)!
    for (const item of pipes) expect(metresBetween(ruler(line).at(item.along), item.point)).toBeLessThan(5)
  })

  it('gives one fire one name on every line it nears', () => {
    const fires = shuswap.conditions.filter((item) => item.kind === 'fire')
    expect(new Set(fires.map((item) => item.hazard)).size).toBe(1)
    expect(new Set(fires.map((item) => item.name)).size).toBe(fires.length)
  })
})

describe('what comes first', () => {
  it('puts a likely fire hours away before a milder reading that is already past', () => {
    const live = (level: 'high' | 'medium', likelihood: number, consequence: number, crossing: number | null) =>
      ({ level, likelihood, crossing, condition: { consequence } }) as Parameters<typeof byRisk>[0]
    const fire = live('medium', 0.97, 0.95, 4)
    const dry = live('high', 0.97, 0.4, 0)
    const far = live('medium', 0.97, 0.95, 60)
    expect([dry, far, fire].sort(byRisk)).toEqual([fire, dry, far])
  })
})

describe('a case and its answers', () => {
  const actions = site('coldwater').conditions.find((item) => item.kind === 'digging')!.actions

  it('waits for approval until everything drafted is sent', () => {
    expect(stageOf('low', actions, [])).toBe(0)
    expect(stageOf('high', actions, [undefined, undefined, undefined])).toBe(2)
    expect(stageOf('high', actions, [1, undefined, undefined])).toBe(2)
    expect(stageOf('high', actions, [1, 0, 2])).toBe(3)
    expect(stageOf('low', actions, [99, 99, 99])).toBe(4)
  })

  it('answers questions about a dig from its report', () => {
    const coldwater = site('coldwater')
    for (const question of ['How close is the dig?', 'Is the digging against the law?', 'Who is digging?']) {
      const { says } = answer(question, twin.sites, twin.assets, coldwater)
      expect(says).toContain('10 m from the pipe')
    }
    const river = answer('Where is the river closest to a pipe?', twin.sites, twin.assets, coldwater)
    expect(river.says).toContain('comes closest')
  })
})
