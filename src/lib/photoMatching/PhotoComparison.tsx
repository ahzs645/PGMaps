import { useState, useEffect, useRef, type PointerEvent, type KeyboardEvent } from 'react'
import { ChevronsLeftRight } from 'lucide-react'

export type CompareMode = 'swipe' | 'blink' | 'blend' | 'side'

/** Whether a key event comes from somewhere typing happens, where B is a letter, not a blink. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

// Keep the same gestures, keyboard controls and split in a live renderer and a still preview.
export function usePhotoComparison() {
  const [split, setSplit] = useState(50)
  const [opacity, setOpacity] = useState(50)
  const [blink, setBlink] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  useEffect(() => {
    const down = (event: globalThis.KeyboardEvent) => {
      if ((event.key === 'b' || event.key === 'B') && !typing(event.target) && !event.metaKey && !event.ctrlKey)
        setBlink(true)
    }
    const up = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'b' || event.key === 'B') setBlink(false)
    }
    const away = () => setBlink(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', away)
    }
  }, [])

  const setFrom = (event: PointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect?.width) return
    setSplit(Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)))
  }
  const nudgeSplit = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') setSplit((value) => Math.max(0, value - 5))
    if (event.key === 'ArrowRight') setSplit((value) => Math.min(100, value + 5))
  }

  function bindings(mode: CompareMode, enabled: boolean, zoomed: boolean) {
    return {
      ref: box,
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (mode !== 'swipe' || !enabled || !event.isPrimary || event.button !== 0) return
        // Enlarged, a drag moves the pictures: the divider is then moved by its own handle.
        if (zoomed && !(event.target as Element).closest('[data-swipe-handle]')) return
        dragging.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        setFrom(event)
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => dragging.current && setFrom(event),
      onLostPointerCapture: () => (dragging.current = false),
      onPointerUp: () => (dragging.current = false),
      onPointerCancel: () => (dragging.current = false),
    }
  }
  const layerStyle = (mode: CompareMode) =>
    mode === 'swipe'
      ? { clipPath: `inset(0 0 0 ${split}%)` }
      : { opacity: mode === 'blend' ? opacity / 100 : blink ? 1 : 0, transition: 'none' }
  return { bindings, layerStyle, split, nudgeSplit, blink, setBlink, opacity, setOpacity }
}
export function PhotoDivider({
  split,
  nudgeSplit,
}: Pick<ReturnType<typeof usePhotoComparison>, 'split' | 'nudgeSplit'>) {
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="Divider between the photo and the model view"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split)}
      onKeyDown={nudgeSplit}
      data-swipe-handle
      data-zoom-pan-ignore
      className="absolute inset-y-0 w-6 -translate-x-1/2 cursor-ew-resize touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{ left: `${split}%` }}
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-background shadow" />
      <span
        className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-background text-foreground shadow"
        style={{ scale: 'calc(1 / var(--zoom-pan-scale, 1))' }}
      >
        <ChevronsLeftRight className="h-3.5 w-3.5" aria-hidden />
      </span>
    </div>
  )
}
