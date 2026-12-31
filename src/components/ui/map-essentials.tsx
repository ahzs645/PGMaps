import { useContext, useCallback, useState, type ReactNode } from 'react'

import { useIsMobile } from '@/hooks/useIsMobile'
import { MapCameraKeys, MapShortcutsDialog } from '@/components/ui/map-camera-keys'
import { MapContextMenu, type MapMenuPoint } from '@/components/ui/map-context-menu'
import { useMapSaveHtml } from '@/components/ui/map-save-html'
import { MapStatusBar } from '@/components/ui/map-status-bar'
import type { BearingReference } from '@pgmaps/geo-toolkit/calculations/bearings'
import { MapWhatsHere } from '@/components/ui/map-whats-here'
import { DEFAULT_MAP_CONTROLS } from './map-controls'
import { MapExtras } from './map-extras'

/**
 * What every PGMaps map gets without asking (`docs/shared-ui.md`, **Map essentials**): the
 * right-click menu (coordinates, copy, *What's here?*, colour-vision preview), the status bar
 * (pointer coordinate, terrain elevation, zoom, bearing, pitch), the camera keys (N, U, R, ?) and
 * saving the map as a web page.
 *
 * The application's `Map` and `SharedMap` render it, so a page only meets it to switch a part off:
 * `essentials={false}` on a map that owns its camera or its right-click, or e.g.
 * `essentials={{ statusBar: false }}`. A map with `controls={null}` (an inset, a figure) leaves it
 * out unless the page asks.
 */
export interface MapEssentialsOptions {
  /** The right-click / long-press menu and its *What's here?* card. Default on. */
  contextMenu?: boolean
  /** The bottom-left readout. Default on, except on phones, which have no pointer to follow. */
  statusBar?: boolean
  /** How the status bar labels the map's bearing: true or magnetic north (`docs/map-options.md`). Left out, it prints an unlabelled bearing as before. */
  bearingReference?: BearingReference
  /** N, U, R and ?. Default on. */
  cameraKeys?: boolean
  /** *Save as a web page* in the menu and the status bar (`docs/map-html.md`). Default on. */
  saveHtml?: boolean
  /** Keep the notebook mounted when the narrative temporarily covers a map. */
  toolsHidden?: boolean
}

export function MapEssentials({
  contextMenu = true,
  statusBar = true,
  bearingReference,
  cameraKeys = true,
  saveHtml = true,
  toolsHidden = false,
  tools = true,
  controls = DEFAULT_MAP_CONTROLS,
}: MapEssentialsOptions & { tools?: boolean; controls?: ReactNode }) {
  const extras = useContext(MapExtras)
  const isMobile = useIsMobile()
  const [whatsHere, setWhatsHere] = useState<MapMenuPoint | null>(null)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const showShortcuts = useCallback(() => setShortcutsOpen(true), [])
  const save = useMapSaveHtml()
  const onSaveHtml = saveHtml ? save.open : undefined

  return (
    <>
      {tools && extras?.tools(controls, toolsHidden)}
      {statusBar && !isMobile && <MapStatusBar bearingReference={bearingReference} onSaveHtml={onSaveHtml} />}
      {cameraKeys && <MapCameraKeys onHelp={showShortcuts} />}
      {contextMenu && (
        <MapContextMenu onWhatsHere={setWhatsHere} onSaveHtml={onSaveHtml} onShowShortcuts={showShortcuts} />
      )}
      {whatsHere && (
        <MapWhatsHere key={`${whatsHere.x},${whatsHere.y}`} point={whatsHere} onClose={() => setWhatsHere(null)} />
      )}
      {save.dialog}
      <MapShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </>
  )
}

/**
 * The map menu alone, with *What's here?* and *Save as a web page*: for a full map that draws its own controls
 * (`controls={null}`) and has no room for the rest. Render it inside the map.
 */
export function MapMenu() {
  return <MapEssentials tools={false} statusBar={false} cameraKeys={false} />
}

/**
 * Whether a map renders the essentials: an explicit `essentials` wins; otherwise a map that shows
 * no controls is taken for an inset or a figure and goes without.
 */
export function resolveMapEssentials(
  essentials: MapEssentialsOptions | boolean | undefined,
  controls: unknown,
): MapEssentialsOptions | null {
  if (essentials === false) return null
  if (essentials === undefined && controls === null) return null
  return essentials === true || essentials === undefined ? {} : essentials
}
