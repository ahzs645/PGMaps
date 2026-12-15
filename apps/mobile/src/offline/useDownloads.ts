import { useEffect, useRef, useState } from 'react'
import { randomUUID } from 'expo-crypto'
import { discardCheckpoint, pendingDownloads, restoreDownload, type PendingDownload } from './checkpoint'
import { Alert } from 'react-native'
import type { AppState } from '../storage/state'
import { cleanStaging, removeFiles, writeArea } from './files'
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
    const id = request.zoom ? (previousId ?? randomUUID()) : undefined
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
      if ((e as Error).message !== 'Cancelled' && (e as Error).name !== 'AbortError')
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
  }
}
