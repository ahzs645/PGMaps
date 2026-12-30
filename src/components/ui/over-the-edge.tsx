import { useEffect, useLayoutEffect, useRef } from 'react'
import { useMap } from '@/components/ui/map'
import { besideTip } from './over-the-edge-place'

/** The space kept to the window's edge, px. */
const EDGE = 8

/** Out of its tile, with none of the browser's own look for a popover. */
const BARE = { position: 'fixed', inset: 'auto', margin: '0', overflow: 'visible', color: 'inherit' }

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
    Object.assign(panel.style, BARE)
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

/** Pixels between a hover card and what it tells of, as the map's layers have it. */
const GAP = 12

/**
 * Put inside a `<Map>` that is a tile or a small panel: the cards that its layers show under the pointer (`hoverHtml`)
 * then lie over whatever is beside the map, where the map's own edge would cut them off.
 */
export function HoverCardsOverTheEdge() {
  const { map } = useMap()
  useEffect(() => {
    if (!map) return
    const box = map.getContainer()
    // MapLibre makes the card anew at each move of the pointer. This runs before it is painted, so it is never seen cut.
    const cards = new MutationObserver((changes) => {
      for (const card of changes.flatMap(({ addedNodes }) => [...addedNodes])) {
        if (!(card instanceof HTMLElement) || !card.classList.contains('mapcn-tooltip')) continue
        if (typeof card.showPopover !== 'function') return
        const at = card.getBoundingClientRect()
        const side = (name: string) => new RegExp(`popup-anchor-(\\w+-)?${name}\\b`).test(card.className)
        const tip = {
          x: side('left') ? at.left - GAP : side('right') ? at.right + GAP : (at.left + at.right) / 2,
          y: side('top') ? at.top - GAP : side('bottom') ? at.bottom + GAP : (at.top + at.bottom) / 2,
        }
        card.popover = 'manual'
        card.showPopover()
        Object.assign(card.style, BARE, { padding: '0', border: '0', background: 'none', transform: 'none' })
        const place = besideTip(
          tip,
          card.getBoundingClientRect(),
          { width: innerWidth, height: innerHeight },
          GAP,
          EDGE,
        )
        Object.assign(card.style, { left: `${place.left}px`, top: `${place.top}px` })
      }
    })
    cards.observe(box, { childList: true })
    return () => cards.disconnect()
  }, [map])
  return null
}
