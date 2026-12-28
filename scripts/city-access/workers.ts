import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Season, ServiceTimes } from '../../src/lib/cityAccess/types'
import type { CityConfig } from './inputs'
import { cityModel, type Assumed } from './model'

type Job = { season: Season } | { assumed: Assumed }
type Orders = ReturnType<ReturnType<typeof cityModel>['orders']>

/** A worker does not take on the TypeScript loader of the thread that starts it. */
const START = `import('tsx/esm/api').then(({ register }) => { register(); return import('${import.meta.url}') })`

/** Answers the jobs on every core, each worker reading the city for itself, in the order asked. */
function answers<T>(config: CityConfig, jobs: Job[]): Promise<T[]> {
  const results = new Array<T>(jobs.length)
  let next = 0
  const workers = Math.min(availableParallelism(), 4, jobs.length)
  const work = () =>
    new Promise<void>((done, fail) => {
      const worker = new Worker(START, { eval: true, workerData: config })
      const give = () => {
        if (next < jobs.length) worker.postMessage({ index: next, job: jobs[next++] })
        else void worker.terminate().then(() => done())
      }
      worker.on('message', ({ index, result }: { index: number; result: T }) => {
        results[index] = result
        give()
      })
      worker.on('error', fail)
      give()
    })
  return Promise.all(Array.from({ length: workers }, work)).then(() => results)
}

/** The times in each season and the orders for each set of assumptions. */
export async function workOut(config: CityConfig, seasons: readonly Season[], assumed: Assumed[]) {
  const all = await answers<ServiceTimes[] | Orders>(config, [
    ...seasons.map((season) => ({ season })),
    ...assumed.map((one) => ({ assumed: one })),
  ])
  return {
    times: all.slice(0, seasons.length) as ServiceTimes[][],
    orders: all.slice(seasons.length) as Orders[],
  }
}

if (!isMainThread) {
  const model = cityModel(workerData as CityConfig)
  parentPort!.on('message', ({ index, job }: { index: number; job: Job }) => {
    const result = 'season' in job ? model.timesIn(job.season) : model.orders(job.assumed)
    parentPort!.postMessage({ index, result })
  })
}
