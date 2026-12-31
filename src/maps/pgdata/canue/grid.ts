/** Grid archives and URL behaviour are common to MapLibre GL and Native. */
export const CANUE_GRID_MIN_ZOOM = 5
export const CANUE_GRID_LAYER = 'canue'
export const CANUE_GRID_LINE = { color: '#0f172a', width: 0.18, opacity: 0.22 } as const

export function readCanueGrid(params: URLSearchParams) {
  return params.get('canueView') === 'grid'
}
export function writeCanueGrid(params: URLSearchParams, enabled: boolean) {
  if (enabled) params.set('canueView', 'grid')
  else params.delete('canueView')
}
