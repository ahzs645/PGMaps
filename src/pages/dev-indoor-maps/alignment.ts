import {
  FIT_CRS,
  GEOREFERENCE_SCHEMA,
  PIXEL_CONVENTION,
  type Coordinate,
  type GeoreferenceProject,
  type Pixel,
} from '../dev-georeference/model'
import { fitTransformation, type FittedTransformation } from '../dev-georeference/transforms'
import type { Outline } from './campus'
import raw from './unbc-187676.geojson?raw'

// City of Prince George, Building Outlines, Open Government Licence – City of Prince George.
// Exact polygon from 2026-12-15, WGS84. The vertex indexes below belong to this snapshot.
export const CITY_URL =
  'https://data-cityofpg.opendata.arcgis.com/datasets/2f515830cc0843cc857ae2dea9ad5e5b_7/explore?location=53.893533%2C-122.814442%2C17'
export const city = JSON.parse(raw) as GeoJSON.Feature<GeoJSON.Polygon>
const ring = city.geometry.coordinates[0]
export const cityLines: GeoJSON.FeatureCollection<GeoJSON.MultiLineString> = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: city.geometry.coordinates } },
  ],
}
export const shellHash = '963f670ffe8f252909be638e09fb96d078785a5850b319ea1baf15476fe6280c'

// Orthographic projection of the public X/Z drawing. One metre occupies five pixels.
// Positive Z is south on the image. fitTransformation already reverses image Y.
export const pixel = (x: number, z: number): Pixel => [500 + 5 * x, 1040 + 5 * z]
const corners: [number, number, number][] = [
  // Six controls spread across the outer wings [model X, model Z, City ring vertex].
  [40.095, -195.391, 0],
  [-30.25, -151.482, 891],
  [74.331, -108.744, 115],
  [-47.688, -47.538, 848],
  [-77.143, 128.572, 608],
  [79.343, 170.775, 378],
  // Six additional comparisons, excluded from the least-squares fit.
  [-0.524, -130.087, 23],
  [86.13, -87.582, 129],
  [48.444, -44.31, 166],
  [71.885, 109.013, 373],
  [-38.752, 134.228, 605],
  [41.653, 165.557, 388],
]
export const original: GeoreferenceProject = {
  title: 'UNBC · 3333 University Way',
  schema: GEOREFERENCE_SCHEMA,
  pixelConvention: PIXEL_CONVENTION,
  fitCrs: FIT_CRS,
  source: {
    id: 'unbc-187676-' + shellHash,
    width: 1121,
    height: 2081,
    url: null,
    sha256: null,
    frame: {
      kind: 'derived-image',
      description: 'Top view of the OpenIndoorMaps visitor shell at 5 px/m. Local origin at pixel (500, 1040).',
    },
  },
  transform: 'similarity',
  points: corners.map(([x, z, i], n) => ({
    id: 'corner-' + i,
    pixel: pixel(x, z),
    coordinate: [ring[i][0], ring[i][1]],
    role: n < 6 ? 'control' : 'check',
    enabled: true,
    provenance: { kind: 'manual', description: 'City of Prince George building 187676, exterior vertex ' + i },
  })),
}

export function fitCampus(project: GeoreferenceProject) {
  if (project.transform !== 'similarity' || project.recoveredPlacement || project.source.id !== original.source.id)
    throw Error('This alignment needs the matching campus drawing and a similarity transform.')
  return fitTransformation(project)
}

// Local offsets keep the GPU's single-precision coordinates close to the origin.
// Subtract the translation before the upload and preserve the model's relative heights.
export function mapVertices(drawing: Outline, fit: FittedTransformation) {
  const { indices, positions, colors } = drawing
  const [[a, b], [d, e]] = fit.matrix3857!
  const out = new Float32Array(indices.length * 6)
  const scale = 5 / 40075016.68557849
  const up = Math.hypot(a, d) * scale
  let j = 0
  for (const i of indices) {
    const k = 3 * i,
      x = positions[k],
      z = positions[k + 2]
    out[j++] = (a * x + b * z) * scale
    out[j++] = -(d * x + e * z) * scale
    out[j++] = positions[k + 1] * up
    out[j++] = colors[k] / 255
    out[j++] = colors[k + 1] / 255
    out[j++] = colors[k + 2] / 255
  }
  return out
}

export function extent(coordinates: number[][]): [Coordinate, Coordinate] {
  const xs = coordinates.map((p) => p[0]),
    ys = coordinates.map((p) => p[1])
  return [
    [Math.min(...xs), Math.min(...ys)],
    [Math.max(...xs), Math.max(...ys)],
  ]
}
