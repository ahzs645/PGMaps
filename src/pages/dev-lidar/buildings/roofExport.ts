import { strToU8, zipSync } from 'fflate'
import proj4 from 'proj4'
import { cityJsonSolids, modelTiles, triangleCount, type MeshPart } from '@pgmaps/geo-toolkit/model3d'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { writeGlb } from '@/lib/model3d/glb'
import { ROOF_ORIGIN as origin, TILE_PLACEMENT, type RoofJob, type RoofOutput } from './roofRequest'

export function buildRoofExport(job: RoofJob): RoofOutput {
  const records = new Map(job.records.map((r) => [r.id, r]))
  if (
    !records.size ||
    records.size !== job.records.length ||
    job.records.some((r) => !r.success || !r.closed_edge_incidence || !Number.isFinite(r.ground_m)) ||
    (job.selected !== undefined && (records.size !== 1 || !records.has(job.selected)))
  )
    throw Error('The requested roof models are missing or incomplete.')
  const model = cityJsonSolids(new TextDecoder('utf-8', { fatal: true }).decode(job.bytes), {
    name: 'PGMaps ' + (job.selected ?? 'Prince George roof candidates'),
    origin,
    lod: '2.2',
    selected: new Set(records.keys()),
    color: ({ surface }) =>
      surface === 'RoofSurface' ? [1, 0.66, 0.18] : surface === 'WallSurface' ? [0.35, 0.65, 0.83] : [0.3, 0.36, 0.4],
    attributes: ({ feature, object }) => {
      const r = records.get(feature)!
      return { patch: feature, part: object, verified: false, ground_m: r.ground_m, fit_rmse_m: r.rmse_m }
    },
    extras: {
      source_sha256: job.source,
      candidate_sha256: job.candidates,
      cityjson_sha256: job.sequence,
      engine: job.engine,
      verified: false,
    },
    notes: [
      'LoD2.2 roof candidates from height-screened LiDAR. Patches may include non-buildings or split a building.',
      'Review labels are separate from this geometry.',
      'Contains information licensed under the Open Government Licence – British Columbia. Source: LidarBC 093G086444.',
    ],
  })
  const stats = { count: records.size, triangles: triangleCount(model) }
  if (job.format === 'glb') return { kind: 'glb', ...stats, bytes: writeGlb(model) }

  // Project each vertex, including UTM convergence. Modelled ground is not an ellipsoid height.
  const projection = proj4(projectionDefinition(origin.epsg), 'EPSG:4326')
  const lonLat = (x: number, y: number) =>
    projection.forward([origin.easting + x, origin.northing + y]) as [number, number]
  const objectId = (part: MeshPart) => String(part.attributes?.feature)
  const { tileset, files } = modelTiles(model, {
    anchor: [...lonLat(0, 0), 0],
    cellMetres: 250,
    objectId,
    placement: TILE_PLACEMENT,
    generator: 'PGMaps',
    geographic: (x, y, z, part) => [...lonLat(x, y), origin.elevation + z - records.get(objectId(part))!.ground_m],
  })
  const content = Object.fromEntries(Array.from(files, ([name, encode]) => [name, encode()]))
  const archive = zipSync({ 'tileset.json': strToU8(JSON.stringify(tileset, null, 2)), ...content }, { level: 4 })
  return { kind: 'tiles', ...stats, tileset, content, archive }
}
