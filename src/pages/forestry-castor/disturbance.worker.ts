/// <reference lib="webworker" />
import {
  castorDisturbanceReport,
  type DisturbanceReport,
  type DisturbanceReportOptions,
  type DisturbanceRun,
} from '@/features/forestry-castor/disturbanceReport'

export interface DisturbanceRequest {
  id: number
  run: DisturbanceRun
  options: DisturbanceReportOptions
}
export type DisturbanceResponse =
  | { id: number; type: 'complete'; report: DisturbanceReport; elapsedMs: number }
  | { id: number; type: 'error'; message: string }

const scope = globalThis as unknown as DedicatedWorkerGlobalScope

scope.onmessage = (event: MessageEvent<DisturbanceRequest>) => {
  const { id, run, options } = event.data
  try {
    const started = performance.now()
    const report = castorDisturbanceReport(run, options)
    scope.postMessage({
      id,
      type: 'complete',
      report,
      elapsedMs: performance.now() - started,
    } satisfies DisturbanceResponse)
  } catch (cause: unknown) {
    const message = cause instanceof Error ? cause.message : 'The disturbance calculation failed.'
    scope.postMessage({ id, type: 'error', message } satisfies DisturbanceResponse)
  }
}
