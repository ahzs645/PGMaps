import { useEffect, useRef } from 'react'
import type { Storey } from './indoorLevels'
import { ARRIVE_AFTER } from './stepCamera'

/** Show the landing once after boarding. A manual choice on either client takes priority and keeps the step. */
export function useLanding(step: { to?: Storey } | undefined, show: (level: Storey) => void, reframe = 0) {
  const latest = useRef(show)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => {
    latest.current = show
  })
  useEffect(() => {
    const floor = step?.to
    if (!floor) return
    timer.current = setTimeout(() => latest.current(floor), ARRIVE_AFTER)
    return () => clearTimeout(timer.current)
  }, [step, reframe])
  return (level: Storey) => {
    clearTimeout(timer.current)
    show(level)
  }
}
