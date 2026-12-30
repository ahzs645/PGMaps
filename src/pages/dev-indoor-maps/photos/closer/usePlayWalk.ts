/** Goes through the photos of a walk by itself, from the open one on. */
import { useEffect, useEffectEvent, useState } from 'react'

export const SPEEDS = [1, 2, 4, 8] as const
export type Speed = (typeof SPEEDS)[number]
/** Milliseconds that each photo stays, at the first speed and at any above it. The highest also pass some photos over. */
const STAYS = [900, 450]

/** The photo to open next. */
export const nextOn = (ids: readonly string[], at: number, speed: Speed) =>
  ids[Math.min(ids.length - 1, at + Math.max(1, speed / 2))]

export function usePlayWalk(ids: readonly string[], open: string | undefined, onOpen: (id: string) => void) {
  const [speed, setSpeed] = useState<Speed>(1)
  const [asked, setAsked] = useState(false)
  const at = open === undefined ? -1 : ids.indexOf(open)
  const playing = asked && at >= 0 && at < ids.length - 1
  // At the last photo it is over, and does not begin by itself when another one is opened.
  if (asked && !playing) setAsked(false)
  const goOn = useEffectEvent(() => onOpen(nextOn(ids, at, speed)))
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(goOn, STAYS[speed > 1 ? 1 : 0])
    return () => window.clearInterval(timer)
  }, [playing, speed])
  return {
    playing,
    speed,
    setSpeed,
    /** At its end there is nothing left to play. */
    ended: at === ids.length - 1,
    stop: () => setAsked(false),
    toggle: () => setAsked(!playing),
  }
}
export type PlayWalk = ReturnType<typeof usePlayWalk>
