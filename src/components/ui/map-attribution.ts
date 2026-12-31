/**
 * Keeps MapLibre's compact attribution folded to its ⓘ button until the user opens it.
 *
 * MapLibre opens the compact attribution when the map loads, and again when the first source with an
 * attribution arrives, and folds it only after the map is dragged. On a map that is not dragged (a
 * fitted plan, an export) the open box covered the bottom of the map and printed into the map PDF.
 * The credits stay one click away, and exports print them in their own footer.
 *
 * Opt in with `keepAttributionFolded(map.getContainer())`; it returns a disposer. Every map drawn
 * through the application's `Map` or `SharedMap` already does this while it is narrow
 * (`keepAttributionFoldedWhenNarrow`).
 */
export function keepAttributionFolded(container: HTMLElement): () => void {
  return watchAttribution(container, () => true).release
}

/**
 * MapLibre's own width for a compact attribution (`AttributionControl._updateCompact`): at or under
 * it the credits always fold into the ⓘ button, whatever `compact` says.
 */
export const NARROW_MAP_WIDTH = 640

type AttributionMap = {
  getContainer(): HTMLElement
  getCanvasContainer(): HTMLElement
  on(type: 'resize', listener: () => void): unknown
  off(type: 'resize', listener: () => void): unknown
}

/**
 * Folds the compact attribution while the map is no wider than `NARROW_MAP_WIDTH`, as on a phone:
 * there MapLibre's opened box (four licences on the floodplain page) covered a sixth of the map
 * above the bottom sheet. A wider map keeps MapLibre's own look (the credits open until the first
 * drag). A map built with `compact: false` has no compact box, and one without attribution has no
 * box at all: both are left alone. The ⓘ still opens the credits, and they then stay open.
 */
export function keepAttributionFoldedWhenNarrow(map: AttributionMap): () => void {
  const watch = watchAttribution(map.getContainer(), () => map.getCanvasContainer().offsetWidth <= NARROW_MAP_WIDTH)
  // A map narrowed after it loaded (a pane dragged, a window resized) folds an untouched box too.
  map.on('resize', watch.fold)
  return () => {
    map.off('resize', watch.fold)
    watch.release()
  }
}

function watchAttribution(container: HTMLElement, foldHere: () => boolean) {
  let userOpened = false
  const fold = () => {
    const attribution = container.querySelector<HTMLElement>('.maplibregl-ctrl-attrib.maplibregl-compact')
    if (!attribution || userOpened || !attribution.classList.contains('maplibregl-compact-show')) return
    if (!foldHere()) return
    attribution.classList.remove('maplibregl-compact-show')
    // MapLibre's own fold leaves `open` set on the <details>; match it so its toggle keeps working.
    attribution.setAttribute('open', '')
  }
  const onClick = (event: Event) => {
    const target = event.target as Element | null
    if (target?.closest('.maplibregl-ctrl-attrib-button')) userOpened = true
  }
  const observer = new MutationObserver(fold)
  observer.observe(container, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true })
  container.addEventListener('click', onClick, true)
  fold()
  return {
    fold,
    release: () => {
      observer.disconnect()
      container.removeEventListener('click', onClick, true)
    },
  }
}
