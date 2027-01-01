import { usePublicationMaps } from '@/features/publication/usePublicationMaps'
import { workspaceSources } from '@/features/publication/workspace'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type * as MapLibreGL from 'maplibre-gl'
import type { FeatureCollection, Geometry } from 'geojson'
import {
  Clock3,
  Download,
  FileOutput,
  Globe2,
  Layers3,
  Map as MapIcon,
  MousePointer2,
  Mountain,
  PanelLeftClose,
  Pencil,
  Plus,
  Redo2,
  Satellite,
  Search,
  Settings2,
  Undo2,
  X,
} from 'lucide-react'
import { Map, MapControls, MapMarker, MarkerContent } from '@/components/ui/map'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { MapTableBridge, useMapTable, useMapTableState, type MapTableSource } from '@/components/map/useMapTable'
import { MapSidebarShell, InlineAlert } from '@/components/ui/map-panels'
import { Button } from '@/components/ui/button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { ResizableSplit } from '@/components/ui/resizable-split'
import { downloadBlob, downloadText, toCsv } from '@pgmaps/geo-toolkit/export'
import { captureMapImage } from '@pgmaps/geo-toolkit/map'
import { featureCollectionBounds } from '@pgmaps/geo-toolkit/calculations'
import { readGeoFiles, parseGeoJsonText } from '@/lib/geoFileImport'
import { AddDataDialog } from './dev-data/AddDataDialog'
import type { CatalogEntry } from './dev-data/catalog'
import { DataMapLegend } from './dev-data/LayerLegend'
import { dataLayerTableSource } from './dev-data/layerTableSource'
import {
  effectiveStyle,
  featureCenter,
  FEATURE_ID_KEY,
  filteredCollection,
  type DataFeature,
  type LoadedLayer,
  type ViewportBounds,
} from './dev-data/layerData'
import { ViewportTracker } from './dev-data/MapBehaviors'
import type { LocalRaster } from './dev-forestry/types'
import { ViewshedOverlay } from '@/features/terrain-viewshed/ViewshedOverlay'
import { useViewshed } from '@/features/terrain-viewshed/useViewshed'
import { EarthLayers } from '@/components/map/EarthLayers'
import { setGeometry } from '@/lib/earth/edit'
import { visibleAt } from '@/lib/earth/document'
import { EarthPanel } from './dev-mmgis/EarthPanel'
import { useEarth, errorText } from './dev-mmgis/useEarth'
import { LayersPanel } from './dev-mmgis/LayersPanel'
import { FeatureInspector } from './dev-mmgis/FeatureInspector'
import { SearchPanel } from './dev-mmgis/SearchPanel'
import { ToolsPanel } from './dev-mmgis/ToolsPanel'
import { TerrainPanel } from './dev-mmgis/TerrainPanel'
import { RasterPanel } from './dev-mmgis/RasterPanel'
import { RasterOverlay } from './dev-mmgis/RasterOverlay'
import { WorkspacePanel } from './dev-mmgis/WorkspacePanel'
import { WorkbenchMapEvents, SyncScene } from './dev-mmgis/MapBehaviors'
import { MissionLayers, DrawingOverlay, VertexEditor } from './dev-mmgis/MapLayers'
import { TimeBar } from './dev-mmgis/TimeBar'
import { useMission } from './dev-mmgis/useMission'
import {
  drawingGeometry,
  filterMissionLayer,
  makeLayer,
  type Camera,
  type Coordinate,
  type Panel,
  type Tool,
} from './dev-mmgis/model'
import { httpUrl, validateCollection } from './dev-mmgis/missionCodec'
import { useWebMCPTools } from '@/lib/webmcp'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { featureIndex, sourceFeatureKey, prepareMissionLayer } from './dev-mmgis/featureIdentity'
import { snapCoordinate } from './dev-mmgis/geometryEditing'
import { DEFAULT_LOCALE } from '@/lib/format'
import './dev-mmgis/workbench.css'
import { withBase } from '@/lib/dataUrl'

const PANELS = [
  ['layers', 'Layers', Layers3],
  ['earth', 'Earth', Globe2],
  ['search', 'Search', Search],
  ['draw', 'Draw', Pencil],
  ['terrain', 'Terrain', Mountain],
  ['raster', 'Rasters', Satellite],
  ['workspace', 'Mission', Settings2],
] as const
const FALLBACK: MapLibreGL.StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e8eeeb' } }],
}

export default function DevMmgis() {
  const isMobile = useMediaQuery('(max-width: 767px)')
  const wideScene = useMediaQuery('(min-width: 900px), (orientation: landscape)')
  const { mission, change, undo, redo, canUndo, canRedo, error, setError, status } = useMission()
  const [panel, setPanel] = useState<Panel>('layers'),
    [tool, setTool] = useState<Tool>('inspect')
  const [points, setPointsState] = useState<Coordinate[]>([]),
    [name, setName] = useState('')
  // Native map events can finish a shape before React's next effect runs.
  const draft = useRef<Coordinate[]>([])
  const setPoints = useCallback((value: Coordinate[] | ((old: Coordinate[]) => Coordinate[])) => {
    const next = typeof value === 'function' ? value(draft.current) : value
    draft.current = next
    setPointsState(next)
  }, [])
  const [profilePoint, setProfilePoint] = useState<Coordinate | null>(null)
  const [selected, setSelected] = useState<{ layer: string; id: string } | null>(null),
    [editing, setEditing] = useState(false)
  const [candidates, setCandidates] = useState<Array<{ layer: string; id: string }>>([])
  const candidateRef = useRef(candidates)
  const setCandidateList = useCallback((value: typeof candidates) => {
    candidateRef.current = value
    setCandidates(value)
  }, [])
  const [snapping, setSnapping] = useState(false)
  const [detail, setDetail] = useState<string | null>(null),
    [bounds, setBounds] = useState<ViewportBounds | null>(null)
  const tableState = useMapTableState({ url: false, initialHeight: 260 })
  const table = tableState.activeId
  const { open: openTable, close: closeTable } = tableState
  const setTable = useCallback((id: string | null) => (id ? openTable(id) : closeTable()), [closeTable, openTable])
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState(false)
  const [library, setLibrary] = useState(false),
    [busy, setBusy] = useState(false)
  const [map, setMap] = useState<MapLibreGL.Map | null>(null),
    [pointer, setPointer] = useState<Coordinate | null>(null)
  const earth = useEarth(map, setError)
  const { load: loadEarth } = earth
  const [raster, setRaster] = useState<LocalRaster | null>(null),
    [showSidebar, setShowSidebar] = useState(true)
  const [sheet, setSheet] = useState({ state: 'collapsed' as 'collapsed' | 'half' | 'full', key: 0 })
  const showPanel = useCallback((state: 'collapsed' | 'full') => {
    setSheet((previous) => ({ state, key: previous.key + 1 }))
    if (state === 'full') setShowSidebar(true)
  }, [])
  const [observer, setObserver] = useState<Coordinate>(mission.camera.center),
    [radius, setRadius] = useState(1500),
    [height, setHeight] = useState(1.6)
  const [targetHeight, setTargetHeight] = useState(0),
    [azimuth, setAzimuth] = useState(0),
    [fov, setFov] = useState(360)
  const [viewshedOn, setViewshedOn] = useState(false),
    [retry, setRetry] = useState(0),
    [fallback, setFallback] = useState(false)
  const camera = useRef<Camera>(mission.camera)
  const viewshedSettings = useMemo(
    () => ({
      observer: { lng: observer[0], lat: observer[1] },
      radiusMeters: radius,
      heightA: height,
      heightB: height,
      targetOffsetMeters: targetHeight,
      fieldOfView: { bearing: azimuth, width: fov },
    }),
    [observer, radius, height, targetHeight, azimuth, fov],
  )
  const viewshed = useViewshed(viewshedSettings, retry, false, {
    enabled: viewshedOn,
    horizon: false,
    detailSize: 128,
    demZoom: 13,
    localRaster: raster,
  })
  const raw = useMemo(
    () => new globalThis.Map(mission.layers.map((l) => [l.id, prepareMissionLayer(l)])),
    [mission.layers],
  )
  const loaded = useMemo(
    () =>
      new globalThis.Map(
        mission.layers.map(
          (layer) =>
            [
              layer.id,
              filterMissionLayer(layer, mission.time, raw.get(layer.id)!, filter ? query : undefined),
            ] as const,
        ),
      ),
    [mission.layers, mission.time, raw, filter, query],
  )
  const getLayer = useCallback(
    (id: string): LoadedLayer =>
      loaded.get(id) ?? { status: 'ready', collection: { type: 'FeatureCollection', features: [] }, attributes: [] },
    [loaded],
  )
  const selectedLayer = mission.layers.find((l) => l.id === selected?.layer)
  const selectedFeature =
    selectedLayer?.visible && selected
      ? filteredCollection(
          getLayer(selectedLayer.id).collection,
          selectedLayer,
          effectiveStyle(selectedLayer, getLayer(selectedLayer.id)),
        ).features.find((f) => f.properties[FEATURE_ID_KEY] === selected.id)
      : undefined
  const tableLayer = mission.layers.find((l) => l.id === table)
  const sources = useMemo(() => workspaceSources(mission.layers, getLayer), [mission.layers, getLayer])
  const publication = usePublicationMaps(sources)
  const exportLayer = tableLayer ?? selectedLayer ?? mission.layers.find((l) => l.visible)
  const openPublication = () => publication.open(exportLayer?.id)
  const visibleCount = mission.layers
    .filter((l) => l.visible)
    .reduce(
      (sum, l) =>
        sum + filteredCollection(getLayer(l.id).collection, l, effectiveStyle(l, getLayer(l.id))).features.length,
      0,
    )
  useWebMCPTools([
    {
      name: 'read_mission_workbench',
      title: 'Read mission workbench',
      description:
        'Read the current local Earth mission, source feature counts, filtered feature counts, selection and actual rendered map state.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute(args) {
        if (Object.keys(args).length) throw new Error('This tool takes no parameters.')
        return {
          name: mission.name,
          view: mission.view,
          time: mission.time,
          tool,
          selected: selectedFeature ? selected : null,
          selectedFeature: selectedFeature
            ? { geometry: selectedFeature.geometry, properties: selectedFeature.properties }
            : null,
          draftVertices: points.length,
          pointer,
          editing,
          visibility: {
            current: Boolean(viewshed.result),
            source: raster?.name ?? 'AWS Terrain Tiles overview',
            settings: viewshedSettings,
            groundMeters: viewshed.result?.groundMeters ?? null,
            counts: viewshed.result?.counts ?? null,
            sourceResolutionMeters: viewshed.result?.sourceResolutionMeters ?? null,
          },
          bookmarks: mission.bookmarks.map((b) => ({ name: b.name, camera: b.camera })),
          layers: mission.layers.map((l) => ({
            id: l.id,
            name: l.label,
            visible: l.visible,
            editable: l.editable,
            features: l.data.features.length,
            geometryTypes: [...new Set(l.data.features.map((f) => f.geometry?.type))],
            opacity: l.opacity,
            style: l.style,
            shown: filteredCollection(getLayer(l.id).collection, l, effectiveStyle(l, getLayer(l.id))).features.length,
          })),
          visibleFeatures: visibleCount,
          map: {
            loaded: map?.loaded() ?? false,
            renderedFeatures: map?.loaded()
              ? new Set(
                  map
                    .queryRenderedFeatures()
                    .map((f) => f.properties?.[FEATURE_ID_KEY])
                    .filter((id) => typeof id === 'string'),
                ).size
              : 0,
            terrain: map?.getTerrain() ?? null,
            layerCount: map?.getStyle()?.layers?.length ?? 0,
            sources: map ? Object.keys(map.getStyle()?.sources ?? {}) : [],
            dataSources: map
              ? Object.keys(map.getStyle()?.sources ?? {}).flatMap((id) => {
                  const source = map.getSource(id)?.serialize()
                  if (
                    source?.type !== 'geojson' ||
                    !source.data ||
                    typeof source.data !== 'object' ||
                    source.data.type !== 'FeatureCollection'
                  )
                    return []
                  return [
                    {
                      id,
                      features: source.data.features.length,
                      geometryTypes: [
                        ...new Set((source.data as FeatureCollection).features.map((f) => f.geometry?.type)),
                      ],
                    },
                  ]
                })
              : [],
            camera: camera.current,
            paintedLayers:
              map
                ?.getStyle()
                ?.layers?.filter((l) =>
                  /^((fill|line|circle|raster)-layer-|mmgis-relief-hillshade$|fill-shared-mmgis)/.test(l.id),
                )
                .map((l) => ({ id: l.id, type: l.type, paint: l.paint, visible: l.layout?.visibility !== 'none' })) ??
              [],
          },
          localRaster: raster
            ? { name: raster.name, width: raster.width, height: raster.height, epsg: raster.epsg }
            : null,
          viewshed: { enabled: viewshedOn, current: !!viewshed.result, message: viewshed.message },
        }
      },
    },
  ])
  useDocumentTitle('Mission workbench · PGMaps')
  useEffect(() => {
    if (!map) return
    camera.current = mission.camera
    const current = map.getCenter(),
      target = mission.camera
    if (
      Math.abs(current.lng - target.center[0]) < 1e-8 &&
      Math.abs(current.lat - target.center[1]) < 1e-8 &&
      Math.abs(map.getZoom() - target.zoom) < 1e-8 &&
      Math.abs(map.getBearing() - target.bearing) < 1e-8 &&
      Math.abs(map.getPitch() - target.pitch) < 1e-8
    )
      return
    map.jumpTo({ ...mission.camera, roll: 0 })
  }, [map, mission.id, mission.camera])
  const recordCamera = useCallback((c: Camera) => {
    camera.current = c
  }, [])
  const persistCamera = useCallback(
    () =>
      change(
        (m) => (JSON.stringify(m.camera) === JSON.stringify(camera.current) ? m : { ...m, camera: camera.current }),
        false,
      ),
    [change],
  )
  useEffect(() => {
    if (!map) return
    map.on('moveend', persistCamera)
    return () => {
      map.off('moveend', persistCamera)
    }
  }, [map, persistCamera])
  const activate = useCallback(
    (next: Tool) => {
      if (next !== tool && next !== 'inspect') setPoints([])
      setTool(next)
      setEditing(false)
      if (next === 'inspect') return
      setPanel(next === 'viewshed' ? 'terrain' : 'draw')
      if (isMobile) showPanel('collapsed')
    },
    [tool, setPoints, isMobile, showPanel],
  )
  const saveDrawing = useCallback(
    (asPath = false) => {
      const geometry = drawingGeometry(asPath ? 'line' : tool, draft.current)
      if (!geometry) return
      const layer = makeLayer(
        name.trim() || `${asPath ? 'Path' : tool[0].toUpperCase() + tool.slice(1)} ${mission.layers.length + 1}`,
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry,
              properties: { name: name.trim() || 'Untitled feature', created: new Date().toISOString() },
            },
          ],
        },
        'Your drawings',
      )
      layer.editable = true
      layer.style = { type: 'simple', color: '#d49138' }
      change((m) => ({ ...m, layers: [...m.layers, layer] }))
      setSelected({ layer: layer.id, id: sourceFeatureKey(layer, 0) })
      setCandidateList([{ layer: layer.id, id: sourceFeatureKey(layer, 0) }])
      setTool('inspect')
      setName('')
      setPoints([])
      showPanel('full')
    },
    [tool, name, mission.layers.length, change, setPoints, showPanel, setCandidateList],
  )
  const finish = useCallback(() => {
    if (tool === 'measure') {
      setTool('inspect')
      return
    }
    saveDrawing()
  }, [tool, saveDrawing])
  const click = useCallback(
    (p: Coordinate) => {
      if (snapping && map)
        p = snapCoordinate(
          p,
          mission.layers
            .filter((l) => l.visible)
            .flatMap((l) =>
              filteredCollection(getLayer(l.id).collection, l, effectiveStyle(l, getLayer(l.id))).features.map(
                (f) => f.geometry,
              ),
            ),
          (point) => map.project(point),
        )
      if (tool === 'polygon' && draft.current.length >= 3 && map) {
        const first = map.project(draft.current[0]),
          current = map.project(p)
        if (Math.hypot(first.x - current.x, first.y - current.y) <= 12) {
          saveDrawing()
          return
        }
      }
      if (tool === 'viewshed') {
        setObserver(p)
        setViewshedOn(true)
        return
      }
      if (tool === 'point') {
        const layer = makeLayer(
          name.trim() || 'Field point',
          {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: { name: name.trim() || 'Field point', created: new Date().toISOString() },
                geometry: { type: 'Point', coordinates: p },
              },
            ],
          },
          'Your drawings',
        )
        layer.editable = true
        change((m) => ({ ...m, layers: [...m.layers, layer] }))
        setSelected({ layer: layer.id, id: sourceFeatureKey(layer, 0) })
        setCandidateList([{ layer: layer.id, id: sourceFeatureKey(layer, 0) }])
        setTool('inspect')
        setName('')
        showPanel('full')
        return
      }
      setPoints((previous) => {
        const last = previous.at(-1)
        return last && Math.abs(last[0] - p[0]) < 1e-10 && Math.abs(last[1] - p[1]) < 1e-10
          ? previous
          : [...previous, p]
      })
    },
    [tool, name, change, setPoints, showPanel, snapping, map, mission.layers, getLayer, saveDrawing, setCandidateList],
  )
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable="true"]')) return
      if (e.key === 'Escape') {
        setTool('inspect')
        setEditing(false)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else if (points.length) setPoints((p) => p.slice(0, -1))
        else undo()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [undo, redo, points.length, setPoints])
  const select = useCallback(
    (layer: string, id: string, preserveCandidates = false) => {
      if (tool !== 'inspect') return
      setSelected({ layer, id })
      if (!preserveCandidates || !candidateRef.current.some((c) => c.layer === layer && c.id === id))
        setCandidateList([{ layer, id }])
      setEditing(false)
      showPanel('full')
      const feature = getLayer(layer).collection.features.find((f) => f.properties[FEATURE_ID_KEY] === id)
      const center = feature ? featureCenter(feature) : null
      if (center) map?.easeTo({ center, duration: 400 })
    },
    [tool, getLayer, map, showPanel, setCandidateList],
  )
  const tableSources = useMemo<MapTableSource[]>(
    () => mission.layers.map((layer) => dataLayerTableSource(layer, getLayer(layer.id))),
    [getLayer, mission.layers],
  )
  const mapTable = useMapTable({
    sources: tableSources,
    state: tableState,
    selectedRowId: selectedFeature ? (selected?.id ?? null) : null,
    // `select` eases the camera to the feature itself.
    flyOnSelect: false,
    url: false,
    inlineButton: true,
    buttonLabel: 'Open attribute table',
    defaultSourceId: selectedLayer?.id ?? mission.layers.find((layer) => layer.visible)?.id,
    onSelectRow: (feature: DataFeature, source) => select(source.id, feature.properties[FEATURE_ID_KEY]),
  })
  const inspect = useCallback(
    (ids: string[]) => {
      const lookup = new globalThis.Map<string, { layer: string; id: string }>()
      for (const l of mission.layers.filter((l) => l.visible))
        for (const f of filteredCollection(getLayer(l.id).collection, l, effectiveStyle(l, getLayer(l.id))).features)
          lookup.set(f.properties[FEATURE_ID_KEY], { layer: l.id, id: f.properties[FEATURE_ID_KEY] })
      const matches = ids.flatMap((id) => (lookup.has(id) ? [lookup.get(id)!] : []))
      setCandidateList(matches)
      if (matches[0]) select(matches[0].layer, matches[0].id, true)
      else setSelected(null)
    },
    [mission.layers, getLayer, setCandidateList, select],
  )
  const editFeature = useCallback(
    (patch: { geometry?: Geometry; properties?: Record<string, unknown> }, remove = false) => {
      if (!selected || !selectedLayer?.editable) return
      const index = featureIndex(selectedLayer, selected.id)
      change((m) => ({
        ...m,
        layers: m.layers.map((l) =>
          l.id !== selected.layer
            ? l
            : {
                ...l,
                data: {
                  ...l.data,
                  features: l.data.features.flatMap((f, i) => (i !== index ? [f] : remove ? [] : [{ ...f, ...patch }])),
                },
              },
        ),
      }))
      if (remove) {
        setSelected(null)
        setEditing(false)
      }
    },
    [selected, selectedLayer, change],
  )
  const addCollection = useCallback(
    (title: string, collection: FeatureCollection) => {
      const data = validateCollection(collection),
        layer = makeLayer(title, data)
      layer.editable = true
      change((m) => ({ ...m, layers: [...m.layers, layer] }))
      const box = featureCollectionBounds(data)
      if (box)
        map?.fitBounds(
          [
            [box[0], box[1]],
            [box[2], box[3]],
          ],
          { padding: 50, maxZoom: 16, duration: 500 },
        )
      return layer
    },
    [change, map],
  )
  const files = useCallback(
    async (input: File[]) => {
      setBusy(true)
      setError('')
      const errors: string[] = []
      try {
        const vectors: File[] = []
        for (const file of input) {
          if (/\.(kml|kmz)$/i.test(file.name)) {
            try {
              await loadEarth(file)
              setPanel('earth')
              setSelected(null)
              setEditing(false)
              setTool('inspect')
              showPanel('full')
            } catch (e) {
              errors.push(file.name + ': ' + errorText(e))
            }
          } else if (file.size > 32 * 1024 * 1024) errors.push(file.name + ': Vector imports are limited to 32 MB.')
          else vectors.push(file)
        }
        const read = await readGeoFiles(vectors)
        for (const result of read.collections) {
          try {
            addCollection(result.name, result.collection)
            if (result.skipped)
              errors.push(result.name + ': skipped ' + result.skipped + ' features without usable geometry.')
          } catch (e) {
            errors.push(result.name + ': ' + errorText(e))
          }
        }
        errors.push(...read.failures, ...read.unread.map((file) => file.name + ': not a vector file this map reads.'))
      } catch (e) {
        errors.push(errorText(e))
      } finally {
        setBusy(false)
        setError(errors.join(' '))
        if (!errors.length) setLibrary(false)
      }
    },
    [addCollection, setError, loadEarth, showPanel],
  )
  const addCatalog = async (entry: CatalogEntry) => {
    setBusy(true)
    setError('')
    try {
      const r = await fetch(withBase(entry.path), { signal: AbortSignal.timeout(30000) })
      if (!r.ok) throw new Error(`Data returned ${r.status}.`)
      const layer = addCollection(entry.name, await r.json())
      change((m) => ({
        ...m,
        layers: m.layers.map((l) =>
          l.id === layer.id
            ? {
                ...l,
                description: `${entry.sourceUrl}${entry.snapshotDate ? ` · Snapshot ${entry.snapshotDate}` : ''}`,
                group: 'City of Prince George open data',
              }
            : l,
        ),
      }))
      setLibrary(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this layer.')
    } finally {
      setBusy(false)
    }
  }
  const addUrl = async (url: string) => {
    setBusy(true)
    setError('')
    try {
      const checked = httpUrl(url),
        r = await fetch(checked, { signal: AbortSignal.timeout(30000) })
      if (!r.ok) throw new Error(`Data returned ${r.status}.`)
      const parsed = parseGeoJsonText(await r.text())
      addCollection(new URL(checked).pathname.split('/').at(-1) || 'Linked GeoJSON', parsed.collection)
      setLibrary(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this URL. The server must allow CORS.')
    } finally {
      setBusy(false)
    }
  }
  const zoom = (id: string) => {
    const l = mission.layers.find((l) => l.id === id)
    if (!l) return
    const b = featureCollectionBounds(l.data)
    if (b)
      map?.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        { padding: 50, maxZoom: 16, duration: 500 },
      )
  }
  const snapshot = async () => {
    if (!map) {
      setError('Wait for the map to finish loading before exporting an image.')
      return
    }
    try {
      downloadBlob(await captureMapImage(map), 'mission-map.png')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not capture the map.')
    }
  }
  const exportData = (format: 'csv' | 'geojson' = 'csv') => {
    const layer = exportLayer
    if (!layer) return
    const data = filteredCollection(getLayer(layer.id).collection, layer, effectiveStyle(layer, getLayer(layer.id)))
    if (format === 'geojson') {
      downloadText(
        JSON.stringify(
          {
            ...data,
            features: data.features.map((f) => ({
              ...f,
              properties: Object.fromEntries(Object.entries(f.properties).filter(([k]) => !k.startsWith('__'))),
            })),
          },
          null,
          2,
        ),
        `${layer.label}.geojson`,
        'application/geo+json',
      )
      return
    }
    const rows = data.features.map((f) =>
      Object.fromEntries(Object.entries(f.properties).filter(([k]) => !k.startsWith('__'))),
    )
    const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
    downloadText(toCsv(keys, rows), `${layer.label}.csv`, 'text/csv')
  }
  const nav = (
    <nav className="mm-panel-nav" aria-label="Workbench tools">
      {PANELS.map(([id, label, Icon]) => (
        <button
          key={id}
          aria-pressed={panel === id}
          onClick={() => {
            setPanel(id)
            setDetail(null)
          }}
          title={label}
        >
          <Icon size={17} />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
  const inspector =
    selectedFeature && selectedLayer ? (
      <FeatureInspector
        key={`${selected?.id}:${JSON.stringify(selectedFeature.properties)}`}
        feature={selectedFeature}
        layer={selectedLayer}
        loaded={getLayer(selectedLayer.id)}
        onClose={() => {
          setSelected(null)
          setEditing(false)
        }}
        onTable={() => setTable(selectedLayer.id)}
        onProperties={(properties) => editFeature({ properties })}
        onDelete={() => editFeature({}, true)}
        onGeometry={(geometry) => editFeature({ geometry })}
        onLocate={() => {
          const center = featureCenter(selectedFeature)
          if (center) map?.easeTo({ center, zoom: Math.max(map.getZoom(), 15), duration: 400 })
        }}
        onHide={() => {
          const id = String(selectedFeature.id)
          change((m) => ({
            ...m,
            layers: m.layers.map((l) =>
              l.id === selectedLayer.id ? { ...l, hiddenFeatures: [...new Set([...(l.hiddenFeatures ?? []), id])] } : l,
            ),
          }))
          setSelected(null)
          setEditing(false)
        }}
        candidateCount={candidates.length}
        candidateIndex={candidates.findIndex((c) => c.id === selected?.id && c.layer === selected?.layer)}
        onCandidate={(offset) => {
          const index = candidates.findIndex((c) => c.id === selected?.id && c.layer === selected?.layer),
            next = candidates[(index + offset + candidates.length) % candidates.length]
          if (next) select(next.layer, next.id, true)
        }}
        editing={editing}
        onEditing={(value) => {
          setEditing(value)
          if (value && isMobile) showPanel('collapsed')
        }}
      />
    ) : null
  const sidebar = (
    <MapSidebarShell
      className={`${MAP_SIDEBAR_CLASS} mm-sidebar`}
      title="Mission workbench"
      subtitle="Earth exploration · local workspace"
      icon={Globe2}
      actions={
        <button
          aria-label="Hide sidebar"
          onClick={() => {
            setShowSidebar(false)
            showPanel('collapsed')
          }}
        >
          <PanelLeftClose size={16} />
        </button>
      }
      metadata={nav}
    >
      {error && (
        <div className="mm-message">
          <InlineAlert tone="error" title="Workspace message">
            {error}
          </InlineAlert>
          <button aria-label="Dismiss message" onClick={() => setError('')}>
            <X size={14} />
          </button>
        </div>
      )}
      {panel !== 'earth' && inspector}
      {panel === 'earth' && (
        <EarthPanel
          earth={earth}
          files={files}
          mission={mission}
          copy={(name, data) => {
            addCollection(name, data)
            setPanel('layers')
          }}
        />
      )}
      {panel === 'layers' && (
        <LayersPanel
          mission={mission}
          change={change}
          getLayer={getLayer}
          detail={detail}
          onDetail={setDetail}
          onAdd={() => setLibrary(true)}
          onTable={setTable}
          onZoom={zoom}
          bounds={bounds}
        />
      )}
      {panel === 'search' && (
        <SearchPanel
          mission={mission}
          getLayer={getLayer}
          query={query}
          onQuery={setQuery}
          filter={filter}
          onFilter={setFilter}
          onSelect={select}
        />
      )}
      {panel === 'draw' && (
        <ToolsPanel
          tool={tool}
          onTool={activate}
          points={points}
          onPoints={setPoints}
          pointer={pointer}
          name={name}
          onName={setName}
          onFinish={finish}
          onSave={() => saveDrawing(true)}
          snapping={snapping}
          onSnapping={setSnapping}
        />
      )}
      {panel === 'terrain' && (
        <TerrainPanel
          mission={mission}
          change={change}
          tool={tool}
          setTool={(next) => {
            activate(next)
            setPanel('terrain')
          }}
          points={points}
          raster={raster}
          observer={observer}
          radius={radius}
          height={height}
          onRadius={setRadius}
          onHeight={setHeight}
          targetHeight={targetHeight}
          onTargetHeight={setTargetHeight}
          azimuth={azimuth}
          onAzimuth={setAzimuth}
          fov={fov}
          onFov={setFov}
          onRetry={() => setRetry((v) => v + 1)}
          viewshedStatus={viewshed.message}
          viewshedCurrent={Boolean(viewshed.result)}
          viewshedOn={viewshedOn}
          onViewshedChange={setViewshedOn}
          onProfilePoint={setProfilePoint}
        />
      )}
      {panel === 'raster' && (
        <RasterPanel
          mission={mission}
          change={change}
          raster={raster}
          onRaster={setRaster}
          point={pointer}
          onError={setError}
        />
      )}
      {panel === 'workspace' && (
        <WorkspacePanel
          mission={mission}
          change={change}
          camera={camera.current}
          onFly={(c) => map?.easeTo({ ...c, duration: 600 })}
          onError={setError}
          status={status}
          onExportLayer={exportData}
          onPublication={sources.length ? openPublication : undefined}
          onExportMap={() => void snapshot()}
        />
      )}
    </MapSidebarShell>
  )
  const earthLayers = earth.book && (
    <EarthLayers
      key={earth.session?.key}
      book={earth.book}
      at={earth.at}
      onError={setError}
      onPick={
        tool === 'inspect' && !editing
          ? (id) => {
              earth.pick(id)
              setPanel('earth')
              showPanel('full')
            }
          : undefined
      }
    />
  )
  const place = earth.selected
  const part = earth.part
  const overlays = (
    <>
      <MissionLayers
        mission={mission}
        getLayer={getLayer}
        selected={selectedFeature ? (selected?.id ?? null) : null}
        interactive={tool === 'inspect' && !editing}
      />
      {raster && <RasterOverlay raster={raster} />}
      {earthLayers}
      {panel === 'earth' &&
        tool === 'inspect' &&
        place &&
        visibleAt(place, earth.at) &&
        part !== undefined &&
        place.parts[part] && (
          <VertexEditor
            geometry={place.parts[part].geometry}
            onChange={(g) => {
              if (g.type === 'Point' || g.type === 'LineString' || g.type === 'Polygon')
                earth.save(place, (el) => setGeometry(el, part, g))
            }}
          />
        )}
      <DrawingOverlay tool={tool} points={points} pointer={pointer} />
      {profilePoint && (
        <MapMarker longitude={profilePoint[0]} latitude={profilePoint[1]}>
          <MarkerContent>
            <div className="mm-profile-cursor" role="img" aria-label="Elevation profile location" />
          </MarkerContent>
        </MapMarker>
      )}
      {editing && selectedFeature?.geometry && selectedLayer?.editable && (
        <VertexEditor geometry={selectedFeature.geometry} onChange={(geometry) => editFeature({ geometry })} />
      )}
      {viewshedOn && (
        <>
          <ViewshedOverlay
            result={viewshed.overlayResult}
            mode="standing"
            opacity={0.7}
            showHidden
            sourceKey="mmgis-viewshed"
          />
          <MapMarker
            longitude={observer[0]}
            latitude={observer[1]}
            draggable
            onDragEnd={(p) => setObserver([p.lng, p.lat])}
          >
            <MarkerContent>
              <button
                type="button"
                className="mm-observer"
                aria-label="Move viewshed observer"
                onKeyDown={(e) => {
                  const delta = e.shiftKey ? 0.001 : 0.0001
                  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
                  e.preventDefault()
                  setObserver(([lng, lat]) => [
                    lng + (e.key === 'ArrowRight' ? delta : e.key === 'ArrowLeft' ? -delta : 0),
                    lat + (e.key === 'ArrowUp' ? delta : e.key === 'ArrowDown' ? -delta : 0),
                  ])
                }}
              />
            </MarkerContent>
          </MapMarker>
        </>
      )}
    </>
  )
  const plan = (
    <Map
      // The workbench prints its own pointer coordinate; a second readout would repeat it.
      essentials={{ statusBar: false }}
      center={mission.camera.center}
      zoom={mission.camera.zoom}
      bearing={mission.camera.bearing}
      pitch={mission.camera.pitch}
      projection={{ type: mission.view === 'globe' ? 'globe' : 'mercator' }}
      fallbackStyles={{ light: FALLBACK, dark: FALLBACK }}
      onStyleFallback={() => setFallback(true)}
      controls={<MapControls position="top-right" />}
    >
      <WorkbenchMapEvents
        onReady={setMap}
        onCamera={recordCamera}
        onPointer={setPointer}
        onClick={click}
        onInspect={editing ? undefined : inspect}
        onFinish={finish}
        tool={tool}
        terrain={mission.terrain}
        hillshade={mission.hillshade}
      />
      <ViewportTracker onChange={setBounds} />
      <MapTableBridge table={mapTable} />
      <DataMapLegend layers={mission.layers} getLayer={getLayer} />
      {overlays}
    </Map>
  )
  const scene = (
    <Map
      essentials={{ statusBar: false }}
      center={mission.camera.center}
      zoom={mission.camera.zoom}
      pitch={55}
      projection={{ type: 'globe' }}
      fallbackStyles={{ light: FALLBACK, dark: FALLBACK }}
      controls={<MapControls position="top-right" />}
    >
      <WorkbenchMapEvents
        tool="inspect"
        terrain={mission.terrain}
        hillshade={mission.hillshade}
        onInspect={editing ? undefined : inspect}
      />
      <SyncScene source={map} />
      <MissionLayers
        mission={mission}
        getLayer={getLayer}
        selected={selected?.id ?? null}
        interactive={tool === 'inspect'}
      />
      {raster && <RasterOverlay raster={raster} />}
      {earthLayers}
    </Map>
  )
  return (
    <div className="mm-workbench">
      <header className="mm-mission-header">
        <div className="mm-mission-mark">
          <Globe2 size={21} />
        </div>
        <div className="mm-mission-title">
          <span>
            MISSION CONTROL <i>LOCAL</i>
          </span>
          <h1>{mission.name}</h1>
        </div>
        <ResponsiveToolbar
          label="Mission actions"
          moreLabel="More mission actions"
          tight
          className="min-w-0 flex-1 justify-end max-w-xs"
          actions={[
            { id: 'add', label: 'Add data', icon: Plus, iconOrder: 2, onSelect: () => setLibrary(true) },
            {
              id: 'configure',
              label: 'Configure',
              ariaLabel: 'Configure mission',
              icon: Settings2,
              iconOrder: 1,
              menuOrder: 3,
              onSelect: () => {
                setPanel('workspace')
                showPanel('full')
              },
            },
          ]}
        />
      </header>
      <MapSectionLayout
        className="mm-layout"
        sidebar={sidebar}
        desktopSidebarWidth={360}
        showDesktopSidebar={showSidebar}
        onToggleDesktopSidebar={() => setShowSidebar((v) => !v)}
        mobileInitialSheetState="collapsed"
        mobileSnapTo={sheet.state}
        mobileSnapKey={sheet.key}
        mobileCollapsedVisibleHeight={72}
        mobilePeekTitle="Mission workbench"
        mobilePeekSubtitle={`${visibleCount} features · ${tool === 'inspect' ? 'Inspect map' : `${tool} tool active`}`}
        mobileScrimEnabled={false}
        table={mapTable}
      >
        <FileDropTarget onFiles={(f) => void files(f)} className="h-full min-h-0">
          <div className="mm-map-space">
            <div className="pgmaps-toolbar-inset flex shrink-0 items-center gap-2 border-b bg-background py-1.5">
              <ResponsiveToolbar
                label="Mission map actions"
                moreLabel="More map actions"
                tight
                className="min-w-0 flex-1"
                actions={[
                  mapTable.action,
                  {
                    id: 'inspect',
                    label: 'Inspect',
                    ariaLabel: 'Inspect features',
                    icon: MousePointer2,
                    iconOrder: 3,
                    menuOrder: 7,
                    pressed: tool === 'inspect',
                    variant: tool === 'inspect' ? 'secondary' : 'outline',
                    onSelect: () => activate('inspect'),
                  },
                  {
                    id: 'draw',
                    label: 'Draw and measure',
                    icon: Pencil,
                    iconOrder: 2,
                    menuOrder: 6,
                    pressed: panel === 'draw',
                    variant: panel === 'draw' ? 'secondary' : 'outline',
                    onSelect: () => {
                      setPanel('draw')
                      showPanel('full')
                    },
                  },
                  {
                    id: 'undo',
                    label: 'Undo mission edit',
                    icon: Undo2,
                    iconOnly: true,
                    menuOrder: 8,
                    disabled: !canUndo,
                    onSelect: undo,
                  },
                  {
                    id: 'redo',
                    label: 'Redo mission edit',
                    icon: Redo2,
                    iconOnly: true,
                    menuOrder: 5,
                    disabled: !canRedo,
                    onSelect: redo,
                  },
                  {
                    id: 'time',
                    label: 'Toggle time control',
                    icon: Clock3,
                    iconOnly: true,
                    pressed: mission.time.enabled,
                    variant: mission.time.enabled ? 'secondary' : 'outline',
                    onSelect: () => change((m) => ({ ...m, time: { ...m.time, enabled: !m.time.enabled } })),
                  },
                  {
                    id: 'publication',
                    label: 'Print & QGIS',
                    title: 'Create a publication map or editable QGIS project',
                    icon: FileOutput,
                    iconOrder: 1,
                    menuOrder: 4,
                    disabled: !sources.length,
                    onSelect: openPublication,
                  },
                  {
                    id: 'png',
                    label: 'Export map PNG',
                    icon: Download,
                    iconOrder: 1,
                    menuOrder: 4,
                    disabled: !map,
                    onSelect: () => void snapshot(),
                  },
                ]}
              />
              <ResponsiveToolbar
                label="Map views"
                moreLabel="More map views"
                tight
                className="min-w-[8.75rem] basis-1/4 shrink-0 justify-end"
                actions={(
                  [
                    ['map', '2D', MapIcon],
                    ['split', 'Split', Layers3],
                    ['globe', 'Globe', Globe2],
                  ] as const
                ).map(([view, label, icon], index) => ({
                  id: view,
                  label,
                  icon,
                  iconOrder: mission.view === view ? 4 : index,
                  pressed: mission.view === view,
                  variant: mission.view === view ? 'default' : 'outline',
                  onSelect: () => change((m) => ({ ...m, view })),
                }))}
              />
            </div>
            {(tool !== 'inspect' || editing) && (
              <div className="mm-map-tool-actions" role="group" aria-label="Active map tool">
                <span>{editing ? 'Move a vertex' : `${tool} · ${points.length} vertices`}</span>
                {['line', 'polygon', 'measure'].includes(tool) && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!points.length}
                      onClick={() => setPoints((p) => p.slice(0, -1))}
                    >
                      Undo vertex
                    </Button>
                    <Button size="sm" disabled={points.length < (tool === 'polygon' ? 3 : 2)} onClick={finish}>
                      Finish
                    </Button>
                  </>
                )}
                <Button size="sm" variant="outline" onClick={() => activate('inspect')}>
                  Done
                </Button>
              </div>
            )}
            <ResizableSplit
              className="mm-scenes"
              direction={wideScene ? 'row' : 'column'}
              splitQuery="(min-width: 0px)"
              storageKey="mmgis:scenes"
              panes={[
                {
                  id: 'plan',
                  label: 'plan',
                  content: (
                    <div className="mm-map-pane" data-testid="mission-plan">
                      {plan}
                      <div className="mm-view-label">
                        {mission.view === 'globe' ? 'EARTH GLOBE' : 'PLAN VIEW'}
                        <span>WGS84</span>
                      </div>
                    </div>
                  ),
                  stackedHeight: 380,
                },
                {
                  id: 'scene',
                  label: '3D scene',
                  hidden: mission.view !== 'split',
                  content: (
                    <div className="mm-map-pane" data-testid="mission-scene">
                      {scene}
                      <div className="mm-view-label">
                        3D SCENE<span>Linked to plan</span>
                      </div>
                    </div>
                  ),
                  stackedHeight: 320,
                },
              ]}
            />
            {mission.time.enabled && !publication.dialog && (
              <TimeBar mission={mission} change={(fn) => change(fn, false)} />
            )}
            <footer className="mm-statusbar">
              <span>
                <i className="mm-live-dot" />
                {visibleCount.toLocaleString(DEFAULT_LOCALE)} visible features
              </span>
              <span>
                {pointer
                  ? `${pointer[1].toFixed(5)}°, ${pointer[0].toFixed(5)}°`
                  : 'Tap or move over map for coordinates'}
              </span>
              <button onClick={() => exportData()} disabled={!mission.layers.length}>
                Export layer CSV
              </button>
              <button onClick={() => exportData('geojson')} disabled={!mission.layers.length}>
                GeoJSON
              </button>
            </footer>
            {fallback && <div className="mm-basemap-note">Basemap unavailable · data layers remain available</div>}
          </div>
        </FileDropTarget>
      </MapSectionLayout>
      {publication.dialog}
      <AddDataDialog
        open={library}
        onOpenChange={setLibrary}
        addedIds={new Set()}
        busy={busy}
        error={error || null}
        onAddCatalog={(e) => void addCatalog(e)}
        onFiles={(f) => void files(f)}
        onUrl={(u) => void addUrl(u)}
      />
    </div>
  )
}
