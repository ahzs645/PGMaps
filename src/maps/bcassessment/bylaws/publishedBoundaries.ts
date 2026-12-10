import type { Shape } from '@/lib/geo/albersOverlay'
import biaMap from '../../../../packages/legal-rules/spatial/prince-george-bia-9507.geojson?raw'
import scheduleJMap from '../../../../packages/legal-rules/spatial/prince-george-schedule-j.geojson?raw'
import type { CityFeature } from './cityLayers'

export const SCHEDULE_J = JSON.parse(scheduleJMap) as GeoJSON.FeatureCollection<Shape, { tier: string }>
export const BIA_APPENDIX = JSON.parse(biaMap) as GeoJSON.FeatureCollection<Shape, { margin_m: number }>

export const scheduleJFeatures: CityFeature[] = SCHEDULE_J.features
export const biaAppendixFeatures: CityFeature[] = BIA_APPENDIX.features
