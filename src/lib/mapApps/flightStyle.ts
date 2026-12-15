export const modes = ['Flow', 'Draw', 'Static'] as const
export const controls = [
  ['arcHeight', 'Arc height', 0, 0.65, 0.01],
  ['arcWidth', 'Line width', 0.2, 4, 0.1],
  ['trail', 'Trail length', 0.02, 0.8, 0.01],
  ['speed', 'Speed', 0.25, 3, 0.25],
  ['size', 'Marker size', 0.005, 0.04, 0.001],
  ['markerElevation', 'Elevation', 0, 0.12, 0.005],
  ['markerSurface', 'Surface blend', 0, 1, 0.05],
  ['mapSamples', 'Land dots', 4000, 25000, 1000],
  ['mapBrightness', 'Brightness', 1, 12, 0.5],
  ['scale', 'Zoom', 0.6, 1.6, 0.05],
] as const
export const defaults = {
  arcHeight: 0.24,
  arcWidth: 0.72,
  speed: 1,
  trail: 0.17,
  size: 0.023,
  markerElevation: 0.015,
  markerSurface: 0,
  mapSamples: 24000,
  mapBrightness: 6,
  scale: 1.04,
}
export const labelModes = ['Codes', 'Cities', 'Distances', 'Pulse', 'Bars', 'None'] as const
export function flightColors(dark: boolean) {
  return { routeColor: dark ? '#ffb85c' : '#bc4700', landColor: dark ? '#88ddff' : '#d5e7f6' }
}
