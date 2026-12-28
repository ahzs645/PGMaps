/** The outdoors, made by a worker once it is `wanted`. `engine` asks for what only an engine needs. */
import { useEffect, useState } from 'react'
import type { WorldAnswer } from './world.worker'

export function useWorld(engine: boolean, wanted = true) {
  const [answer, setAnswer] = useState<WorldAnswer>()
  useEffect(() => {
    if (!wanted) return
    const worker = new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<WorldAnswer>) => {
      setAnswer(data)
      worker.terminate()
    }
    worker.onerror = () => setAnswer({ error: 'The campus could not be built.' })
    worker.postMessage({ engine })
    return () => worker.terminate()
  }, [engine, wanted])
  return answer
}
