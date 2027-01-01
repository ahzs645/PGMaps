import { useCallback, useEffect, useState } from 'react'
import type { SkiId } from './catalogue'
import { openHillFiles, type OpenHillFiles } from './storage'
import { readHill, type HillContent } from './trails'

export type OpenHill = { files: OpenHillFiles; content: HillContent }

/**
 * One hill, read from its saved copy or the website. `saved` is the version saved on the phone: once a hill that was
 * opened online has been saved, its copy takes over as soon as nothing covers the map (`busy`).
 */
export function useHill(id: SkiId, saved: string | undefined, busy: boolean) {
  const [opened, open] = useState<OpenHill & { life: AbortController }>()
  const [failure, fail] = useState<{ id: SkiId; message: string }>()
  const [attempt, setAttempt] = useState(0)
  // A copy that has been removed or replaced has no files left to read.
  const hill =
    opened?.files.id === id && (!opened.files.offline || opened.files.hill.version === saved) ? opened : undefined
  const wanted = !hill || (!!saved && !hill.files.offline && !busy)
  useEffect(() => {
    if (!wanted) return
    const life = new AbortController()
    let kept = false
    fail(undefined)
    void openHillFiles(id, life.signal)
      .then(async (files) => ({ files, life, content: await readHill(files.hill.files, files.bytes) }))
      .then(
        (next) => {
          if (life.signal.aborted) return
          kept = true
          open(next)
        },
        (error) => {
          if (life.signal.aborted) return
          fail({ id, message: error instanceof Error ? error.message : 'Could not open this hill.' })
        },
      )
    return () => {
      if (!kept) life.abort()
    }
  }, [id, wanted, attempt])
  useEffect(() => () => opened?.life.abort(), [opened])
  return {
    hill,
    error: failure?.id === id ? failure.message : undefined,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  }
}
