import { scanInDegrees } from '../../attributes'
import { FOUND } from '../../split/found'
import { NAZKO, type Cloud } from '../../cloud'
import { MODEL_NAMES } from '../../catalog/catalogData'
import { plotFrame, surveyProducts } from '../../rasters/products'
import { TILE_METRICS, TILE_SIZE_M, tileSide } from '../../tileMetrics'
import type { SceneController } from '../../useScene'
import { isRevelstoke } from '../related/surveys'
import { isSquare } from '../../usePlot'
import { surveyDetails } from '../surveyDetails'

export const NAZKO_SOURCE_PAGE = 'https://doi.org/10.5281/zenodo.16413742'
export const NAZKO_RECORD = 'https://3dtrees.earth/datasets/3794'

function sourceRecord(cloud: Cloud) {
  if (cloud.local || cloud.id === 'local')
    return {
      kind: 'local',
      title: cloud.local?.potree ? 'Local Potree 2' : 'Local LAS or LAZ',
      format: cloud.local?.potree ? 'Potree 2' : cloud.local?.format,
      returns: cloud.sourceCount,
    }
  const { source, title, date, dateNote, stage, sourceCount: returns } = surveyDetails(cloud)
  if (isRevelstoke(cloud.id) || cloud.id === NAZKO) {
    return {
      kind: 'survey',
      title: stage && isRevelstoke(cloud.id) ? title + ' · ' + stage : title,
      date,
      dateNote,
      returns,
      author: source?.author,
      sourceURL: source?.doi,
      sourceLicence: source?.licence?.url,
      catalogue: { id: cloud.id === NAZKO ? '3794' : cloud.id, url: source?.record },
    }
  }
  if (/^\d{1,3}-\d{1,3}$/.test(cloud.id))
    return {
      kind: 'inventory',
      title: 'LiDAR BC 093G086 · ' + (isSquare(cloud.id) ? 'Square ' : 'Core ') + cloud.id,
      date,
      returns,
      author: source?.author,
      sourceURL: source?.record,
    }
  return { kind: 'plot', title: 'LiDAR plot', returns: cloud.sourceCount }
}

function modelName(cloud: Cloud, id: string) {
  if (id === FOUND) return 'Found in the browser'
  if (Object.prototype.hasOwnProperty.call(MODEL_NAMES, id)) return MODEL_NAMES[id]
  return cloud.local?.segments ? 'File segment IDs' : null
}

// Report the observed fields for the selected model, independently of the active colour.
function pointFields({ cloud, model }: Pick<SceneController, 'cloud' | 'model'>) {
  const fields = ['XYZ', 'Source index']
  if (cloud.elevation) fields.push('Source elevation')
  if (cloud.rgb) fields.push('RGB')
  if (cloud.intensity) fields.push('Intensity')
  if (cloud.classification) fields.push('LAS class')
  if (cloud.classificationFlags) fields.push('Classification flags')
  if (cloud.returnNumber) fields.push('Return number')
  if (cloud.numberOfReturns) fields.push('Returns per pulse')
  if (cloud.gpsTime) fields.push('GPS time')
  if (cloud.scanAngle) fields.push(scanInDegrees(cloud) ? 'Scan angle (°)' : 'Raw scan angle')
  if (cloud.infrared) fields.push('Near infrared')
  if (cloud.pointSource) fields.push('Point source')
  if (cloud.userData) fields.push('LAS user data')
  // Their names are the user's own, so only the count is kept.
  if (cloud.extras)
    fields.push(cloud.extras.length === 1 ? 'Extra numeric field' : cloud.extras.length + ' extra numeric fields')
  if (modelName(cloud, model.id)) fields.push('Segment ID')
  if (model.semantic) fields.push('Predicted class')
  if (model.species) fields.push('Species ID')
  if (model.probability) fields.push('Species probability')
  if (model.score) fields.push('Segment score')
  if (model.colorId) fields.push('Display group')
  return fields
}

type Context = Pick<SceneController, 'cloud' | 'model' | 's' | 'selection' | 'boundary' | 'geometry' | 'grid'>

/** Serialize a small allowlist only. File names, user fields, positions, camera, masks and
 * URLs from the session can identify a private plot. Public citations are fixed above. */
export function sourceManifest(c: Context) {
  const { cloud, selection, geometry, grid, model, s } = c
  const local = cloud.local
  const loaded = cloud.ids.length
  const source = sourceRecord(cloud)
  const potreeDepth = local?.potree ? (local.potreeDepth ?? 0) : undefined
  const voxels = source.kind === 'survey' && !cloud.detailTile ? cloud.voxels?.summary : undefined
  const grids =
    cloud.rasters && source.kind === 'survey'
      ? Object.values(surveyProducts(cloud.rasters, cloud.id, plotFrame(cloud)).layers)
      : []
  const eligible = source.returns - (local?.withheld ?? 0)
  const cells = grid && geometry
  const { height, field, hidden, assigned, segment, section, box, tile } = s.filters
  return {
    schema: 'pgmaps-lidar-manifest-v1',
    source: {
      ...source,
      sha256: /^[a-f\d]{64}$/i.test(cloud.source) ? cloud.source : undefined,
      crs: cloud.crs ? 'EPSG:' + cloud.crs : 'Local metric frame',
      distanceUnit: 'm',
      heightBasis:
        local && !local.normalized
          ? local.potree
            ? potreeDepth
              ? 'relative to minimum non-withheld Z across loaded levels'
              : 'relative to minimum non-withheld root Z'
            : 'relative to minimum non-withheld Z'
          : 'terrain-normalized',
      elevationDatum: source.kind === 'inventory' ? 'CGVD2013' : null,
      withheld: local?.potree ? undefined : local?.withheld,
      potreeDepth,
      potreeGroundId: local?.potreeGroundId,
      withheldInRoot: local?.potree && !potreeDepth && local.withheld ? local.withheld : undefined,
      withheldInLevels: potreeDepth && local?.withheld ? local.withheld : undefined,
    },
    loaded: {
      returns: loaded,
      sample: loaded > 0 && loaded < eligible,
      detailTile: cloud.detailTile,
      models: loaded ? cloud.models.map((m) => modelName(cloud, m.id)).filter((m) => m !== null) : [],
      activeModel: loaded ? modelName(cloud, model.id) : null,
      pointFields: loaded ? pointFields(c) : [],
      sourceVoxels: voxels
        ? {
            provider: '3Dtrees',
            metric: 'point count',
            heightBasis: 'metres above DTM',
            width: voxels.grid.width,
            height: voxels.grid.height,
            bands: voxels.band_count,
            sizeM: voxels.voxel_size_m[0],
            occupiedVoxels: voxels.occupied_voxels,
            returnsRead: voxels.point_accounting.read,
            includedReturns: voxels.point_accounting.included,
            belowTerrain: voxels.point_accounting.negative_height,
            noiseMaskApplied: voxels.noise_mask_applied_to_counts,
          }
        : undefined,
      sourceRasters: grids.length
        ? grids.map(({ source, grid, reference, valid, values }) => ({
            source,
            width: grid!.width,
            height: grid!.height,
            cellM: grid!.resolution,
            reference,
            validCells: valid,
            missingCells: values.length - valid,
          }))
        : undefined,
    },
    selection: {
      matchingReturns: selection.rows.length,
      mode: s.mode,
      filters: {
        height: !!height,
        field: !!field,
        hiddenCategories: hidden.length,
        assigned,
        segment: segment !== null,
        section: !!section,
        clipBox: !!box,
        tile: tile !== null,
        boundary: !!c.boundary,
      },
    },
    csv: {
      product: cells ? s.mode : 'points',
      records: cells ? cells.indices.length : selection.rows.length,
      grid: cells
        ? {
            sizeM: s.cell,
            minimumReturns: s.minimum,
            field: s.mode === 'voxels' ? 'count' : s.surface,
            excludedReturns: grid.excluded,
            occupiedCells: grid.counts.length,
          }
        : undefined,
    },
    tileTable: cloud.tiles?.length
      ? {
          tiles: cloud.tiles.length,
          side: tileSide(cloud.tiles),
          sizeM: TILE_SIZE_M,
          rows: 2 * cloud.tiles.length,
          metrics: TILE_METRICS.length,
          scope: 'full processing run',
          provider: '3Dtrees',
          models: ['ForestMamba', 'SegmentAnyTree'],
        }
      : undefined,
  }
}

export type SourceManifest = ReturnType<typeof sourceManifest>
