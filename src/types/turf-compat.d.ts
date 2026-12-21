declare module '@turf/area' {
  function area(geojson: GeoJSON.Feature | GeoJSON.Geometry): number
  export default area
}

declare module '@turf/bbox' {
  function bbox(geojson: GeoJSON.Feature | GeoJSON.Geometry): [number, number, number, number]
  export default bbox
}

declare module '@turf/length' {
  function length(
    geojson: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>,
    options?: { units?: string },
  ): number
  export default length
}

declare module '@turf/bbox-polygon' {
  function bboxPolygon(bounds: [number, number, number, number]): GeoJSON.Feature<GeoJSON.Polygon>
  export default bboxPolygon
}

declare module '@turf/boolean-intersects' {
  export default function booleanIntersects(a: GeoJSON.Feature, b: GeoJSON.Feature): boolean
}

declare module '@turf/boolean-point-in-polygon' {
  function booleanPointInPolygon(
    point: GeoJSON.Feature<GeoJSON.Point> | GeoJSON.Point,
    polygon: GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | GeoJSON.Polygon | GeoJSON.MultiPolygon,
  ): boolean
  export default booleanPointInPolygon
}

declare module '@turf/convex' {
  function convex(
    points: GeoJSON.FeatureCollection<GeoJSON.Point>,
  ): GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon> | null
  export default convex
}

declare module '@turf/helpers' {
  export function point(coordinates: [number, number]): GeoJSON.Feature<GeoJSON.Point>
  export function featureCollection(
    features: GeoJSON.Feature<GeoJSON.Point>[],
  ): GeoJSON.FeatureCollection<GeoJSON.Point>
}

declare module '@turf/point-on-feature' {
  export default function pointOnFeature(
    feature: GeoJSON.FeatureCollection | GeoJSON.Feature,
  ): GeoJSON.Feature<GeoJSON.Point>
}

declare module '@turf/nearest-point-on-line' {
  export default function nearestPointOnLine(
    lines: GeoJSON.Feature<GeoJSON.LineString | GeoJSON.MultiLineString>,
    point: GeoJSON.Point,
    options: { units: 'meters' },
  ): GeoJSON.Feature<GeoJSON.Point, { dist: number }>
}
