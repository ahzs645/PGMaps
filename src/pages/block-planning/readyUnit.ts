/**
 * Reporting units read ahead of time and kept on a data server (`docs/forestry-patch-scenarios.md`,
 * **Ready-made units**): the boundary, every past opening and fire young enough to count, and the
 * patches they make. `scripts/forestry/build-ready-unit.ts` writes them with this page's own readers
 * and calculation. DOM- and network-free: `read` fetches a file of the folder.
 */
import { DEGREES, pack, unpack, workFrom, type Packed, type WorkFile } from '../forest-patches/workFile'
import type { PatchWork } from '../forest-patches/patchWork'
import type { BaselineRead } from './baselineImport'
import type { Shape } from './plan'

export const READY_FOLDER = '/data/forestry-units'
export const READY_INDEX = `${READY_FOLDER}/index.json`

export interface ReadyUnit {
  district: string
  ndu: string
  readOn: string
  openings: number
  fires: number
  /** Megabytes to download. */
  mb: number
  file: string
  patches: string
}
export interface ReadyIndex {
  format: 'pgmaps-ready-units/v1'
  units: ReadyUnit[]
}
export interface ReadyFile {
  format: 'pgmaps-ready-unit/v1'
  unit: { source: string; geometry: Packed }
  read: Omit<BaselineRead, 'disturbances'>
  disturbances: (Omit<BaselineRead['disturbances'][number], 'geometry'> & { geometry: Packed })[]
}

export type ReadFile = (path: string) => Promise<unknown>

export function packUnit(
  unit: { source: string; geometry: Shape },
  { disturbances, ...read }: BaselineRead,
): ReadyFile {
  return {
    format: 'pgmaps-ready-unit/v1',
    unit: { source: unit.source, geometry: pack(unit.geometry, DEGREES) },
    read,
    disturbances: disturbances.map((d) => ({ ...d, geometry: pack(d.geometry, DEGREES) })),
  }
}
export function unpackUnit(file: ReadyFile): { unit: { source: string; geometry: Shape }; read: BaselineRead } {
  if (file?.format !== 'pgmaps-ready-unit/v1' || !Array.isArray(file.disturbances))
    throw Error('That is not a ready-made unit.')
  return {
    unit: { source: file.unit.source, geometry: unpack(file.unit.geometry, DEGREES) },
    read: {
      ...file.read,
      disturbances: file.disturbances.map((d) => ({ ...d, geometry: unpack(d.geometry, DEGREES) })),
    },
  }
}

export async function readyUnits(read: ReadFile): Promise<ReadyUnit[]> {
  const index = (await read(READY_INDEX)) as ReadyIndex
  if (index?.format !== 'pgmaps-ready-units/v1' || !Array.isArray(index.units))
    throw Error('The list of ready-made units could not be read.')
  return index.units
}
export const readyFor = (units: readonly ReadyUnit[], area: { district: string; ndu: string }) =>
  units.find((u) => u.district === area.district && u.ndu === area.ndu)

/** Under this many openings the joins take a second or two, and a file of answers would take longer to fetch. */
const WORTH_FETCHING = 500
/** Steps kept before the work starts again from its file: each holds a shape. */
const MOST_KEPT = 40_000

/** The work a worker keeps from one calculation to the next, begun from the unit's file where there is one. */
export function keptWork(read: ReadFile) {
  let unit = ''
  let file: WorkFile | undefined
  let work: PatchWork | undefined
  return async (
    area: { district: string; ndu: string },
    openings: number,
    start: () => PatchWork,
  ): Promise<PatchWork> => {
    const wanted = openings >= WORTH_FETCHING ? `${area.district}|${area.ndu}` : ''
    if (wanted && wanted !== unit) {
      try {
        const ready = readyFor(await readyUnits(read), area)
        file = ready && ((await read(`${READY_FOLDER}/${ready.patches}`)) as WorkFile)
        work = file && workFrom(file)
        unit = wanted
      } catch {
        // Without its file the unit is worked out here, only slower. The next calculation asks again.
        file = undefined
      }
    }
    if (!work || work.size > MOST_KEPT) work = file ? workFrom(file) : start()
    return work
  }
}
