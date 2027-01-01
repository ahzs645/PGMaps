/** The original north-up product summary, retained alongside each sparse count grid. */
export interface SourceVoxelSummary {
  metric: string
  voxel_size_m: number[]
  grid: { width: number; height: number; transform: number[] }
  band_count: number
  height_reference: string
  domain_cells: { valid: number; excluded: number; invalid_dtm: number }
  point_accounting: {
    read: number
    nonfinite: number
    excluded_domain: number
    invalid_dtm: number
    negative_height: number
    included: number
  }
  occupied_voxels: number
  nodata: number
  validity_mask: Record<string, string>
  noise_mask_applied_to_counts: boolean
}

export interface SourceVoxelsData {
  /** Sorted (band * height + north-to-south row) * width + column. */
  ids: Uint32Array
  counts: Uint32Array
  /** XY addresses with one or more recorded hits, irrespective of validity elsewhere. */
  occupiedColumns?: number
  summary: SourceVoxelSummary
}

const uintMax = 0xffffffff
const natural = (x: number) => Number.isSafeInteger(x) && x >= 0

/** Decode only complete published products. Do not invent missing cells or silently wrap corrupt uints. */
export function hydrateSourceVoxels(summary: SourceVoxelSummary, pairs: readonly number[]): SourceVoxelsData {
  const {
    grid,
    voxel_size_m: sizes,
    band_count: bands,
    domain_cells: domain,
    point_accounting: points,
    occupied_voxels: n,
  } = summary
  const { width, height, transform: t } = grid
  const size = sizes[0]
  const length = width * height * bands
  if (
    summary.metric !== 'point_count' ||
    summary.height_reference !== 'metres above DTM' ||
    typeof summary.noise_mask_applied_to_counts !== 'boolean' ||
    ![width, height, bands, n, summary.nodata].every(natural) ||
    !n ||
    !length ||
    length > uintMax + 1 ||
    n > length ||
    summary.nodata > uintMax ||
    !Number.isFinite(size) ||
    size <= 0 ||
    sizes.length !== 3 ||
    !sizes.every((x) => x === size) ||
    t.length !== 6 ||
    !t.every(Number.isFinite) ||
    t[1] !== size ||
    t[2] !== 0 ||
    t[4] !== 0 ||
    t[5] !== -size
  )
    throw Error('Invalid published voxel grid or height reference')
  if (
    ![
      domain.valid,
      domain.excluded,
      domain.invalid_dtm,
      points.read,
      points.nonfinite,
      points.included,
      points.excluded_domain,
      points.invalid_dtm,
      points.negative_height,
    ].every(natural) ||
    domain.valid + domain.excluded + domain.invalid_dtm !== width * height ||
    points.included + points.excluded_domain + points.invalid_dtm + points.negative_height + points.nonfinite !==
      points.read ||
    n > domain.valid * bands ||
    pairs.length !== n * 2
  )
    throw Error('Published voxel totals disagree with the source summary')
  const ids = new Uint32Array(n)
  const counts = new Uint32Array(n)
  const touched = new Set<number>()
  let sum = 0
  for (let i = 0; i < n; i++) {
    const id = pairs[i * 2],
      count = pairs[i * 2 + 1]
    if (
      !natural(id) ||
      id >= length ||
      (i > 0 && id <= ids[i - 1]) ||
      !natural(count) ||
      !count ||
      count === summary.nodata ||
      count > uintMax
    )
      throw Error('Invalid published voxel address or point count')
    ids[i] = id
    counts[i] = count
    touched.add(id % (width * height))
    sum += count
  }
  if (sum !== points.included) throw Error('Published voxel counts do not match included points')
  if (touched.size > domain.valid) throw Error('Occupied XY addresses exceed the valid source domain')
  return { summary, ids, counts, occupiedColumns: touched.size }
}
