/** Where the sun is up over Brazil, painted on a small canvas for the map to stretch. */
import { sunPosition, zonedTime } from '@pgmaps/geo-toolkit/calculations/astronomy'
import { slotLabel } from './model'

/** West, south, east, north: past the country on every side, so no edge shows at the opening view. */
export const DAYLIGHT_BOUNDS = [-110, -56, -5, 34] as const
export const DAYLIGHT_SIZE = [70, 70] as const

type Shade = readonly [altitude: number, red: number, green: number, blue: number, alpha: number]
/** From night, through a violet and orange dawn, to a pale day. Alpha is out of 255. */
const SKY: readonly Shade[] = [
  [-18, 6, 10, 34, 120],
  [-8, 66, 40, 110, 78],
  [-1, 226, 112, 66, 84],
  [6, 238, 186, 120, 44],
  [18, 220, 226, 232, 14],
  [90, 236, 242, 248, 16],
]

export function skyShade(altitude: number): [number, number, number, number] {
  const above = SKY.findIndex(([at]) => at >= altitude)
  if (above === 0) return [SKY[0][1], SKY[0][2], SKY[0][3], SKY[0][4]]
  const [low, high] = above < 0 ? [SKY[SKY.length - 1], SKY[SKY.length - 1]] : [SKY[above - 1], SKY[above]]
  const share = high[0] === low[0] ? 0 : (altitude - low[0]) / (high[0] - low[0])
  const mix = (i: 1 | 2 | 3 | 4) => Math.round(low[i] + (high[i] - low[i]) * share)
  return [mix(1), mix(2), mix(3), mix(4)]
}

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const latitude = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI

export const slotInstant = (day: string, slot: number) => zonedTime(day, slotLabel(slot), 'America/Sao_Paulo')

/** RGBA pixels, north row first and evenly spaced in Web Mercator as the map lays them. */
export function daylightPixels(instant: Date): Uint8ClampedArray<ArrayBuffer> {
  const [west, south, east, north] = DAYLIGHT_BOUNDS
  const [width, height] = DAYLIGHT_SIZE
  const pixels = new Uint8ClampedArray(width * height * 4)
  const [top, bottom] = [mercator(north), mercator(south)]
  for (let row = 0; row < height; row++) {
    const lat = latitude(top + ((bottom - top) * (row + 0.5)) / height)
    for (let column = 0; column < width; column++) {
      const lng = west + ((east - west) * (column + 0.5)) / width
      pixels.set(skyShade(sunPosition(instant, lat, lng).altitude), (row * width + column) * 4)
    }
  }
  return pixels
}
