import { useEffect, useState } from 'react'
import type { RunReply, RunRequest, RunResults } from '@/lib/goldflow/runs.worker'

const WAIT_MS = 250

export interface Done<R extends RunRequest> {
  request: R
  result: RunResults[R['kind']]
}

/**
 * Runs a request in a worker whenever it changes. The last answer stays, with the request it answers, until the next
 * one is in: `useWorkerCalculation` clears it, which would blank every pane at each change of a setting.
 */
export function useRun<R extends RunRequest>(request: R | null) {
  const [done, setDone] = useState<Done<R> | null>(null)
  const [failed, setFailed] = useState<{ request: R; reason: string } | null>(null)
  useEffect(() => {
    if (!request) return
    let worker: Worker | null = null
    const fail = (reason: string) => setFailed({ request, reason })
    const wait = window.setTimeout(() => {
      worker = new Worker(new URL('../../lib/goldflow/runs.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<RunReply>) => {
        if ('error' in data) fail(data.error)
        else setDone({ request, result: data.result as RunResults[R['kind']] })
        worker?.terminate()
      }
      worker.onerror = () => fail('The run stopped unexpectedly.')
      worker.postMessage(request)
    }, WAIT_MS)
    return () => {
      window.clearTimeout(wait)
      worker?.terminate()
    }
  }, [request])
  const error = failed && failed.request === request ? failed.reason : null
  return { done: request ? done : null, error, busy: !!request && done?.request !== request && !error }
}
