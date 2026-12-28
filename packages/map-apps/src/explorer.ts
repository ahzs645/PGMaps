/** The five starting layers share colours and line and area paint across renderers.
 * Dataset IDs identify web layers. The phone also reads the saved field layer name.
 */
export const explorerLayers = {
  restaurants: { layer: 'Food', color: '#f97316' },
  parkAmenities: { layer: 'Amenities', color: '#f59e0b' },
  transitStops: { layer: 'Stops', color: '#2563eb' },
  trails: { layer: 'Trails', color: '#22c55e' },
  parks: { layer: 'Parks', color: '#15803d' },
} as const

export const explorerPaint = {
  lineWidth: 2.2,
  lineOpacity: 0.75,
  fillOpacity: 0.28,
}

/** How strongly each map shades its areas, on the site and in PGMaps Field. */
export const areaOpacity = {
  parks: 0.25,
  heatShade: 0.28,
  census: 0.72,
  assessment: 0.65,
  index: 0.72,
  density: 0.72,
  correlate: 0.72,
  walkabilityGrid: 0.78,
} as const

/** The areas of a map without a strength of its own. */
export const DEFAULT_AREA_OPACITY = 0.58

export function areaOpacityOf(map: string): number {
  return (areaOpacity as Partial<Record<string, number>>)[map] ?? DEFAULT_AREA_OPACITY
}

/** The Parks map's trails. */
export const parkTrailPaint = { lineWidth: 3, lineOpacity: 0.8 } as const
