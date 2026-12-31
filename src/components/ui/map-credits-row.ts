/**
 * Puts a map's credits on the legend's row, to its left, so the legend sits in the bottom-right corner.
 *
 * The toolkit stacks a legend on MapLibre's attribution. For a line of credits that reads well. For the
 * folded ⓘ, a 24 px button, it left the legend floating a row above an empty corner. The credits stay
 * in view and in reach: where there is no room beside the legend (a wide one open on a small phone, or
 * credits opened there) the two stack as before.
 */

/** Set on a map's layout roots while its credits are beside the legend (`index.css` drops the legend by it). */
export const CREDITS_BESIDE = 'data-map-credits-beside'
/** The toolkit's height of what MapLibre draws in the corner, which a legend stacks on. */
const CREDITS_HEIGHT = '--map-bottom-right-controls-height'
/** Set as well where the legend reaches over the scale bar, which then goes above the legend, as on a phone. */
export const SCALE_LIFTED = 'data-map-scale-lifted'
/** Between the legend, the credits and what is to their left. */
const GAP = 8
/** Opened credits narrower than this wrap into a column, and read better on a row of their own. */
export const LEAST_CREDITS_WIDTH = 240
/** The most a scale bar takes as it is zoomed, with its frame. */
const SCALE_WIDTH = 128
/** The furthest a legend's edge is from the corner it belongs to (the toolkit's own rule). */
const CORNER_REACH = 32

/** Whether credits of this width fit between the legend and what holds the map's bottom-left corner. */
export function creditsFitBeside({
  credits,
  legendLeft,
  leftEdge,
}: {
  credits: number
  legendLeft: number
  /** Where the free space begins: the map's own edge, or the right of its scale bar. */
  leftEdge: number
}): boolean {
  return credits > 0 && legendLeft - leftEdge - 2 * GAP >= Math.min(credits, LEAST_CREDITS_WIDTH)
}

/** The layout roots round a map, nearest first. `outer` ones are past its own workspace, where the toolkit publishes nothing. */
function layoutRoots(container: HTMLElement): { root: HTMLElement; outer: boolean }[] {
  const roots: { root: HTMLElement; outer: boolean }[] = []
  let outer = false
  for (let element: HTMLElement | null = container; element; element = element.parentElement) {
    if (element.dataset.mapLayoutRoot === 'true') roots.push({ root: element, outer })
    if (element.classList.contains('geo-toolkit')) outer = true
  }
  return roots
}

const shown = (rect: DOMRect) => rect.width > 0 && rect.height > 0

/** The legend in this map's bottom-right corner. A page may draw it beside the map's element, not inside it. */
function cornerLegend(container: HTMLElement, panels: readonly HTMLElement[]): HTMLElement | null {
  const map = container.getBoundingClientRect()
  for (const panel of panels) {
    const rect = panel.getBoundingClientRect()
    const inside = shown(rect) && rect.left >= map.left && rect.top >= map.top && rect.bottom <= map.bottom
    if (inside && rect.right <= map.right && map.right - rect.right < CORNER_REACH) return panel
  }
  return null
}

/** Follows the legend, the credits and the map's size. Returns a disposer. */
export function keepCreditsBesideLegend(container: HTMLElement): () => void {
  const corner = container.querySelector<HTMLElement>(
    ':scope > .maplibregl-control-container > .maplibregl-ctrl-bottom-right',
  )
  const credits = corner?.querySelector<HTMLElement>(':scope > .maplibregl-ctrl-attrib')
  if (!corner || !credits || typeof ResizeObserver === 'undefined') return () => {}
  let roots: ReturnType<typeof layoutRoots> = []
  let chrome: HTMLElement[] = []
  let panels: HTMLElement[] = []
  const scope = () => roots.at(-1)?.root ?? container

  const stack = () => {
    corner.style.removeProperty('right')
    for (const { root, outer } of roots) {
      root.removeAttribute(CREDITS_BESIDE)
      root.removeAttribute(SCALE_LIFTED)
      if (outer) root.style.removeProperty(CREDITS_HEIGHT)
    }
  }
  const place = () => {
    // Only widths and sides decide: under `prefers-reduced-motion` every property has a (tiny) transition,
    // so a bottom edge read back right after this moves it is still the old one.
    stack()
    const legend = cornerLegend(container, panels)
    // Another control in the corner keeps it.
    if (!legend || corner.childElementCount > 1) return
    const map = container.getBoundingClientRect()
    const panel = legend.getBoundingClientRect()
    const { width, top, bottom } = credits.getBoundingClientRect()
    const scale = scope().querySelector('[data-map-scale]')?.getBoundingClientRect()
    // A pinned bottom-left scale can reach past the middle of a very narrow pane.
    const pinned = container.closest('[data-map-scale-pinned]') !== null
    const onLeft =
      scale && shown(scale) && scale.left >= map.left && (pinned || scale.right < (map.left + map.right) / 2 + GAP)
    // A phone's scale is mostly lifted above the legend already, where it takes no room on the row. Elsewhere it
    // can drop onto the row at any time, when the readout under it steps aside.
    const phone = container.closest('[data-workspace-mobile="true"]') !== null
    // Keep the row clear when the scale stays pinned. The legend can stack instead.
    let leftEdge = onLeft && (pinned || !phone || scale.bottom > top) ? scale.left + SCALE_WIDTH : map.left
    if (!pinned && !phone && leftEdge + GAP > panel.left) {
      for (const { root } of roots) root.setAttribute(SCALE_LIFTED, '')
      leftEdge = map.left
    }
    const margin = parseFloat(getComputedStyle(credits).marginRight) || 0
    if (creditsFitBeside({ credits: width, legendLeft: panel.left, leftEdge })) {
      corner.style.right = `${map.right - panel.left + GAP - margin}px`
      for (const { root } of roots) root.setAttribute(CREDITS_BESIDE, '')
    } else if (bottom > top) {
      // A legend outside the map's own workspace does not hear the height the toolkit publishes there.
      const height = `${Math.ceil(corner.getBoundingClientRect().bottom - top)}px`
      const beyond = !roots.some(({ root, outer }) => !outer && root.contains(legend))
      if (beyond) for (const { root, outer } of roots) if (outer) root.style.setProperty(CREDITS_HEIGHT, height)
    }
  }

  let frame = 0
  let moved = false
  const soon = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      follow()
    })
  }
  const sizes = new ResizeObserver(() => {
    moved = true
    follow()
  })
  // A legend comes and goes with its layers.
  const mounts = new MutationObserver(soon)
  // A phone's sheet moves the legend out of the corner and back. Its height is a variable on the roots' style.
  const sheet = new MutationObserver(() => {
    moved = true
    soon()
  })
  /** Markers and popups change the page as well, so it is measured only for a new root, legend or scale, or a move. */
  const follow = () => {
    const nextRoots = layoutRoots(container)
    // Between the phone's and the desktop's layout a page can carry its map to another root.
    if (nextRoots.length !== roots.length || nextRoots.some(({ root }, index) => root !== roots[index].root)) {
      stack()
      roots = nextRoots
      mounts.disconnect()
      sheet.disconnect()
      mounts.observe(scope(), { childList: true, subtree: true })
      for (const { root } of roots) sheet.observe(root, { attributes: true, attributeFilter: ['style'] })
      moved = true
    }
    const nextChrome = [...scope().querySelectorAll<HTMLElement>('[data-map-legend-panel], [data-map-scale]')]
    if (nextChrome.length !== chrome.length || nextChrome.some((element, index) => element !== chrome[index])) {
      for (const panel of panels) sizes.unobserve(panel)
      chrome = nextChrome
      panels = chrome.filter((element) => element.hasAttribute('data-map-legend-panel'))
      for (const panel of panels) sizes.observe(panel)
      moved = true
    }
    if (!moved) return
    moved = false
    place()
    // Its own writes to the roots are not a move.
    sheet.takeRecords()
  }
  // Under `prefers-reduced-motion` the move would be a (tiny) transition, and the readout beside it reads the old place.
  corner.style.transitionProperty = 'none'
  sizes.observe(container)
  sizes.observe(credits)
  follow()
  return () => {
    sizes.disconnect()
    mounts.disconnect()
    sheet.disconnect()
    if (frame) cancelAnimationFrame(frame)
    stack()
  }
}
