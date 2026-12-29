import { isMainThread, parentPort, workerData } from 'node:worker_threads'
import type { ServiceTimes } from '../../src/lib/cityAccess/types'
import { onEveryCore } from '../lib/every-core'
import type { CityConfig } from './inputs'
import { cityModel, type Assumed, type Pace } from './model'

type Job = { pace: Pace } | { assumed: Assumed }
type Orders = ReturnType<ReturnType<typeof cityModel>['orders']>

/** The times at each pace and the orders for each set of assumptions. */
export async function workOut(config: CityConfig, paces: Pace[], assumed: Assumed[]) {
  const all = await onEveryCore<Job, ServiceTimes[] | Orders>(import.meta.url, config, [
    ...paces.map((pace) => ({ pace })),
    ...assumed.map((one) => ({ assumed: one })),
  ])
  return {
    times: all.slice(0, paces.length) as ServiceTimes[][],
    orders: all.slice(paces.length) as Orders[],
  }
}

if (!isMainThread) {
  const model = cityModel(workerData as CityConfig)
  parentPort!.on('message', ({ index, job }: { index: number; job: Job }) => {
    const result = 'pace' in job ? model.timesIn(job.pace) : model.orders(job.assumed)
    parentPort!.postMessage({ index, result })
  })
}
