import { useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import type { AppState } from '../storage/state'
import { cleanStaging, removeFiles, writeArea } from './files'
import type { Check } from './checkUpdates'
import type { Area } from './area'
import type { Download, Progress } from './transfer'

const emptyAreas: Area[] = []
export function useDownloads(state: AppState | null, update: (edit: (s: AppState) => AppState) => Promise<void>) {
  const [checks] = useState(() => new Map<string, Check>())
  const areas = state?.areas ?? emptyAreas
  const offline = areas.find((a) => a.id === state?.activeArea)
  const [progress, setProgress] = useState<Progress>()
  const job = useRef<AbortController | null>(null)
  useEffect(() => {
    try {
      cleanStaging()
    } catch {
      /* An interrupted download is never in the saved index. */
    }
    return () => job.current?.abort()
  }, [])
  async function start(request: Download) {
    if (job.current) return false
    const c = new AbortController()
    job.current = c
    setProgress({ bytes: 0, done: 0, total: 0 })
    try {
      const area = await writeArea(request, c, setProgress)
      try {
        if (c.signal.aborted) throw Error('Cancelled')
        await update((s) => ({ ...s, areas: [area, ...(s.areas ?? [])] }))
      } catch (e) {
        removeFiles(area.id)
        throw e
      }
      return true
    } catch (e) {
      if ((e as Error).message !== 'Cancelled' && (e as Error).name !== 'AbortError')
        Alert.alert('Download failed', (e as Error).message)
      return false
    } finally {
      job.current = null
      setProgress(undefined)
    }
  }
  async function remove(area: Area) {
    try {
      await update((s) => ({
        ...s,
        areas: s.areas?.filter((a) => a.id !== area.id),
        activeArea: s.activeArea === area.id ? undefined : s.activeArea,
      }))
      removeFiles(area.id)
    } catch (e) {
      Alert.alert('Could not remove download', String(e))
    }
  }
  return { areas, checks, offline, start, progress, cancel: () => job.current?.abort(), remove }
}
