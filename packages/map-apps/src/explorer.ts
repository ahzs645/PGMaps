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
