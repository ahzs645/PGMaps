import { useEffect, useState } from 'react'

/** The time, kept to the minute while something on the page goes by it. */
export function useMinute(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    // A closed panel can be reopened long after the last tick.
    const tick = () => setNow(new Date())
    const first = setTimeout(tick, 0)
    const timer = setInterval(tick, 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [active])
  return now
}
