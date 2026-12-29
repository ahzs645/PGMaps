import { useEffect, useLayoutEffect } from 'react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import { useSectionUrl as useToolkitSectionUrl } from '@pgmaps/geo-toolkit/stories/components/useSectionUrl'

export function useSectionUrl(scrollRoot: ReadonlyRef<HTMLDivElement>, enabled: boolean, chapters: string[]) {
  // The app header makes the reading area shorter than 100dvh. Seed the
  // toolkit's viewport before its first scroll to a deep link. Its ResizeObserver
  // handles subsequent changes, but its first callback is already too late.
  useLayoutEffect(() => {
    const root = scrollRoot.current
    if (root?.clientHeight) root.style.setProperty('--editorial-viewport', root.clientHeight + 'px')
  }, [scrollRoot])
  useEffect(() => {
    if (!enabled) return
    // On a same-document jump, popstate scrolls to the destination first.
    // A scroll frame can replace the URL with the previous active stop before
    // hashchange arrives. Give the toolkit the browser's actual destination
    // for that second restore, without adding a history entry.
    let pending: string | undefined
    const remember = () => {
      pending = window.location.href
    }
    const restore = (event: HashChangeEvent) => {
      const target = pending
      pending = undefined
      if (!target || target !== event.newURL || target === window.location.href) return
      if (target.split('#')[0] === window.location.href.split('#')[0])
        window.history.replaceState(window.history.state, '', target)
    }
    window.addEventListener('popstate', remember, true)
    window.addEventListener('hashchange', restore, true)
    return () => {
      window.removeEventListener('popstate', remember, true)
      window.removeEventListener('hashchange', restore, true)
    }
  }, [enabled])
  useToolkitSectionUrl(scrollRoot, enabled, chapters)
}
