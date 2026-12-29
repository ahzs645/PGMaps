import { isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { ServiceTimes } from '../../src/lib/cityAccess/types'
import { onEveryCore } from '../lib/every-core'
import type { CityConfig } from './inputs'
import { cityModel, type Assumed, type Pace } from './model'

type Job = { jobsAt: Pace } | { pace: Pace } | { assumed: Assumed }
/** By limit, by the ways that count, by block. */
type Jobs = number[][][]
type Orders = ReturnType<ReturnType<typeof cityModel>['orders']>

/** The times and the jobs in reach at each pace, and the orders for each set of assumptions. */
export async function workOut(config: CityConfig, paces: Pace[], assumed: Assumed[]) {
  const all = await onEveryCore<Job, Jobs | ServiceTimes[] | Orders>(import.meta.url, config, [
    // The slowest first, so no core is left with one at the end.
    ...paces.map((pace) => ({ jobsAt: pace })),
    ...paces.map((pace) => ({ pace })),
    ...assumed.map((one) => ({ assumed: one })),
  ])
  return {
    jobs: all.slice(0, paces.length) as Jobs[],
    times: all.slice(paces.length, 2 * paces.length) as ServiceTimes[][],
    orders: all.slice(2 * paces.length) as Orders[],
  }
}

if (!isMainThread) {
  const model = cityModel(workerData as CityConfig)
  parentPort!.on('message', ({ index, job }: { index: number; job: Job }) => {
    const result =
      'jobsAt' in job ? model.jobsIn(job.jobsAt) : 'pace' in job ? model.timesIn(job.pace) : model.orders(job.assumed)
    parentPort!.postMessage({ index, result })
  })
}
