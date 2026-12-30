import { hexToOklch, oklchToHex } from '@pgmaps/geo-toolkit/scales/oklch'
import { useTheme } from '@/lib/theme/ThemeProvider'

/**
 * Whether the maps, 3D views and their exports draw for a light page. Each
 * canvas is told at the moment it draws: its colours can't come from CSS.
 */
export const usePictureLight = () => useTheme().resolvedTheme === 'light'

/** Labels over a map, a chart or a 3D view: the text and the halo that parts it from the picture. */
export interface PictureInk {
  text: string
  halo: string
}
const DARK: PictureInk = { text: '#f5fbff', halo: '#0a1726' }
const LIGHT: PictureInk = { text: '#10283d', halo: '#ffffff' }
export const pictureInk = (light: boolean) => (light ? LIGHT : DARK)

const onLight = new Map<string, string>()
/**
 * A data colour picked for a dark picture, for a light one: the same hue, dark enough to read as text on white.
 * What was paler stays a little paler, so two shades of one hue still part. Use it where a colour marks data and
 * has no light partner of its own.
 */
export function lightPictureColour(colour: string) {
  const known = onLight.get(colour)
  if (known) return known
  if (!/^#[\da-f]{6}$/i.test(colour)) return colour
  const { l, c, h } = hexToOklch(colour)
  const made = l < 0.42 ? colour : oklchToHex({ l: 0.42 + 0.25 * (l - 0.42), c, h })
  onLight.set(colour, made)
  return made
}
export const pictureColour = (colour: string, light: boolean) => (light ? lightPictureColour(colour) : colour)
/** A data colour as CSS, for a legend or a label on the page: it follows the scheme with no hook. */
export const cssPictureColour = (colour: string) => {
  const light = lightPictureColour(colour)
  return light === colour ? colour : `light-dark(${light}, ${colour})`
}
