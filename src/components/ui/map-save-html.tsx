import { lazy, Suspense, useCallback, useState } from 'react'
import { FileCode2 } from 'lucide-react'
import type { Map as MapLibreMap } from 'maplibre-gl'

import { useMap } from '@/components/ui/map'

const Dialog = lazy(() => import('./map-save-html-dialog'))

/**
 * *Save as a web page* for the map this renders inside (`docs/map-html.md`): `open` for the button or menu entry, and
 * the dialog to render. `MapEssentials` already offers it; a map without the essentials uses this in its own
 * controls.
 */
export function useMapSaveHtml() {
  return useSaveHtmlOf(useMap().map)
}

/** The same for a map the page holds itself, outside the shared `Map`. */
export function useSaveHtmlOf(map: MapLibreMap | null) {
  const [shown, setShown] = useState(false)
  const open = useCallback(() => setShown(true), [])
  return {
    open,
    dialog: shown && map && (
      <Suspense fallback={null}>
        <Dialog map={map} onClose={() => setShown(false)} />
      </Suspense>
    ),
  }
}

/** The same as a plain button, for a page's own row of map buttons, which gives it its look. */
export function MapSaveHtmlButton({ className }: { className?: string }) {
  const { open, dialog } = useMapSaveHtml()
  return (
    <>
      <button
        type="button"
        className={className}
        title="Save this map as a web page"
        aria-label="Save this map as a web page"
        onClick={open}
      >
        <FileCode2 size={19} aria-hidden="true" />
      </button>
      {dialog}
    </>
  )
}
