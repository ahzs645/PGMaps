import { useEffect, useState } from 'react'
import { DAY, type Minutes } from './simulate'

const STEP = 5
/** The page's own time of day, five minutes at a time. It starts where the scenario does, whatever the real one is. */
export function useDayPlayback(active: boolean, start: Minutes) {
  const [at, setAt] = useState(start)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!active || !playing) return
    const timer = setInterval(() => setAt((now) => (now + STEP > DAY.to ? DAY.from : now + STEP)), 400)
    return () => clearInterval(timer)
  }, [active, playing])
  return { at, setAt, playing, setPlaying }
}
