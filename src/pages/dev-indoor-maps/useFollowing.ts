import { useEffect } from 'react'

/** Hides the site's floating toolbar, as the full-screen dialogs do. */
const hideToolbar = (hidden: boolean) =>
  window.dispatchEvent(new CustomEvent('pgmaps:mobile-toolbar-visibility', { detail: { hidden } }))

/**
 * While steps are followed on a phone: the toolbar makes room for the map, and the screen stays on. A browser that
 * cannot keep it on (or will not, on a low battery) dims it as usual.
 */
export function useFollowing(on: boolean) {
  useEffect(() => {
    if (!on) return
    let over = false
    let lock: WakeLockSentinel | undefined
    const keep = async () => {
      // The browser lets go of the lock whenever the page is hidden.
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      const held = await navigator.wakeLock.request('screen').catch(() => undefined)
      if (over) void held?.release()
      else lock = held
    }
    hideToolbar(true)
    void keep()
    document.addEventListener('visibilitychange', keep)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', keep)
      void lock?.release()
      hideToolbar(false)
    }
  }, [on])
}
