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
