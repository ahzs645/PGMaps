/// <reference lib="webworker" />
/** Paints a poster's ground: sky, snow, woods, roads and buildings, on a worker's canvas. Runs and names come after. */
import { blurred, interpolate, Raster, type Spot } from './ground'
import type { Page } from './page'
import { seededRandom } from '@/lib/seededRandom'

export type Ink = OffscreenCanvasRenderingContext2D
export interface Scenery {
  roads: Array<{ line: Spot[]; name: string | null }>
  buildings: Array<{ outline: Spot[]; high: number }>
}

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(Math.min(255, Math.max(0, v)))).join()})`
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)

const COLORS = {
  lit: rgb('#fffdf6'),
  snow: rgb('#eef5fb'),
  shade: rgb('#86abd9'),
  deep: rgb('#4d79b6'),
  floor: rgb('#8fb0bd'),
  far: rgb('#8fb2d8'),
  farlit: rgb('#f4f8fd'),
  haze: rgb('#a9c8e6'),
  high: rgb('#2f78bd'),
  middle: rgb('#8fc3ea'),
  low: rgb('#dcedf8'),
}
const ROAD = '#b3bcc6'
const ROAD_EDGE = '#8d9cad'
const WOODS = [
  ['#2a5d55', '#5b9579', '#18404b'],
  ['#316a5d', '#6aa483', '#1c4752'],
  ['#24524a', '#4c876f', '#153945'],
].map((set) => set.map(rgb))

export function sketch(w: number, h: number): Ink {
  const ink = new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h))).getContext('2d')
  if (!ink) throw new Error('This browser cannot paint off the page')
  return ink
}

/** Soft uneven tones, read anywhere on the page. */
function tones(w: number, h: number, cellX: number, cellY: number, octaves: number, random: () => number) {
  const layers = Array.from({ length: octaves }, (_, o) => {
    const across = Math.ceil(w / (cellX / 2 ** o)) + 3
    const down = Math.ceil(h / (cellY / 2 ** o)) + 3
    return {
      across,
      x: cellX / 2 ** o,
      y: cellY / 2 ** o,
      part: 0.5 ** o,
      data: Float32Array.from({ length: across * down }, random),
    }
  })
  const whole = layers.reduce((s, l) => s + l.part, 0)
  return (px: number, py: number) => {
    let sum = 0
    for (const { across, x, y, part, data } of layers) {
      const c = px / x
      const r = py / y
      const i = c | 0
      const j = r | 0
      const u = (c - i) ** 2 * (3 - 2 * (c - i))
      const v = (r - j) ** 2 * (3 - 2 * (r - j))
      const k = j * across + i
      sum +=
        part *
        ((data[k] * (1 - u) + data[k + 1] * u) * (1 - v) + (data[k + across] * (1 - u) + data[k + across + 1] * u) * v)
    }
    return sum / whole
  }
}

/** Marks lines on the hill's own ground and reads them back wherever the page shows it. */
function marks(
  reach: number,
  cell: number,
  draw: (ink: Ink, spot: (p: Spot) => [number, number], width: (m: number) => number) => void,
) {
  const size = Math.round((2 * reach) / cell)
  const ink = sketch(size, size)
  ink.lineCap = ink.lineJoin = 'round'
  draw(
    ink,
    ([e, n]) => [(e + reach) / cell, (reach - n) / cell],
    (m) => Math.max(1, m / cell),
  )
  const { data } = ink.getImageData(0, 0, size, size)
  const alpha = new Float32Array(size * size)
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3] / 255
  return new Raster(blurred(alpha, size, size, 1), size, size, -reach, reach, cell)
}

export const trace = (ink: Ink, points: ReadonlyArray<readonly [number, number]>, close = false) => {
  ink.beginPath()
  points.forEach(([x, y], i) => (i ? ink.lineTo(x, y) : ink.moveTo(x, y)))
  if (close) ink.closePath()
}

/** One tree, `tall` pixels high: boughs in tiers, lit from the left, some with snow on them. */
export function conifer(tall: number, kind: number, glow: number, dull: number): OffscreenCanvas {
  const random = seededRandom(kind * 7919 + 13)
  const wide = tall * 0.52
  const ink = sketch(wide + 2, tall + 2)
  ink.translate(1, 1)
  const q = glow / 4
  const paint = (c: Rgb) => {
    const lit = blend([0, 0, 0], c, 0.8 + 0.38 * q)
    const cold = blend([4, 14, 34], [20, 16, -6], q)
    const k = q < 0.5 ? 1 - q : q * q
    return css(blend([lit[0] + cold[0] * k, lit[1] + cold[1] * k, lit[2] + cold[2] * k], COLORS.haze, dull / 8))
  }
  const [mid, lit, dark] = WOODS[kind % WOODS.length].map(paint)
  const [snow, blue] = [rgb('#ecf4fb'), rgb('#b0cbe8')].map(paint)
  const fill = (color: string, points: Array<[number, number]>) => {
    ink.fillStyle = color
    trace(ink, points, true)
    ink.fill()
  }
  const x0 = wide / 2
  ink.fillStyle = paint([66, 52, 50])
  ink.fillRect(x0 - tall * 0.02, tall * 0.86, tall * 0.04, tall * 0.14)
  const tiers = tall < 14 ? 5 : tall < 26 ? 7 : 9
  const lean = (random() - 0.5) * tall * 0.04
  for (let i = tiers; i >= 0; i--) {
    const t = i / tiers
    const y = tall * (0.02 + 0.8 * t)
    const r = wide * 0.5 * (0.1 + 0.88 * t ** 0.85) * (0.86 + random() * 0.2)
    const drop = tall * (0.13 + 0.05 * t) * (9 / tiers) ** 0.5
    const x = x0 + lean * (1 - t)
    fill(mid, [
      [x, y - tall * 0.03],
      [x - r, y + drop],
      [x - r * 0.5, y + drop * 0.66],
      [x, y + drop * 0.9],
      [x + r * 0.5, y + drop * 0.66],
      [x + r, y + drop],
    ])
    fill(dark, [
      [x, y],
      [x + r * 0.98, y + drop],
      [x + r * 0.45, y + drop * 0.7],
      [x + r * 0.1, y + drop * 0.95],
    ])
    fill(lit, [
      [x, y],
      [x - r * 0.9, y + drop * 0.95],
      [x - r * 0.35, y + drop * 0.62],
    ])
    if (kind % 3 && random() < 0.66) {
      fill(snow, [
        [x, y - tall * 0.01],
        [x - r * 0.85, y + drop * 0.86],
        [x - r * 0.5, y + drop * 0.62],
        [x - r * 0.1, y + drop * 0.45],
      ])
      if (random() < 0.4)
        fill(blue, [
          [x + r * 0.2, y + drop * 0.4],
          [x + r * 0.8, y + drop * 0.86],
          [x + r * 0.4, y + drop * 0.62],
        ])
    }
  }
  return ink.canvas
}

/** The stretches in sight of everything drawn over the ground, so no tree stands in front of one. */
export function stretchesOf(line: { xy: number[]; off?: number[] }): Array<Array<[number, number]>> {
  const points = Array.from({ length: line.xy.length / 2 }, (_, i): [number, number] => [
    line.xy[i * 2] / 10,
    line.xy[i * 2 + 1] / 10,
  ])
  const cuts = [0, ...(line.off ?? []), points.length]
  return cuts
    .slice(1)
    .flatMap((to, i) =>
      i % 2 === 0 && to - cuts[i] > 1 ? [points.slice(cuts[i], Math.min(to + 1, points.length))] : [],
    )
}

/** `tree`: how high a tree is on the page. `dots`: pixels of the canvas to one of the page. */
export function paintGround(
  ink: Ink,
  page: Page,
  scenery: Scenery,
  lines: ReturnType<Page['lines']>,
  tree: number,
  dots: number,
  sign = false,
) {
  const { view, w, h, frame, skyline } = page
  const { land } = view
  const { near, land: wide } = land.parts
  const L = view.length
  const random = seededRandom(7)

  // Light: from the upper left of the page, on ground smoothed as a brush would.
  const slopes = (r: Raster, soft: number) => {
    const a = blurred(r.data, r.w, r.h, soft / r.cell)
    const gx = new Float32Array(a.length)
    const gy = new Float32Array(a.length)
    for (let j = 1; j < r.h - 1; j++)
      for (let i = 1; i < r.w - 1; i++) {
        const k = j * r.w + i
        gx[k] = (a[k + 1] - a[k - 1]) / (2 * r.cell)
        gy[k] = (a[k - r.w] - a[k + r.w]) / (2 * r.cell)
      }
    return [r.like(gx), r.like(gy)] as const
  }
  const broad = slopes(near, frame.extent * 0.012)
  const fine = slopes(near, frame.extent * 0.003)
  const distant = slopes(wide, 60)
  const E = view.stretch * 1.5
  const facing = (gx: number, gy: number) => {
    const across = (gx * view.r[0] + gy * view.r[1]) * E
    const away = (gx * view.f[0] + gy * view.f[1]) * E
    return (across * 0.7237 + away * 0.2513 + 0.6433) / Math.sqrt(1 + across * across + away * away)
  }
  const light = (e: number, n: number) => {
    const f = near.inside(e, n, frame.extent * 0.12)
    const far = f < 1 ? facing(distant[0].at(e, n), distant[1].at(e, n)) : 0
    if (f <= 0) return far
    const close =
      facing(broad[0].at(e, n), broad[1].at(e, n)) * 0.62 + facing(fine[0].at(e, n), fine[1].at(e, n)) * 0.38
    return close * f + far * (1 - f)
  }

  // Run and lift cuts are kept clear in the woods, at least as wide as a line needs on the page.
  const reach = frame.extent * 0.9
  const clear = Math.max(26, 15 / page.scale)
  const cuts = marks(reach, Math.max(frame.extent / 1100, 1), (on, spot, width) => {
    const stroke = (line: Spot[], m: number) => {
      on.lineWidth = width(m)
      trace(on, line.map(spot))
      on.stroke()
    }
    for (const run of page.hill.runs)
      for (const { line } of run.parts) stroke(line.map(frame.local), clear * (run.gladed ? 0.55 : 1))
    for (const { line } of page.hill.lifts) stroke(line.map(frame.local), clear * 0.6)
    for (const { line } of scenery.roads) stroke(line, Math.max(20, 9 / page.scale))
    for (const { outline } of scenery.buildings) {
      on.lineWidth = width(Math.max(14, 14 / page.scale))
      trace(on, outline.map(spot), true)
      on.stroke()
      on.fill()
    }
  })
  const cutAt = (e: number, n: number) => (cuts.inside(e, n, 50) > 0 ? cuts.at(e, n) * cuts.inside(e, n, 50) : 0)

  // What each pixel shows: how far off its ground is, or sky.
  const rows = Float64Array.from({ length: h }, (_, r) => page.rowAt(r + 0.5))
  const strips = skyline.off
  const n = strips.length
  const offs = new Float32Array(w * h)
  const lit = new Float32Array(w * h)
  let horizon = 0
  const sample: number[] = []
  const columns = Float64Array.from({ length: w }, (_, c) => page.columnAt(c + 0.5))
  for (let c = 0; c < w; c++) {
    const at = Math.min(skyline.columns.length - 1, c >> 1) * n
    const top = skyline.top
    let i = 0
    for (let r = h - 1; r >= 0; r--) {
      while (i < n && top[at + i] < rows[r]) i++
      const k = r * w + c
      if (i >= n) {
        offs[k] = -1e9
        horizon = Math.max(horizon, r)
        continue
      }
      const a = i ? top[at + i - 1] : top[at + i]
      const b = top[at + i]
      const s = i
        ? strips[i - 1] + (strips[i] - strips[i - 1]) * (b > a ? clamp((rows[r] - a) / (b - a)) : 1)
        : strips[0]
      offs[k] = s
      const u = columns[c] / view.shrink(s)
      lit[k] = light(view.east(s, u), view.north(s, u))
      if ((r * 31 + c * 17) % 211 === 0 && s < L * 1.2) sample.push(lit[k])
    }
  }
  sample.sort((a, b) => a - b)
  const q = [0.03, 0.5, 0.97].map((p) => sample[Math.floor(p * (sample.length - 1))])
  const levels = [Math.min(q[0], q[1] - 0.22), q[1], Math.max(q[2], q[1] + 0.13)]

  const grain = tones(w, h, 3, 13, 1, random)
  const patches = tones(w, h, 50, 50, 5, random)
  const cloud = tones(w, h, 190, 62, 6, random)
  const picture = new ImageData(w, h)
  const out = picture.data
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const k = r * w + c
      const o = k * 4
      out[o + 3] = 255
      const s = offs[k]
      let color: Rgb
      if (s < -1e8) {
        const t = clamp(r / Math.max(h * 0.12, horizon))
        color = t < 0.6 ? blend(COLORS.high, COLORS.middle, t / 0.6) : blend(COLORS.middle, COLORS.low, (t - 0.6) / 0.4)
        const here = cloud(c, r)
        const body = clamp((here - 0.54) * 7) * 0.8 * (1 - 0.35 * t) * clamp(t * 5 - 0.3)
        if (body > 0)
          color = blend(
            color,
            blend([185, 211, 234], [255, 255, 255], clamp((here - cloud(c, r + 10)) * 9 + 0.75)),
            body,
          )
      } else {
        let tone = clamp(
          interpolate(lit[k], levels, [0.1, 0.68, 1]) + (grain(c, r) - 0.5) * 0.18 + (patches(c, r) - 0.5) * 0.35,
        )
        // Flatter light on a sign keeps the snow white and the woods green under its smaller lettering.
        if (sign) tone = 0.5 + tone * 0.5
        lit[k] = tone
        color = blend(COLORS.deep, COLORS.shade, clamp(tone * 3))
        color = blend(color, COLORS.snow, clamp(tone * 2.6 - 0.75))
        color = blend(color, COLORS.lit, clamp(tone * 3 - 2))
        const u = columns[c] / view.shrink(s)
        const e = view.east(s, u)
        const north = view.north(s, u)
        const wood = land.woods(e, north, land.height(e, north)) * (1 - cutAt(e, north))
        if (wood > 0.44)
          color = sign
            ? blend(color, [164, 193, 164], clamp(wood * 1.6 - 0.7, 0, 0.73))
            : blend(
                color,
                blend(blend([0, 0, 0], COLORS.floor, 0.8), COLORS.floor, tone),
                clamp(wood * 1.7 - 0.75, 0, 0.55),
              )
        const away = s - L * 1.05
        if (away > 0) {
          color = blend(color, blend(COLORS.far, COLORS.farlit, clamp(tone * 1.5 - 0.25)), clamp(away / (L * 3)) * 0.85)
          color = blend(color, COLORS.haze, (1 - Math.exp(-away / (view.depth * 2.6))) * 0.72)
        }
      }
      out[o] = color[0]
      out[o + 1] = color[1]
      out[o + 2] = color[2]
    }
  const plain = sketch(w, h)
  plain.putImageData(picture, 0, 0)
  ink.save()
  ink.imageSmoothingQuality = 'high'
  ink.drawImage(plain.canvas, 0, 0, w * dots, h * dots)
  ink.scale(dots, dots)
  ink.lineCap = ink.lineJoin = 'round'

  for (const [color, extra] of [
    [ROAD_EDGE, 1.6],
    [ROAD, 0],
  ] as const)
    for (const { line } of scenery.roads)
      for (const part of stretchesOf(page.path(line))) {
        ink.strokeStyle = color
        ink.lineWidth = clamp(9 * page.scale, 3.2, 9) + extra
        trace(ink, part)
        ink.stroke()
      }

  // Where the trees stand: as many to a piece of the page wherever the woods are closed, however steep or far.
  const trees: Array<{ x: number; y: number; tall: number; lid: number; s: number; glow: number }> = []
  const space = (tree / page.scale) * 0.27
  const drawn = sketch(w, h)
  drawn.lineCap = drawn.lineJoin = 'round'
  for (const [set, width] of [
    [Object.values(lines.runs).flatMap(({ parts }) => parts), 9],
    [Object.values(lines.lifts), 7],
  ] as const)
    for (const line of set)
      for (const part of stretchesOf(line)) {
        drawn.lineWidth = width
        trace(drawn, part)
        drawn.stroke()
      }
  const taken = drawn.getImageData(0, 0, w, h).data
  const isTaken = (x: number, y: number) => taken[(clamp(y | 0, 0, h - 1) * w + clamp(x | 0, 0, w - 1)) * 4 + 3] > 0
  const edge = Math.max(Math.abs(columns[0]), Math.abs(columns[w - 1]))
  for (const [from, to, step] of [
    [-0.55 * L, 1.2 * L, space],
    [1.2 * L, 3.2 * L, space * 1.9],
  ])
    for (let s0 = from; s0 < to; s0 += step) {
      const wideAt = (edge * 1.02) / view.shrink(s0)
      for (let u0 = -wideAt; u0 < wideAt; u0 += step) {
        const chance = random()
        const s = s0 + (random() - 0.5) * step
        const u = u0 + (random() - 0.5) * step
        const p = view.shrink(s)
        const x = page.px(u * p)
        if (x < -30 || x > w + 30) continue
        const e = view.east(s, u)
        const north = view.north(s, u)
        const z = land.height(e, north)
        const cover = land.woods(e, north, z) * (1 - clamp(cutAt(e, north) * 1.6))
        const closed = clamp(cover * 1.3 - 0.22) ** 1.2
        if (closed <= 0) continue
        const tall = tree * (p / view.shrink(L * 0.35)) ** 1.1 * (0.62 + random() * 0.66)
        const up = view.up(s, z)
        const y = page.py(up)
        const eps = space * 0.5
        const higher = page.py(view.up(s + eps, land.height(view.east(s + eps, u), view.north(s + eps, u))))
        const area = (Math.abs(higher - y) / eps) * (Math.abs(page.px(u * p + eps) - x) / eps) * p
        if (chance > (closed / (tall * tall * 0.3 * 0.56)) * area * step * step) continue
        // The nearest ridge in front, on the page: a tree behind it shows only over it.
        const lid = page.py(skyline.before(u * p, s, 3))
        if (y - tall > lid - 1 || y < -5 || y - tall > h) continue
        if (isTaken(x, y - tall * 0.3) || isTaken(x, y - tall * 0.6) || isTaken(x, y - tall * 0.85)) continue
        const tone = lit[clamp(y | 0, 0, h - 1) * w + clamp(x | 0, 0, w - 1)]
        trees.push({ x, y, tall, lid, s, glow: Math.floor(clamp((tone + (random() - 0.5) * 0.24) * 5, 0, 4)) })
      }
    }
  trees.sort((a, b) => b.s - a.s)

  const shade = sketch(w / 2, h / 2)
  shade.scale(0.5, 0.5)
  shade.fillStyle = css(blend(COLORS.deep, COLORS.shade, 0.45))
  for (const { x, y, tall, lid } of trees)
    if (y < lid + 3) {
      trace(
        shade,
        [
          [x - tall * 0.12, y - 1],
          [x + tall * 0.95, y + tall * 0.28 - 1],
          [x + tall * 0.16, y + tall * 0.1],
        ],
        true,
      )
      shade.fill()
    }
  ink.globalAlpha = sign ? 0.18 : 0.42
  ink.drawImage(shade.canvas, 0, 0, w, h)
  ink.globalAlpha = 1

  // Trees and buildings from the back to the front.
  const houses = scenery.buildings
    .map(({ outline, high }) => {
      const mid = outline.reduce((m, p): Spot => [m[0] + p[0] / outline.length, m[1] + p[1] / outline.length, 0], [
        0, 0, 0,
      ] as Spot)
      mid[2] = land.height(mid[0], mid[1])
      return { outline, high, mid, ...page.place(mid) }
    })
    .filter(({ seen, off }) => seen && off < L * 1.6)
    .sort((a, b) => a.off - b.off)
  const sprites = new Map<string, OffscreenCanvas>()
  trees.forEach(({ x, y, tall, lid, s, glow }, i) => {
    while (houses.length && houses[houses.length - 1].off >= s) building(ink, page, houses.pop() as House, sign)
    const dull = Math.min(5, Math.floor((1 - Math.exp(-Math.max(0, s - L * 1.05) / (view.depth * 2.6))) * 8))
    const size = Math.max(4, Math.round((tall * dots) / 2) * 2)
    const key = `${i % 11}/${size}/${dull}/${glow}`
    let sprite = sprites.get(key)
    if (!sprite) sprites.set(key, (sprite = conifer(size, i % 11, glow, dull)))
    const wideAt = sprite.width / dots
    const highAt = sprite.height / dots
    const y0 = y - highAt * 0.95
    const shown = Math.min(highAt, lid + 1 - y0)
    if (y0 + highAt <= lid + 3) ink.drawImage(sprite, x - wideAt / 2, y0, wideAt, highAt)
    else if (shown > 2) ink.drawImage(sprite, 0, 0, sprite.width, shown * dots, x - wideAt / 2, y0, wideAt, shown)
  })
  while (houses.length) building(ink, page, houses.pop() as House, sign)
  ink.restore()
  return trees.length
}

type House = { outline: Spot[]; high: number; mid: Spot; off: number }

/** One building, at least large enough to see: walls round its outline, and deep snow on the roof. */
function building(ink: Ink, page: Page, { outline, high, mid, off }: House, sign: boolean) {
  const span = Math.max(1, ...outline.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) * 2))
  const grow = clamp((sign ? 22 : 15) / (span * page.scale), 1, 4)
  const on = outline.map(([e, n]): [number, number] => {
    const [x, y] = page.view.project([mid[0] + (e - mid[0]) * grow, mid[1] + (n - mid[1]) * grow, mid[2]])
    return [page.px(x), page.py(y)]
  })
  const up = clamp(high * page.scale * page.view.stretch * 0.8, 5, 18)
  const snow = up * 0.4
  const dull = clamp(off / (page.view.length * 1.3)) * 0.6
  const air = (hex: string) => css(blend(rgb(hex), COLORS.haze, dull))
  const fill = (color: string, points: Array<[number, number]>) => {
    ink.fillStyle = color
    trace(ink, points, true)
    ink.fill()
  }
  // The walls furthest up the page first, so the near ones cover them.
  const walls = on
    .map((a, i) => [a, on[(i + 1) % on.length]] as const)
    .sort((a, b) => a[0][1] + a[1][1] - b[0][1] - b[1][1])
  for (const [[x0, y0], [x1, y1]] of walls) {
    const shaded = Math.abs(y1 - y0) > Math.abs(x1 - x0) * 0.2 && (y1 - y0) * (x1 - x0) < 0
    fill(air(shaded ? '#8a7d74' : '#b5a598'), [
      [x0, y0],
      [x1, y1],
      [x1, y1 - up],
      [x0, y0 - up],
    ])
    fill(air('#c9d9ea'), [
      [x0, y0 - up],
      [x1, y1 - up],
      [x1, y1 - up - snow],
      [x0, y0 - up - snow],
    ])
  }
  fill(
    air(sign ? '#966542' : '#ffffff'),
    on.map(([x, y]) => [x, y - up - snow]),
  )
}
