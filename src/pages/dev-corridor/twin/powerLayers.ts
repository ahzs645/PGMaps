/** Towers and their wires as deck.gl layers. */
import { LineLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { Layer } from '@deck.gl/core'
import { displayScale, metresPerPixel, towerSolid } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { TwinLine, TwinSite, TwinSupports } from './model'
import {
  chosen,
  cream,
  exposedColor,
  faded,
  heldOn,
  material,
  meshFor,
  mix,
  nested,
  rgb,
  rise,
  shifted,
  type Color,
  type Ground,
  type ModelScene,
  type Vertex,
} from './drawing'

/** How far each power line runs from the ones drawn before it, so lines on one right-of-way do not pile up. */
const apart = new WeakMap<TwinSite, { line: TwinLine; beside: number }[]>()
export function powerLines(site: TwinSite) {
  let list = apart.get(site)
  if (!list) {
    const lines = site.lines
      .filter((line) => line.supports)
      .sort((a, b) => Number(b.id === b.asset) - Number(a.id === a.asset))
    list = lines.map((line, i) => ({
      line,
      beside: Math.min(
        Infinity,
        ...lines.slice(0, i).map((other) => {
          const gaps = line.path.map((point) => nearestOnLine(point, other.path).distance).sort((a, b) => a - b)
          return gaps[Math.floor(gaps.length / 2)]
        }),
      ),
    }))
    apart.set(site, list)
  }
  return list
}

/** Supports that look the same share a mesh; the number of the shape each one has. */
const shaped = new WeakMap<TwinSupports, { of: number[]; first: number[] }>()
function shapesOf(supports: TwinSupports) {
  let result = shaped.get(supports)
  if (!result) {
    const keys = supports.route.map(({ design, height, attachments }) => JSON.stringify([design, height, attachments]))
    const all = [...new Set(keys)]
    result = { of: keys.map((key) => all.indexOf(key)), first: all.map((key) => keys.indexOf(key)) }
    shaped.set(supports, result)
  }
  return result
}

const METRES = 111_195
/** Metres that wires sag between supports drawn without the ones that really stand between them. */
const FAR_SAG = 9

interface Drawn {
  index: number
  /** 0 to 1: how far it has come in. */
  shown: number
  ground: number
  /** Where each wire hangs from it. */
  tips: Vertex[]
}
export interface Wire {
  a: Vertex
  b: Vertex
  band: number
  /** The support before it. */
  index: number
  metres: number
}

/**
 * The supports and wires to draw at one scale. A support that comes in as the map grows does so where the wire already
 * hangs, and the wire moves from its own curve to the support's, so nothing jumps.
 */
export function hang(
  line: string,
  supports: TwinSupports,
  { scale, stride, between }: { scale: number; stride: number; between: number },
  ground: Ground,
  sections = 12,
): { drawn: Drawn[]; wires: Wire[] } {
  const { route } = supports
  const last = route.length - 1
  const place = (index: number, shown: number): Drawn | null => {
    const { point, axis, attachments } = route[index]
    const base = ground(point, `${line}:${index}`)
    if (base === null) return null
    const [cos, sin] = [Math.cos(axis), Math.sin(axis)]
    const wide = METRES * Math.cos((point[1] * Math.PI) / 180)
    return {
      index,
      shown,
      ground: base,
      tips: attachments.map(
        ([x, z]): Vertex => [
          point[0] + (cos * x * scale) / wide,
          point[1] - (sin * x * scale) / METRES,
          base + z * scale,
        ],
      ),
    }
  }
  /** The drop of a wire, held clear of the ground. Drawn many times life size, a long span would hang under it. */
  const drops = (a: Drawn, b: Drawn): number[] | null => {
    const { sag, attachments } = route[a.index]
    const real = b.index === a.index + 1
    if (real && !sag) return null
    const rests = [0.25, 0.5, 0.75].map((t) => {
      const [from, to] = [route[a.index].point, route[b.index].point]
      return {
        t,
        z: ground([mix(from[0], to[0], t), mix(from[1], to[1], t)], `${line}:${a.index}-${b.index}:${t}`),
      }
    })
    return a.tips.map((tip, band) => {
      const own = real ? sag![band] : FAR_SAG
      const most = Math.min(
        ...rests.map(({ t, z }) =>
          z === null ? Infinity : (mix(tip[2], b.tips[band][2], t) - z - 1.5 * scale) / (4 * t * (1 - t)),
        ),
      )
      const wanted = Math.min(own * scale, Math.max(own, 0.4 * attachments[band][1] * scale))
      // Over a ridge between two far supports the wire rides above it rather than going through.
      return Math.min(wanted, Math.max(most, scale > 1.5 ? -0.6 * attachments[band][1] * scale : 0))
    })
  }
  const wires: Wire[] = []
  const curve = (a: Drawn, b: Drawn, sag: number[]) => {
    const [from, to] = [route[a.index].metres, route[b.index].metres]
    a.tips.forEach((tip, band) => {
      const end = b.tips[band]
      let start = tip
      for (let k = 1; k <= sections; k++) {
        const t = k / sections
        const next: Vertex = [
          mix(tip[0], end[0], t),
          mix(tip[1], end[1], t),
          wireElevation(tip[2], end[2], sag[band], t),
        ]
        wires.push({ a: start, b: next, band, index: a.index, metres: mix(from, to, t - 0.5 / sections) })
        start = next
      }
    })
  }

  const drawn: Drawn[] = []
  let before: Drawn | null = null
  for (let index = 0; index <= last; index = index === last ? last + 1 : Math.min(last, index + stride)) {
    const here = place(index, 1)
    if (here && before) {
      const middle = before.index + stride / 2
      const sag = drops(before, here)
      const added = between > 0 && stride > 1 && middle < here.index ? place(middle, between) : null
      if (added && sag) {
        const t =
          (route[middle].metres - route[before.index].metres) / (route[index].metres - route[before.index].metres)
        const start = before
        const [first, second] = [drops(start, added), drops(added, here)]
        added.tips = added.tips.map((tip, band): Vertex => {
          const [a, b] = [start.tips[band], here.tips[band]]
          const free = [mix(a[0], b[0], t), mix(a[1], b[1], t), wireElevation(a[2], b[2], sag[band], t)]
          return [mix(free[0], tip[0], between), mix(free[1], tip[1], between), mix(free[2], tip[2], between)]
        })
        // The two parts of a hanging curve are curves themselves, with this much of its drop each.
        if (first)
          curve(
            start,
            added,
            first.map((own, band) => mix(sag[band] * t * t, own, between)),
          )
        if (second)
          curve(
            added,
            here,
            second.map((own, band) => mix(sag[band] * (1 - t) ** 2, own, between)),
          )
      } else if (sag) curve(before, here, sag)
      if (added) drawn.push(added)
    }
    if (here) drawn.push(here)
    before = here
  }
  return { drawn, wires }
}

export function powerLayers(scene: ModelScene, line: TwinLine, beside: number, zoom: number, ground: Ground): Layer[] {
  const supports = line.supports!
  const { route } = supports
  const latitude = line.path[0][1]
  const height = Math.max(...route.map((support) => support.height))
  const pixel = metresPerPixel(latitude, zoom)
  const scale = displayScale(height, 34, latitude, zoom, 20)
  const reach = Math.max(...route[0].attachments.map(([x]) => Math.abs(x)))
  // Two lines on one right-of-way: the second one comes in once there is room to tell them apart.
  const room = beside === Infinity ? 1 : rise(beside / (reach * scale), 1, 1.8)
  if (room < 0.02) return []
  const spacing = route[route.length - 1].metres / (route.length - 1) / pixel
  const { stride, between } = nested(spacing, 26)
  const span = (spacing * stride) / 10
  const { drawn, wires } = hang(
    line.id,
    supports,
    { scale, stride, between },
    ground,
    span < 8 ? 6 : span < 16 ? 12 : 24,
  )
  const tall = (height * scale) / pixel
  // Members keep about the same width on screen until they are life size. The steps are too fine to see.
  const member = Math.min(1.5, Math.max(0.34, (1.5 * height) / tall))
  const thickness = Number((1.06 ** Math.round(Math.log(member) / Math.log(1.06))).toFixed(4))
  const detailed = tall >= 60
  const colorOf = exposedColor(scene, line.id)
  const held = heldOn(scene, line.id)
  const picked = scene.tower?.line === line ? scene.tower.index : -1
  const shapes = shapesOf(supports)
  const bands = route[0].attachments.length
  // Eight wires read as one band from far away; the lowest pair and the top pair still show the shape.
  const middle = rise(tall, 44, 90)
  const strung = middle > 0.02 || bands <= 4 ? wires : wires.filter(({ band }) => band < 2 || band >= bands - 2)
  const strength = mix(150, 225, rise(tall, 34, 90))
  const lit = wires.filter(({ metres }) => colorOf(metres) || held(metres))
  const ends = { getSourcePosition: ({ a }: Wire) => a, getTargetPosition: ({ b }: Wire) => b }
  return [
    ...shapes.first.map((first, shape) => {
      const data = drawn.filter(({ index }) => shapes.of[index] === shape)
      return new SimpleMeshLayer<Drawn>({
        id: `towers-${line.id}-${shape}`,
        data,
        mesh: meshFor(`${JSON.stringify(route[first].attachments)}${route[first].height}${thickness}${detailed}`, () =>
          towerSolid(route[first], { thickness, detailed }),
        ),
        sizeScale: scale,
        opacity: room,
        getPosition: ({ index, ground: z }) => [...route[index].point, z],
        getOrientation: ({ index }) => [0, (-route[index].axis * 180) / Math.PI, 0],
        getColor: ({ index, shown }) => {
          const color = colorOf(route[index].metres, 1)
          return faded(
            index === picked ? chosen : color ? rgb(color) : held(route[index].metres) ? chosen : cream,
            shown,
          )
        },
        updateTriggers: { getColor: [picked, scene.exposures, scene.held] },
        material,
        pickable: true,
        onClick: ({ object }, event) => {
          if (object) scene.onTower(line.id, object.index, shifted(event))
        },
      })
    }),
    new LineLayer<Wire>({
      id: `wires-${line.id}`,
      data: strung,
      ...ends,
      opacity: room,
      getColor: ({ index, metres, band }): Color => {
        const color = colorOf(metres)
        const share = bands <= 4 || band < 2 || band >= bands - 2 ? 1 : middle
        return faded(color ? rgb(color) : index === picked || held(metres) ? chosen : [255, 246, 222, strength], share)
      },
      getWidth: ({ metres }) => (colorOf(metres) || held(metres) ? 2.4 : mix(1.1, 1.5, rise(zoom, 12, 15))),
      updateTriggers: { getColor: [picked, scene.exposures, scene.held], getWidth: [scene.exposures, scene.held] },
      pickable: true,
      onClick: ({ object }, event) => {
        if (object) scene.onTower(line.id, object.index, shifted(event))
      },
    }),
    new LineLayer<Wire>({
      id: `wires-glow-${line.id}`,
      data: lit,
      ...ends,
      opacity: room,
      getColor: ({ metres }) => {
        const color = colorOf(metres)
        return color ? rgb(color, 60) : faded(chosen, 0.16)
      },
      getWidth: 9,
      updateTriggers: { getColor: [scene.exposures, scene.held] },
    }),
  ]
}
