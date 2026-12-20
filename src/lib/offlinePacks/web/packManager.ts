/**
 * The page's offline packs and their running downloads, one store per page (`usePackManager` reads
 * it). A download runs only while the page is open: pausing aborts it and keeps what arrived, a
 * closed page leaves the pack "Not finished" with every tile so far, and resuming fetches only what is
 * missing. Job states are the shared machine (`jobs.ts`); cancelling is not a state, it removes the
 * pack.
 */
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { jobTransition, plannedJob, type PackJob } from '../jobs'
import type { PackSelector } from '../model'
import { newWebPack, planWebPack, quotaCheck, type WebPackContents, type WebPackRecord } from '../webPacks'
import { downloadPack, refreshPack } from './packDownload'
import { packHealth, PackRemovedError, PACKS_CHANNEL, readPacks, removePack, tidyPacks, writePack } from './packIndex'

export type JobKind = 'download' | 'refresh'
export interface ActiveJob extends PackJob {
  kind: JobKind
}

export interface PacksState {
  /** Null until the list has been read. */
  records: WebPackRecord[] | null
  gaps: Awaited<ReturnType<typeof packHealth>>
  jobs: Readonly<Record<string, ActiveJob>>
  /** A warning the last start gave (storage nearly full). */
  notice: string | null
  error: string | null
}

const INITIAL: PacksState = { records: null, gaps: {}, jobs: {}, notice: null, error: null }

const newId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createPackManager() {
  let state = INITIAL
  const listeners = new Set<() => void>()
  const controllers = new Map<string, AbortController>()
  const runs = new Map<string, Promise<void>>()
  const set = (next: Partial<PacksState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const setJob = (id: string, job: ActiveJob | null) => {
    const jobs = { ...state.jobs }
    if (job) jobs[id] = job
    else delete jobs[id]
    set({ jobs })
  }
  const replace = (record: WebPackRecord) =>
    set({
      records: [record, ...(state.records ?? []).filter((r) => r.pack.id !== record.pack.id)].sort((a, b) =>
        b.pack.createdAt.localeCompare(a.pack.createdAt),
      ),
    })

  async function load() {
    try {
      const records = await readPacks()
      // Tidying deletes what no pack names; a download running here names its tiles before fetching them,
      // and a refresh in another tab marks its pack before writing (`refreshUnderWay`).
      if (!controllers.size) await tidyPacks(records)
      set({ records, gaps: await packHealth(records), error: null })
    } catch (error) {
      set({ records: state.records ?? [], error: message(error) })
    }
  }

  async function run(record: WebPackRecord, kind: JobKind) {
    const id = record.pack.id
    const controller = new AbortController()
    controllers.set(id, controller)
    const previous = state.jobs[id]
    const total =
      kind === 'refresh' ? planWebPack(record.pack.selector, record.contents).snapshots.length : record.tiles.length
    let job: ActiveJob = previous
      ? { ...jobTransition(previous, { type: previous.status === 'failed' ? 'retry' : 'resume' }), kind }
      : { ...jobTransition(plannedJob(), { type: 'start', total }), kind }
    setJob(id, job)
    const onProgress = (p: { done: number; total: number; bytes: number }) => {
      if (controller.signal.aborted) return
      job = { ...jobTransition({ ...job, total: p.total }, { type: 'progress', done: p.done, bytes: p.bytes }), kind }
      setJob(id, job)
    }
    try {
      const done =
        kind === 'refresh'
          ? await refreshPack(record, { signal: controller.signal, onProgress })
          : await downloadPack(record, { signal: controller.signal, onProgress })
      controllers.delete(id)
      replace(done)
      setJob(id, null)
      set({ gaps: await packHealth(state.records ?? []) })
    } catch (error) {
      controllers.delete(id)
      // A pause keeps its state; a cancel has already removed the job.
      if (controller.signal.aborted) return
      // Removed elsewhere (the storage dialog, another tab): the download refused to save it back.
      if (error instanceof PackRemovedError) {
        setJob(id, null)
        set({ records: (state.records ?? []).filter((r) => r.pack.id !== id) })
        return
      }
      setJob(id, { ...jobTransition(job, { type: 'fail', error: message(error) }), kind })
    }
  }

  function launch(record: WebPackRecord, kind: JobKind) {
    const id = record.pack.id
    const running = run(record, kind).finally(() => {
      if (runs.get(id) === running) runs.delete(id)
    })
    runs.set(id, running)
  }

  // A pack removed in the storage dialog or another tab: read the list again, keeping this page's jobs.
  let channel: BroadcastChannel | null = null
  const listen = () => {
    if (channel || typeof BroadcastChannel === 'undefined') return
    channel = new BroadcastChannel(PACKS_CHANNEL)
    channel.onmessage = async () => {
      await load()
      // A download whose pack was removed elsewhere stops.
      for (const [id, controller] of controllers)
        if (!state.records?.some((r) => r.pack.id === id)) {
          controller.abort()
          controllers.delete(id)
          setJob(id, null)
        }
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listen()
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    load,
    /** Plans, checks the room, saves the pack's record and starts fetching. Returns the new id. */
    async start(selector: PackSelector, contents: WebPackContents, name: string) {
      const plan = planWebPack(selector, contents)
      if (plan.problem) throw Error(plan.problem)
      const estimate = await navigator.storage?.estimate?.().catch(() => ({}))
      const room = quotaCheck(plan.estimateBytes, estimate ?? {})
      if (room.problem) throw Error(room.problem)
      set({ notice: room.warning ?? null, error: null })
      // A download is something the person chose to keep: ask the browser not to clear it (a write path).
      keepStoragePersistent()
      const record = newWebPack({ id: newId(), name, selector, contents, now: new Date() })
      // Created here; the download's own saves only update a pack that is still there.
      await writePack(record)
      replace(record)
      launch(record, 'download')
      return record.pack.id
    },
    pause(id: string) {
      const job = state.jobs[id]
      if (!job || job.status !== 'downloading') return
      controllers.get(id)?.abort()
      controllers.delete(id)
      setJob(id, { ...jobTransition(job, { type: 'pause' }), kind: job.kind })
    },
    /** Resumes a paused or failed job, a pack left unfinished by a closed page, or repairs a ready pack's gaps. */
    resume(id: string) {
      const record = state.records?.find((r) => r.pack.id === id)
      if (!record || controllers.has(id)) return
      launch(record, state.jobs[id]?.kind ?? 'download')
    },
    refresh(id: string) {
      const record = state.records?.find((r) => r.pack.id === id)
      if (!record || controllers.has(id) || record.state !== 'ready') return
      launch(record, 'refresh')
    },
    /** Stops a download and removes the pack, or removes a finished one. */
    async remove(id: string) {
      controllers.get(id)?.abort()
      controllers.delete(id)
      setJob(id, null)
      // Its last write must land before the record is deleted, or it would put the pack back.
      await runs.get(id)
      try {
        await removePack(id)
      } catch (error) {
        set({ error: message(error) })
      }
      set({ records: (state.records ?? []).filter((r) => r.pack.id !== id) })
      const gaps = { ...state.gaps }
      delete gaps[id]
      set({ gaps })
    },
    dismissNotice: () => set({ notice: null, error: null }),
  }
}

export type PackManager = ReturnType<typeof createPackManager>

let shared: PackManager | null = null
/** One manager per page, so the sidebar and the map's outlines read the same packs and jobs. */
export function packManager(): PackManager {
  shared ??= createPackManager()
  return shared
}
