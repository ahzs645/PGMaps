import type { Grid, NodeXY, Profile } from '../catalogue'
import { groundSection, sampleAt } from '../measures'

const reports = 'https://nrs.objectstore.gov.bc.ca/gdwuts/metadata/accuracy_rpts'
export const surveySources = {
  older: {
    range: '19 Jun – 6 Oct 2021 (project)',
    contract: 'OP22BMRS011',
    report: reports + '/2021/op22bmrs011_summary.pdf',
  },
  newer: {
    range: '22 Aug – 5 Sep 2025 (tiles)',
    contract: 'OP24BMRS001',
    report: reports + '/2024/op24bmrs001_summary.pdf',
  },
  datum: 'NAD83(CSRS) / UTM 10N · CGVD2013 (CGG2013) · metres',
  caution:
    'Height differences here track the slope. Survey alignment, vegetation and filtering can shift these 12 m averages. They cannot establish excavation.',
} as const

type Frame = Pick<Grid, 'site' | 'epsg' | 'west' | 'north' | 'columns' | 'rows' | 'step'>

export interface SurveyFile extends Frame {
  olderTile: string
  newerTiles: string[]
  nativeCommon: number
  /** Consecutive full blocks within one row. Each 2025 reference height must match the active plate. */
  runs: [firstIndex: number, olderDm: number[], newerDm: number[]][]
}

export interface SurveyPair {
  older: Grid
  newer: Grid
  fullBlocks: number
  /** Shared native 1 m cells including those in partly covered blocks. */
  nativeCommon: number
  path: [NodeXY, NodeXY]
}

const frameKeys = ['site', 'epsg', 'west', 'north', 'columns', 'rows', 'step'] as const
const validHeight = (dm: number) => Number.isInteger(dm) && dm > 0 && dm < 35000

/** Assemble two masked grids in the original plate frame. Neither grid receives display infill. */
export function checkedPair(grid: Grid, data: SurveyFile): SurveyPair {
  const { site, epsg, west, north, columns, rows, step, centre, total } = grid
  const size = rows * columns
  if (
    !data ||
    site !== 'milligan' ||
    epsg !== 3157 ||
    grid.survey !== 2025 ||
    step !== 12 ||
    frameKeys.some((k) => data[k] !== grid[k]) ||
    size !== grid.dm.length ||
    total !== size * step * step ||
    data.olderTile !== 'bc_093n020_xli1m_utm10_2021.tif' ||
    !Array.isArray(data.newerTiles) ||
    data.newerTiles.length !== grid.tiles.length ||
    grid.tiles.some((tile, i) => data.newerTiles[i] !== tile) ||
    data.nativeCommon !== 559448 ||
    !Array.isArray(data.runs)
  )
    throw Error('The two Mount Milligan surveys need the same grid and source tiles.')

  const older = new Array<number | null>(size).fill(null)
  const newer = new Array<number | null>(size).fill(null)
  let fullBlocks = 0,
    next = 0
  for (const run of data.runs) {
    if (!Array.isArray(run) || run.length !== 3) throw Error('Missing survey row.')
    const [first, a, b] = run
    if (
      !Number.isInteger(first) ||
      first < next ||
      !Array.isArray(a) ||
      !Array.isArray(b) ||
      !a.length ||
      a.length !== b.length ||
      first + a.length > size ||
      (first % columns) + a.length > columns
    )
      throw Error('Survey blocks must stay in order within a row.')
    for (let i = 0; i < a.length; i++) {
      const j = first + i
      if (!validHeight(a[i]) || !validHeight(b[i]) || grid.dm[j] !== b[i])
        throw Error('Survey heights are missing or the 2025 surface has changed.')
      older[j] = a[i]
      newer[j] = b[i]
    }
    next = first + a.length
    fullBlocks += a.length
  }
  if (fullBlocks !== 3783) throw Error('The shared survey coverage has changed.')

  const frame = { site, epsg, west, north, columns, rows, step, centre, total, supported: fullBlocks * step * step }
  return {
    older: { ...frame, survey: 2021, tiles: [data.olderTile], dm: older },
    newer: { ...frame, survey: 2025, tiles: [...data.newerTiles], dm: newer },
    fullBlocks,
    nativeCommon: data.nativeCommon,
    path: [
      [10, 81],
      [10, 229],
    ],
  }
}

/** Metres on identical terrain triangles. An unknown vertex with positive weight invalidates both. */
export function surveyAt(pair: SurveyPair, at: NodeXY) {
  const older = sampleAt(pair.older, at)
  const newer = sampleAt(pair.newer, at)
  return older === null || newer === null ? null : { older, newer }
}

/** The two profiles share station distances and breaks, including gaps between supported endpoints. */
export function surveySection(pair: SurveyPair, path: NodeXY[] = pair.path): { older: Profile; newer: Profile } | null {
  const older = groundSection(pair.older, path)
  if (!older || !older.covered) return null
  const newer = groundSection(pair.newer, path)
  return newer ? { older, newer } : null
}
