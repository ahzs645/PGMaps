/**
 * The Canadian Forest Fire Behavior Prediction (FBP) System fuel types the BC fuel typing assigns, with their
 * names (Forestry Canada Fire Danger Group 1992, ST-X-3) and the map's colours: greens for conifer, tan for
 * deciduous, purples for mixedwood, yellow for grass, reds for slash, grey and blue for non-fuel and water.
 */
export interface FbpFuelType {
  code: string
  name: string
  color: string
}

export const FBP_FUEL_TYPES: readonly FbpFuelType[] = [
  { code: 'C-1', name: 'Spruce–lichen woodland', color: '#9bbf6a' },
  { code: 'C-2', name: 'Boreal spruce', color: '#1f5130' },
  { code: 'C-3', name: 'Mature jack or lodgepole pine', color: '#2f7d3a' },
  { code: 'C-4', name: 'Immature jack or lodgepole pine', color: '#55b04f' },
  { code: 'C-5', name: 'Red and white pine', color: '#7a8c3a' },
  { code: 'C-6', name: 'Conifer plantation', color: '#3f9f8a' },
  { code: 'C-7', name: 'Ponderosa pine – Douglas-fir', color: '#a3a64a' },
  { code: 'D-1', name: 'Leafless aspen', color: '#d8c49a' },
  { code: 'D-2', name: 'Green aspen', color: '#b9a36a' },
  { code: 'M-1', name: 'Boreal mixedwood – leafless', color: '#b79ad6' },
  { code: 'M-2', name: 'Boreal mixedwood – green', color: '#8a63b8' },
  { code: 'M-3', name: 'Dead balsam fir mixedwood – leafless', color: '#e08fb8' },
  { code: 'M-4', name: 'Dead balsam fir mixedwood – green', color: '#c25a8f' },
  { code: 'O-1a', name: 'Matted grass', color: '#f2df74' },
  { code: 'O-1b', name: 'Standing grass', color: '#e9c33b' },
  { code: 'S-1', name: 'Jack or lodgepole pine slash', color: '#e0703c' },
  { code: 'S-2', name: 'White spruce – balsam slash', color: '#c0392b' },
  { code: 'S-3', name: 'Coastal cedar – hemlock – Douglas-fir slash', color: '#8e2c48' },
  { code: 'N', name: 'Non-fuel', color: '#b8b8b8' },
  { code: 'W', name: 'Water', color: '#6fa8dc' },
]

/** Polygons the tool could not type (its error codes). */
export const FUEL_TYPE_ERROR_COLOR = '#ff00aa'

export const fbpFuelType = (code: string | null) => FBP_FUEL_TYPES.find((t) => t.code === code) ?? null

/** A MapLibre `match` on the feature's `fuelType` property. */
export function fuelTypeFillExpression(): unknown[] {
  return ['match', ['get', 'fuelType'], ...FBP_FUEL_TYPES.flatMap((t) => [t.code, t.color]), FUEL_TYPE_ERROR_COLOR]
}
