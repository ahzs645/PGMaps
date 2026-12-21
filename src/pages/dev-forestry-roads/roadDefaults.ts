/** Shared by the web designer and Field's horizontal alignment editor.
 * Neither road defaults nor the section template need terrain loaders. */
import type { Alignment, RoadSettings, RoadTemplate } from './types'
import { distance } from './engine'

export const DEFAULT_TEMPLATE: RoadTemplate = {
  leftWidth: 3,
  rightWidth: 3,
  crossfallPercent: 3,
  cutSlope: 0.75,
  fillSlope: 1.5,
  ditchWidth: 1,
  ditchDepth: 0.5,
  surfaceDepth: 0.25,
}
export const DEFAULT_ROAD_SETTINGS: RoadSettings = {
  stationInterval: 10,
  crossSectionHalfWidth: 35,
  maxGradePercent: 12,
  minRadius: 25,
  cutRate: 12,
  fillRate: 8,
  surfacingRate: 40,
  clearingRate: 1.5,
  shrinkFactor: 0.9,
}

export const MAX_ROAD_POINTS = 2000
export function validateControlLine(points: Alignment['points']) {
  let length = 0
  for (let i = 1; i < points.length; i++) {
    const d = distance(points[i - 1].coordinate, points[i].coordinate)
    if (d < 0.001) throw Error('An alignment cannot contain consecutive duplicate horizontal points.')
    length += d
  }
  if (length > 100000) throw Error('Split alignments longer than 100 km into separate projects.')
}
