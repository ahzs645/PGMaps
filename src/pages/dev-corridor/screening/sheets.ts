import { LAND, LINE, WIND, SOLAR, PARK, STEEP, NEAR, PASS, UNKNOWN, PV, stages, type Grid, type Result } from './model'

/** Each value in a display sheet indexes one of sixteen 16-shade colour ramps.
 * The 3D stack and the 2D canvas use the same palette and class decisions.
 * At one byte per cell these six maps take 13 MB instead of 54 MB in RGBA. */
const darkRamps = [
  [0, 0, 0], // exterior
  [0x06151c, 0x7ebdb5, 255], // terrain
  [0x0b1820, 0x375563, 38], // dim relief
  [0x426e7f, 0x98d0de, 204], // outlines
  [0xf38519, 0xffe39d, 252], // wind
  [0xdb3171, 0xffadcb, 251], // solar
  [0xd0dbba, 0xfffadb, 255], // both
  [0x194461, 0x337d8d, 115], // line reach
  [0x83d3fa, 0xecffff, 255], // lines
  [0xce5147, 0xff9a71, 232], // protected
  [0x8252b4, 0xe0c6ff, 218], // slope
  [0x1e938a, 0x7df3d6, 203], // survivors
  [0x798590, 0xb2b9c0, 153], // missing
  [0x0b1822, 0xaa7142, 48], // below wind
  [0x0b1822, 0xa4436f, 48], // below solar
  [0x1a7992, 0x71dcfd, 218], // candidates in reach
]

// The same sixteen classes for a light page. What stood out by being bright stands out by being dark.
const lightRamps = [
  [0, 0, 0], // exterior
  [0x5b7d84, 0xe8f0ed, 255], // terrain
  [0x8fa3ad, 0xd6e0e4, 60], // dim relief
  [0x4f7080, 0x7fa0ae, 204], // outlines
  [0xa34f05, 0xd98a1f, 252], // wind
  [0xa81750, 0xe0568a, 251], // solar
  [0x3f3b28, 0x767154, 255], // both
  [0x9fc4d3, 0x5f9fb8, 130], // line reach
  [0x0b5c85, 0x1479a8, 255], // lines
  [0xa32a20, 0xd9604a, 232], // protected
  [0x5f35a0, 0x9470cf, 218], // slope
  [0x0b6f66, 0x2ea392, 215], // survivors
  [0x9aa3ab, 0xc3cacf, 170], // missing
  [0xe9dccd, 0xcfa06b, 90], // below wind
  [0xf0dde5, 0xd08aa8, 90], // below solar
  [0x0c6d92, 0x3aa0cc, 225], // candidates in reach
]

function shades(ramps: number[][]) {
  const palette = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const [dark, bright, opacity] = ramps[i >> 4]
    const t = (i & 15) / 15
    for (let c = 0; c < 3; c++) {
      const shift = (2 - c) * 8
      palette[i * 4 + c] = Math.round(((dark >> shift) & 255) * (1 - t) + ((bright >> shift) & 255) * t)
    }
    palette[i * 4 + 3] = opacity
  }
  return palette
}
export const palettes = { dark: shades(darkRamps), light: shades(lightRamps) }

const tone = (value: number) => Math.max(0, Math.min(15, Math.round(value)))

/** Directional hillshade, shoreline and slightly widened line strokes only
 * influence drawing. Never count a coloured pixel or a vertex as a pass. */
export function makeSheets(grid: Grid) {
  const { width: w, flags, metres: z, wind } = grid
  const sheets = stages.map(() => new Uint8Array(flags.length))
  const [relief, windMap, solarMap, lines, removed, final] = sheets
  const ink = new Uint8Array(flags.length)
  for (let i = 0; i < flags.length; i++) {
    if (!(flags[i] & LAND)) continue
    const dx = (z[i + 1] - z[i - 1] + (z[i + 2] - z[i - 2]) * 0.4) / 1000
    const dy = (z[i + w] - z[i - w] + (z[i + w * 2] - z[i - w * 2]) * 0.4) / 1000
    const sunlight = (0.52 + dx * 0.85 + dy * 0.58) / Math.sqrt(1 + dx * dx + dy * dy)
    const lit = tone(2 + 11 * (sunlight - 0.5) + z[i] / 265)
    const neighbours = flags[i - 1] | flags[i + 1] | flags[i - w] | flags[i + w] | flags[i]
    const coast = !(flags[i - 2] & flags[i + 2] & flags[i - 2 * w] & flags[i + 2 * w] & LAND)
    ink[i] = (coast ? 48 : 32) + lit
    relief[i] = (coast ? 48 : 16) + lit
    windMap[i] = tone((wind[i] - 40) / 4.5)
    solarMap[i] = tone(((flags[i] & PV) - 7) * 2.5)
    lines[i] = neighbours & LINE ? 128 + Math.max(8, lit) : 0
  }
  function update(result: Result) {
    const { bits, resource } = result
    for (let i = 0; i < bits.length; i++) {
      const b = bits[i]
      if (!b) continue
      const dim = ink[i],
        shade = dim & 15
      if (b & UNKNOWN) {
        windMap[i] = solarMap[i] = lines[i] = removed[i] = final[i] = 192 + shade
        continue
      }
      const rim = dim >= 48
      windMap[i] = b & WIND ? 64 + (windMap[i] & 15) : rim ? 48 + (windMap[i] & 15) : 208 + (windMap[i] & 15)
      solarMap[i] = b & SOLAR ? 80 + (solarMap[i] & 15) : rim ? 48 + (solarMap[i] & 15) : 224 + (solarMap[i] & 15)
      const kind = b & resource
      if (lines[i] >> 4 !== 8) lines[i] = b & NEAR ? (kind ? 240 : 112) + shade : dim
      removed[i] = kind && b & NEAR ? (b & PARK ? 144 : b & STEEP ? 160 : 176) + shade : dim
      final[i] = b & PASS ? (kind === WIND ? 64 : kind === SOLAR ? 80 : 96) + Math.max(6, shade) : dim
    }
  }
  return { sheets, update }
}
