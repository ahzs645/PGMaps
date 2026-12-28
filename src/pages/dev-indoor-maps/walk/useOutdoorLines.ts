/** The outdoors' lines for laying over a photo, made by a worker the first time that one is on. */
import { useEffect, useState } from 'react'
import type { LinesAnswer } from './lines.worker'

export function useOutdoorLines(wanted: boolean) {
  const [answer, setAnswer] = useState<LinesAnswer>()
  const waiting = wanted && !answer
  useEffect(() => {
    if (!waiting) return
    const worker = new Worker(new URL('./lines.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<LinesAnswer>) => setAnswer(data)
    worker.onerror = () => setAnswer({ error: 'The lines could not be made.' })
    worker.postMessage('build')
    return () => worker.terminate()
  }, [waiting])
  return answer
}
