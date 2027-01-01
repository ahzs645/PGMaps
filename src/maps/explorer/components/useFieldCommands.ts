import { useEffect, useCallback } from 'react'
import { useAtomValue, useAtomSet } from '@effect/atom-react'
import { draftAtom, unsavedAtom, projectAtom, type Draft } from '../state/fieldNotes'
import type { CreateAction } from '@/components/map/mini-apps/display'
import { appAtPath } from '@/lib/mapApps/catalogue'

export function newDraft(kind: Draft['item']['kind'], photoFirst = false): Draft {
  return {
    drawing: true,
    photoFirst,
    item: { id: crypto.randomUUID(), kind, at: new Date().toISOString(), points: [], note: '' },
  }
}

export function useFieldCommands() {
  const setDraft = useAtomSet(draftAtom)
  const project = useAtomValue(projectAtom)
  const dirty = useAtomValue(unsavedAtom)
  const editing = !!useAtomValue(draftAtom)
  useEffect(() => {
    if (!dirty && !editing) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    // React Router's same-tab navigation does not fire beforeunload.
    function follow(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.download ||
        link.target === '_blank' ||
        link.origin !== location.origin ||
        (link.pathname === location.pathname &&
          appAtPath(link.pathname, link.search) === appAtPath(location.pathname, location.search))
      )
        return
      if (!window.confirm('Leave this map and lose unsaved field notes? Download a copy first to keep your changes.')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    document.addEventListener('click', follow, true)
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', follow, true)
    }
  }, [dirty, editing])

  const start = useCallback(
    (action: CreateAction) => {
      if (action === 'notes') return
      const next = newDraft(action === 'photo' ? 'point' : action, action === 'photo')
      setDraft((previous) => previous ?? next)
    },
    [setDraft],
  )
  return { editing, start, local: !!project.maps?.[project.activeMap ?? -1] }
}
