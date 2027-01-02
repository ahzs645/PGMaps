import type { StreetProfile } from './street/profile'
import type { SiteBuilding, StudyBuilding } from '@pgmaps/geo-toolkit/planning'
import type { BBox } from '@pgmaps/geo-toolkit/calculations'
export type { SiteBuilding, StudyBuilding, BBox }
export type LngLat = [number, number]
export type Corridor = [LngLat, LngLat]
export interface PlacedStreet {
  corridor: Corridor
  profile: StreetProfile
}
export interface UrbanScenario {
  site: GeoJSON.Polygon
  baseline: SiteBuilding[]
  proposed: SiteBuilding[]
  corridor: Corridor | null
  fixedStreets?: PlacedStreet[]
  floorHeightM: number
}
export interface Study {
  site: GeoJSON.Polygon
  bounds: BBox
  areaM2: number
  baseline: StudyBuilding[]
  proposed: StudyBuilding[]
  floorHeightM: number
}
export type DrawTool = 'building' | 'site' | 'circle' | 'rectangle' | 'corridor' | 'sightline' | 'profile' | 'place'
export interface DrawRequest {
  tool: DrawTool
  onFinish(points: LngLat[]): void
}
export type StartDraw = (request: DrawRequest) => void
export interface ContextData {
  streets: GeoJSON.FeatureCollection<GeoJSON.LineString>
  trees: GeoJSON.FeatureCollection<GeoJSON.Point>
  stops: GeoJSON.FeatureCollection<GeoJSON.Point>
  cycling: GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString>
  parks: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>
}
export type ColorMode = 'change' | 'height' | 'floors' | 'use' | 'area' | 'year' | 'source'
export type SelectBuilding = (id: string | null, focus?: boolean) => void

/** The source on each record of the Downtown inventory. Saved projects keep it. */
export const CITY_OUTLINE = 'City of Prince George · building outline'

export const BUILDING_USES = ['Residential', 'Commercial', 'Mixed use', 'Civic', 'Industrial', 'Education'] as const

export const COLOR_MODES: Record<ColorMode, string> = {
  change: 'Change',
  height: 'Height',
  floors: 'Floors',
  use: 'Use',
  area: 'Footprint',
  year: 'Year',
  source: 'Source',
}
