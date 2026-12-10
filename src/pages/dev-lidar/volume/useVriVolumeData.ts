import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import { shownRead } from '@/lib/state/results'
import { vriVolumeReadAtom } from '../state/web/products'
import dataUrl from './vri.generated.json?url'

/** The VRI volume snapshot, read through `vriVolumeReadAtom`. */
export function useVriVolumeData(source?: string) {
  const [attempt, setAttempt] = useState(0)
  const { data, error } = shownRead(useAtomValue(vriVolumeReadAtom({ url: dataUrl, source, attempt })))
  return { data, error, retry: () => setAttempt((n) => n + 1) }
}
