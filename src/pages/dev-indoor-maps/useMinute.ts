import { useEffect, useState } from 'react'

/** The time, kept to the minute while something on the page goes by it. */
export function useMinute(active: boolean): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!active) return
    // Class changes and doors follow wall-clock minutes, even after a background tab wakes up.
    let timer: ReturnType<typeof setTimeout>
    const tick = () => {
      clearTimeout(timer)
      setNow(new Date())
      timer = setTimeout(tick, 60_000 - (Date.now() % 60_000))
    }
    timer = setTimeout(tick, 0)
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', tick)
    }
  }, [active])
  return now
}
