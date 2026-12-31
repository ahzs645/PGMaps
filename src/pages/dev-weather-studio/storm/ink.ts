/** What the 3D storm view writes and draws over the picture, for a dark or a light page. */
export interface StormInk {
  text: string
  strong: string
  soft: string
  accent: string
  amber: string
  axis: string
  edge: string
  halo: string
  plate: string
  /** Over the part of a colour scale that the threshold hides. */
  masked: string
}

const DARK: StormInk = {
  text: '#d3edf9',
  strong: '#f7fbff',
  soft: '#a9c3d4',
  accent: '#9cf5ff',
  amber: '#ffd976',
  axis: '#a8c9d2cc',
  edge: '#b1e9f444',
  halo: 'rgba(4,14,25,0.8)',
  plate: 'rgba(4,16,27,0.9)',
  masked: 'rgba(3,14,24,0.7)',
}
const LIGHT: StormInk = {
  text: '#17384f',
  strong: '#0b2033',
  soft: '#34526a',
  accent: '#07566e',
  amber: '#7d3d00',
  axis: '#2b4c64cc',
  edge: '#1f4a6166',
  halo: 'rgba(255,255,255,0.85)',
  plate: 'rgba(255,255,255,0.93)',
  masked: 'rgba(240,246,250,0.78)',
}
export const stormInk = (light: boolean) => (light ? LIGHT : DARK)
