import { useMemo } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import type { Walking } from './walking'
import { areasAt, areaState, timedRules, type OutOfService } from './campusRules'
import { withClosures } from './closureLink'
import { entranceSpots } from './doorPlaces'
import { entranceCandidates } from './entrances'
import { isFenced } from './fencePieces'
import { readCampusTime } from './openHours'
import { needsNetwork, shutPlaces } from './shutPlaces'
import { accessPlacesAtom, accessPlacesIdle, accessPreviewAtom, accessPreviewIdle, siteRulesAtom } from './state/access'
import { useMinute } from './useMinute'

/** The rules the page goes by, with the editor's unsaved ones while it is open, and what they shut at a time. */
export function useCampusRules({
  editing,
  leaving,
  closed,
  network,
}: {
  editing: boolean
  /** When the trip starts, in campus time. Now if it is not said. */
  leaving?: string
  /** What the link the page was opened by says is closed. The editor shows only the campus's own. */
  closed?: OutOfService['at'][]
  network: Walking
}) {
  const site = useAtomValue(siteRulesAtom)
  const { data: draft } = useRead(editing ? accessPreviewAtom : accessPreviewIdle)
  const own = draft?.rules ?? site
  const rules = useMemo(() => withClosures(own, editing ? undefined : closed), [own, editing, closed])
  const timed = timedRules(rules)
  const now = useMinute(timed)
  const at = useMemo(() => (leaving && readCampusTime(leaving)) || now, [leaving, now])
  const { data: places } = useRead(needsNetwork(rules) ? accessPlacesAtom : accessPlacesIdle)
  const entrances = useMemo(
    () => new Map(entranceSpots(entranceCandidates(network)).map((spot) => [spot.key, spot])),
    [network],
  )
  // A fence shows what it closes. The others are drawn over the map.
  const areas = useMemo(() => areasAt(rules, at).filter((area) => !area.fence), [rules, at])
  const fences = useMemo(() => rules.areas.filter(isFenced).filter((area) => areaState(area, at).on), [rules, at])
  const shut = useMemo(
    () => shutPlaces(rules, at, { spots: places?.spots ?? entrances, climbs: places?.climbs }),
    [rules, at, places, entrances],
  )
  return { rules, campusRules: own, timed, areas, fences, shut }
}
