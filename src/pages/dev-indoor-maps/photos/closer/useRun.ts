/** The time of a short movement, from 0 to 1. Someone who asked their system for less movement sees only its end. */
import { useCallback, useEffect, useRef, useState } from 'react'

const smooth = (t: number) => t * t * (3 - 2 * t)

export function useRun(ms: number) {
  /** How far it is, while it runs. */
  const [share, setShare] = useState<number>()
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const start = useCallback(() => {
    cancelAnimationFrame(frame.current)
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    let from: number | undefined
    const step = (now: number) => {
      from ??= now
      const at = (now - from) / ms
      setShare(at < 1 ? smooth(at) : undefined)
      if (at < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }, [ms])
  return { share, start }
}
