import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'
const fillColor: ExpressionSpecification = ['case', ['get', 'precise'], '#7c3aed', '#d97706']
const lineColor: ExpressionSpecification = ['case', ['get', 'precise'], '#6d28d9', '#b45309']
export const amendmentsStyle = { fillColor, fillOpacity: 0.25, lineColor, lineWidth: 2 }
export const parcelOverlapStyle = { fillColor: '#0e7490', fillOpacity: 0.5, lineColor: '#22d3ee', lineWidth: 3 }
