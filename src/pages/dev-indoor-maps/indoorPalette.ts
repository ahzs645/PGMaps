/**
 * The materials of the floors and what each colour of the simple drawing becomes in them. Apart from the drawing
 * (`indoorMaterials.ts`), so that a legend can name the colours without loading the halls. No DOM and no map.
 */
import data from './indoor-materials.json'
import { materials as outside, tableOf, type Material } from './buildingMaterials'
import { drawnRgb } from './presentation'

export type Rgb = [number, number, number]

/** The inside can use everything that the outside is built of. */
export const palette: Record<string, Material> = { ...outside, ...(data.materials as Record<string, Material>) }
const names = Object.keys(palette)
/** A material's row in `indoorTable`. Row 0 is for what keeps the drawing's own colour, such as lockers. */
export const indoorRow = (name: string) => names.indexOf(name) + 1
export const indoorTable = tableOf(Object.values(palette))
export const indoorColour = (name: string, dark: boolean): Rgb => {
  const value = parseInt(palette[name][dark ? 'dark' : 'light'].slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}

const surfaces = new Map(
  Object.entries(data.surfaces).flatMap(([name, colours]) => colours.map((hex) => [parseInt(hex, 16), name] as const)),
)
/** The material that stands for a colour of the simple drawing. */
export const materialOf = (colour: number) => surfaces.get(colour)

/** What a legend shows for one of the simple drawing's own light colours. */
export function legendColour(hex: string, dark: boolean) {
  const colour = parseInt(hex.slice(1), 16)
  const name = materialOf(colour)
  const rgb = name
    ? indoorColour(name, dark)
    : drawnRgb([colour >> 16, (colour >> 8) & 255, colour & 255], dark).map(Math.round)
  return '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
}
