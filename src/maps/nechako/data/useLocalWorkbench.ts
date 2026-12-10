import type { LocalWorkbenchKind } from './localWorkbench'
import { useLocalWorkbenchList } from '../state/web'

/**
 * One kind of this device's local workbench, or every record, kept in step with its writes. Every
 * panel reading a kind shares one list (`state/localWorkbench.ts`); `reload` lists it again for all.
 */
export function useLocalWorkbenchRecords(kind?: LocalWorkbenchKind) {
  return useLocalWorkbenchList(kind)
}
