/** The keys of the photo workplace, which a person can set (`KeysDialog.tsx`). No DOM. */
import { mapCameraAction, type KeyLike } from '@/lib/geo/mapCameraKeys'

export const keyedCommands = [
  'save',
  'next',
  'previous',
  'cannot',
  'numbers',
  'edit',
  'others',
  'find',
  'beside',
  'snap',
  'points',
  'compass',
  'space',
  'walk',
  'matrix',
] as const
export type KeyedCommand = (typeof keyedCommands)[number]
/** One key each, as `KeyboardEvent.key` has it, letters small. */
export type DeskKeys = Partial<Record<KeyedCommand, string>>

/** S skips: the next photo, with this one left as it was. */
export const defaultKeys: DeskKeys = { save: 'a', next: 's', edit: 'e' }
/** These two are always there, beside the keys that are set. */
export const arrowKeys: Readonly<Record<string, KeyedCommand>> = { ArrowLeft: 'previous', ArrowRight: 'next' }
export const keyName = (key: string) => key.toUpperCase()

/** The key of a press that a command can have: a letter, a digit or a sign. None that the map or a form uses. */
export function keyOf(event: KeyLike): string | undefined {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return undefined
  // Enter, Tab, Space, the arrows and the like already do something wherever the focus is. "/" opens the search of the page.
  if (event.key.length !== 1 || event.key === ' ' || event.key === '/') return undefined
  return mapCameraAction({ key: event.key }) ? undefined : event.key.toLowerCase()
}

/** A command with another key, or none. A key does one thing, so the command that had it is left without. */
export function withKey(keys: DeskKeys, command: KeyedCommand, key?: string): DeskKeys {
  const next = Object.fromEntries(Object.entries(keys).filter(([, taken]) => taken !== key)) as DeskKeys
  if (key) next[command] = key
  else delete next[command]
  return next
}

export const commandFor = (keys: DeskKeys, key: string) => keyedCommands.find((command) => keys[command] === key)

/** Those kept in the browser. What cannot be read is as if nothing was set. */
export function readKeys(text: string | null): DeskKeys {
  if (!text) return defaultKeys
  try {
    const kept = JSON.parse(text) as unknown
    if (!kept || typeof kept !== 'object' || Array.isArray(kept)) return defaultKeys
    return Object.entries(kept).reduce<DeskKeys>((keys, [name, key]) => {
      const command = keyedCommands.find((one) => one === name)
      const good = typeof key === 'string' && keyOf({ key })
      return command && good && !commandFor(keys, good) ? { ...keys, [command]: good } : keys
    }, {})
  } catch {
    return defaultKeys
  }
}
