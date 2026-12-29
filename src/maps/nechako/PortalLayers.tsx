import { useObserveMapViewport } from '@/components/ui/map-viewport'
import { StyledSelect } from '@/components/ui/form-field'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import {
  FileUp,
  ImageDown,
  Info,
  Layers3,
  Library,
  PenLine,
  Plus,
  Shapes,
  Table2,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Map, useMap } from '@/components/ui/map'
import { MapRasterLayer } from '@/components/ui/map-layers'
import { InlineAlert, MapOverlay } from '@/components/ui/map-panels'
import { MapControls, MapScaleBar } from '@/components/ui/map-controls'
import { MapControlOverflow, type MapControlOverflowItem } from '@/components/ui/map-control-overflow'
import {
  MapBasemapControl,
  SatelliteImagery,
  TOPO_BASEMAPS,
  TopoImagery,
  basemapStyles,
  type BasemapWithTopo,
} from '@/components/ui/map-satellite-imagery'
import { BELOW_MAP_TOOLBAR, MapToolbar, MapToolbarGroup } from '@/components/ui/map-toolbar'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { MapToolToggle } from '@/components/ui/map-tool-toggle'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { DialogShell } from '@/components/ui/dialog-shell'
import { RibbonPaneColumns, RibbonPaneHost, RibbonTaskPane } from '@/components/interfaces/RibbonTaskPane'
import { MapLayersPane } from '@/components/map-layers/MapLayersPane'
import {
  BaseMapGroup,
  LayerBranch,
  LayerEye,
  layerQuietActionClass,
  layerRowActionClass,
  type BasemapChoice,
  type MapLayerSwitch,
} from '@/components/map-layers/LayerTree'
import { useIsMobile } from '@/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import { downloadText } from '@/lib/download'
import { PortalProjectManager } from './PortalProjectManager'
import { PortalMapExport } from './PortalMapExport'
import { PortalVectors, VectorLayers } from './PortalVectors'
import { refreshSharedLayer, sameMapService, workspaceRenderOrder } from './data/nativeLayers'
import { checkedSldUrl } from './data/vectorStyle'
import type { PortalMapPane } from './data/portalCapabilities'
import {
  checkedLayerDisplayName,
  importWorkspace,
  wmsDisplayName,
  type ActiveWms,
  type Workspace,
} from './data/workspace'
import { loadSnapshotCapabilities, loadSnapshotSources, type CatalogueSource } from './data/showcase'
import {
  errorText,
  portalRead,
  isWmsSource,
  loadPortalSources,
  loadWmsCapabilities,
  wmsLegend,
  wmsTiles,
  wmsUrl,
  type PortalSource,
  type WmsCapabilities,
} from '@/lib/nechakoPortal'

type ActiveLayer = ActiveWms
type Inspection = { layer: string; text: string; loading?: boolean; error?: boolean }
/** The portal map's task panes, one open at a time beside the map (a sheet on a phone). */
type MapPane = 'layers' | 'add' | 'identify' | 'data' | 'process'

function LayerRename({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(name)
  const [error, setError] = useState('')
  if (!editing)
    return (
      <Button
        size="sm"
        variant="outline"
        aria-label={`Rename ${name}`}
        onClick={() => {
          setDraft(name)
          setError('')
          setEditing(true)
        }}
      >
        Rename
      </Button>
    )
  return (
    <div className="space-y-2">
      <label className="block text-xs">
        Layer name
        <input
          aria-label={`New name for ${name}`}
          className="mt-1 w-full rounded border bg-background p-2 text-base"
          maxLength={200}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            try {
              onSave(checkedLayerDisplayName(draft))
              setEditing(false)
              setError('')
            } catch (reason) {
              setError(errorText(reason))
            }
          }}
        >
          Save layer name
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setEditing(false)
            setError('')
          }}
        >
          Cancel rename
        </Button>
      </div>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </div>
  )
}

function Identify({
  selected,
  onResult,
  onMapError,
}: {
  selected?: ActiveLayer
  onResult: (result: Inspection) => void
  onMapError: (message: string) => void
}) {
  const { map, isLoaded } = useMap()
  const source = selected?.source
  const layer = selected?.layer
  const style = selected?.style
  const formats = selected?.formats
  const name = selected ? wmsDisplayName(selected) : ''
  useEffect(() => {
    if (!map || !isLoaded) return
    const controller = new AbortController()
    let request: AbortController | undefined
    const click = async (event: MapMouseEvent) => {
      if (!source || !layer) return
      request?.abort()
      request = new AbortController()
      const current = request
      onResult({ layer: name, text: 'Looking up this location…', loading: true })
      const width = Math.round(map.getCanvas().clientWidth)
      const height = Math.round(map.getCanvas().clientHeight)
      // Use the exact Web Mercator tile containing the click. This works at any
      // bearing/pitch and avoids treating a rotated screen as an unrotated WMS map.
      const world = 20037508.342789244
      const z = Math.min(20, Math.max(0, Math.floor(map.getZoom())))
      const n = 2 ** z
      const lng = ((((event.lngLat.lng + 180) % 360) + 360) % 360) - 180
      const lat = (Math.max(-85.05112878, Math.min(85.05112878, event.lngLat.lat)) * Math.PI) / 180
      const tx = ((lng + 180) / 360) * n
      const ty = ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n
      const x = Math.floor(tx),
        y = Math.floor(ty),
        size = (2 * world) / n
      const bbox = [-world + x * size, world - (y + 1) * size, -world + (x + 1) * size, world - y * size].join(',')
      const format =
        formats?.find((value) => ['application/json', 'application/geo+json'].includes(value)) ?? 'text/plain'
      const url = wmsUrl(source.resource, {
        REQUEST: 'GetFeatureInfo',
        LAYERS: layer.name,
        QUERY_LAYERS: layer.name,
        STYLES: style ?? '',
        SRS: 'EPSG:3857',
        BBOX: bbox,
        WIDTH: '256',
        HEIGHT: '256',
        X: String(Math.min(255, Math.floor((tx - x) * 256))),
        Y: String(Math.min(255, Math.floor((ty - y) * 256))),
        FORMAT: 'image/png',
        INFO_FORMAT: format,
        FEATURE_COUNT: '10',
        // QGIS Server answers a point layer only on its exact pixel without these (the eDNA sites); other servers
        // ignore them.
        FI_POINT_TOLERANCE: '16',
        FI_LINE_TOLERANCE: '8',
      })
      if (!width || !height) return
      const timeout = setTimeout(() => current.abort(), 30000)
      try {
        const response = await fetch(url, { credentials: 'omit', signal: current.signal })
        if (!response.ok) throw new Error(`Identify HTTP ${response.status}`)
        const text = await response.text()
        if (/ServiceException|ExceptionReport/.test(text))
          throw new Error(
            text
              .replace(/<[^>]*>/g, ' ')
              .trim()
              .slice(0, 500),
          )
        let readable = text
        if (format.includes('json')) {
          const value = JSON.parse(text)
          readable =
            Array.isArray(value.features) && !value.features.length
              ? 'No features at this location.'
              : JSON.stringify(value, null, 2)
        }
        if (request === current && !controller.signal.aborted)
          onResult({ layer: name, text: readable || 'No attributes returned.' })
      } catch (error) {
        if (request === current && !controller.signal.aborted)
          onResult({ layer: name, text: errorText(error), error: true })
      } finally {
        clearTimeout(timeout)
      }
    }
    const fail = (event: { error: { message: string } }) => onMapError(event.error.message)
    map.on('click', click)
    map.on('error', fail)
    return () => {
      controller.abort()
      request?.abort()
      map.off('click', click)
      map.off('error', fail)
    }
  }, [map, isLoaded, source, layer, style, formats, name, onResult, onMapError])
  return null
}

function LayerLegend({ active }: { active: ActiveLayer }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="rounded-md border p-3">
      <p className="mb-2 text-sm font-medium">{wmsDisplayName(active)}</p>
      {failed ? (
        <p className="text-xs text-muted-foreground">The service could not provide a legend.</p>
      ) : (
        <img
          src={wmsLegend(active.source.resource, active.layer.name, active.style)}
          alt={`Legend for ${wmsDisplayName(active)}`}
          onError={() => setFailed(true)}
          className="max-h-72 max-w-full bg-white"
        />
      )}
    </div>
  )
}

export function PortalLayers({
  workspace,
  setWorkspace,
  onBounds,
  catalogueSource = 'live',
  layout = 'workbench',
  projectsOpen = false,
  onProjectsClose,
  onOpenFiles,
  onOpenSourceLayers,
  onOpenWorkbench,
  initialBounds,
  requestedPane,
  exportOpen = false,
  onExportClose,
  onOpenExport,
}: {
  workspace: Workspace
  setWorkspace: React.Dispatch<React.SetStateAction<Workspace>>
  onBounds: (bounds: [number, number, number, number]) => void
  catalogueSource?: CatalogueSource
  layout?: 'workbench' | 'portal'
  projectsOpen?: boolean
  onProjectsClose?: () => void
  onOpenFiles?: () => void
  onOpenSourceLayers?: () => void
  onOpenWorkbench?: () => void
  initialBounds?: [number, number, number, number]
  requestedPane?: { pane: PortalMapPane; revision: number }
  exportOpen?: boolean
  onExportClose?: () => void
  onOpenExport?: () => void
}) {
  const [sources, setSources] = useState<PortalSource[]>([])
  const [sourceUrl, setSourceUrl] = useState('')
  const [caps, setCaps] = useState<WmsCapabilities | null>(null)
  const [layerName, setLayerName] = useState('')
  const [style, setStyle] = useState('')
  const [activeStyleError, setActiveStyleError] = useState('')
  const [verifyingId, setVerifyingId] = useState('')
  const active = workspace.layers
  const setActive = (value: React.SetStateAction<ActiveLayer[]>) =>
    setWorkspace((current) => ({ ...current, layers: typeof value === 'function' ? value(current.layers) : value }))
  const [drawing, setDrawing] = useState(false)
  const [sketch, setSketch] = useState<GeoJSON.FeatureCollection>({ type: 'FeatureCollection', features: [] })
  const [picked, setPicked] = useState<{ id: string; index: number }>()
  const phone = useIsMobile()
  const [pane, setPane] = useState<MapPane | null>(null)
  const [drawOpen, setDrawOpen] = useState(false)
  const [paneSlot, setPaneSlot] = useState<HTMLDivElement | null>(null)
  const [paneDocked, setPaneDocked] = useState(false)
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({ 'group:wms': true, 'group:vectors': true })
  const vectorHistory = useRef<Workspace['vectors'][]>([])
  const togglePane = (next: MapPane) => setPane((current) => (current === next ? null : next))
  const toggleRow = (key: string, fallback = false) =>
    setOpenRows((current) => ({ ...current, [key]: !(current[key] ?? fallback) }))
  const [localExportOpen, setLocalExportOpen] = useState(false)
  useEffect(() => {
    if (!requestedPane) return
    if (requestedPane.pane === 'draw') setDrawOpen(true)
    else setPane(requestedPane.pane)
  }, [requestedPane])
  const onVectorSelect = useCallback(
    (id: string, index: number) => {
      setPicked({ id, index })
      // A clicked feature is the one the records and the geometry operations start from.
      if (layout === 'portal') setPane((current) => (current === 'process' ? current : 'data'))
    },
    [layout],
  )
  const basemap: BasemapWithTopo = workspace.basemap ?? 'map'
  const setBasemap = (value: BasemapWithTopo) => setWorkspace((current) => ({ ...current, basemap: value }))
  // The base map's eye: hidden, the map is a plain background, to look at the portal's layers alone.
  const [basemapShown, setBasemapShown] = useState(true)
  const [workspaceRevision, setWorkspaceRevision] = useState(0)
  const renderOrder = workspaceRenderOrder(workspace)
  const rasterOrder =
    renderOrder.map((item) => item.id).join('|') +
    '|' +
    workspace.vectors
      .filter((item) => item.visible)
      .map((item) => item.id)
      .join('|')
  const [workspaceError, setWorkspaceError] = useState('')
  const [workspaceMessage, setWorkspaceMessage] = useState('')
  const [identifyId, setIdentifyId] = useState('')
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [catalogueError, setCatalogueError] = useState('')
  const [capError, setCapError] = useState('')
  const [loading, setLoading] = useState(true)
  const [capLoading, setCapLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const [mapError, setMapError] = useState('')
  const mapRef = useRef<import('maplibre-gl').Map>(null)
  const source = sources.find((item) => item.resource === sourceUrl)
  const layer = caps?.layers.find((item) => item.name === layerName)
  const selected = active.find((item) => item.id === identifyId)
  const onResult = useCallback(
    (result: Inspection) => {
      setInspection(result)
      if (layout === 'portal') setPane('identify')
    },
    [layout],
  )
  const onMapError = useCallback((message: string) => setMapError(message), [])
  const onCamera = useCallback(
    (camera: Workspace['camera']) => setWorkspace((current) => ({ ...current, camera })),
    [setWorkspace],
  )
  const applyWorkspace = (value: unknown) => {
    const imported = importWorkspace(value)
    setWorkspace(imported)
    setWorkspaceRevision((revision) => revision + 1)
    setPicked(undefined)
    mapRef.current?.jumpTo(imported.camera)
    setIdentifyId('')
    setInspection(null)
    setWorkspaceError('')
    setWorkspaceMessage('Workspace loaded. Native conversion warnings appear below.')
  }

  useEffect(() => {
    const controller = new AbortController()
    let cancelled = false
    const timeout = setTimeout(() => controller.abort(), 30000)
    const loadSources = catalogueSource === 'snapshot' ? loadSnapshotSources : loadPortalSources
    loadSources(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return
        setSources(items)
        setCapLoading(items.some(isWmsSource))
        setSourceUrl(
          (current) =>
            (items.some((item) => item.resource === current) ? current : '') ||
            items.find((item) => item.name === 'Watershed Context')?.resource ||
            items.find(isWmsSource)?.resource ||
            '',
        )
      })
      .catch((error) => {
        if (cancelled) return
        if (!controller.signal.aborted) setCatalogueError(errorText(error))
        else setCatalogueError('The catalogue request timed out.')
      })
      .finally(() => {
        clearTimeout(timeout)
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [retry, catalogueSource])

  useEffect(() => {
    if (!source || !isWmsSource(source)) return
    const controller = new AbortController()
    let cancelled = false
    const timeout = setTimeout(() => controller.abort(), 30000)
    const loadCapabilities = catalogueSource === 'snapshot' ? loadSnapshotCapabilities : loadWmsCapabilities
    loadCapabilities(source, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return
        setCaps(value)
        setLayerName(value.layers.find((item) => item.name === 'main map')?.name ?? value.layers[0]?.name ?? '')
      })
      .catch((error) => {
        if (cancelled) return
        if (!controller.signal.aborted) setCapError(errorText(error))
        else setCapError('The service request timed out.')
      })
      .finally(() => {
        clearTimeout(timeout)
        if (!cancelled) setCapLoading(false)
      })
    return () => {
      cancelled = true
      clearTimeout(timeout)
      controller.abort()
    }
  }, [source, retry, catalogueSource])

  // A saved portal project's layers arrive unverified: not queryable, with no identify formats. Those a bundled
  // catalogue service advertises take its capabilities as soon as the catalogue is read, so the default eDNA map
  // identifies its sites on a click and zooms to its layers, as the portal does. Live services wait for Verify.
  const matchedLayers = useRef(new Set<string>())
  useEffect(() => {
    if (catalogueSource !== 'snapshot' || !sources.length) return
    const pending = active.filter(
      (item) => !item.layer.queryable && !item.formats.length && !matchedLayers.current.has(item.id),
    )
    if (!pending.length) return
    const controller = new AbortController()
    const services = new globalThis.Map<string, Promise<WmsCapabilities>>()
    void Promise.all(
      pending.map(async (item) => {
        const service = sources.find(
          (source) => isWmsSource(source) && sameMapService(source.resource, item.source.resource),
        )
        if (!service) return null
        if (!services.has(service.resource))
          services.set(service.resource, loadSnapshotCapabilities(service, controller.signal))
        const capabilities = await services.get(service.resource)!
        const named = capabilities.layers.find((layer) => layer.name === item.layer.name)
        if (!named || !named.crs.some((crs) => crs.toUpperCase() === 'EPSG:3857')) return null
        return { id: item.id, layer: { ...named, title: item.layer.title }, formats: capabilities.featureInfoFormats }
      }),
    )
      .then((results) => {
        if (controller.signal.aborted) return
        for (const item of pending) matchedLayers.current.add(item.id)
        const verified = new globalThis.Map(
          results.filter((result) => result !== null).map((result) => [result.id, result]),
        )
        if (!verified.size) return
        setWorkspace((current) => {
          const layers = current.layers.map((value) => {
            const match = verified.get(value.id)
            return match ? { ...value, layer: match.layer, formats: match.formats } : value
          })
          return { ...current, layers }
        })
        // Identify the topmost shown layer that can answer, as the portal identifies on its first click.
        setIdentifyId((current) => {
          if (current) return current
          const top = [...active]
            .reverse()
            .find((item) => item.visible !== false && verified.get(item.id)?.layer.queryable)
          return top?.id ?? current
        })
      })
      .catch(() => {
        // The layers stay as they were; Verify service reads the live capabilities.
      })
    return () => controller.abort()
  }, [active, sources, catalogueSource, setWorkspace])

  const tiles = useMemo(
    () => active.map((item) => ({ ...item, tiles: [wmsTiles(item.source.resource, item.layer.name, item.style)] })),
    [active],
  )
  const canRender = layer?.crs.includes('EPSG:3857') && caps?.mapFormats.includes('image/png')
  const add = () => {
    if (!source || !layer || !caps || !canRender) return
    const id = `${source.resource}|${layer.name}|${style}`
    setActive((current) =>
      current.some((item) => item.id === id)
        ? current
        : [...current, { id, source, layer, style, opacity: 0.75, formats: caps.featureInfoFormats }],
    )
    if (layer.queryable) setIdentifyId(id)
    setInspection(null)
    setMapError('')
  }

  const cataloguePanel = (
    <>
      <h2 className="text-xl font-semibold">
        {catalogueSource === 'snapshot' ? 'Bundled portal catalogue' : 'Live portal layers'}
      </h2>
      <p className="text-sm text-muted-foreground">
        Choose a service, then add its named layers to the map. Groups use the portal’s original symbology.
        {catalogueSource === 'snapshot' &&
          ' Service definitions load from the repository; map imagery and identify still use the live services.'}
      </p>
      {loading && !catalogueError && (
        <InlineAlert loading>Loading the {catalogueSource === 'snapshot' ? 'bundled' : 'live'} catalogue…</InlineAlert>
      )}
      {catalogueError && (
        <InlineAlert tone="error" title="Catalogue unavailable">
          {catalogueError}
        </InlineAlert>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setLoading(true)
          setCatalogueError('')
          setCaps(null)
          setCapError('')
          setStyle('')
          setCapLoading(!!sourceUrl)
          setRetry((value) => value + 1)
        }}
      >
        Refresh catalogue
      </Button>
      <label className="block text-sm font-medium">
        Map service
        <StyledSelect
          aria-label="Map service"
          className="mt-1 w-full rounded-md border bg-background p-2 text-base"
          value={sourceUrl}
          onChange={(event) => {
            setCaps(null)
            setCapError('')
            setStyle('')
            setCapLoading(!!event.target.value)
            setSourceUrl(event.target.value)
          }}
        >
          <option value="">Choose a service</option>
          {sources.filter(isWmsSource).map((item) => (
            <option key={item.resource} value={item.resource}>
              {item.name}
            </option>
          ))}
        </StyledSelect>
      </label>
      <p className="text-xs text-muted-foreground">
        {sources.filter(isWmsSource).length} WMS services in the current catalogue. HTTPS basemaps remain available in
        PGMaps.
      </p>
      {capLoading && !capError && <InlineAlert loading>Loading service layers…</InlineAlert>}
      {capError && (
        <InlineAlert tone="error" title="Service unavailable">
          {capError}
        </InlineAlert>
      )}
      {caps && (
        <>
          <label className="block text-sm font-medium">
            Named layer or group ({caps.layers.length})
            <StyledSelect
              aria-label="Named layer or group"
              className="mt-1 w-full rounded-md border bg-background p-2 text-base"
              value={layerName}
              onChange={(event) => {
                setLayerName(event.target.value)
                setStyle('')
              }}
            >
              {caps.layers.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.title}
                </option>
              ))}
            </StyledSelect>
          </label>
          {(layer?.styles.length ?? 0) > 0 && (
            <label className="block text-sm font-medium">
              Layer style
              <StyledSelect
                aria-label="Layer style"
                className="mt-1 w-full rounded-md border bg-background p-2 text-base"
                value={style}
                onChange={(event) => setStyle(event.target.value)}
              >
                <option value="">Service default</option>
                {layer?.styles.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.title}
                  </option>
                ))}
              </StyledSelect>
            </label>
          )}
          {!canRender && (
            <InlineAlert tone="warning">
              This layer does not advertise PNG maps in Web Mercator; it cannot be added to this view.
            </InlineAlert>
          )}
          <Button onClick={add} disabled={!canRender}>
            Add layer to map
          </Button>
          {source && (
            <a className="ml-3 text-sm text-primary underline" href={source.resource} target="_blank" rel="noreferrer">
              Capabilities XML
            </a>
          )}
        </>
      )}
    </>
  )
  const updateLayer = (id: string, change: Partial<ActiveLayer>) =>
    setActive((current) => current.map((value) => (value.id === id ? { ...value, ...change } : value)))
  const removeLayer = (item: ActiveLayer) => {
    setActive((current) => current.filter((value) => value.id !== item.id))
    if (identifyId === item.id) {
      setIdentifyId('')
      setInspection(null)
    }
  }
  /** A portal layer's settings: in its card in the workbench, and under its row in the portal map's Layers. */
  // In the Layers pane a row's settings use the small buttons the road designer's rows use.
  const wmsControls = (item: ActiveLayer, index: number, withVisibility: boolean, controlSize: 'sm' | 'xs' = 'sm') => (
    <>
      <LayerRename
        name={wmsDisplayName(item)}
        onSave={(name) =>
          setActive((current) =>
            current.map((value) => (value.id === item.id ? { ...value, displayName: name } : value)),
          )
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        {withVisibility && (
          <label className="text-xs">
            <input
              aria-label={`Show ${wmsDisplayName(item)}`}
              type="checkbox"
              checked={item.visible !== false}
              onChange={(event) => updateLayer(item.id, { visible: event.target.checked })}
            />{' '}
            Visible
          </label>
        )}
        <Button
          variant="outline"
          size={controlSize}
          disabled={index === 0}
          aria-label={`Lower ${wmsDisplayName(item)}`}
          onClick={() =>
            setActive((current) => {
              const next = [...current]
              ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
              return next
            })
          }
        >
          Lower
        </Button>
        <Button
          variant="outline"
          size={controlSize}
          disabled={index === active.length - 1}
          aria-label={`Raise ${wmsDisplayName(item)}`}
          onClick={() =>
            setActive((current) => {
              const next = [...current]
              ;[next[index], next[index + 1]] = [next[index + 1], next[index]]
              return next
            })
          }
        >
          Raise
        </Button>
      </div>
      <Button
        size={controlSize}
        variant="outline"
        disabled={!!verifyingId}
        onClick={async () => {
          setVerifyingId(item.id)
          setActiveStyleError('')
          try {
            const verified = await loadWmsCapabilities(item.source)
            const named = verified.layers.find((layer) => layer.name === item.layer.name)
            if (!named) throw new Error('This source no longer advertises the imported layer.')
            if (
              !named.crs.some((crs) => crs.toUpperCase() === 'EPSG:3857') ||
              !verified.mapFormats.includes('image/png')
            )
              throw new Error('This source does not advertise EPSG:3857 PNG rendering.')
            setActive((current) =>
              current.map((value) =>
                value.id === item.id ? { ...value, layer: named, formats: verified.featureInfoFormats } : value,
              ),
            )
          } catch (reason) {
            setActiveStyleError(errorText(reason))
          } finally {
            setVerifyingId('')
          }
        }}
      >
        {verifyingId === item.id ? 'Verifying service…' : 'Verify service / query fields'}
      </Button>
      {item.native?.directDb && item.native.layerId && (
        <Button
          size={controlSize}
          variant="outline"
          disabled={!!verifyingId}
          onClick={async () => {
            setVerifyingId(item.id)
            setActiveStyleError('')
            try {
              const resolved = await refreshSharedLayer(item.native!, portalRead)
              const refreshedResource = new URL(resolved.resource)
              const savedStyle = new URL(item.source.resource).searchParams.get('SLD')
              if (savedStyle && !refreshedResource.searchParams.has('SLD'))
                refreshedResource.searchParams.set('SLD', checkedSldUrl(savedStyle))
              setActive((current) =>
                current.map((value) =>
                  value.id === item.id
                    ? {
                        ...value,
                        native: resolved.reference,
                        source: { ...value.source, resource: refreshedResource.href },
                        layer: {
                          ...value.layer,
                          name: resolved.name,
                          title: resolved.title,
                          queryable: false,
                          styles: [],
                        },
                        formats: [],
                        style: '',
                      }
                    : value,
                ),
              )
              setActiveStyleError(
                'Reference refreshed. Verify service to enable identify. A generated default SLD is not requested; existing expired styles need an explicit source styling change.',
              )
            } catch (reason) {
              setActiveStyleError(errorText(reason))
            } finally {
              setVerifyingId('')
            }
          }}
        >
          Refresh authorized native reference
        </Button>
      )}
      {item.layer.styles.length > 0 && (
        <label className="block text-xs">
          Advertised WMS style
          <StyledSelect
            aria-label={`WMS style for ${wmsDisplayName(item)}`}
            className="mt-1 w-full rounded border bg-background p-2"
            value={item.style}
            onChange={(event) =>
              setActive((current) =>
                current.map((value) => (value.id === item.id ? { ...value, style: event.target.value } : value)),
              )
            }
          >
            <option value="">Service default</option>
            {item.style && !item.layer.styles.some((style) => style.name === item.style) && (
              <option value={item.style}>{item.style} · imported unverified</option>
            )}
            {item.layer.styles.map((style) => (
              <option key={style.name} value={style.name}>
                {style.title}
              </option>
            ))}
          </StyledSelect>
        </label>
      )}
      <details className="text-xs">
        <summary>SLD reference / source query</summary>
        <p className="my-2 break-all">{item.source.resource}</p>
        <p>
          HTTPS SLD references can be rendered by the WMS service. Inline SLD rules, symbolizers and filters are
          preserved in original metadata; their vector styling is not translated.
        </p>
        <label className="mt-2 block">
          HTTPS SLD URL
          <input
            key={item.source.resource}
            aria-label={`SLD URL for ${wmsDisplayName(item)}`}
            className="mt-1 w-full rounded border bg-background p-2"
            defaultValue={new URL(item.source.resource).searchParams.get('SLD') ?? ''}
            onBlur={(event) => {
              try {
                const resource = new URL(item.source.resource)
                if (event.target.value.trim())
                  resource.searchParams.set('SLD', checkedSldUrl(event.target.value.trim()))
                else resource.searchParams.delete('SLD')
                setActive((current) =>
                  current.map((value) =>
                    value.id === item.id ? { ...value, source: { ...value.source, resource: resource.href } } : value,
                  ),
                )
                setActiveStyleError('')
              } catch (reason) {
                setActiveStyleError(errorText(reason))
              }
            }}
          />
        </label>
      </details>
      {activeStyleError && <InlineAlert tone="error">{activeStyleError}</InlineAlert>}
      <NumericRangeField
        className="space-y-1"
        headerClassName="text-xs"
        inputClassName="h-1.5 w-full cursor-pointer accent-primary"
        label="Opacity"
        aria-label={`Opacity for ${wmsDisplayName(item)}`}
        value={item.opacity}
        min={0}
        max={1}
        step={0.05}
        display={`${Math.round(item.opacity * 100)}%`}
        onChange={(opacity) => updateLayer(item.id, { opacity })}
      />
      {item.layer.bounds && (
        <Button
          size={controlSize}
          variant="outline"
          onClick={() =>
            mapRef.current?.fitBounds(
              [
                [item.layer.bounds![0], item.layer.bounds![1]],
                [item.layer.bounds![2], item.layer.bounds![3]],
              ],
              { padding: 30, maxZoom: 12 },
            )
          }
        >
          Zoom to layer
        </Button>
      )}
    </>
  )
  const activePanel = (
    <>
      <h3 className="border-t pt-4 font-semibold">Portal layers ({active.length})</h3>
      {!active.length && (
        <p className="text-sm text-muted-foreground">
          Add a layer to begin. Then click the map to inspect a queryable layer.
        </p>
      )}
      {active.map((item, index) => (
        <div key={item.id} className="space-y-2 rounded-md border p-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">{wmsDisplayName(item)}</p>
              <p className="text-xs text-muted-foreground">{item.source.name}</p>
              {item.displayName && <p className="text-xs text-muted-foreground">Source layer: {item.layer.title}</p>}
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove ${wmsDisplayName(item)}`}
              onClick={() => removeLayer(item)}
            >
              Remove
            </Button>
          </div>
          {wmsControls(item, index, true)}
        </div>
      ))}
    </>
  )
  const vectorProps = {
    vectors: workspace.vectors,
    setVectors: (vectors: Workspace['vectors']) => setWorkspace((current) => ({ ...current, vectors })),
    map: mapRef,
    onDrawing: setDrawing,
    onSketch: setSketch,
    picked,
    history: vectorHistory,
  }
  const basemapChoice: BasemapChoice = {
    value: basemap,
    options: TOPO_BASEMAPS,
    onChange: (value) => setBasemap(value as BasemapWithTopo),
    shown: basemapShown,
    onShownChange: setBasemapShown,
  }
  const basemapControl = <MapBasemapControl choices={TOPO_BASEMAPS} value={basemap} onChange={setBasemap} />
  const openExport = () => (onOpenExport ? onOpenExport() : setLocalExportOpen(true))
  const tool = (
    id: string,
    priority: number,
    props: { icon: LucideIcon; label: string; title: string; active: boolean; on?: boolean; onToggle: () => void },
  ): MapControlOverflowItem => ({
    id,
    priority,
    node: <MapToolToggle {...props} />,
    menu: { icon: props.icon, label: props.label, pressed: props.active, onSelect: props.onToggle },
  })
  // The portal's Map Tools, one button each: a strip along the map's top-left edge, or on a phone the control
  // stack's folding More menu (docs/shared-ui.md, **Map overlays**).
  const toolItems: MapControlOverflowItem[] = [
    tool('add', 9, {
      icon: Library,
      label: 'Add layers',
      title: 'Add layers · a portal service and its named layers',
      active: pane === 'add',
      onToggle: () => togglePane('add'),
    }),
    tool('identify', 8, {
      icon: Info,
      label: 'Identify',
      title: 'Identify · what a portal layer holds where you click the map',
      active: pane === 'identify',
      on: !!identifyId,
      onToggle: () => togglePane('identify'),
    }),
    tool('draw', 7, {
      icon: PenLine,
      label: 'Draw',
      title: 'Draw a point, a line or a polygon on the map',
      active: drawOpen,
      on: drawing,
      onToggle: () => setDrawOpen((open) => !open),
    }),
    tool('data', 6, {
      icon: Table2,
      label: 'Vector data',
      title: 'Vector data · styles, records, edits and GIS exports',
      active: pane === 'data',
      onToggle: () => togglePane('data'),
    }),
    tool('process', 5, {
      icon: Shapes,
      label: 'Geometry',
      title: 'Geometry · buffer, union, intersect, clip and split',
      active: pane === 'process',
      onToggle: () => togglePane('process'),
    }),
    ...(onOpenFiles
      ? [
          tool('import', 4, {
            icon: FileUp,
            label: 'Import files',
            title: 'Import files · GeoJSON, shapefiles, KML, GPX and more',
            active: false,
            onToggle: onOpenFiles,
          }),
        ]
      : []),
    tool('export', 3, {
      icon: ImageDown,
      label: 'Export map image',
      title: 'Export map image · compose and download the map as a PNG',
      active: exportOpen || localExportOpen,
      onToggle: openExport,
    }),
  ]
  const toolGroups = [
    { label: 'Portal layers', ids: ['add', 'identify'] },
    { label: 'Vectors', ids: ['draw', 'data', 'process'] },
    { label: 'Files', ids: ['import', 'export'] },
  ]
  // The basemap is chosen in the Layers pane's Base map group, as on the visual quality plan: one button, not two
  // that look alike.
  const stackItems: MapControlOverflowItem[] = [
    {
      // Never folded: it opens the Layers pane.
      id: 'layers',
      priority: 10,
      node: (
        <MapToolToggle
          icon={Layers3}
          label="Layers"
          title="Layers · portal layers, vectors and the basemap (Map, Satellite or Topographic)"
          active={pane === 'layers'}
          onToggle={() => togglePane('layers')}
        />
      ),
    },
  ]
  const mapSurface = (
    <div
      className={
        layout === 'portal'
          ? 'relative h-full min-h-0 overflow-hidden'
          : 'relative h-[420px] overflow-hidden rounded-lg border lg:h-[580px]'
      }
    >
      <Map
        ref={mapRef}
        center={workspace.camera.center}
        zoom={workspace.camera.zoom}
        pitch={workspace.camera.pitch}
        bearing={workspace.camera.bearing}
        className="h-full"
        styles={basemapShown ? undefined : basemapStyles('none')}
        showLoadingOverlay={false}
        controls={
          layout === 'portal' ? (
            // `items-end`: a stack folded into two columns does not stretch the zoom buttons.
            <MapControls position="top-right" showZoom={false} showCompass className="items-end">
              <MapControlOverflow
                label="More map tools"
                zoom={{ priority: 11 }}
                items={phone ? [...toolItems, ...stackItems] : stackItems}
              />
            </MapControls>
          ) : (
            <MapControls position="top-right" showZoom showCompass={false}>
              {basemapControl}
            </MapControls>
          )
        }
      >
        {/* The basemap first: Topographic covers the vector map, and every portal layer draws above it. */}
        <SatelliteImagery visible={basemapShown && basemap === 'satellite'} />
        <TopoImagery visible={basemapShown && basemap === 'topo'} />
        {renderOrder.map((entry) => {
          if (entry.kind === 'tile') {
            const item = workspace.tiles.find((item) => item.id === entry.id)!
            return (
              <MapRasterLayer
                key={`tile-${rasterOrder}-${item.id}`}
                tiles={item.urls}
                attribution={item.attribution}
                visible={item.visible}
              />
            )
          }
          if (entry.kind === 'wms') {
            const item = tiles.find((item) => item.id === entry.id)!
            return (
              <MapRasterLayer
                key={`wms-${rasterOrder}-${item.id}`}
                tiles={item.tiles}
                opacity={item.opacity}
                visible={item.visible !== false}
                attribution={item.source.attributions || item.source.name}
              />
            )
          }
          const item = workspace.vectors.find((item) => item.id === entry.id)!
          return (
            <VectorLayers
              key={`vector-${rasterOrder}-${item.id}`}
              vectors={[item]}
              onSelect={!drawing ? onVectorSelect : undefined}
            />
          )
        })}
        <VectorLayers
          vectors={[
            { id: 'drawing-preview', name: 'Drawing preview', data: sketch, color: '#a21caf', visible: drawing },
          ]}
        />
        <MapScaleBar />
        {layout === 'portal' && <InitialWatershedView bounds={initialBounds} />}
        <CameraObserver onCamera={onCamera} onBounds={onBounds} />
        <Identify
          selected={!drawing && selected?.visible !== false ? selected : undefined}
          onResult={onResult}
          onMapError={onMapError}
        />
        {layout === 'portal' && drawOpen && (
          <MapOverlay
            position="top-left"
            clearChrome
            className={cn(
              BELOW_MAP_TOOLBAR,
              'w-80 max-w-[calc(100%-4.5rem)] border-0 bg-transparent shadow-none backdrop-blur-none',
            )}
          >
            <MapToolPanel
              title="Draw"
              icon={PenLine}
              aria-label="Draw on the map"
              closeLabel="Close drawing"
              onClose={() => setDrawOpen(false)}
              hint="Choose a shape, click the map to place its vertices, then finish the drawing. It becomes a vector layer."
            >
              <PortalVectors key={workspaceRevision} {...vectorProps} section="draw" />
            </MapToolPanel>
          </MapOverlay>
        )}
      </Map>
      {layout === 'portal' && !phone && (
        <MapToolbar label="Map tools">
          {toolGroups.map((group) => (
            <MapToolbarGroup key={group.label} label={group.label}>
              {toolItems
                .filter((item) => group.ids.includes(item.id))
                .map((item) => (
                  <Fragment key={item.id}>{item.node}</Fragment>
                ))}
            </MapToolbarGroup>
          ))}
        </MapToolbar>
      )}
    </div>
  )
  const workspacePanel = (
    <details className="rounded-lg border p-3" open={layout === 'portal' ? true : undefined}>
      <summary className="cursor-pointer text-sm font-semibold">Save, load and import workspaces</summary>
      <p className="mt-2 text-xs text-muted-foreground">
        JSON saves include camera, layer order/visibility, WMS styles and local vectors. Browser saves use this device.
        Named browser projects and original portal project controls are available below. Imports preserve the native
        project and report conversion limits.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => downloadText(JSON.stringify(workspace, null, 2), 'nechako-workspace.json', 'application/json')}
        >
          Export workspace JSON
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            try {
              localStorage.setItem('pgmaps.nechako.workspace.v1', JSON.stringify(workspace))
              setWorkspaceMessage('Workspace saved in this browser.')
              setWorkspaceError('')
            } catch (error) {
              setWorkspaceError(errorText(error))
            }
          }}
        >
          Save workspace in browser
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            try {
              const saved = localStorage.getItem('pgmaps.nechako.workspace.v1')
              if (!saved) throw new Error('No saved workspace in this browser.')
              applyWorkspace(JSON.parse(saved))
            } catch (error) {
              setWorkspaceError(errorText(error))
            }
          }}
        >
          Restore browser workspace
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            localStorage.removeItem('pgmaps.nechako.workspace.v1')
            setWorkspaceMessage('Browser workspace removed.')
          }}
        >
          Remove browser save
        </Button>
        {workspace.originalProject !== undefined && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadText(
                JSON.stringify(workspace.originalProject, null, 2),
                'original-portal-project.json',
                'application/json',
              )
            }
          >
            Export original portal project
          </Button>
        )}
        <label className="block w-full text-sm">
          Import portal project or workspace JSON
          <input
            aria-label="Import portal project or workspace JSON"
            type="file"
            accept=".json"
            className="mt-1 block max-w-full"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              if (!file) return
              try {
                if (file.size > 20 * 1024 * 1024) throw new Error('Workspace exceeds 20 MB.')
                applyWorkspace(JSON.parse(await file.text()))
              } catch (error) {
                setWorkspaceError(errorText(error))
              }
            }}
          />
        </label>
      </div>
      <div className="mt-4 border-t pt-4">
        <PortalProjectManager workspace={workspace} onWorkspace={applyWorkspace} />
      </div>
      {workspaceError && <InlineAlert tone="error">{workspaceError}</InlineAlert>}
      {workspaceMessage && (
        <p className="mt-2 text-sm" role="status">
          {workspaceMessage}
        </p>
      )}
      {!!workspace.warnings.length && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
          {workspace.warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
      {workspace.tiles.map((item) => (
        <div key={item.id} className="mt-2 space-y-2 rounded border p-2 text-sm">
          <label className="block">
            <input
              type="checkbox"
              checked={item.visible}
              onChange={(event) =>
                setWorkspace((current) => ({
                  ...current,
                  tiles: current.tiles.map((value) =>
                    value.id === item.id ? { ...value, visible: event.target.checked } : value,
                  ),
                }))
              }
            />{' '}
            {item.name}
          </label>
          <LayerRename
            name={item.name}
            onSave={(name) =>
              setWorkspace((current) => ({
                ...current,
                tiles: current.tiles.map((value) => (value.id === item.id ? { ...value, name } : value)),
              }))
            }
          />
        </div>
      ))}
    </details>
  )
  const vectorPanel = <PortalVectors key={workspaceRevision} {...vectorProps} />
  const inspectionPanel = (
    <>
      {mapError && (
        <InlineAlert tone="error" title="A map request failed">
          {mapError}
          <Button
            variant="outline"
            size="sm"
            className="ml-2"
            onClick={() => {
              setMapError('')
              mapRef.current?.triggerRepaint()
            }}
          >
            Dismiss
          </Button>
        </InlineAlert>
      )}
      <label className="block text-sm font-medium">
        Inspect on map click
        <StyledSelect
          aria-label="Inspect on map click"
          className="mt-1 w-full rounded-md border bg-background p-2 text-base"
          value={identifyId}
          onChange={(event) => {
            setIdentifyId(event.target.value)
            setInspection(null)
          }}
        >
          <option value="">Inspection off</option>
          {active
            .filter((item) => item.layer.queryable && item.visible !== false)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.source.name} — {wmsDisplayName(item)}
              </option>
            ))}
        </StyledSelect>
      </label>
      {inspection && (
        <div className="rounded-lg border p-4" aria-live="polite">
          <h3 className="font-semibold">Identify: {inspection.layer}</h3>
          {inspection.error ? (
            <InlineAlert tone="error">{inspection.text}</InlineAlert>
          ) : (
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{inspection.text}</pre>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Up to 10 features at the clicked location. Attribute responses may contain no geometry; they are not
            complete vector downloads.
          </p>
        </div>
      )}
      {active.length > 0 && (
        <details className="rounded-lg border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Layer legends ({active.length})</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {active.map((item) => (
              <LayerLegend key={item.id} active={item} />
            ))}
          </div>
        </details>
      )}
    </>
  )
  const exportDialog = (
    <DialogShell
      title="Export Map"
      subtitle="Compose and download the current map as a PNG image."
      open={exportOpen || localExportOpen}
      onClose={() => {
        setLocalExportOpen(false)
        onExportClose?.()
      }}
      size="xl"
    >
      {(exportOpen || localExportOpen) && <PortalMapExport map={mapRef} workspace={workspace} mapWarning={mapError} />}
    </DialogShell>
  )

  if (layout === 'portal') {
    const closePane = () => setPane(null)
    const wmsSwitches: MapLayerSwitch[] = active.map((item) => ({
      key: item.id,
      name: wmsDisplayName(item),
      description: item.source.name,
      visible: item.visible !== false,
      // Read from the portal's map services: shown again only by its own eye.
      alone: true,
      onVisibleChange: (visible) => updateLayer(item.id, { visible }),
    }))
    const setVectorVisible = (id: string, visible: boolean) =>
      setWorkspace((current) => ({
        ...current,
        vectors: current.vectors.map((item) => (item.id === id ? { ...item, visible } : item)),
      }))
    const vectorSwitches: MapLayerSwitch[] = workspace.vectors.map((vector) => ({
      key: vector.id,
      name: vector.name,
      description: `${vector.data.features.length} features`,
      visible: vector.visible,
      onVisibleChange: (visible) => setVectorVisible(vector.id, visible),
    }))
    const tileSwitches: MapLayerSwitch[] = workspace.tiles.map((tile) => ({
      key: tile.id,
      name: tile.name,
      description: `A tile layer saved with the portal project · ${tile.attribution}`,
      visible: tile.visible,
      alone: true,
      onVisibleChange: (visible) =>
        setWorkspace((current) => ({
          ...current,
          tiles: current.tiles.map((item) => (item.id === tile.id ? { ...item, visible } : item)),
        })),
    }))
    const groupEye = (switches: MapLayerSwitch[], label: string) => {
      if (!switches.length) return null
      const shown = switches.some((layer) => layer.visible)
      return (
        <LayerEye
          visible={shown}
          label={label}
          title={shown ? `Hide ${label}` : `Show ${label}`}
          onToggle={() => {
            for (const layer of switches) if (layer.visible === shown) layer.onVisibleChange(!shown)
          }}
        />
      )
    }
    const removeVector = (id: string) => {
      vectorHistory.current = [...vectorHistory.current.slice(-4), workspace.vectors]
      setWorkspace((current) => ({ ...current, vectors: current.vectors.filter((item) => item.id !== id) }))
    }
    const rowTitle = (name: string, detail: string) => `${name} · ${detail}`
    const taskPane = (title: string, children: ReactNode, subtitle?: string) => (
      <RibbonTaskPane title={title} subtitle={subtitle} onClose={closePane}>
        <div className="space-y-3 p-3">{children}</div>
      </RibbonTaskPane>
    )
    return (
      <div className="relative flex h-full min-h-0 bg-background" data-nechako-portal-map>
        <RibbonPaneHost.Provider value={{ slot: paneSlot, docked: paneDocked, onDockChange: setPaneDocked }}>
          <RibbonPaneColumns
            docked={paneDocked}
            storageKey="pgmaps-nechako-portal-panes"
            slotRef={setPaneSlot}
            viewsLabel="portal map"
          >
            <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">{mapSurface}</div>
          </RibbonPaneColumns>
          {pane === 'layers' && (
            <MapLayersPane
              label="Portal map layers"
              overlays={[...wmsSwitches, ...vectorSwitches]}
              basemap={basemapChoice}
              baseLayers={tileSwitches}
              onClose={closePane}
              testId="nechako-portal-layers"
            >
              <li>
                <LayerBranch
                  name="Portal layers"
                  detail={active.length ? String(active.length) : undefined}
                  title="Layers drawn by the portal's map services"
                  icon={<Library className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  open={openRows['group:wms'] ?? true}
                  toggle={() => toggleRow('group:wms', true)}
                  muted={!wmsSwitches.some((layer) => layer.visible)}
                  actions={
                    <>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        className={layerRowActionClass}
                        aria-label="Add portal layers"
                        title="Add layers from the portal's map services"
                        onClick={() => setPane('add')}
                      >
                        <Plus aria-hidden="true" />
                      </Button>
                      {groupEye(wmsSwitches, 'every portal layer')}
                    </>
                  }
                >
                  {active.length === 0 ? (
                    <p className="py-1 pl-1 text-xs text-muted-foreground">
                      <button
                        type="button"
                        className="text-link hover:text-link-hover hover:underline"
                        onClick={() => setPane('add')}
                      >
                        Add a layer
                      </button>{' '}
                      from the portal's map services, then click the map to identify what it holds.
                    </p>
                  ) : (
                    <ul>
                      {/* Top of the map first, as the map draws them. */}
                      {active
                        .map((item, index) => ({ item, index }))
                        .reverse()
                        .map(({ item, index }) => (
                          <li key={item.id} data-nechako-portal-layer={item.id}>
                            <LayerBranch
                              name={wmsDisplayName(item)}
                              title={rowTitle(wmsDisplayName(item), item.source.name)}
                              icon={null}
                              guide={false}
                              open={openRows[item.id] ?? false}
                              toggle={() => toggleRow(item.id)}
                              muted={item.visible === false}
                              tag={identifyId === item.id ? 'identify' : undefined}
                              actions={
                                <>
                                  <LayerEye
                                    visible={item.visible !== false}
                                    label={wmsDisplayName(item)}
                                    onToggle={() => updateLayer(item.id, { visible: item.visible === false })}
                                  />
                                  <Button
                                    size="icon-xs"
                                    variant="ghost"
                                    className={cn(layerRowActionClass, layerQuietActionClass)}
                                    aria-label={`Remove ${wmsDisplayName(item)}`}
                                    title="Take off the map"
                                    onClick={() => removeLayer(item)}
                                  >
                                    <Trash2 aria-hidden="true" />
                                  </Button>
                                </>
                              }
                            >
                              <div className="space-y-2 py-1 pl-1 text-xs">
                                <p className="text-muted-foreground">
                                  {item.source.name}
                                  {item.displayName && ` · source layer ${item.layer.title}`}
                                </p>
                                {wmsControls(item, index, false, 'xs')}
                                <LayerLegend active={item} />
                              </div>
                            </LayerBranch>
                          </li>
                        ))}
                    </ul>
                  )}
                </LayerBranch>
              </li>
              <li>
                <LayerBranch
                  name="Vector layers"
                  detail={workspace.vectors.length ? String(workspace.vectors.length) : undefined}
                  title="Imported, drawn and processed vectors, kept in this browser"
                  icon={<PenLine className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  open={openRows['group:vectors'] ?? true}
                  toggle={() => toggleRow('group:vectors', true)}
                  muted={!vectorSwitches.some((layer) => layer.visible)}
                  actions={
                    <>
                      {onOpenFiles && (
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          className={layerRowActionClass}
                          aria-label="Import vector files"
                          title="Import GeoJSON, shapefiles, KML, GPX and more"
                          onClick={onOpenFiles}
                        >
                          <Plus aria-hidden="true" />
                        </Button>
                      )}
                      {groupEye(vectorSwitches, 'every vector layer')}
                    </>
                  }
                >
                  {workspace.vectors.length === 0 ? (
                    <p className="py-1 pl-1 text-xs text-muted-foreground">
                      Import a file or draw on the map to add a vector layer.
                    </p>
                  ) : (
                    <ul>
                      {workspace.vectors.map((vector) => (
                        <li key={vector.id} data-nechako-portal-vector={vector.id}>
                          <LayerBranch
                            name={vector.name}
                            title={rowTitle(vector.name, `${vector.data.features.length} features`)}
                            icon={null}
                            guide={false}
                            open={openRows[vector.id] ?? false}
                            toggle={() => toggleRow(vector.id)}
                            muted={!vector.visible}
                            actions={
                              <>
                                <LayerEye
                                  visible={vector.visible}
                                  label={vector.name}
                                  onToggle={() => setVectorVisible(vector.id, !vector.visible)}
                                />
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  className={cn(layerRowActionClass, layerQuietActionClass)}
                                  aria-label={`Remove ${vector.name}`}
                                  title="Remove this vector layer (Undo vector edit brings it back)"
                                  onClick={() => removeVector(vector.id)}
                                >
                                  <Trash2 aria-hidden="true" />
                                </Button>
                              </>
                            }
                          >
                            <div className="space-y-2 py-1 pl-1 text-xs">
                              <p className="text-muted-foreground">{vector.data.features.length} features</p>
                              <LayerRename
                                name={vector.name}
                                onSave={(name) =>
                                  setWorkspace((current) => ({
                                    ...current,
                                    vectors: current.vectors.map((item) =>
                                      item.id === vector.id ? { ...item, name } : item,
                                    ),
                                  }))
                                }
                              />
                              <Button size="sm" variant="outline" onClick={() => setPane('data')}>
                                Style, records and export
                              </Button>
                            </div>
                          </LayerBranch>
                        </li>
                      ))}
                    </ul>
                  )}
                </LayerBranch>
              </li>
              <BaseMapGroup basemap={basemapChoice} layers={tileSwitches} />
            </MapLayersPane>
          )}
          {pane === 'add' &&
            taskPane(
              'Add layers',
              <>
                {(onOpenSourceLayers || onOpenWorkbench) && (
                  // The portal's other ways in: source layers and queries, and local files and packages.
                  <div className="flex flex-wrap gap-2">
                    {onOpenSourceLayers && (
                      <Button variant="outline" size="sm" onClick={onOpenSourceLayers}>
                        Source layers and queries
                      </Button>
                    )}
                    {onOpenWorkbench && (
                      <Button variant="outline" size="sm" onClick={onOpenWorkbench}>
                        Local workbench and packages
                      </Button>
                    )}
                  </div>
                )}
                {cataloguePanel}
              </>,
            )}
          {pane === 'identify' &&
            taskPane(
              'Identify',
              inspectionPanel,
              'Choose a queryable portal layer, then click the map to read its attributes there.',
            )}
          {pane === 'data' &&
            taskPane(
              'Vector data',
              <PortalVectors key={workspaceRevision} {...vectorProps} section="data" />,
              'Styles, records, edits and GIS exports. Imported data and edits stay in this browser.',
            )}
          {pane === 'process' &&
            taskPane(
              'Geometry',
              <PortalVectors key={workspaceRevision} {...vectorProps} section="process" />,
              'Operations make a new layer and keep their inputs. Click a feature on the map to start from it.',
            )}
        </RibbonPaneHost.Provider>
        <DialogShell
          title="Projects"
          subtitle="Save, restore or import the map workspace. Browser saves stay on this device."
          open={projectsOpen}
          onClose={onProjectsClose}
          size="lg"
        >
          {workspacePanel}
        </DialogShell>
        {exportDialog}
      </div>
    )
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <div className="space-y-4">
        {onOpenSourceLayers && (
          <Button variant="outline" className="w-full" onClick={onOpenSourceLayers}>
            Source layers and queries
          </Button>
        )}
        {onOpenWorkbench && (
          <Button variant="outline" className="w-full" onClick={onOpenWorkbench}>
            Local workbench and packages
          </Button>
        )}
        {cataloguePanel}
        {activePanel}
      </div>
      <div className="min-w-0 space-y-3">
        {mapSurface}
        {workspacePanel}
        <Button variant="outline" onClick={() => setLocalExportOpen(true)}>
          Export map image
        </Button>
        {exportDialog}
        {vectorPanel}
        {inspectionPanel}
      </div>
    </div>
  )
}

function InitialWatershedView({ bounds }: { bounds?: [number, number, number, number] }) {
  const { map, isLoaded } = useMap()
  const fitted = useRef(false)
  useEffect(() => {
    if (!map || !isLoaded || fitted.current || !bounds) return
    fitted.current = true
    map.fitBounds(
      [
        [bounds[0], bounds[1]],
        [bounds[2], bounds[3]],
      ],
      { padding: 35, maxZoom: 7, duration: 0 },
    )
  }, [map, isLoaded, bounds])
  return null
}

function CameraObserver({
  onCamera,
  onBounds,
}: {
  onCamera: (camera: Workspace['camera']) => void
  onBounds: (bounds: [number, number, number, number]) => void
}) {
  const { map, isLoaded } = useMap()
  useObserveMapViewport(
    map,
    ({ bounds, zoom }) => {
      if (!map) return
      const center = map.getCenter()
      onCamera({ center: [center.lng, center.lat], zoom, bearing: map.getBearing(), pitch: map.getPitch() })
      onBounds(bounds)
    },
    { enabled: isLoaded, events: ['moveend'], initial: 'always' },
  )
  return null
}
