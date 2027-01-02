import { csvRows } from '@pgmaps/geo-toolkit/export'
import { scanInDegrees } from './attributes'
import { isRevelstoke } from './overview/related/surveys'
import type { SceneController } from './useScene'

/** Write bounded blocks to avoid retaining a second full table in memory. */
export function sceneCsv({ cloud, selection, grid, geometry, model, s, values }: SceneController, focus = false) {
  const chunks: string[] = []
  const prefix = ['plot', 'epsg', 'east_m', 'north_m']
  const cells = grid && geometry
  const labels = cells
    ? [
        'cell_m',
        'height_lower_m',
        'height_upper_m',
        'returns',
        'min_height_m',
        'mean_height_m',
        'max_height_m',
        'colour_field',
        'value',
      ]
    : [
        'source_index',
        'height_m',
        'source_elevation_m',
        'model',
        'segment',
        'class',
        'intensity',
        'r',
        'g',
        'b',
        'las_class',
        'return_number',
        'number_of_returns',
        'species_id',
        'species_probability',
        'segment_score',
        'gps_time_s',
        scanInDegrees(cloud) ? 'scan_angle_deg' : 'scan_angle_raw',
        'near_infrared',
        'point_source_id',
        'user_data',
        'classification_flags',
        'display_group',
        ...(cloud.extras?.map(({ name }) => 'extra_' + name) ?? []),
      ]
  const rounded = (v: number) => +v.toFixed(5)
  const finite = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : null)
  const basis =
    cloud.local && !cloud.local.normalized
      ? focus
        ? 'relative to overview minimum source z'
        : 'relative to lowest included source z'
      : 'above ground'
  const scope = focus
    ? cloud.size + ' m detail sample'
    : cloud.local
      ? 'local'
      : cloud.detailTile
        ? 'tile sample'
        : isRevelstoke(cloud.id)
          ? 'root sample'
          : cloud.tiles
            ? 'overview sample'
            : 'core'
  let rows: unknown[][] = [
    [
      ...prefix,
      ...labels,
      'source',
      'scope',
      'source_returns',
      'loaded_returns',
      'detail_tile',
      'height_basis',
      'z_offset_m',
    ],
  ]
  const flush = () => {
    chunks.push(csvRows(rows, { quote: 'needed' }) + '\r\n')
    rows = []
  }
  for (const i of cells ? geometry.indices : selection.rows) {
    const [east, north] = cloud.origin
    const xyz = grid ? grid.centers : cloud.positions
    const precise = !grid && cloud.xy
    const lead = [
      cloud.id,
      cloud.crs || null,
      precise ? +(east + precise[2 * i]).toFixed(8) : rounded(east + xyz[3 * i]),
      precise ? +(north + precise[2 * i + 1]).toFixed(8) : rounded(north + xyz[3 * i + 1]),
    ]
    const z = xyz[3 * i + 2],
      voxel = s.mode === 'voxels'
    const fields = grid
      ? [
          s.cell,
          voxel ? z - s.cell / 2 : null,
          voxel ? z + s.cell / 2 : null,
          grid.counts[i],
          rounded(grid.minZ[i]),
          rounded(grid.meanZ[i]),
          rounded(grid.maxZ[i]),
          voxel ? 'count' : s.surface,
          rounded(values![i]),
        ]
      : [
          cloud.ids[i],
          rounded(z),
          cloud.elevation?.[i],
          model.id,
          model.instance[i] < 0 ? null : model.instance[i],
          model.semantic?.[i],
          cloud.intensity?.[i],
          cloud.rgb?.[3 * i],
          cloud.rgb?.[3 * i + 1],
          cloud.rgb?.[3 * i + 2],
          cloud.classification?.[i],
          cloud.returnNumber?.[i],
          cloud.numberOfReturns?.[i],
          model.species?.[i] === 255 ? null : model.species?.[i],
          finite(model.probability?.[i]),
          finite(model.score?.[i]),
          finite(cloud.gpsTime?.[i]),
          finite(cloud.scanAngle?.[i]),
          cloud.infrared?.[i],
          cloud.pointSource?.[i],
          cloud.userData?.[i],
          cloud.classificationFlags?.[i],
          model.colorId?.[i],
          ...(cloud.extras?.map(({ values }) => finite(values[i])) ?? []),
        ]
    rows.push([
      ...lead,
      ...fields,
      cloud.source,
      scope,
      cloud.sourceCount,
      cloud.ids.length,
      cloud.detailTile,
      basis,
      cloud.local?.originZ ?? 0,
    ])
    if (rows.length >= 4096) flush()
  }
  if (rows.length) flush()
  return new Blob(chunks, { type: 'text/csv;charset=utf-8' })
}
