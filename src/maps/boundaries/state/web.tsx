/**
 * The boundary explorer's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**).
 * Keep the `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal.
 */
import type { ReactNode } from 'react'
import { ToolState } from '@/lib/state/web/ToolState'
import type { WorkerStarter } from '@/lib/state/worker'
import { searchWorkerAtom } from './search'

const searchWorker: WorkerStarter = {
  start: () => new Worker(new URL('../boundarySearch.worker.ts', import.meta.url), { type: 'module' }),
}

const browserBindings = [[searchWorkerAtom, searchWorker]] as const

export function BoundariesState({ children }: { children: ReactNode }) {
  return <ToolState initialValues={browserBindings}>{children}</ToolState>
}
