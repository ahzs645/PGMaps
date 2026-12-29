/** The keys and the finger or mouse that move the viewer. */
import type { Going } from './walker'

const keys: Record<string, readonly [ahead: number, right: number]> = {
  KeyW: [1, 0],
  ArrowUp: [1, 0],
  KeyS: [-1, 0],
  ArrowDown: [-1, 0],
  KeyA: [0, -1],
  KeyD: [0, 1],
}
const turns: Record<string, number> = { ArrowLeft: -1, KeyQ: -1, ArrowRight: 1, KeyE: 1 }
/** A tap: pixels that a finger may slip and milliseconds that it may stay. */
const SLIP = 6
const TAP = 500
/** Pixels that the stick goes to its full speed in. */
export const STICK = 44

export interface Asked extends Going {
  /** Degrees that the finger or the mouse turned the view since the last look, and what the keys ask a second. */
  turn: number
  tilt: number
  spin: number
}

/**
 * Listens on `box` for looking round and on the page for keys. `stick` is where a thumb walks from. `tapped` is told where
 * on the picture someone tapped, -1 to 1 across and up.
 */
export function listen(
  box: HTMLElement,
  stick: HTMLElement,
  knob: HTMLElement,
  fov: () => number,
  tapped: (across: number, up: number) => void,
) {
  const held = new Set<string>()
  let push: readonly [number, number] = [0, 0]
  const dragged = { turn: 0, tilt: 0 }
  const fingers = new Map<number, [number, number]>()
  let tap: { id: number; at: readonly [number, number]; since: number } | undefined
  const stop = new AbortController()
  const { signal } = stop
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLElement && !!target.closest('input, select, textarea, [role="dialog"], [role="menu"]')

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return
      if (!(event.code in keys) && !(event.code in turns)) {
        if (event.key === 'Shift') held.add('Shift')
        return
      }
      event.preventDefault()
      held.add(event.code)
    },
    { signal },
  )
  window.addEventListener(
    'keyup',
    (event) => {
      held.delete(event.code)
      if (event.key === 'Shift') held.delete('Shift')
    },
    { signal },
  )
  window.addEventListener('blur', () => held.clear(), { signal })

  box.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button) return
      box.setPointerCapture(event.pointerId)
      fingers.set(event.pointerId, [event.clientX, event.clientY])
      // Two fingers are no tap.
      tap =
        fingers.size > 1
          ? undefined
          : { id: event.pointerId, at: [event.clientX, event.clientY], since: event.timeStamp }
    },
    { signal },
  )
  box.addEventListener(
    'pointerup',
    ({ pointerId, clientX, clientY, timeStamp }) => {
      const was = tap
      tap = undefined
      if (was?.id !== pointerId || timeStamp - was.since > TAP) return
      if (Math.hypot(clientX - was.at[0], clientY - was.at[1]) > SLIP) return
      const { left, top, width, height } = box.getBoundingClientRect()
      tapped((2 * (clientX - left)) / width - 1, 1 - (2 * (clientY - top)) / height)
    },
    { signal },
  )
  box.addEventListener(
    'pointermove',
    (event) => {
      const was = fingers.get(event.pointerId)
      if (!was) return
      // The picture follows the finger.
      const degrees = fov() / Math.max(1, box.clientHeight)
      dragged.turn -= (event.clientX - was[0]) * degrees
      dragged.tilt += (event.clientY - was[1]) * degrees
      fingers.set(event.pointerId, [event.clientX, event.clientY])
    },
    { signal },
  )
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    box.addEventListener(end, (event) => void fingers.delete(event.pointerId), { signal })

  let thumb: number | undefined
  const reach = (event: PointerEvent) => {
    const { left, top, width, height } = stick.getBoundingClientRect()
    let [x, y] = [event.clientX - left - width / 2, event.clientY - top - height / 2]
    const far = Math.hypot(x, y)
    if (far > STICK) [x, y] = [(x / far) * STICK, (y / far) * STICK]
    push = [-y / STICK, x / STICK]
    knob.style.transform = `translate(${x}px, ${y}px)`
  }
  stick.addEventListener(
    'pointerdown',
    (event) => {
      thumb = event.pointerId
      stick.setPointerCapture(thumb)
      reach(event)
    },
    { signal },
  )
  stick.addEventListener('pointermove', (event) => event.pointerId === thumb && reach(event), { signal })
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    stick.addEventListener(
      end,
      () => {
        thumb = undefined
        push = [0, 0]
        knob.style.transform = ''
      },
      { signal },
    )

  return {
    asked(): Asked {
      let [ahead, right] = push
      let spin = 0
      for (const code of held) {
        ahead += keys[code]?.[0] ?? 0
        right += keys[code]?.[1] ?? 0
        spin += turns[code] ?? 0
      }
      const { turn, tilt } = dragged
      dragged.turn = dragged.tilt = 0
      const clip = (v: number) => Math.max(-1, Math.min(1, v))
      return { ahead: clip(ahead), right: clip(right), run: held.has('Shift'), turn, tilt, spin: clip(spin) }
    },
    stop: () => stop.abort(),
  }
}
export type Controls = ReturnType<typeof listen>
