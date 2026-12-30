import { useLayoutEffect, useRef } from 'react'

/** The space kept to the window's edge, px. */
const EDGE = 8

/**
 * Put inside a floating panel that opens at a corner of a small map or tile (`position: absolute`, with the button's
 * box as its parent): the panel then lies over whatever is beside the tile, and moves up to stay in the window, where
 * the tile's own edge would cut it off. It keeps its place in the document, so hovering, focus and a press outside
 * work as before.
 */
export function OverTheEdge() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current?.closest<HTMLElement>('[role="group"]')
    const home = panel?.parentElement
    // The browser's top layer is the only one that no tile's clipping reaches.
    if (!panel || !home || typeof panel.showPopover !== 'function') return
    // Read before it leaves its corner.
    const right = Math.abs(panel.getBoundingClientRect().right - home.getBoundingClientRect().right) < 2
    panel.popover = 'manual'
    panel.showPopover()
    Object.assign(panel.style, { position: 'fixed', inset: 'auto', margin: '0', overflow: 'visible', color: 'inherit' })
    const place = () => {
      const corner = home.getBoundingClientRect()
      const { width, height } = panel.getBoundingClientRect()
      const within = (at: number, size: number, room: number) => Math.max(EDGE, Math.min(at, room - size - EDGE))
      panel.style.left = `${within(right ? corner.right - width : corner.left, width, window.innerWidth)}px`
      panel.style.top = `${within(corner.top, height, window.innerHeight)}px`
    }
    place()
    // Its lists can grow while it is open, and the tile can be resized beside it.
    const sizes = new ResizeObserver(place)
    sizes.observe(panel)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      sizes.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [])
  return <span ref={ref} hidden />
}
