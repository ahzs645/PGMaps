import { useEffect, useEffectEvent } from 'react'
import { editorKey, type KeyRequest, type KeyState } from './editorKeys'

/** Listens to the whole page while the editor is open. `run` says whether there was anything to do. */
export function useEditorKeys(state: () => KeyState, run: (request: KeyRequest) => boolean) {
  const press = useEffectEvent((event: KeyboardEvent, first: boolean) => {
    if (event.defaultPrevented) return
    const request = editorKey(event, state())
    // Esc closes a menu or a list that is open, so whatever that is has it before the editor. The map would pan with
    // the arrows and open its own list with ?, so the editor has the rest before the map.
    if (!request || (request.action === 'back' && event.key === 'Escape') === first) return
    if (!run(request)) return
    event.preventDefault()
    event.stopPropagation()
  })
  useEffect(() => {
    const before = (event: KeyboardEvent) => press(event, true)
    const after = (event: KeyboardEvent) => press(event, false)
    window.addEventListener('keydown', before, true)
    window.addEventListener('keydown', after)
    return () => {
      window.removeEventListener('keydown', before, true)
      window.removeEventListener('keydown', after)
    }
  }, [])
}
