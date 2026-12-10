import { useStoredImageryBasemap } from '@/components/ui/map-satellite-imagery'
import { useGalleryIdentify } from '@/components/layer-gallery/useGalleryIdentify'
import { useLayerGallery } from '@/components/layer-gallery/useLayerGallery'
import { useCallback, useState } from 'react'
import type { MapRef } from '@/components/ui/map'
import type { TerrainLayer } from './TerrainLayerSelect'

export type FitRequest = { revision: number; target: 'roads' | 'active' | 'terrain' }

/** Where the plan's legend sits: folded over the map's corner, or in a strip of its own under it. */
export type PlanLegendPlacement = 'map' | 'below'
/** How the plan's toolbar lays out: wrapped to the map's width, one row along the top, or one column down the side. */
export type PlanToolbarLayout = 'wrap' | 'top' | 'side'

const LEGEND_PLACEMENT_KEY = 'pgmaps-road-legend-placement'
const TOOLBAR_LAYOUT_KEY = 'pgmaps-road-plan-toolbar'

function readStored<T extends string>(key: string, values: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return values.includes(value as T) ? (value as T) : fallback
  } catch {
    return fallback
  }
}

/** A layout choice is this browser's, like the symbol style; it still holds for the session without storage. */
function useStoredChoice<T extends string>(key: string, values: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => readStored(key, values, fallback))
  const choose = useCallback(
    (next: T) => {
      setValue(next)
      try {
        localStorage.setItem(key, next)
      } catch {
        /* The choice stays for this session when browser storage is unavailable. */
      }
    },
    [key],
  )
  return [value, choose] as const
}

const LEGEND_PLACEMENTS = ['map', 'below'] as const
const TOOLBAR_LAYOUTS = ['wrap', 'top', 'side'] as const

/** The map controls and any configured ribbon commands edit the same display state. */
export function usePlanDisplay() {
  const [navigationMap, setNavigationMap] = useState<MapRef | null>(null)
  const zoom = navigationMap
    ? (step: number) => navigationMap.zoomTo(navigationMap.getZoom() + step, { duration: 300 })
    : undefined
  const [terrainLayer, setTerrainLayer] = useState<TerrainLayer>('hillshade')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const [legendPlacement, setLegendPlacement] = useStoredChoice<PlanLegendPlacement>(
    LEGEND_PLACEMENT_KEY,
    LEGEND_PLACEMENTS,
    'map',
  )
  const [toolbarLayout, setToolbarLayout] = useStoredChoice<PlanToolbarLayout>(
    TOOLBAR_LAYOUT_KEY,
    TOOLBAR_LAYOUTS,
    'wrap',
  )
  const [showContours, setShowContours] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const [showEarthwork, setShowEarthwork] = useState(true)
  const [notesOpen, setNotesOpen] = useState(false)
  // These opaque imagery layers share the same place under the road linework.
  const [imagery, setImagery] = useState<'sentinel' | 'wayback' | null>(null)
  const showSentinel = imagery === 'sentinel'
  const setImageryVisible = useCallback(
    (layer: 'sentinel' | 'wayback', value: boolean | ((shown: boolean) => boolean)) => {
      setImagery((current) => {
        const visible = typeof value === 'function' ? value(current === layer) : value
        return visible ? layer : current === layer ? null : current
      })
    },
    [],
  )
  const setShowSentinel = useCallback(
    (value: boolean | ((shown: boolean) => boolean)) => setImageryVisible('sentinel', value),
    [setImageryVisible],
  )
  const setShowWayback = useCallback(
    (value: boolean | ((shown: boolean) => boolean)) => setImageryVisible('wayback', value),
    [setImageryVisible],
  )
  const [showHrdem, setShowHrdem] = useState(true)
  // Map or satellite, kept in this browser: the plan's Basemap button and the Layers list's Base map both set it.
  const [basemap, setBasemap] = useStoredImageryBasemap('pgmaps-road-basemap')
  // Off, the plan is drawn on a plain background (*None* in the Basemap button, the eye in Layers); for this session.
  const [showBasemap, setShowBasemap] = useState(true)
  // A part-transparent overlay, so it can sit over either imagery layer.
  const [showCanopy, setShowCanopy] = useState(false)
  const [showForestData, setShowForestData] = useState(false)
  // A terrain raster of the person's own (a bare earth, hillshade or slope GeoTIFF), drawn by view window.
  const [showTerrainData, setShowTerrainData] = useState(false)
  // Reference layers from the layer gallery (docs/layer-gallery.md): kept in this browser, never in the project.
  const gallery = useLayerGallery('road')
  const [galleryOpen, setGalleryOpen] = useState(false)
  // *What's here?*: switched in the Layers list, its clicks taken on the plan (`GalleryIdentifyClicks`).
  const galleryIdentify = useGalleryIdentify(gallery.entries)
  // Why the plan cannot give *What's here?* its clicks now (a plan tool in hand), set by the plan.
  const [galleryReadBlocked, setGalleryReadBlocked] = useState<string | undefined>()
  // The card stands in for the Layers list where the page has none (an access investigation). Closing it keeps the
  // layers drawn; opening the gallery shows it again.
  const [galleryCardClosed, setGalleryCardClosed] = useState(false)
  const openGallery = useCallback(() => {
    setGalleryCardClosed(false)
    setGalleryOpen(true)
  }, [])
  const [fitRequest, setFitRequest] = useState<FitRequest>({ revision: 0, target: 'roads' })
  const fit = (target: FitRequest['target']) =>
    setFitRequest((previous) => ({ revision: previous.revision + 1, target }))
  return {
    navigationMap,
    setNavigationMap,
    zoom,
    terrainLayer,
    setTerrainLayer,
    settingsOpen,
    setSettingsOpen,
    legendOpen,
    setLegendOpen,
    legendPlacement,
    setLegendPlacement,
    toolbarLayout,
    setToolbarLayout,
    showContours,
    setShowContours,
    showLabels,
    setShowLabels,
    showEarthwork,
    setShowEarthwork,
    notesOpen,
    setNotesOpen,
    showWayback: imagery === 'wayback',
    setShowWayback,
    showSentinel,
    setShowSentinel,
    showHrdem,
    setShowHrdem,
    basemap,
    setBasemap,
    showBasemap,
    setShowBasemap,
    showCanopy,
    setShowCanopy,
    showForestData,
    setShowForestData,
    showTerrainData,
    setShowTerrainData,
    gallery,
    galleryIdentify,
    galleryReadBlocked,
    setGalleryReadBlocked,
    galleryOpen,
    setGalleryOpen,
    openGallery,
    galleryCardClosed,
    setGalleryCardClosed,
    fitRequest,
    fit,
  }
}
