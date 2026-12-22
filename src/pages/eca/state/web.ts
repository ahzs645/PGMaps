import type { WorkerStarter } from '@/lib/state/worker'
export const historyWorker: WorkerStarter = {
  start: () => new Worker(new URL('../history.worker.ts', import.meta.url), { type: 'module' }),
}
export const groundWorker: WorkerStarter = {
  start: () => new Worker(new URL('../ground.worker.ts', import.meta.url), { type: 'module' }),
}
