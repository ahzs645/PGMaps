import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { hills, type SkiId } from './catalogue'
import { removeHill, removeOldRides, savedHills, saveHill } from './storage'

const nameOf = (id: SkiId) => hills.find((h) => h.id === id)?.name ?? 'this hill'
/** The whole app hears each step, so they are few. */
const STEP = 0.04

/** The hills saved for offline use. Kept above the ski map, so a hill goes on saving when its map is closed. */
export function useSkiCopies() {
  const [copies, setCopies] = useState<ReturnType<typeof savedHills>>([])
  const [saving, setSaving] = useState<{ id: SkiId; fraction: number }>()
  const job = useRef<AbortController | null>(null)
  const refresh = useCallback(() => setCopies(savedHills()), [])
  useEffect(() => {
    try {
      removeOldRides()
    } catch {
      // Files no map opens. They are tried again at the next start.
    }
    refresh()
  }, [refresh])
  const save = useCallback(
    (id: SkiId) => {
      if (job.current) return
      const controller = new AbortController()
      job.current = controller
      setSaving({ id, fraction: 0 })
      void saveHill(id, controller.signal, (fraction) =>
        setSaving((now) => (now && fraction < 1 && fraction - now.fraction < STEP ? now : { id, fraction })),
      )
        .catch((error) => {
          if (controller.signal.aborted) return
          Alert.alert(
            'Could not save ' + nameOf(id),
            error instanceof Error ? error.message : 'Check your connection and try again.',
          )
        })
        .finally(() => {
          job.current = null
          setSaving(undefined)
          refresh()
        })
    },
    [refresh],
  )
  const cancel = useCallback(() => job.current?.abort(), [])
  const remove = useCallback(
    (id: SkiId) => {
      try {
        removeHill(id)
      } catch {
        Alert.alert('Could not remove ' + nameOf(id))
      }
      refresh()
    },
    [refresh],
  )
  return { copies, saving, save, cancel, remove }
}
export type SkiCopies = ReturnType<typeof useSkiCopies>
