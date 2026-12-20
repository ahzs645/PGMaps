/**
 * The page's side of `vca.worker.ts`: one worker per run, ended when the run is aborted (the cost
 * distance and the interpolation cannot be interrupted part way). Browser only.
 */
import type { VcaWorkerAnswer, VcaWorkerRequest } from './vca.worker'

export type VcaRunResult = Extract<VcaWorkerAnswer, { rgba: Uint8ClampedArray }>

export function runValleyConfinement(
  request: Omit<VcaWorkerRequest, 'id'>,
  signal: AbortSignal,
  onStage?: (stage: string) => void,
): Promise<VcaRunResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./vca.worker.ts', import.meta.url), { type: 'module' })
    const end = () => worker.terminate()
    signal.addEventListener(
      'abort',
      () => {
        end()
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
    worker.onmessage = ({ data }: MessageEvent<VcaWorkerAnswer>) => {
      if ('stage' in data) return onStage?.(data.stage)
      end()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data)
    }
    worker.onerror = (event) => {
      end()
      reject(new Error(event.message || 'The delineation worker failed.'))
    }
    worker.postMessage({ ...request, id: 1 } satisfies VcaWorkerRequest)
  })
}
