/**
 * Fake workers for the planner's state tests (`docs/state-atoms.md`, **Tests**): each start is
 * recorded with what it was sent and whether it was terminated, and answers only when the test says.
 */
import type { WorkerHandle } from '@/lib/state/worker'

export interface FakeWorker {
  sent: unknown[]
  terminated: boolean
  answer: (data: unknown) => void
  fail: (message: string) => void
}

export function fakeWorkers() {
  const made: FakeWorker[] = []
  const start = (): WorkerHandle => {
    const handle: WorkerHandle = {
      onmessage: null,
      onerror: null,
      postMessage: (message) => void entry.sent.push(message),
      terminate: () => {
        entry.terminated = true
      },
    }
    const entry: FakeWorker = {
      sent: [],
      terminated: false,
      answer: (data) => handle.onmessage?.({ data }),
      fail: (message) => handle.onerror?.({ message }),
    }
    made.push(entry)
    return handle
  }
  return { made, start }
}

/** Lets pending effects and microtasks run. */
export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
