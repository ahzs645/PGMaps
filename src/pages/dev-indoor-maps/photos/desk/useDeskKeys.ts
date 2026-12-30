import { useEffect, useEffectEvent, useState } from 'react'
import { keyBelongsElsewhere } from '@/lib/geo/mapCameraKeys'
import { arrowKeys, commandFor, defaultKeys, keyOf, readKeys, type DeskKeys, type KeyedCommand } from './deskKeys'

const KEY = 'pgmaps-photo-desk-keys'
/** Where the arrow keys already have work to do. */
const ARROWS =
  'canvas, [role="slider"], [role="tab"], [role="separator"], [role="grid"], [role="radiogroup"], input, table'

/** A closed list that still has the focus after a choice. Its own use of a letter is to change that choice. */
const CLOSED = 'button[role="combobox"][aria-expanded="false"]'

function read(): DeskKeys {
  try {
    return readKeys(localStorage.getItem(KEY))
  } catch {
    return defaultKeys
  }
}

/** The keys, remembered in this browser. */
export function useDeskKeys() {
  const [keys, setKeys] = useState(read)
  return [
    keys,
    (next: DeskKeys) => {
      setKeys(next)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        // They still hold until the page is left.
      }
    },
  ] as const
}

/** Their work: never while something is typed, in a dialog or in a menu. */
export function useKeyPresses(keys: DeskKeys, onCommand: (command: KeyedCommand) => void) {
  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    const at = event.target instanceof Element ? event.target : null
    const closed = !!at?.closest(CLOSED)
    // Before that list has it, and everywhere else after whatever is in focus.
    if (closed !== (event.eventPhase === Event.CAPTURING_PHASE)) return
    if (!closed && (keyBelongsElsewhere(at) || at?.closest('[role="combobox"]'))) return
    if (closed && at?.closest('[role="dialog"]')) return
    const key = keyOf(event)
    const plain = !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey
    const command = key
      ? commandFor(keys, key)
      : plain && !closed && !at?.closest(ARROWS)
        ? arrowKeys[event.key]
        : undefined
    if (!command) return
    // Held down, it goes on through the photos, but does nothing else twice.
    if (event.repeat && command !== 'next' && command !== 'previous') return
    event.preventDefault()
    if (closed) event.stopPropagation()
    onCommand(command)
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => press(event)
    window.addEventListener('keydown', listen, true)
    window.addEventListener('keydown', listen)
    return () => {
      window.removeEventListener('keydown', listen, true)
      window.removeEventListener('keydown', listen)
    }
  }, [])
}
