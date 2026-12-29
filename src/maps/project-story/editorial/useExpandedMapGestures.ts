import { useEffect } from 'react'
import type * as MapLibre from 'maplibre-gl'

/** ExpandableMedia keeps the same map alive while the article gives way to a dialog. */
export function useExpandedMapGestures(map: MapLibre.Map | null, passive: boolean) {
  useEffect(() => {
    if (!map || passive) return
    const panel = map.getContainer().closest('.editorial-expandable')
    if (!panel) return
    const { cooperativeGestures, scrollZoom } = map
    const cooperative = cooperativeGestures.isEnabled()
    const wheel = scrollZoom.isEnabled()
    let active = false
    const sync = () => {
      const expanded = panel.getAttribute('aria-modal') === 'true'
      if (active === expanded) return
      active = expanded
      if (cooperative) {
        if (expanded) cooperativeGestures.disable()
        else cooperativeGestures.enable()
      }
      if (!wheel) {
        if (expanded) scrollZoom.enable()
        else scrollZoom.disable()
      }
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(panel, { attributes: true, attributeFilter: ['aria-modal'] })
    return () => observer.disconnect()
  }, [map, passive])
}
