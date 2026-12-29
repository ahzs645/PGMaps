import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'

export interface LiveClock {
  /** Seconds since the start, right now. For drawing, not for rendering. */
  now: () => number
  /** The same a few times a second, for words. */
  shown: number
  running: boolean
  speed: number
  run: (running: boolean) => void
  setSpeed: (speed: number) => void
  seek: (seconds: number) => void
}

/** A clock that runs at a chosen speed while something on the page goes by it. */
export function useLiveClock(active: boolean, startSpeed: number): LiveClock {
  const [running, setRunning] = useState(
    () => typeof window === 'undefined' || !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const [speed, setPace] = useState(startSpeed)
  const [shown, setShown] = useState(0)
  /** Seconds at the moment `since`, and the pace from then on. */
  const base = useRef({ at: 0, since: 0, pace: 0 })
  const now = useCallback(() => {
    const { at, since, pace } = base.current
    return at + (pace && ((performance.now() - since) / 1000) * pace)
  }, [])
  const going = active && running
  const settle = useEffectEvent((pace: number) => {
    base.current = { at: now(), since: performance.now(), pace }
  })
  useEffect(() => {
    settle(going ? speed : 0)
    if (!going) return
    const timer = setInterval(() => setShown(now()), 250)
    return () => clearInterval(timer)
  }, [going, speed, now])
  const seek = useCallback((seconds: number) => {
    base.current = { ...base.current, at: seconds, since: performance.now() }
    setShown(seconds)
  }, [])
  return useMemo(
    () => ({ now, shown, running, speed, run: setRunning, setSpeed: setPace, seek }),
    [now, shown, running, speed, seek],
  )
}
