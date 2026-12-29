import { seededRandom } from '@/lib/seededRandom'
/**
 * What the ground of campus is made of, as small square pictures that repeat: the "Real materials" look of
 * `CampusRoads.tsx`. Every picture is drawn here from noise and simple shapes, the same each time, and its middle
 * colour is the flat colour of its kind, so it can fade out into it. No photograph is used. No DOM.
 */

/** Metres that one picture covers. At zoom 21 on campus that is 256 pixels of the screen, so it joins at any zoom. */
export const GROUND_PERIOD = (40075016.686 * Math.cos((53.8925 * Math.PI) / 180)) / 2 ** 22
/** The zooms with their own pictures. A nearer one than the last needs none: the map stops at 21. */
export const GROUND_LEVELS = [17, 18, 19, 20, 21] as const

export type RGB = [number, number, number]
export interface GroundImage {
  width: number
  height: number
  /** Red, green, blue and alpha, not yet multiplied by it. */
  data: Uint8ClampedArray<ArrayBuffer>
}

const TAU = 2 * Math.PI
export const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB
const wrap = (v: number, n: number) => ((v % n) + n) % n

/** A square that repeats, each of its points a share of the kind's colour: 1 is the colour itself. */
class Sheet {
  readonly rgb: Float32Array
  constructor(
    readonly size: number,
    readonly roll: () => number,
  ) {
    this.rgb = new Float32Array(3 * size * size).fill(1)
  }
  /** Soft clouds, `cells` of them across, that lean each colour by up to `by`. */
  clouds(cells: number, by: RGB) {
    const { size, rgb, roll } = this
    const grid = Float32Array.from({ length: cells * cells }, () => 2 * roll() - 1)
    const steps = Array.from({ length: size }, (_, i) => {
      const at = ((i + 0.5) * cells) / size
      const near = Math.floor(at)
      const f = at - near
      return { near: near % cells, next: (near + 1) % cells, f: f * f * (3 - 2 * f) }
    })
    const row = new Float32Array(cells)
    for (let y = 0, k = 0; y < size; y++) {
      const { near, next, f } = steps[y]
      for (let c = 0; c < cells; c++) row[c] = grid[near * cells + c] * (1 - f) + grid[next * cells + c] * f
      for (let x = 0; x < size; x++, k += 3) {
        const s = steps[x]
        const v = row[s.near] * (1 - s.f) + row[s.next] * s.f
        for (let c = 0; c < 3; c++) rgb[k + c] += v * by[c]
      }
    }
    return this
  }
  /** Each point a little lighter or darker, and one in `every` much lighter. */
  grain(by: number, every = Infinity, spark = 0) {
    const { rgb, roll } = this
    for (let k = 0; k < rgb.length; k += 3) {
      const v = (2 * roll() - 1) * by + (roll() * every < 1 ? spark : 0)
      rgb[k] += v
      rgb[k + 1] += v
      rgb[k + 2] += v
    }
    return this
  }
  /**
   * An oval of one colour with a soft edge. `long` and `wide` are from its middle, all in metres. A picture has
   * thousands of them, so this makes no lists.
   */
  oval(x: number, y: number, long: number, wide: number, turn: number, tint: RGB, shade: number, cover: number) {
    const { size, rgb } = this
    const scale = size / GROUND_PERIOD
    const cx = x * scale - 0.5
    const cy = y * scale - 0.5
    const a = Math.max(long * scale, 0.5)
    const b = Math.max(wide * scale, 0.5)
    const cos = Math.cos(turn)
    const sin = Math.sin(turn)
    const w = Math.sqrt(a * a * cos * cos + b * b * sin * sin) + 0.5
    const h = Math.sqrt(a * a * sin * sin + b * b * cos * cos) + 0.5
    const red = tint[0] * shade
    const green = tint[1] * shade
    const blue = tint[2] * shade
    const right = Math.floor(cx + w)
    const bottom = Math.floor(cy + h)
    for (let py = Math.ceil(cy - h); py <= bottom; py++) {
      const row = ((py + size) % size) * size
      for (let px = Math.ceil(cx - w); px <= right; px++) {
        const dx = px - cx
        const dy = py - cy
        const p = (dx * cos + dy * sin) / a
        const q = (dy * cos - dx * sin) / b
        const inside = (1 - Math.sqrt(p * p + q * q)) * b + 0.5
        if (inside <= 0) continue
        const share = inside < 1 ? inside * cover : cover
        const k = 3 * (row + ((px + size) % size))
        rgb[k] += share * (red - rgb[k])
        rgb[k + 1] += share * (green - rgb[k + 1])
        rgb[k + 2] += share * (blue - rgb[k + 2])
      }
    }
  }
  /** `count` ovals anywhere, any way round. `long` and `wide` go from the first number to the second. */
  strew(count: number, long: [number, number], wide: [number, number], tints: RGB[], cover = 1) {
    const { roll } = this
    for (let i = 0; i < count; i++) {
      const tint = tints[Math.floor(roll() * tints.length)]
      const a = long[0] + roll() * (long[1] - long[0])
      const b = wide[0] + roll() * (wide[1] - wide[0])
      this.oval(roll() * GROUND_PERIOD, roll() * GROUND_PERIOD, a, b, roll() * TAU, tint, 0.93 + 0.14 * roll(), cover)
    }
    return this
  }
}

/**
 * Pavers of about 10 by 20 cm, laid herringbone: every one meets the side of the next. `turn` is which way they lie,
 * as paver widths east and north. Both even, and 4 apart or a multiple of it, so that the bond joins at the edges.
 */
function pavers(sheet: Sheet, [east, north]: readonly [number, number]) {
  const { size, rgb, roll } = sheet
  const square = east * east + north * north
  // One for each paver, by where it starts. The bond repeats with the picture, so a start is moved into the first one.
  const span = east + Math.abs(north) + 4
  const shades = Float32Array.from({ length: 4 * span * span }, () => (roll() - 0.5) * 0.09)
  const joint = 0.075
  const fade = Math.sqrt(square) / size
  const deep = 0.34 * Math.min(1, (2 * joint) / fade)
  for (let y = 0, k = 0; y < size; y++) {
    const down = (y + 0.5) / size
    for (let x = 0; x < size; x++, k += 3) {
      const right = (x + 0.5) / size
      const u = right * east - down * north
      const v = right * north + down * east
      const i = Math.floor(u)
      const j = Math.floor(v)
      const step = wrap(i - j, 4)
      // Steps 0 and 1 are the halves of a paver that lies across, 2 and 3 of one that lies up.
      const level = step < 2
      const left = level ? i - step : i
      const top = level ? j : j - (3 - step)
      const edge = Math.min(u - left, v - top, left + (level ? 2 : 1) - u, top + (level ? 1 : 2) - v)
      const gap = Math.min(1, Math.max(0, (joint - edge) / fade + 0.5)) * deep
      const m = Math.floor((left * east + top * north) / square)
      const n = Math.floor((top * east - left * north) / square)
      const start = (top - m * north - n * east + span) * 2 * span + left - m * east + n * north + span
      const tone = shades[start] - gap
      rgb[k] += tone
      rgb[k + 1] += tone
      rgb[k + 2] += 0.9 * tone
    }
  }
  return sheet
}
const paved = (roll: () => number, east: number, north: number) =>
  pavers(new Sheet(fine, roll), [east, north]).clouds(7, [0.02, 0.02, 0.025]).grain(0.03)

const fine = 256
const plain = 128
/** Shares of the kind's own colour. What is painted with them moves its middle, which `finished` puts back. */
const drawings = {
  // Worn, with its stones showing.
  asphalt: (roll) =>
    new Sheet(fine, roll)
      .clouds(6, [0.018, 0.018, 0.018])
      .clouds(60, [0.035, 0.035, 0.035])
      .grain(0.07, 40, 0.1)
      .strew(
        900,
        [0.012, 0.022],
        [0.01, 0.016],
        [
          [0.78, 0.78, 0.78],
          [1.14, 1.13, 1.12],
          [1.06, 1, 0.93],
        ],
        0.6,
      ),
  concrete: (roll) =>
    new Sheet(plain, roll).clouds(5, [0.012, 0.012, 0.014]).clouds(40, [0.012, 0.012, 0.012]).grain(0.022),
  // Old concrete: fine stones showing, and stains.
  old: (roll) =>
    new Sheet(fine, roll)
      .clouds(4, [0.02, 0.02, 0.022])
      .clouds(11, [0.022, 0.022, 0.024])
      .clouds(50, [0.02, 0.02, 0.02])
      .grain(0.045)
      .strew(
        1100,
        [0.01, 0.02],
        [0.009, 0.014],
        [
          [0.82, 0.81, 0.79],
          [1.1, 1.09, 1.07],
          [0.96, 0.9, 0.82],
        ],
        0.55,
      ),
  // The same pavers three ways round: as the Agora court, as the mall and as the Sport Centre's front.
  pavers16: (roll) => paved(roll, 56, 16),
  'pavers-15': (roll) => paved(roll, 56, -16),
  pavers0: (roll) => paved(roll, 56, 0),
  stone: (roll) =>
    new Sheet(plain, roll).clouds(9, [0.03, 0.03, 0.03]).clouds(48, [0.07, 0.07, 0.07]).grain(0.07, 30, 0.12),
  gravel: (roll) =>
    new Sheet(fine, roll)
      .clouds(9, [0.04, 0.04, 0.04])
      .grain(0.08)
      .strew(5200, [0.02, 0.05], [0.015, 0.032], [[0.84, 0.86, 0.94], [1.02, 1, 0.97], [1.11, 1.13, 1.22], [0.93, 0.92, 0.94], [1.1, 1.06, 0.98]]), // prettier-ignore
  /** Crushed pale stone, as round the table in the bus loop. */
  chips: (roll) =>
    new Sheet(fine, roll).clouds(9, [0.03, 0.03, 0.03]).grain(0.08).strew(5200, [0.02, 0.05], [0.015, 0.032], [[0.8, 0.81, 0.84], [1.12, 1.12, 1.12], [1.05, 1.06, 1.08], [0.92, 0.93, 0.95]]), // prettier-ignore
  grass: (roll) =>
    new Sheet(fine, roll)
      .clouds(7, [0.05, 0.03, 0.02])
      .clouds(26, [0.06, 0.05, 0.06])
      .strew(
        4600,
        [0.03, 0.075],
        [0.009, 0.014],
        [
          [0.82, 0.87, 0.78],
          [0.9, 0.96, 0.84],
          [1.12, 1.08, 1.03],
          [1.16, 1.07, 1.12],
        ],
        0.75,
      ) // prettier-ignore
      .grain(0.035),
  woods: (roll) =>
    new Sheet(fine, roll)
      .clouds(6, [0.07, 0.02, 0.05])
      .clouds(22, [0.09, 0.07, 0.08])
      // Moss, then fallen leaves and needles, then twigs.
      .strew(
        70,
        [0.12, 0.35],
        [0.1, 0.25],
        [
          [0.86, 1, 0.74],
          [0.8, 0.92, 0.76],
        ],
        0.45,
      ) // prettier-ignore
      .strew(
        2600,
        [0.02, 0.05],
        [0.012, 0.025],
        [
          [1.24, 0.98, 0.86],
          [1.1, 0.84, 0.72],
          [0.72, 0.72, 0.68],
          [1.02, 0.8, 0.68],
        ],
        0.75,
      ) // prettier-ignore
      .strew(
        60,
        [0.08, 0.2],
        [0.009, 0.013],
        [
          [1.16, 1, 1],
          [0.74, 0.68, 0.68],
        ],
        0.5,
      ) // prettier-ignore
      .grain(0.05),
  garden: (roll) =>
    new Sheet(plain, roll)
      .clouds(6, [0.045, 0.03, 0.02])
      .clouds(24, [0.05, 0.045, 0.05])
      .strew(
        1400,
        [0.04, 0.09],
        [0.02, 0.03],
        [
          [0.86, 0.9, 0.8],
          [1.1, 1.08, 1.04],
          [0.95, 1, 0.86],
        ],
        0.5,
      ) // prettier-ignore
      .grain(0.03),
  bed: (roll) =>
    new Sheet(fine, roll)
      .clouds(20, [0.05, 0.05, 0.05])
      // Bark between the plants, then clumps of leaves, dark below and pale on top.
      .strew(
        2600,
        [0.02, 0.05],
        [0.01, 0.018],
        [
          [1.02, 0.78, 0.8],
          [0.86, 0.64, 0.66],
          [1.2, 0.92, 0.94],
        ],
        0.8,
      ) // prettier-ignore
      .strew(210, [0.12, 0.24], [0.1, 0.2], [[0.76, 0.86, 0.66]], 0.7)
      .strew(
        3600,
        [0.025, 0.06],
        [0.012, 0.022],
        [
          [0.88, 1, 0.76],
          [1.06, 1.14, 0.95],
          [0.76, 0.9, 0.7],
        ],
        0.8,
      )
      .grain(0.03),
  track: (roll) =>
    new Sheet(plain, roll).clouds(6, [0.035, 0.035, 0.035]).clouds(36, [0.04, 0.04, 0.04]).grain(0.05, 30, 0.1),
  plot: (roll) =>
    new Sheet(plain, roll)
      .clouds(30, [0.1, 0.1, 0.1])
      .strew(
        700,
        [0.03, 0.07],
        [0.025, 0.05],
        [
          [0.82, 0.8, 0.78],
          [1.14, 1.12, 1.1],
        ],
        0.6,
      ) // prettier-ignore
      .strew(150, [0.05, 0.1], [0.03, 0.05], [[0.92, 1.16, 0.84]], 0.75)
      .grain(0.05),
  water: (roll) => new Sheet(plain, roll).clouds(5, [0.03, 0.025, 0.02]).clouds(12, [0.02, 0.02, 0.018]).grain(0.006),
} satisfies Record<string, (roll: () => number) => Sheet>
export type GroundKind = keyof typeof drawings
export const groundKinds = Object.keys(drawings) as GroundKind[]

/** The sheet in its kind's colour, moved so that its middle is that colour. */
function finished({ size, rgb }: Sheet, colour: RGB): GroundImage {
  const data = new Uint8ClampedArray(4 * size * size).fill(255)
  for (let c = 0; c < 3; c++) {
    let sum = 0
    for (let i = c; i < rgb.length; i += 3) sum += rgb[i]
    let shift = colour[c] * (1 - (3 * sum) / rgb.length)
    // What is cut off at white or black moves the middle again. Pale kinds only, so mostly once is enough.
    for (let pass = 0; pass < 3; pass++) {
      sum = 0
      for (let i = c, k = c; i < rgb.length; i += 3, k += 4) {
        const v = rgb[i] * colour[c] + shift
        data[k] = v
        sum += data[k]
      }
      const off = colour[c] - (3 * sum) / rgb.length
      if (Math.abs(off) < 0.2) break
      shift += off
    }
  }
  return { width: size, height: size, data }
}

/** Half as large, each point the middle of four. */
export function halved({ width, height, data }: GroundImage): GroundImage {
  const size = width / 2
  const high = height / 2
  const out = new Uint8ClampedArray(4 * size * high)
  for (let y = 0, k = 0; y < high; y++)
    for (let x = 0; x < size; x++, k += 4) {
      const i = 8 * (y * width + x)
      for (let c = 0; c < 4; c++) {
        const sum = data[i + c] + data[i + 4 + c] + data[i + 4 * width + c] + data[i + 4 * width + 4 + c]
        // Half goes up at one point and down at the next, so the middle colour stays.
        out[k + c] = (sum + 1 + ((x + y) & 1)) >> 2
      }
    }
  return { width: size, height: high, data: out }
}

/** The picture of a kind of ground, `GROUND_PERIOD` metres square. */
export const groundTile = (kind: GroundKind, colour: string) =>
  finished(drawings[kind](seededRandom(41 + 97 * groundKinds.indexOf(kind))), rgbOf(colour))

export interface GroundLevel {
  zoom: number
  image: GroundImage
  /** Points of the picture to a pixel of the screen, at this zoom. */
  pixelRatio: number
}
/**
 * One picture at every zoom, so that a paver has its size on the ground and stays where it is. It is halved where it
 * would be finer than two points to a pixel. The largest is shared, not copied.
 */
function levels(image: GroundImage, period: number): GroundLevel[] {
  const made = [...GROUND_LEVELS].reverse().map((zoom) => {
    const pixels = (256 * period) / GROUND_PERIOD / 2 ** (21 - zoom)
    while (image.width > 2 * pixels) image = halved(image)
    return { zoom, image, pixelRatio: image.width / pixels }
  })
  return made.reverse()
}
export const groundLevels = (kind: GroundKind, colour: string) => levels(groundTile(kind, colour), GROUND_PERIOD)

/** How many times wider than the pictures the patches repeat. */
const PATCHES = 16
/**
 * Wide faint patches over all the ground, each some metres across, so that the eye does not find the pictures'
 * repeat. White and black with little cover, as much of one as of the other.
 */
export function patches(): GroundLevel[] {
  const size = 128
  const { rgb } = new Sheet(size, seededRandom(7))
    .clouds(7, [0.5, 0, 0])
    .clouds(13, [0.45, 0, 0])
    .clouds(29, [0.3, 0, 0])
  let middle = 0
  for (let i = 0; i < rgb.length; i += 3) middle += (3 * rgb[i]) / rgb.length
  const data = new Uint8ClampedArray(4 * size * size)
  for (let i = 0, k = 0; i < rgb.length; i += 3, k += 4) {
    const v = rgb[i] - middle
    const cover = Math.min(20, Math.round(Math.abs(v) * 15))
    data[k] = data[k + 1] = data[k + 2] = v > 0 ? 255 : 0
    data[k + 3] = cover
  }
  return levels({ width: size, height: size, data }, PATCHES * GROUND_PERIOD)
}

/** Metres across a strip, half of it on each side of the line it follows. */
export const STRIP_WIDE = GROUND_PERIOD / 8
/**
 * What lies along a line, as a picture that repeats along it: `dirt` is a dark joint of uneven strength with dirt and
 * a little gravel beside it, `verge` is grass that creeps over the edge of a walk. Clear where there is none of it.
 */
export function strip(kind: 'dirt' | 'verge', colour: string): GroundLevel[] {
  const [width, height] = [256, 32]
  const roll = seededRandom(kind === 'dirt' ? 5 : 11)
  const cover = new Float32Array(width * height)
  /** A round spot. Along the strip it goes round, across it stops. */
  const spot = (x: number, y: number, r: number, most: number) => {
    for (let py = Math.max(0, Math.ceil(y - r)); py <= Math.min(height - 1, y + r); py++)
      for (let px = Math.ceil(x - r); px <= x + r; px++) {
        const at = py * width + wrap(px, width)
        const near = 1 - Math.hypot(px - x, py - y) / (r + 0.5)
        cover[at] = Math.max(cover[at], most * Math.min(1, 2 * near))
      }
  }
  const middle = height / 2 - 0.5
  /** How much there is along the strip, from 0 to 1. */
  const waves = Array.from({ length: 5 }, (_, i) => [i + 1 + Math.floor(4 * roll()), TAU * roll()])
  const much = (x: number) =>
    Math.max(0, 0.5 + 0.28 * waves.reduce((sum, [n, from]) => sum + Math.sin((n * TAU * x) / width + from), 0))
  if (kind === 'dirt') {
    for (let x = 0; x < width; x++) spot(x, middle + (roll() - 0.5) * 0.7, 0.8, 0.25 + 0.4 * Math.min(1, much(x)))
    for (let i = 0; i < 520; i++) {
      const x = roll() * width
      const off = (roll() + roll() - 1) * 7 * Math.min(1.2, much(x))
      spot(x, middle + off, 0.4 + 0.9 * roll() * roll(), (0.14 + 0.3 * roll()) * Math.min(1, 2 * much(x)))
    }
  } else
    for (let i = 0; i < 620; i++) {
      const x = roll() * width
      const off = (roll() + roll() - 1) * (1.5 + 4.5 * Math.min(1, much(x)))
      spot(x, middle + off, 0.5 + 0.8 * roll(), 0.45 + 0.5 * roll())
    }
  const [red, green, blue] = rgbOf(colour)
  const data = new Uint8ClampedArray(4 * width * height)
  for (let i = 0, k = 0; i < cover.length; i++, k += 4) {
    data[k] = red
    data[k + 1] = green
    data[k + 2] = blue
    data[k + 3] = 255 * cover[i]
  }
  return levels({ width, height, data }, GROUND_PERIOD).filter(({ zoom }) => zoom > 18)
}
