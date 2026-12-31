/** The same source and paint for the browser and Field. Keep the line above the
 * fill and both below the ski runs so a route or trail tap always wins. */
export const SKI_AVALANCHE_SOURCE = 'ski-avalanche-regions'
export const SKI_AVALANCHE_FILL = 'ski-avalanche-fill'
export const SKI_AVALANCHE_LINE = 'ski-avalanche-line'
export const SKI_AVALANCHE_SELECTED = 'ski-avalanche-selected'

export const forecastFill = () => ({
  'fill-color': ['get', 'dangerColor'] as ['get', string],
  'fill-opacity': 0.28,
})
export const forecastLine = () => ({
  'line-color': ['get', 'dangerColor'] as ['get', string],
  'line-width': 1.6,
  'line-opacity': 0.9,
})
export const forecastOutline = { 'line-color': '#111827', 'line-width': 3.4, 'line-opacity': 0.95 }
export const forecastSelection = (id: string | null): ['==', ['get', string], string] => ['==', ['get', 'id'], id ?? '']
