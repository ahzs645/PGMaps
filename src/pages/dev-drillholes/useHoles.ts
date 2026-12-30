import { useMemo, useState } from 'react'
import { checkHole, footingOf, isDoubtful } from '@/lib/drillholes/checks'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { readHole, type HoleData, type Site } from '@/lib/drillholes/sites'
import { ROCK, type Paint } from './paints'
import { createPointing } from './pointing'
import type { Mark } from './Underground'
import { useGround } from './useGround'
import { useRockColors } from './useRockColors'
import { useStrata } from './useStrata'

type Hole = HoleData & { site: Site }

/** The open hole of a data package with the rest of its report. */
export function useHoles(
  data: DrillholePackage,
  sites: readonly Site[],
  site: Site | null,
  onSelect: (id: string) => void,
) {
  const report = site?.view === 'holes' ? site.report : null
  const holes = useMemo(
    () =>
      report === null
        ? []
        : sites
            .filter((other) => other.view === 'holes' && other.report === report)
            .map((other) => ({ site: other, ...readHole(data, other) })),
    [data, sites, report],
  )
  return { holes, ...useHoleSet(holes, sites, site, onSelect, report) }
}

const NOWHERE: readonly Site[] = []

/**
 * What the panes of holes read together share: the metal, the colours, the ground and the marked depth. `set` names
 * the holes, such as their report. `located` is false for holes that are nowhere real, which have no ground to read.
 */
export function useHoleSet<H extends Hole>(
  holes: readonly H[],
  sites: readonly Site[],
  site: Site | null,
  onSelect: (id: string) => void,
  set: string | null,
  located = true,
) {
  const reported = useMemo(() => holes.map((each) => each.site), [holes])
  const ground = useGround(located ? reported : NOWHERE)
  const hole = holes.find((each) => each.site.id === site?.id) ?? null
  const footing = useMemo(() => (ground ? footingOf(reported, ground.heightAt) : null), [reported, ground])
  const [chosen, setChosen] = useState<{ set: string | null; onGround: boolean } | null>(null)
  // Off unless the mistake in the elevations is known: elsewhere the hole's place may be what is wrong.
  const onGround = !!footing && (chosen?.set === set ? chosen.onGround : footing.factor !== 1)
  const findings = useMemo(
    () => (hole ? checkHole(hole.site, hole, sites, footing, onGround) : []),
    [hole, sites, footing, onGround],
  )
  // Kept from one hole to the next, so a report can be read for one metal.
  const [metal, setMetal] = useState<number | null>(null)
  const [paint, setPaint] = useState<Paint>(ROCK)
  const [mark, setMark] = useState<Mark | null>(null)
  const [pointing] = useState(createPointing)
  const strata = useStrata(holes, reported, set, located)
  return {
    hole,
    strata,
    pointing,
    findings,
    ground,
    /** Whether 3D starts the holes from the ground, not their recorded elevations; null where there is no reason to. */
    onGround: footing && isDoubtful(footing, reported) ? onGround : null,
    chooseOnGround: (next: boolean) => setChosen({ set, onGround: next }),
    metal,
    paint,
    rocks: useRockColors(),
    mark: mark && mark.id === site?.id ? mark : null,
    chooseMetal: (next: number) => {
      setMetal(next)
      if (paint.metal !== null) setPaint({ ...paint, metal: next })
    },
    choosePaint: (next: Paint) => {
      setPaint(next)
      if (next.metal !== null) setMetal(next.metal)
    },
    /** A depth in any hole of the report; pressing another hole opens it. */
    pick: (id: string, depth: number) => {
      setMark({ id, depth })
      if (id !== site?.id) onSelect(id)
    },
  }
}
