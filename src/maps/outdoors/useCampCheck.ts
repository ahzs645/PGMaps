import { useEffect, useRef, useState } from 'react'
import { checkCampSpot, type CampCheck } from './camping'

/** This visit's answers, so opening a camp again shows what was read without asking again. */
const read = new Map<string, CampCheck>()

/**
 * The public records about one camp, for the web planner and Field. Nothing is asked until `run`,
 * because the question sends the spot to DataBC.
 */
export function useCampCheck(lng: number, lat: number) {
  const key = lng + ',' + lat
  const [state, setState] = useState<{ key: string; check?: CampCheck; busy?: boolean }>({ key })
  const asking = useRef<AbortController>(undefined)
  useEffect(() => () => asking.current?.abort(), [key])
  const current = state.key === key ? state : { key }
  return {
    check: current.check ?? read.get(key),
    busy: current.busy === true,
    async run() {
      asking.current?.abort()
      const control = new AbortController()
      asking.current = control
      setState({ key, busy: true })
      try {
        const check = await checkCampSpot([lng, lat], {
          fetch: (url, init) => fetch(url, init),
          signal: control.signal,
        })
        read.set(key, check)
        setState({ key, check })
      } catch (error) {
        // A failed record is part of the answer; only leaving the camp ends the check early.
        if (!control.signal.aborted) {
          setState({ key })
          throw error
        }
      }
    },
  }
}
