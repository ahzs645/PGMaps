import { useCallback } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { useRead } from '@/lib/state/web/hooks'
import type { AccessList, AccessRules } from './accessFiles'
import { climbKey } from './climbs'
import { doorKey } from './doorPlaces'
import { accessAtom, accessToolAtom, type AccessTool } from './state/access'

/** Chooses something on the map and in the panel. `show` also brings it into view. */
export function useChooseAccess() {
  const setTool = useAtomSet(accessToolAtom)
  return useCallback(
    ({ show, ...next }: Partial<Omit<AccessTool, 'show'>> & { show?: true }) =>
      setTool((now) => ({
        ...now,
        said: undefined,
        ...next,
        // Something else that is chosen ends the choosing of several.
        ...('chosen' in next && !('picks' in next) && { picks: undefined }),
        press: next.press,
        show: (now.show ?? 0) + (show ? 1 : 0),
      })),
    [setTool],
  )
}

/** What the tool calls an item of one of the lists. */
function chosenOf({ doors, outages }: Pick<AccessRules, 'doors' | 'outages'>, list: AccessList, id: string) {
  const door = list === 'doors' && doors.find((d) => d.id === id)
  const outage = list === 'outages' && outages.find((o) => o.id === id)
  return door ? doorKey(door.at) : outage ? climbKey(outage.at) : id
}

/** Opens an item of one of the lists, wherever it is chosen from. */
export function useOpenAccess() {
  const { data: desk } = useRead(accessAtom)
  const choose = useChooseAccess()
  return (list: AccessList, id: string) => {
    if (desk) choose({ part: list, draw: undefined, chosen: chosenOf(desk.rules, list, id), show: true })
  }
}

/** The same for what was tapped on the map: `door:` or `out:` and the rule's id. */
export function useTapAccess() {
  const choose = useChooseAccess()
  return (rules: Pick<AccessRules, 'doors'> & { outages?: AccessRules['outages'] }, id: string) => {
    const [kind, ...rest] = id.split(':')
    const list = kind === 'out' ? 'outages' : 'doors'
    const { doors, outages = [] } = rules
    choose({ part: list, draw: undefined, chosen: chosenOf({ doors, outages }, list, rest.join(':')) })
  }
}
