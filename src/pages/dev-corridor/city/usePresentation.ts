import { useEffect, useRef, useState } from 'react'
import { useMediaQuery } from '@/hooks/useMediaQuery'

type Mode = 'map' | 'still' | 'orbit'
const stationary = (m: Mode) => (m === 'orbit' ? 'still' : m)

/** A shared presentation starts still. Motion is local and opt-in, including on a shared link. */
export function usePresentation(poster: boolean) {
  const [mode, setMode] = useState<Mode>(poster ? 'still' : 'map')
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const orbit = mode === 'orbit' && !reduced
  const active = mode !== 'map'
  const menu = useRef<HTMLButtonElement>(null)
  const controls = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)

  function toggle() {
    if (!active) {
      const from = document.activeElement
      returnTo.current = from instanceof HTMLElement && from.closest('.city') ? from : menu.current
    }
    setMode(active ? 'map' : 'still')
  }

  // The toolbar disappears in presentation mode. A shared presentation has no earlier focus.
  useEffect(() => {
    if (active) {
      returnTo.current ??= menu.current
      controls.current?.focus({ preventScroll: true })
    } else if (returnTo.current) {
      const target = returnTo.current
      returnTo.current = null
      if (document.activeElement?.closest('[role="dialog"]')) return
      if (target.isConnected) target.focus({ preventScroll: true })
      if (document.activeElement !== target) menu.current?.focus({ preventScroll: true })
    }
  }, [active])

  useEffect(() => {
    if (mode !== 'orbit') return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const interrupt = () => {
      if (preference.matches || document.hidden) setMode(stationary)
    }
    preference.addEventListener('change', interrupt)
    document.addEventListener('visibilitychange', interrupt)
    return () => {
      preference.removeEventListener('change', interrupt)
      document.removeEventListener('visibilitychange', interrupt)
    }
  }, [mode])

  return {
    menu,
    controls,
    active,
    toggle,
    orbit,
    reduced,
    pause: () => setMode(stationary),
    spin: () => setMode(orbit ? 'still' : 'orbit'),
  }
}
