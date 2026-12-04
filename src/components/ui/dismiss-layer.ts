import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * One rule for every floating layer the app draws itself (`AnchoredPopover`, so `ToolbarPopover` and `ActionMenu`;
 * `InfoTip`'s bubble; hand-made menus): it closes on a press outside it and on Escape, but never while a layer opened
 * from inside it is still open. A dropdown's list, a nested popover, a colour picker or a pinned help bubble renders in
 * its own portal and carries `data-floating-layer`; that layer takes the press or the Escape and closes alone, and the
 * panel under it stays open. Escape closes only the innermost layer.
 *
 * Why the check is by layer and not by the press's target alone: an open Radix Select (`StyledSelect`) is modal, and
 * sets `pointer-events: none` on `<body>` while its list is open. A press anywhere in a panel portalled into `<body>`
 * then lands on `<html>`, which a target test reads as a press outside, and the panel closed with the list. Its Escape
 * listener also runs on the document, after a panel's own on the window, so one Escape closed both.
 *
 * The same rule belongs upstream in `@pgmaps/geo-toolkit` for its own hand-made panels (`MapLayersControl`,
 * `MapTimeline`'s options, `PanelWindowButton`'s menu), which still test the press's target alone.
 */

/** Marks an element as a floating layer: a press in it is never a press outside another layer. */
export const FLOATING_LAYER_ATTRIBUTE = 'data-floating-layer'

/** `Node.DOCUMENT_POSITION_FOLLOWING`, written out so the rule reads without a DOM's `Node`. */
const FOLLOWING = 4

/** A layer that is drawn and taking input: not closing (`aria-hidden`, `inert`, Radix's `data-state="closed"`). */
export function isOpenLayer(element: Element): boolean {
  if (!element.isConnected) return false
  if (element.getAttribute('aria-hidden') === 'true' || element.hasAttribute('inert')) return false
  if (element.getAttribute('data-state') === 'closed') return false
  return element.getAttribute('data-motion-state') !== 'closed'
}

/**
 * Whether another open floating layer stands above `layer`: one inside it, or one later in the document. Portals
 * append to their host as they open, so a layer opened from inside this one comes after it.
 */
export function hasLayerAbove(layer: Element | null): boolean {
  if (!layer) return false
  for (const other of layer.ownerDocument.querySelectorAll(`[${FLOATING_LAYER_ATTRIBUTE}]`)) {
    if (other === layer || other.contains(layer) || !isOpenLayer(other)) continue
    if (layer.contains(other)) return true
    if (layer.compareDocumentPosition(other) & FOLLOWING) return true
  }
  return false
}

/**
 * Whether a press at `event` is inside one of `elements` (or in any floating layer). When a modal layer has turned the
 * body's pointer events off, the press's target is `<html>` or `<body>` wherever it lands, so its point decides.
 */
export function pressIsInside(
  event: Pick<PointerEvent, 'target' | 'clientX' | 'clientY'>,
  elements: ReadonlyArray<Element | null | undefined>,
): boolean {
  const target = event.target as Node | null
  if (!target) return false
  if (elements.some((element) => element?.contains(target))) return true
  if (target.nodeType === 1 && (target as Element).closest(`[${FLOATING_LAYER_ATTRIBUTE}]`)) return true
  const document = target.ownerDocument ?? (target as Document)
  if (target !== document.documentElement && target !== document.body) return false
  return elements.some((element) => {
    if (!element) return false
    const box = element.getBoundingClientRect()
    return (
      box.width > 0 &&
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom
    )
  })
}

export type DismissReason = 'escape' | 'outside'

/**
 * Closes a floating layer on a press outside it and on Escape, by the rule above. `layer` is the floating element
 * itself; `inside` adds elements whose presses are not outside (its anchor button). The Escape is taken on the window
 * in the capture phase, marked handled (`preventDefault`) and stopped, so nothing under the layer (a dialog, a docked
 * panel, a card that closes on Escape) closes with it.
 */
export function useDismissLayer({
  open,
  layer,
  inside = [],
  onDismiss,
  escape = true,
  outside = true,
  isInside,
}: {
  open: boolean
  layer: RefObject<Element | null>
  inside?: ReadonlyArray<RefObject<Element | null>>
  onDismiss: (reason: DismissReason) => void
  /** Close on Escape (default true). */
  escape?: boolean
  /** Close on a press outside (default true). */
  outside?: boolean
  /** A press this returns true for is not outside (a second copy of the same panel, for example). */
  isInside?: (target: Element) => boolean
}): void {
  const latest = useRef({ layer, inside, onDismiss, isInside })
  // The listeners read the latest handlers without being added again on every render.
  useLayoutEffect(() => {
    latest.current = { layer, inside, onDismiss, isInside }
  })
  useEffect(() => {
    if (!open) return
    // A panel open in its own window listens in that window.
    const element = latest.current.layer.current ?? latest.current.inside.find((ref) => ref.current)?.current
    const view = element?.ownerDocument.defaultView ?? window
    // Read in the capture phase, before a nested layer's own handlers close it; acted on in the bubble phase, so a
    // control that stops its press from propagating still keeps the layer open, as it did before.
    let nestedAtPress = false
    const onPointerCapture = () => {
      nestedAtPress = hasLayerAbove(latest.current.layer.current)
    }
    const onPointer = (event: PointerEvent) => {
      if (!outside || nestedAtPress) return
      const { layer: own, inside: extra, isInside: owns } = latest.current
      const elements = [own.current, ...extra.map((ref) => ref.current)]
      if (pressIsInside(event, elements)) return
      if (owns && event.target instanceof Element && owns(event.target)) return
      latest.current.onDismiss('outside')
    }
    const onKey = (event: KeyboardEvent) => {
      if (!escape || event.key !== 'Escape' || event.defaultPrevented) return
      // The innermost layer takes it: a dropdown's list, a nested popover, a pinned help bubble.
      if (hasLayerAbove(latest.current.layer.current)) return
      event.preventDefault()
      event.stopPropagation()
      latest.current.onDismiss('escape')
    }
    view.addEventListener('pointerdown', onPointerCapture, true)
    view.addEventListener('pointerdown', onPointer)
    view.addEventListener('keydown', onKey, true)
    return () => {
      view.removeEventListener('pointerdown', onPointerCapture, true)
      view.removeEventListener('pointerdown', onPointer)
      view.removeEventListener('keydown', onKey, true)
    }
  }, [open, escape, outside])
}
