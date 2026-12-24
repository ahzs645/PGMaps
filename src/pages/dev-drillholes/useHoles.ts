import { useMemo, useState } from 'react'
import { checkHole } from '@/lib/drillholes/checks'
import { frameOf } from '@/lib/drillholes/geometry'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { readHole, type Site } from '@/lib/drillholes/sites'
import { ROCK, type Paint } from './paints'
import { createPointing } from './pointing'
import type { Mark } from './Underground'
import { useGround } from './useGround'
import { useRockColors } from './useRockColors'

/** The open hole with the rest of its report, and what its panes share: the metal, the colours, the ground and the marked depth. */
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
  const reported = useMemo(() => holes.map((each) => each.site), [holes])
  const ground = useGround(reported)
  const findings = useMemo(() => {
    if (!hole) return []
    const { elevation, lon, lat } = hole.site
    const height = ground?.heightAt(lon, lat) ?? null
    const above =
      ground && elevation !== null && height !== null
        ? elevation - height - frameOf(reported, ground.heightAt).shift
        : null
    return checkHole(hole.site, hole, sites, above)
  }, [hole, sites, ground, reported])
  // Kept from one hole to the next, so a report can be read for one metal.
  const [metal, setMetal] = useState<number | null>(null)
  const [paint, setPaint] = useState<Paint>(ROCK)
  const [mark, setMark] = useState<Mark | null>(null)
  const [pointing] = useState(createPointing)
  return {
    holes,
    hole,
    pointing,
    findings,
    ground,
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
