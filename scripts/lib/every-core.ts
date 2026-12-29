import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'

/**
 * Answers the jobs on every core, in the order asked. `module` is the worker's own file: it reads `workerData` once, then
 * answers each `{ index, job }` message with `{ index, result }`.
 */
export function onEveryCore<Job, Result>(
  module: string,
  workerData: unknown,
  jobs: Job[],
  { most = 4, onDone }: { most?: number; onDone?: (done: number) => void } = {},
): Promise<Result[]> {
  // A worker does not take on the TypeScript loader of the thread that starts it.
  const start = `import('tsx/esm/api').then(({ register }) => { register(); return import('${module}') })`
  const results = new Array<Result>(jobs.length)
  let [next, done] = [0, 0]
  const work = () =>
    new Promise<void>((finish, fail) => {
      const worker = new Worker(start, { eval: true, workerData })
      const give = () => {
        if (next < jobs.length) worker.postMessage({ index: next, job: jobs[next++] })
        else void worker.terminate().then(() => finish())
      }
      worker.on('message', ({ index, result }: { index: number; result: Result }) => {
        results[index] = result
        onDone?.(++done)
        give()
      })
      worker.on('error', fail)
      give()
    })
  const workers = Math.min(availableParallelism(), most, jobs.length)
  return Promise.all(Array.from({ length: workers }, work)).then(() => results)
}
