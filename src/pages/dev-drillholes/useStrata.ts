import { useMemo, useState } from 'react'
import { dictionaryOf, entryOf, matchLog, tally, type Match } from '@/lib/drillholes/formations'
import { unitAt, unitsOf, type MappedUnit } from '@/lib/drillholes/mapped'
import type { HoleData, Site } from '@/lib/drillholes/sites'
import { useMapped, type Mapped } from './useMapped'

/** What the layers are made of: the logs' own names, the units they match, or formations in deep oil and gas wells. */
export type Naming = 'logs' | 'formations' | 'deep'

export interface Strata {
  on: boolean
  setOn: (on: boolean) => void
  naming: Naming
  setNaming: (naming: Naming) => void
  /** The Province's map round the holes; read once layers are asked for. */
  mapped: Mapped | 'failed' | null
  /** Each hole's stretches with their units, in its log's order. Null unless asked for and read. */
  matches: ReadonlyMap<string, readonly (Match | null)[]> | null
  /** Metres matched, by how sure. */
  sums: ReturnType<typeof tally> | null
  /** The rock mapped at a hole. */
  unitUnder: (site: Site) => MappedUnit | null
}

/** What the layers of a set of holes are, shared by the 3D view and the log. */
export function useStrata(
  holes: readonly (HoleData & { site: Site })[],
  sites: readonly Site[],
  set: string | null,
  located: boolean,
): Strata {
  const [chosen, setChosen] = useState<{ set: string | null; on: boolean; naming: Naming }>({
    set,
    on: false,
    naming: 'logs',
  })
  const { on, naming } = chosen.set === set ? chosen : { on: false, naming: 'logs' as const }
  const mapped = useMapped(on && located ? sites : null)
  const outlines = mapped !== null && mapped !== 'failed' ? mapped.units : null
  const matches = useMemo(() => {
    if (!on || naming !== 'formations' || !outlines) return null
    const units = dictionaryOf(unitsOf(outlines))
    return new Map(
      holes.map(({ site, log }) => [site.id, matchLog(log, entryOf(units, unitAt(outlines, site)), units)]),
    )
  }, [on, naming, outlines, holes])
  const sums = useMemo(
    () => matches && tally(holes.map(({ site, log }) => ({ log, matches: matches.get(site.id)! }))),
    [matches, holes],
  )
  return {
    on,
    setOn: (next) => setChosen({ set, on: next, naming }),
    naming,
    setNaming: (next) => setChosen({ set, on, naming: next }),
    mapped,
    matches,
    sums,
    unitUnder: (site) => (outlines ? unitAt(outlines, site) : null),
  }
}
