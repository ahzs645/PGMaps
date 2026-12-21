import { useMemo } from 'react'
import { useAtomValue } from '@effect/atom-react'
import type { Workspace } from '../block-planning/store'
import { withFacts, type BlockFacts } from './auto/facts'
import { gatheredAtom } from './state/web'

const none: BlockFacts[] = []
/** What is known of the project's blocks: read on an earlier visit, or since this one began. */
export function useFacts(workspace: Workspace | undefined) {
  const kept = workspace?.facts ?? none
  const gathered = useAtomValue(gatheredAtom)
  return useMemo(() => gathered.reduceRight((all, f) => withFacts(all, f), kept), [kept, gathered])
}
