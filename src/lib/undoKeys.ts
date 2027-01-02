import { useEffect, useRef } from 'react'

/** Where a key belongs to the field, menu or dialog that has the focus. */
const OWN_KEYS = 'input,textarea,select,[role="combobox"],[contenteditable=true],[role=dialog]'

export const keepsOwnKeys = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest(OWN_KEYS) !== null

/** Ctrl or ⌘ with Z undoes; with Shift+Z or Y it redoes. Any other key gives null. */
export function undoKey(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null
  const key = event.key.toLowerCase()
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo'
  return key === 'y' ? 'redo' : null
}

/** The page's undo and redo on the keyboard. A text field keeps its own undo. */
export function useUndoKeys(actions: { undo?: () => void; redo?: () => void; disabled?: boolean }) {
  const latest = useRef(actions)
  useEffect(() => {
    latest.current = actions
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const direction = undoKey(event)
      if (!direction || event.defaultPrevented || latest.current.disabled || keepsOwnKeys(event.target)) return
      event.preventDefault()
      latest.current[direction]?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
