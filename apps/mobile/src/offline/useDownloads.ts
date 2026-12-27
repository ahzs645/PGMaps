import { useEffect, useRef, useState } from 'react'
import { randomUUID } from 'expo-crypto'
import { discardCheckpoint, pendingDownloads, restoreDownload, type PendingDownload } from './checkpoint'
import { Alert } from 'react-native'
import type { AppState } from '../storage/state'
import { cleanStaging, folder, removeFiles, writeArea } from './files'
import { readManifest, repairPlan, replaceSources, restoreSources, summaryOf } from './packFiles'
import { wantsPack } from './packRequest'
import { DEFAULT_TERRAIN_VIEW, type TerrainView } from '@/lib/offlinePacks/terrain'
import { refreshableSources } from '@/lib/offlinePacks/expiry'
import { PACK_SOURCES } from '@/lib/offlinePacks/model'
import type { Check } from './checkUpdates'
import { offlineBasemap, type Area } from './area'
import type { Download, Progress } from './transfer'

const emptyAreas: Area[] = []
export function useDownloads(state: AppState | null, update: (edit: (s: AppState) => AppState) => Promise<void>) {
  const [checks] = useState(() => new Map<string, Check>())
  const areas = state?.areas ?? emptyAreas
  const offline = areas.find((a) => a.id === state?.activeArea)
  const basemap = offline && offlineBasemap(offline, areas)
  const [progress, setProgress] = useState<Progress>()
  const [pending, setPending] = useState<PendingDownload[]>([])
  const [jobName, setJobName] = useState('')
  const keep = useRef(true)
  const [resumable, setResumable] = useState(false)
  // What the open offline area draws over its terrain; not kept between launches.
  const [raisedArea, setRaisedArea] = useState<string | true>()
  const [terrain, setTerrain] = useState<TerrainView>(DEFAULT_TERRAIN_VIEW)
  const [maintaining, setMaintaining] = useState<{ id: string; label: string; progress?: Progress }>()
  function refresh() {
    try {
      setPending(pendingDownloads())
    } catch {
      setPending([])
    }
  }
  const job = useRef<AbortController | null>(null)
  useEffect(() => {
    try {
      cleanStaging()
      refresh()
    } catch {
      /* An interrupted download is never in the saved index. */
    }
    return () => job.current?.abort()
  }, [])
  async function start(request: Download, previousId?: string) {
    if (job.current) return false
    // Street and elevation tiles can be paused and resumed; data and snapshots are fetched again.
    const id = request.zoom || wantsPack(request.pack) ? (previousId ?? randomUUID()) : undefined
    keep.current = true
    setJobName(request.name)
    setResumable(!!id)
    const c = new AbortController()
    job.current = c
    setProgress({ bytes: 0, done: 0, total: 0 })
    try {
      // Avoid a native form layout for every pair of tiles on fast networks.
      let lastReport = 0
      const area = await writeArea(
        request,
        c,
        (p) => {
          const now = Date.now()
          if (!p.done || p.done === p.total || now - lastReport >= 300) {
            lastReport = now
            setProgress(p)
          }
        },
        id,
      )
      try {
        if (c.signal.aborted) throw Error('Cancelled')
        await update((s) => ({ ...s, areas: [area, ...(s.areas ?? [])] }))
      } catch (e) {
        removeFiles(area.id)
        throw e
      }
      keep.current = false
      return true
    } catch (e) {
      // A pause or cancel aborts the job; expo/fetch then rejects with its own message, which is no failure.
      if (!c.signal.aborted && (e as Error).message !== 'Cancelled' && (e as Error).name !== 'AbortError')
        Alert.alert('Download failed', (e as Error).message)
      return false
    } finally {
      if (id && !keep.current) {
        try {
          discardCheckpoint(id)
        } catch {
          Alert.alert('Could not clear temporary files', 'Remove the paused download from Downloads.')
        }
      }
      refresh()
      job.current = null
      setProgress(undefined)
    }
  }
  async function chooseBasemap(area: Area, basemapId?: string) {
    try {
      await update((s) => ({
        ...s,
        areas: s.areas?.map((a) => (a.id === area.id ? { ...a, basemapId } : a)),
      }))
    } catch (e) {
      Alert.alert('Could not change basemap', String(e))
    }
  }
  async function remove(area: Area) {
    try {
      await update((s) => ({
        ...s,
        areas: s.areas
          ?.filter((a) => a.id !== area.id)
          .map((a) => (a.basemapId === area.id ? { ...a, basemapId: undefined } : a)),
        activeArea: s.activeArea === area.id ? undefined : s.activeArea,
      }))
      removeFiles(area.id)
    } catch (e) {
      Alert.alert('Could not remove download', String(e))
    }
  }
  /**
   * Repairs a pack's broken files, or fetches its dated snapshots again, into a new generation
   * swapped in by renaming the manifest. The streets and records are left alone.
   */
  async function maintain(area: Area, kind: 'repair' | 'refresh') {
    if (job.current || maintaining || !area.pack) return
    const c = new AbortController()
    job.current = c
    setMaintaining({ id: area.id, label: kind === 'repair' ? 'Repairing' : 'Refreshing conditions' })
    try {
      const dir = folder(area.id)
      const pack = readManifest(dir)
      if (!pack) throw Error('The pack manifest is missing. Remove this download and save it again.')
      const sources = (
        kind === 'repair' ? repairPlan(dir, pack) : refreshableSources(pack, new Date()).map((r) => r.source)
      ).filter((s) => s !== 'streets')
      const next = await replaceSources(dir, pack, sources, c.signal, (p) =>
        setMaintaining({
          id: area.id,
          label: kind === 'repair' ? 'Repairing' : 'Refreshing conditions',
          progress: p,
        }),
      ).catch(async (e: Error) => {
        // Out of coverage, a damaged forecast can still go back to the one the last refresh replaced.
        const back = kind === 'repair' && !c.signal.aborted ? await restoreSources(dir, pack, sources) : undefined
        if (!back) throw e
        const names = back.restored.map((s) => PACK_SOURCES[s].label.toLowerCase()).join(' and ')
        Alert.alert(
          'Went back to the earlier copy',
          'The ' + names + ' could not be downloaded again, so the one saved before it is in use. Check its date.',
        )
        return back.pack
      })
      const summary = summaryOf(next)
      await update((s) => ({
        ...s,
        areas: s.areas?.map((a) =>
          a.id === area.id ? { ...a, pack: summary, bytes: a.bytes - (a.pack?.bytes ?? 0) + summary.bytes } : a,
        ),
      }))
      return sources.length
    } catch (e) {
      if (!c.signal.aborted && (e as Error).message !== 'Cancelled')
        Alert.alert(kind === 'repair' ? 'Repair failed' : 'Refresh failed', (e as Error).message)
    } finally {
      job.current = null
      setMaintaining(undefined)
    }
  }
  async function resume(id: string) {
    try {
      return await start(await restoreDownload(id), id)
    } catch (e) {
      Alert.alert('Could not resume', String(e))
      return false
    }
  }
  function discard(id: string) {
    if (job.current) return
    try {
      discardCheckpoint(id)
      refresh()
    } catch (e) {
      Alert.alert('Could not remove download', String(e))
    }
  }
  return {
    areas,
    checks,
    offline,
    basemap,
    chooseBasemap,
    start,
    progress,
    resumable,
    jobName,
    pending,
    resume,
    discard,
    pause: () => job.current?.abort(),
    cancel: () => {
      keep.current = false
      job.current?.abort()
    },
    remove,
    terrain,
    setTerrain,
    raised: raisedArea === (offline?.id ?? true),
    raiseTerrain: (raised: boolean) => setRaisedArea(raised ? (offline?.id ?? true) : undefined),
    maintain,
    maintaining,
  }
}
