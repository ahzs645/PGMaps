import { useEffect, useState } from 'react'

/** The time, kept to the minute while something on the page goes by it. */
export function useMinute(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [active])
  return now
}
