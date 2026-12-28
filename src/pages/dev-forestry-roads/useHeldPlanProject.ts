import { useEffect, useState } from 'react'
import type { PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { roadSiteMatches } from './planBlockSite'
import { readProject, type LibraryEntry } from './projectLibrary'

/** Read whole to compare its site, so only the likeliest few are opened. */
const MOST = 8

/** The newest saved project started on this same block, schedule and year. */
export async function findHeldPlanProject(
  block: PlanBlock,
  library: readonly LibraryEntry[],
  read: (id: string) => Promise<{ context: Parameters<typeof roadSiteMatches>[1] } | undefined> = readProject,
) {
  const named = `${block.name} · ${block.year} · ${block.schedule}`
  const newest = [...library].sort((a, b) => b.updatedAt - a.updatedAt)
  // A project keeps the name it started with unless someone renamed it, so those come first.
  const likely = [
    ...newest.filter((e) => e.name.startsWith(named)),
    ...newest.filter((e) => !e.name.startsWith(named) && e.blocks),
  ]
  for (const entry of likely.slice(0, MOST)) {
    const project = await read(entry.id).catch(() => undefined)
    if (project && roadSiteMatches(block, project.context)) return entry
  }
  return null
}

/**
 * Whether opening the designer may start this block's project by itself. Not once the library names the block:
 * a new year or outline would then open an empty project in place of the road already drawn.
 */
export const startsItself = (block: PlanBlock, library: readonly LibraryEntry[]) =>
  !library.some((e) => e.name.startsWith(`${block.name} · `))

export function useHeldPlanProject(block: PlanBlock | undefined, library: readonly LibraryEntry[], ready: boolean) {
  const [held, setHeld] = useState<{ block: PlanBlock; entry: LibraryEntry | null } | null>(null)
  useEffect(() => {
    if (!block || !ready || held?.block.geometry === block.geometry) return
    let live = true
    void findHeldPlanProject(block, library).then((entry) => live && setHeld({ block, entry }))
    return () => {
      live = false
    }
  }, [block, library, ready, held])
  return held?.block.geometry === block?.geometry ? held?.entry : undefined
}
