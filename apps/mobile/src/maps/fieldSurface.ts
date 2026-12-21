import { MAPTERHORN_DEM } from '@/lib/geo/mapterhorn'

export function onlineElevation(id: string) {
  const { tiles, encoding, tileSize, maxZoom, attribution } = MAPTERHORN_DEM
  return { id, tiles, encoding, tileSize, maxzoom: maxZoom, attribution }
}

export const fieldElevation = onlineElevation('field-dem')

/** The map that receives input owns its layers. An offline map never falls through
 * to online tiles, even when its download omitted elevation. */
export function fieldSurface(options: {
  covered: boolean
  special: boolean
  mini: boolean
  local: boolean
  saved: boolean
  elevation: boolean
}) {
  const { special, mini, local, saved, elevation } = options
  const primary = !special && !mini
  const online = primary && !local && !saved
  return {
    online,
    live: online && !options.covered,
    terrain: online ? fieldElevation.id : primary && saved && elevation ? 'pack-dem' : null,
    library: mini ? 'mini' : primary ? 'main' : null,
  } as const
}
export type FieldSurface = ReturnType<typeof fieldSurface>
