/** The floor that someone goes to, made by a worker the first time they ask for it. */
import { useEffect, useRef, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { venueOf, type Storey } from '../mapFloors'
import { indoorFilesAtom, indoorFilesIdle } from '../state/walk'
import type { IndoorAnswer, IndoorAsk, Indoors } from './indoor.worker'
import type { CampusLines } from './lines'

/** `lines` asks for its lines too, for laying over a photo. They come after the floor. */
export function useIndoors(
  floor: Storey | undefined,
  lines = false,
): { indoors?: Indoors; lines?: CampusLines; trouble?: string } {
  // The other two buildings have files of their own, which the worker reads.
  const main = !!floor && venueOf(floor) === 'main'
  const loaded = useAtomValue(main ? indoorFilesAtom : indoorFilesIdle)
  const files = AsyncResult.isSuccess(loaded) ? loaded.value : undefined
  const [answer, setAnswer] = useState<Exclude<IndoorAnswer, { lines: CampusLines }>>()
  const [drawn, setDrawn] = useState<{ lines: CampusLines; floor: Storey }>()
  const worker = useRef<Worker>(undefined)
  const told = useRef(false)
  useEffect(
    () => () => {
      worker.current?.terminate()
      worker.current = undefined
      told.current = false
    },
    [],
  )
  useEffect(() => {
    if (!floor || (main && !files)) return
    const ask = (message: IndoorAsk) => worker.current!.postMessage(message)
    if (!worker.current) {
      worker.current = new Worker(new URL('./indoor.worker.ts', import.meta.url), { type: 'module' })
      worker.current.onmessage = ({ data }: MessageEvent<IndoorAnswer>) =>
        'lines' in data ? setDrawn(data) : setAnswer(data)
      worker.current.onerror = () => setAnswer({ error: 'The floor could not be built.' })
    }
    if (files && !told.current) {
      ask({ files })
      told.current = true
    }
    ask({ floor, lines })
  }, [floor, files, main, lines])
  if (!floor) return {}
  if (AsyncResult.isFailure(loaded)) return { trouble: 'The floors could not be loaded.' }
  if (answer && 'error' in answer)
    // What was said of another floor no longer counts.
    return answer.floor === undefined || answer.floor === floor ? { trouble: answer.error } : {}
  return {
    indoors: answer?.indoors.floor === floor ? answer.indoors : undefined,
    lines: drawn?.floor === floor ? drawn.lines : undefined,
  }
}
