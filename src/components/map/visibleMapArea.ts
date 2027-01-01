import { visibleMapInsets, type CameraInsets, type ScreenRect } from '@pgmaps/geo-toolkit/map/camera-framing'
import { VISIBLE_MAP_PANELS_CHANGE, workspaceMapPanels } from '@pgmaps/geo-toolkit/workspace/visible-map-panels'

const PANELS = '[data-map-mobile-sheet="true"], [data-map-feature-card-panel="true"], [data-map-right-sidebar="true"]'
const HIDDEN =
  '[data-map-sidebar-wrapper="true"][aria-hidden="true"], [data-map-right-sidebar="true"][aria-hidden="true"]'

/**
 * The part of a map no sheet, card or side panel covers, and word of it changing: the toolkit's
 * `useFlyToSelection` measures the same way for a point, and this is for a page that frames
 * something larger. A phone's card is read at the height it is going to, not the one it is passing.
 */
export function watchVisibleMapArea(
  map: { getContainer: () => HTMLElement },
  workspaceRoot: HTMLElement | null | undefined,
  interactions: EventTarget,
  onChange: () => void,
): { insets: () => CameraInsets; stop: () => void } {
  const container = map.getContainer()
  const root = workspaceRoot ?? container.closest<HTMLElement>('[data-map-layout-root="true"]') ?? container
  const panels = () =>
    Array.from(new Set([...root.querySelectorAll<HTMLElement>(PANELS), ...workspaceMapPanels(interactions)]))

  const insets = () => {
    const bounds = container.getBoundingClientRect()
    const rects: ScreenRect[] = []
    for (const panel of panels()) {
      if (!panel.getClientRects().length || panel.closest(HIDDEN)) continue
      if (panel.dataset.featureCardState === 'closing') continue
      const rect = panel.getBoundingClientRect()
      const going = panel.dataset.mapTargetVisibleHeight
      rects.push(
        going !== undefined && Number.isFinite(Number(going))
          ? {
              left: rect.left,
              right: rect.right,
              top: bounds.bottom - Math.max(0, Number(going)),
              bottom: bounds.bottom,
            }
          : rect,
      )
    }
    return visibleMapInsets(bounds, rects)
  }

  // A panel under a finger reports every height it passes; the one it is let go at is the answer.
  let held = false
  const changed = () => {
    if (!held) onChange()
  }
  const hold = (event: PointerEvent) => {
    held = event.target instanceof Element && event.target.closest(PANELS) != null
  }
  const release = () => {
    if (!held) return
    held = false
    onChange()
  }
  window.addEventListener('pointerdown', hold, true)
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)

  const observer = new MutationObserver(changed)
  const watch = () => {
    observer.disconnect()
    for (const panel of panels())
      observer.observe(panel, {
        attributes: true,
        attributeFilter: ['data-map-target-visible-height', 'data-feature-card-state', 'aria-hidden'],
      })
  }
  const found = () => {
    watch()
    changed()
  }
  // A side panel sliding resizes the map on every frame; one answer for where it stops is enough.
  let timer: ReturnType<typeof setTimeout> | undefined
  const resized = new ResizeObserver(() => {
    clearTimeout(timer)
    timer = setTimeout(changed, 80)
  })
  resized.observe(container)
  interactions.addEventListener(VISIBLE_MAP_PANELS_CHANGE, found)
  watch()
  return {
    insets,
    stop: () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', hold, true)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      resized.disconnect()
      observer.disconnect()
      interactions.removeEventListener(VISIBLE_MAP_PANELS_CHANGE, found)
    },
  }
}
