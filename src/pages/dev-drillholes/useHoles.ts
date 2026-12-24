import { useMemo, useState } from 'react'
import { checkHole } from '@/lib/drillholes/checks'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { readHole, type Site } from '@/lib/drillholes/sites'
import type { Paint } from './paints'
import type { Mark } from './Underground'

/** The open hole with the rest of its report, and what its panes share: the metal, the colours and the marked depth. */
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
  const hole = holes.find((each) => each.site.id === site?.id) ?? null
  const findings = useMemo(() => (hole ? checkHole(hole.site, hole, sites) : []), [hole, sites])
  // Kept from one hole to the next, so a report can be read for one metal.
  const [metal, setMetal] = useState<number | null>(null)
  const [paint, setPaint] = useState<Paint>('rock')
  const [mark, setMark] = useState<Mark | null>(null)
  return {
    holes,
    hole,
    findings,
    metal,
    paint,
    mark: mark && mark.id === site?.id ? mark : null,
    chooseMetal: (next: number) => {
      setMetal(next)
      if (paint !== 'rock') setPaint(next)
    },
    choosePaint: (next: Paint) => {
      setPaint(next)
      if (next !== 'rock') setMetal(next)
    },
    /** A depth in any hole of the report; pressing another hole opens it. */
    pick: (id: string, depth: number) => {
      setMark({ id, depth })
      if (id !== site?.id) onSelect(id)
    },
  }
}
