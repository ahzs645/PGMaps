import { keyBelongsElsewhere, type TargetLike } from '@/lib/geo/mapCameraKeys'

// The campus editor's keys. One list is read by the handler (useEditorKeys.ts) and the window that shows them, so
// neither can say something the other does not. N, U, R and ? belong to every map, Ctrl+K to the site's search and
// Alt+Q to the ribbon's Find tools. No DOM.

export type KeyAction =
  | 'undo'
  | 'redo'
  | 'step'
  | 'search'
  | 'check'
  | 'layers'
  | 'panels'
  | 'help'
  | 'draw'
  | 'finish'
  | 'back'
  | 'remove'
  | 'nudge'
  | 'show'
  | 'copy'
  | 'copyMetres'
  | 'floorUp'
  | 'floorDown'

export type EditorKey = {
  action: KeyAction
  group: 'Editor' | 'Drawing and moving' | 'Map'
  /** As shown. `Mod` is Ctrl, or ⌘ on an Apple keyboard. */
  keys: readonly string[]
  /** More keys for the same, shown after "or". */
  also?: readonly string[]
  /** What it does, in the words of the button for it. */
  does: string
}

export const editorKeys: readonly EditorKey[] = [
  { action: 'step', group: 'Editor', keys: ['1–9'], does: 'Open a step, by its number' },
  { action: 'search', group: 'Editor', keys: ['/'], does: 'Find on the map' },
  { action: 'check', group: 'Editor', keys: ['C'], does: 'Check the map' },
  { action: 'layers', group: 'Editor', keys: ['L'], does: 'Layers' },
  { action: 'panels', group: 'Editor', keys: ['H'], does: 'Hide or show the panels' },
  { action: 'undo', group: 'Editor', keys: ['Mod', 'Z'], does: 'Undo' },
  { action: 'redo', group: 'Editor', keys: ['Mod', 'Shift', 'Z'], also: ['Mod', 'Y'], does: 'Redo' },
  { action: 'help', group: 'Editor', keys: ['?'], does: 'This list' },
  { action: 'draw', group: 'Drawing and moving', keys: ['D'], does: 'Draw a path' },
  { action: 'finish', group: 'Drawing and moving', keys: ['Enter'], does: 'Finish the line being drawn' },
  {
    action: 'back',
    group: 'Drawing and moving',
    keys: ['Esc'],
    does: 'Take back the last point of the line, or let go of what is chosen',
  },
  {
    action: 'remove',
    group: 'Drawing and moving',
    keys: ['Delete'],
    also: ['Backspace'],
    does: 'Remove the chosen thing',
  },
  { action: 'nudge', group: 'Drawing and moving', keys: ['←', '↑', '→', '↓'], does: 'Move the chosen point a little' },
  { action: 'nudge', group: 'Drawing and moving', keys: ['Shift', '←', '↑', '→', '↓'], does: 'Move it further' },
  { action: 'show', group: 'Map', keys: ['F'], does: 'Show the chosen thing' },
  { action: 'floorUp', group: 'Map', keys: [']'], does: 'One floor up' },
  { action: 'floorDown', group: 'Map', keys: ['['], does: 'One floor down' },
  { action: 'copy', group: 'Map', keys: ['P'], does: 'Copy the position of the chosen thing' },
  { action: 'copyMetres', group: 'Map', keys: ['Shift', 'P'], does: 'Copy its metres on the drawing' },
]
/** What the mouse does with a key held, for the same window. */
export const editorGestures = [
  { group: 'Drawing and moving', keys: ['Shift', 'Tap'], does: 'Choose several paths' },
  { group: 'Drawing and moving', keys: ['Shift', 'Drag'], does: 'Choose every path in a box' },
] as const

export type KeyPress = {
  key: string
  shiftKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  repeat?: boolean
  isComposing?: boolean
  target?: unknown
}
/** What the editor is doing, as far as its keys mean different things. */
export type KeyState = {
  drawing: boolean
  /** The cross of keyboard drawing is on the map, so Enter there adds a point and Backspace takes one back. */
  cross?: boolean
  canNudge: boolean
  canRemove: boolean
  steps: number
}
export type KeyRequest =
  | { action: 'step'; step: number }
  | { action: 'nudge'; key: ArrowKey; far: boolean }
  | { action: Exclude<KeyAction, 'step' | 'nudge'> }

const arrows = { ArrowUp: 0, ArrowRight: 90, ArrowDown: 180, ArrowLeft: 270 } as const
export type ArrowKey = keyof typeof arrows

const letters: Record<string, Exclude<KeyAction, 'step' | 'nudge'>> = {
  '/': 'search',
  '?': 'help',
  c: 'check',
  l: 'layers',
  h: 'panels',
  d: 'draw',
  f: 'show',
  p: 'copy',
  ']': 'floorUp',
  '[': 'floorDown',
}
/** These go on while the key is held. */
const held = new Set<KeyAction>(['undo', 'redo', 'nudge'])

/** Keys that press a button or a link have that button, not the editor, to answer. */
const pressesButton = (target: TargetLike | undefined, key: string) =>
  (key === 'Enter' || key === ' ') && !!target?.closest?.('button, a[href], summary, [role="button"], [role="tab"]')
/** Controls that move with the arrow keys keep them. */
const takesArrows = (target?: TargetLike) =>
  !!target?.closest?.('[role="slider"], [role="tablist"], [role="radiogroup"], [role="separator"], [role="toolbar"]')

/** What a key asks for, or nothing when it belongs to a field, a dialog, a menu, the browser or the map. */
export function editorKey(press: KeyPress, state: KeyState): KeyRequest | undefined {
  const target = (press.target ?? undefined) as TargetLike | undefined
  if (press.isComposing || press.altKey || keyBelongsElsewhere(target)) return undefined
  const { key, shiftKey: shift = false } = press
  const request = ((): KeyRequest | undefined => {
    if (press.ctrlKey || press.metaKey) {
      const letter = key.toLowerCase()
      if (letter === 'z') return { action: shift ? 'redo' : 'undo' }
      // On an Apple keyboard ⌘Y is the browser's history.
      return letter === 'y' && press.ctrlKey && !shift ? { action: 'redo' } : undefined
    }
    if (key === 'Enter')
      return state.drawing && !state.cross && !shift && !pressesButton(target, key) ? { action: 'finish' } : undefined
    if (key === 'Escape') return { action: 'back' }
    if (key === 'Delete' || key === 'Backspace') {
      if (state.drawing) return state.cross ? undefined : { action: 'back' }
      // A corner of an area is removed on its own.
      if (target?.closest?.('[data-own-delete]')) return undefined
      return state.canRemove ? { action: 'remove' } : undefined
    }
    if (key in arrows)
      return state.canNudge && !state.drawing && !takesArrows(target)
        ? { action: 'nudge', key: key as ArrowKey, far: shift }
        : undefined
    if (/^[1-9]$/.test(key) && !shift)
      return Number(key) <= state.steps ? { action: 'step', step: Number(key) } : undefined
    if (key === 'P' || (key === 'p' && shift)) return { action: shift ? 'copyMetres' : 'copy' }
    const action = letters[key.length === 1 ? key.toLowerCase() : key]
    // With Shift a letter is not one of these. ? and some keyboards' / and brackets need it.
    return action && !(shift && /[a-z]/i.test(key)) ? { action } : undefined
  })()
  return request && press.repeat && !held.has(request.action) ? undefined : request
}

/** How far one press moves something, and with Shift. */
export const NUDGE = { near: 0.2, far: 2 }
/** Metres east and north for an arrow key, so it moves the way the arrow points on a turned map. */
export function nudgeBy(key: ArrowKey, far: boolean, bearing: number): [east: number, north: number] {
  const angle = ((arrows[key] + bearing) * Math.PI) / 180
  const metres = far ? NUDGE.far : NUDGE.near
  return [Math.sin(angle) * metres, Math.cos(angle) * metres]
}

/** The keys that are one key on their own, for the list every map shows with ?. */
export const plainKeys: readonly { key: string; does: string; request: KeyRequest }[] = editorKeys.flatMap(
  ({ action, keys: [key, more], does }) =>
    more || key.length !== 1 || action === 'help' || action === 'nudge' || action === 'step'
      ? []
      : [{ key, does, request: { action } }],
)
