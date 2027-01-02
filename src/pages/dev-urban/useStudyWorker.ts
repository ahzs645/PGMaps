import { useEffect, useState } from 'react'

export type StudyReply<T> = { result: T } | { error: string }

/** Run a cancellable geometry job for the current immutable input. Keep the
 * worker factory at module scope so ordinary renders don't restart the job. */
export function useStudyWorker<Input, Result>(
  input: Input | null,
  createWorker: () => Worker,
  task: string,
): StudyReply<Result> | null {
  const [done, setDone] = useState<{ input: Input; reply: StudyReply<Result> }>()
  useEffect(() => {
    if (input === null) return
    let worker: Worker | undefined
    let timeout: ReturnType<typeof setTimeout>
    let closed = false
    const stop = () => {
      closed = true
      clearTimeout(timeout)
      worker?.terminate()
    }
    const finish = (reply: StudyReply<Result>) => {
      if (closed) return
      stop()
      setDone({ input, reply })
    }
    const fail = () => finish({ error: `Could not run the ${task} calculation. Try again or reload this page.` })
    const debounce = setTimeout(() => {
      try {
        worker = createWorker()
        worker.onmessage = ({ data }: MessageEvent<StudyReply<Result>>) => finish(data)
        worker.onerror = fail
        worker.onmessageerror = fail
        timeout = setTimeout(() => finish({ error: `The ${task} calculation timed out. Try a smaller site.` }), 12000)
        worker.postMessage(input)
      } catch {
        fail()
      }
    }, 150)
    return () => {
      clearTimeout(debounce)
      stop()
    }
  }, [input, createWorker, task])
  return done && done.input === input ? done.reply : null
}
