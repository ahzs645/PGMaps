/** The floor that someone goes to, made by a worker the first time they ask for it. */
import { useEffect, useRef, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import type { Floor } from '../campus'
import { indoorFilesAtom, indoorFilesIdle } from '../state/walk'
import type { IndoorAnswer, IndoorAsk, Indoors } from './indoor.worker'

export function useIndoors(floor: Floor | undefined): { indoors?: Indoors; trouble?: string } {
  const loaded = useAtomValue(floor ? indoorFilesAtom : indoorFilesIdle)
  const files = AsyncResult.isSuccess(loaded) ? loaded.value : undefined
  const [answer, setAnswer] = useState<IndoorAnswer>()
  const worker = useRef<Worker>(undefined)
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = undefined
    },
    [],
  )
  useEffect(() => {
    if (!floor || !files) return
    const ask = (message: IndoorAsk) => worker.current!.postMessage(message)
    if (!worker.current) {
      worker.current = new Worker(new URL('./indoor.worker.ts', import.meta.url), { type: 'module' })
      worker.current.onmessage = ({ data }: MessageEvent<IndoorAnswer>) => setAnswer(data)
      worker.current.onerror = () => setAnswer({ error: 'The floor could not be built.' })
      ask({ files })
    }
    ask({ floor })
  }, [floor, files])
  if (!floor) return {}
  if (AsyncResult.isFailure(loaded)) return { trouble: 'The floors could not be loaded.' }
  if (answer && 'error' in answer)
    // What was said of another floor no longer counts.
    return answer.floor === undefined || answer.floor === floor ? { trouble: answer.error } : {}
  return { indoors: answer?.indoors.floor === floor ? answer.indoors : undefined }
}
