/**
 * A pack download's life: planned → downloading → paused → ready | failed, and the checks run on a
 * finished pack (validate, repair, refresh, check for updates). Decisions only: the caller runs the
 * transfer, reads the folder and keeps the state.
 *
 * Pure: no DOM, React Native or network access.
 */
import { resourceFreshness, type Freshness } from './expiry'
import { orphanFiles } from './generation'
import { PACK_SOURCES, type Pack, type PackResource, type PackSourceId } from './model'

export type JobStatus = 'planned' | 'downloading' | 'paused' | 'ready' | 'failed'

export interface PackJob {
  status: JobStatus
  done: number
  total: number
  bytes: number
  error?: string
}

export type JobEvent =
  | { type: 'start'; total: number }
  | { type: 'progress'; done: number; bytes: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'finish' }
  | { type: 'fail'; error: string }
  | { type: 'retry' }

export const plannedJob = (total = 0): PackJob => ({ status: 'planned', done: 0, total, bytes: 0 })

/**
 * The next state, or the same object when the event does not apply (a late progress report after
 * a pause, a second finish). Cancelling is not a state: the caller discards the job and its files.
 */
export function jobTransition(job: PackJob, event: JobEvent): PackJob {
  switch (event.type) {
    case 'start':
      return job.status === 'planned' ? { ...job, status: 'downloading', total: event.total } : job
    case 'progress':
      return job.status === 'downloading'
        ? { ...job, done: Math.min(event.done, job.total || event.done), bytes: event.bytes }
        : job
    case 'pause':
      return job.status === 'downloading' ? { ...job, status: 'paused' } : job
    case 'resume':
      return job.status === 'paused' ? { ...job, status: 'downloading' } : job
    case 'finish':
      return job.status === 'downloading' ? { ...job, status: 'ready', done: job.total } : job
    case 'fail':
      return job.status === 'downloading' ? { ...job, status: 'failed', error: event.error } : job
    case 'retry':
      return job.status === 'failed' ? { ...job, status: 'downloading', error: undefined } : job
  }
}

/** What the folder holds for one file: its size and, for an archive, its first bytes. */
export interface FileFacts {
  name: string
  size: number
  /** The file's first 8 bytes, to tell a PMTiles archive from a cut-off one. */
  head?: Uint8Array
}

export interface PackValidation {
  ok: boolean
  /** Sources whose file is missing, the wrong size or not what it claims to be. */
  broken: PackSourceId[]
  /** Files no manifest names (an interrupted refresh), safe to delete. */
  orphans: string[]
}

const PMTILES_MAGIC = [80, 77, 84, 105, 108, 101, 115, 3]

function resourceOk(resource: PackResource, file: FileFacts | undefined) {
  if (!file || file.size !== resource.bytes) return false
  if (resource.kind === 'tiles') return !!file.head && PMTILES_MAGIC.every((b, i) => file.head![i] === b)
  return file.size > 0
}

/** Checks every file the manifest names against its recorded size (and archive magic). */
export function validatePack(pack: Pack, files: readonly FileFacts[], previous?: Pack): PackValidation {
  const byName = new Map(files.map((f) => [f.name, f]))
  const broken = pack.resources.filter((r) => !resourceOk(r, byName.get(r.file))).map((r) => r.source)
  const orphans = orphanFiles(
    pack,
    files.map((f) => f.name),
    previous,
  )
  return { ok: !broken.length, broken, orphans }
}

/**
 * The sources a repair downloads again. A derived layer is redrawn from the elevation tiles, so a
 * broken elevation archive takes its derived layers with it.
 */
export function repairSources(pack: Pack, validation: PackValidation): PackSourceId[] {
  const broken = new Set(validation.broken)
  if (broken.has('elevation'))
    for (const r of pack.resources) if (PACK_SOURCES[r.source].from === 'elevation') broken.add(r.source)
  return pack.resources.map((r) => r.source).filter((s) => broken.has(s))
}

export type UpdateStatus = 'same' | 'changed' | 'unknown'

/**
 * Whether a pack's own sources have something newer, without the network: a dated snapshot past
 * its stale time has a newer forecast by definition; terrain is a fixed edition. `current` gives
 * a revision a check has fetched (only the street edition today, through `checkUpdates`).
 */
export function packUpdates(
  pack: Pack,
  now: Date,
  current: Partial<Record<PackSourceId, string>> = {},
): { source: PackSourceId; status: UpdateStatus; freshness: Freshness }[] {
  return pack.resources.map((r) => {
    const freshness = resourceFreshness(r, now)
    const known = current[r.source]
    const status: UpdateStatus =
      known !== undefined
        ? known === r.revision
          ? 'same'
          : 'changed'
        : r.kind === 'snapshot'
          ? freshness === 'current'
            ? 'same'
            : 'changed'
          : r.source === 'streets'
            ? 'unknown'
            : 'same'
    return { source: r.source, status, freshness }
  })
}
