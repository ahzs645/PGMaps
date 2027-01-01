import { useRegional, TOP_LAYER } from './regional/useRegional'
import type { RegionalLayer } from './regional/layers'
import {
  DETAIL_LAYER,
  loadHeightDetail,
  installHeightDetail,
  applyHeightDetail,
  detailedHeightAt,
} from './heightDetail'
import { treePointLayer, type PointAppearance } from './treePointLayer'
import type { IsolatedPoint, TreeCrop } from './treeIsolation'
import type { FeatureCollection, Polygon, Point } from 'geojson'
import type { ElevationProfile } from 'maplibre-gl-lidar'
import type { TransectControl } from './NativeTransect'
import { startNativeTransect, refreshNativeTransect } from './NativeTransect'
import { applyTreeInspectionMap, inspectionPitch } from './treeInspectionMap'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as maplibregl from 'maplibre-gl'
import { type Map as MapLibreMap } from 'maplibre-gl'
import type { MapLayersOverlay } from '@/components/ui/map'
import { hideNativeLoadSection } from './imports/las'
import { COLORMAPS, LidarControl, type ColorSchemeType, type ColormapName } from 'maplibre-gl-lidar'
import { pluginRamp, pointRampColors, POINT_RAMP_COLORMAP, type PointRampChoice } from './pointCloudRamp'
import 'maplibre-gl/dist/maplibre-gl.css'
import 'maplibre-gl-lidar/style.css'
import type { AnalysisSummary, RasterKey } from './types'
import { heightAtLocation } from './data'
import { applyAnalysisLayers, applyPointCloudVisibility, installAnalysisLayers } from './mapLayers'
import { installWorkflowLayers, applyWorkflowLayers, WORKFLOW_LAYERS } from './workflowMapLayers'
import { buildingMeshLayer } from './buildingMesh'
import type { BuildingModel, WorkflowFeature, WorkflowOptions } from './analysisWorkflows'
import {
  installCanopyHeatmaps,
  applyCanopyHeatmaps,
  isHeatmapMode,
  heatmapKey,
  sampleHeatmap,
  type CanopyHeatmaps,
} from './canopyHeatmaps'
import { sceneOffset } from './roofInspection'
import { useLidarTerrain3dOn } from './lidarFrame'
import type { Basemap } from './basemaps'
import { orderControlStreaming } from './pointStreamingOrder'
import { groundNear, nextViewGround } from './viewGround'
import { readAnalysisGrid, type SourceGrid } from '@/lib/lidar/sourceGrids'
import { useRead } from '@/lib/state/web/hooks'
import { groundGridAtom, groundReading, noGroundRead } from './state/web/ground'
import { LidarMap, MAP_CHIP, pointCloudFrame, RegionalHillshade, type LidarLayerGroup } from './LidarMap'
import { applyStandLayers, applyStandPlots, PLOT_HIT_LAYER, type StandLayer } from './stand/mapLayers'
import { CAMERA_PARAM, formatCamera, parseCamera } from './mapCamera'
import { DEFAULT_LOCALE } from '@/lib/format'
import { carryWithMap } from '@/lib/mapHtml/carried'
import {
  ANALYSIS_LAYER_NAMES,
  analysisGrids,
  controlCanvas,
  controlClouds,
  cropCloud,
  heatmapGrid,
  regionalCarried,
} from './carried'
import { Notification } from '@/components/ui/notification'

/** Keeps the address bar on the current view, so a copied link opens the same place. */
function shareCamera(map: MapLibreMap) {
  const url = new URL(window.location.href)
  const { lng, lat } = map.getCenter()
  url.searchParams.set(
    CAMERA_PARAM,
    formatCamera({ center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }),
  )
  window.history.replaceState(window.history.state, '', url)
}

interface Props {
  inspectionView?: 'top' | '3d'
  pointStatus?: string
  pointAppearance?: PointAppearance
  inspectionOverlay?: FeatureCollection<Polygon | Point> | null
  pickedReturn?: IsolatedPoint | null
  transectControl?: TransectControl
  onTransectProfile?: (p: ElevationProfile | null) => void
  treeCrop: TreeCrop | null
  heatmaps: CanopyHeatmaps | null
  workflowOptions: WorkflowOptions
  workflowFeatures: WorkflowFeature[]
  selectedWorkflowId: string | null
  onWorkflowSelect: (id: string) => void
  buildingModel: BuildingModel | null
  modelActive: boolean
  summary: AnalysisSummary
  analysisBase: string
  cloudUrl: string
  regional: RegionalLayer | null
  showTops: boolean
  raster: RasterKey
  trees: boolean
  buildings: boolean
  /** Rendered inside the map, for pieces that read it through `useMap`. */
  children?: ReactNode
  reference: boolean
  cloud: boolean
  minTreeHeight: number
  focus: { index: number; revision: number; center?: [number, number]; zoom?: number }
  color: ColorSchemeType
  /** The point colours, from the application's ramps (`pointCloudRamp.ts`). */
  pointRamp: PointRampChoice
  /** The point-cloud control, for PGMaps' own point cloud panel; null once the map goes. */
  onPointControl?: (control: LidarControl | null) => void
  basemap: Basemap
  /** Switches for the map's Basemap panel (labels, relief). */
  mapOverlays?: ReadonlyArray<MapLayersOverlay>
  /** The stand map's own groups in the Layers pane, what it keeps drawn, and its 3D plots. */
  layerGroups?: ReadonlyArray<LidarLayerGroup>
  standLayers?: readonly StandLayer[]
  plots?: boolean
  onPlotSelect?: (id: string | null) => void
  surfaceVisible: boolean
  surfaceOpacity: number
  labels: boolean
  hillshade: boolean
  sceneGround: number | null
}

export function NativeLidarMap(props: Props) {
  const [sharedView] = useState(() => parseCamera(new URLSearchParams(window.location.search).get(CAMERA_PARAM)))
  const sharedCamera = useRef(!!sharedView)
  const map = useRef<MapLibreMap | null>(null)
  const lidar = useRef<LidarControl | null>(null)
  // On 3D terrain the points and meshes stand at their own elevations (`sceneOffset`).
  const onTerrain = useLidarTerrain3dOn()
  // On the flat map, the ground under the view's centre (`viewGround.ts`), unless a tree or a
  // benchmark has set the scene's ground.
  const [viewGround, setViewGround] = useState<number | null>(null)
  const ground = props.sceneGround ?? viewGround
  const offset = sceneOffset(ground, onTerrain)
  const origin = onTerrain
    ? 'own elevations on 3D terrain'
    : props.sceneGround !== null
      ? `local ground origin ${props.sceneGround.toFixed(1)} m`
      : viewGround !== null
        ? `ground at the view ${viewGround} m`
        : 'whole-tile origin'
  const latestOffset = useRef({ offset, onTerrain, origin })
  useLayoutEffect(() => {
    latestOffset.current = { offset, onTerrain, origin }
  })
  const cloudId = useRef<string | null>(null)
  const groundRaster =
    props.surfaceVisible &&
    !props.regional &&
    !props.workflowOptions.mode &&
    (props.raster === 'confidence' || props.raster === 'support')
      ? props.raster
      : null
  const [groundPick, setGroundPick] = useState<[number, number] | null>(null)
  const gridRead = useRead(
    groundRaster && groundPick ? groundGridAtom({ base: props.analysisBase, raster: groundRaster }) : noGroundRead,
  )
  const retryGround = gridRead.error ? gridRead.retry : undefined
  const latest = useRef({ ...props, groundRaster, retryGround })
  useLayoutEffect(() => {
    latest.current = { ...props, groundRaster, retryGround }
  }, [props, groundRaster, retryGround])
  const detailRef = useRef<Awaited<ReturnType<typeof loadHeightDetail>> | null>(null)
  const [detailStatus, setDetailStatus] = useState('Overview · about 3.5 m display cells')
  const [ready, setReady] = useState(false)
  // Counts style loads: a theme or basemap change drops the page's layers, and every effect that
  // set them up runs again on the next count.
  const [styleRevision, setStyleRevision] = useState(0)

  const { current: regionalGrid, notice } = useRegional(
    map,
    ready,
    styleRevision,
    props.regional,
    props.surfaceVisible,
    props.surfaceOpacity,
    props.showTops,
  )
  const [status, setStatus] = useState('Loading map and analysis layers…')
  const [error, setError] = useState('')
  const [height, setHeight] = useState<string | null>(null)
  const [lastLayer, setLastLayer] = useState(props.regional)
  if (lastLayer !== props.regional) {
    setLastLayer(props.regional)
    setHeight(null)
  }
  const loadingCloud = useRef(false)
  const viewContext = useMemo(
    () => [
      ready,
      groundRaster,
      props.cloud,
      props.modelActive,
      props.treeCrop,
      props.inspectionView,
      props.pointStatus,
      origin,
      props.workflowOptions.mode,
      props.workflowOptions.threshold,
    ],
    [
      ready,
      groundRaster,
      props.cloud,
      props.modelActive,
      props.treeCrop,
      props.inspectionView,
      props.pointStatus,
      origin,
      props.workflowOptions.mode,
      props.workflowOptions.threshold,
    ],
  )
  const [source, setSource] = useState({ analysisBase: props.analysisBase, summary: props.summary, generation: 0 })
  if (source.analysisBase !== props.analysisBase || source.summary !== props.summary)
    setSource({ analysisBase: props.analysisBase, summary: props.summary, generation: source.generation + 1 })
  const mapGeneration = source.generation
  const [previousViewContext, setPreviousViewContext] = useState(viewContext)
  if (previousViewContext !== viewContext) {
    setPreviousViewContext(viewContext)
    if (ready) {
      setHeight(null)
      setGroundPick(null)
      setStatus(
        props.treeCrop
          ? (props.pointStatus ??
              `${props.treeCrop.points.length.toLocaleString(DEFAULT_LOCALE)} isolated original returns · crown-column crop · candidates unvalidated`)
          : props.cloud
            ? `Original points · ${origin} · budget 750,000`
            : props.modelActive
              ? 'Experimental Roofer model · amber roofs / blue walls · unverified patch input'
              : isHeatmapMode(props.workflowOptions.mode)
                ? 'Canopy heatmap · click map to inspect height or cover'
                : 'Processed layers · click to sample height',
      )
    }
  }

  /**
   * The page's own sources and layers, on the first load and again after every style change
   * (`LidarMap`'s `onStyleReady`). Visibility and data are reapplied by the effects that follow
   * `styleRevision`.
   */
  const installLayers = (instance: MapLibreMap) => {
    const current = latest.current
    installAnalysisLayers(instance, current.summary, current.analysisBase, {
      ...current,
      surfaceVisible: current.surfaceVisible && !current.regional,
    })
    installWorkflowLayers(instance)
    setStyleRevision((count) => count + 1)
  }

  // Recreate GPU resources only for a new source snapshot; option effects update the live map.
  const createMap = (instance: MapLibreMap) => {
    const initial = latest.current
    let active = true
    let samples: Float32Array | null = null
    const abort = new AbortController()
    map.current = instance
    instance.on('error', (event) => {
      if (active) setError(event.error?.message ?? 'A map resource could not load')
    })
    instance.on('load', () => {
      if (!active) return
      const control = new LidarControl({
        title: 'GeoLibre · 3D LiDAR',
        restoreFromUrl: false,
        shareUrl: false,
        collapsed: true,
        panelWidth: 290,
        closeOnOutsideClick: false,
        autoZoom: false,
        autoZOffset: true,
        pointSize: 2,
        pickable: true,
        streamingPointBudget: 750_000,
        streamingMaxConcurrentRequests: 4,
        colorScheme: latest.current.color,
      })
      instance.addControl(control, 'top-left')
      hideNativeLoadSection(instance.getContainer())
      // PGMaps' point cloud panel (`PointCloudPanel`, on the map toolbar) replaces GeoLibre's own,
      // so its button never shows and its panel never opens.
      const button = control.getContainer()
      if (button) button.hidden = true
      lidar.current = control
      latest.current.onPointControl?.(control)
      // Coarse levels first, so the whole view has points before the centre is refined.
      control.on('statechange', () => orderControlStreaming(control))
      control.on('loaderror', (event) => {
        if (active) setError(String(event.error ?? 'Point-cloud loading failed'))
      })
      control.on('loadstart', () => {
        if (active && latest.current.cloud) setStatus('Loading the original full-resolution cloud…')
      })
      control.on('streamingprogress', () => {
        const progress = control.getStreamingProgress()
        if (active && latest.current.cloud && progress)
          setStatus(`Original points · ${latestOffset.current.origin} · budget 750,000`)
      })
      setReady(true)
      setStatus('Native MapLibre viewer · processed layers at 1 m source resolution')
    })
    fetch(new URL(initial.summary.sample_grid.file, initial.analysisBase), { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw Error('Height samples unavailable')
        return r.arrayBuffer()
      })
      .then((buffer) => {
        samples = new Float32Array(buffer)
      })
      .catch(() => {})
    instance.on('click', (event) => {
      if (!active) return
      if (latest.current.transectControl?.active) return
      const plot = instance.getLayer(PLOT_HIT_LAYER)
        ? instance.queryRenderedFeatures(event.point, { layers: [PLOT_HIT_LAYER] })[0]
        : undefined
      latest.current.onPlotSelect?.(plot ? String(plot.properties.id) : null)
      if (plot) return
      const workflowHits = instance.getLayer('workflow-gaps')
        ? instance.queryRenderedFeatures(event.point, {
            layers: WORKFLOW_LAYERS.filter((id) => id !== 'workflow-selected'),
          })
        : []
      if (workflowHits[0]?.properties?.id) latest.current.onWorkflowSelect(String(workflowHits[0].properties.id))
      const features = instance.getStyle()?.layers?.some((l) => l.id === 'trees')
        ? instance.queryRenderedFeatures(event.point, {
            layers: ['trees', 'roofs-fill', 'reference-trees', ...(instance.getLayer(TOP_LAYER) ? [TOP_LAYER] : [])],
          })
        : []
      if (features.length) {
        const feature = features[0]
        const p = feature.properties ?? {}
        const content = document.createElement('div')
        const title = document.createElement('strong')
        title.textContent =
          feature.layer.id === TOP_LAYER
            ? 'FAIB-style canopy peak'
            : feature.layer.id === 'trees'
              ? 'Crown candidate'
              : feature.layer.id === 'reference-trees'
                ? 'GeoLibre tree-test candidate'
                : 'Roof-like patch'
        const detail = document.createElement('p')
        detail.textContent =
          feature.layer.id === TOP_LAYER
            ? `Height ${Number(p.height_m).toFixed(2)} m · unvalidated peak`
            : `Height ${Number(p.height_m).toFixed(1)} m${p.crown_area_m2 || p.area_m2 ? ` · area ${Number(p.crown_area_m2 ?? p.area_m2).toFixed(0)} m²` : ' · GeoLibre integer-Z attribute'}. Unvalidated candidate.`
        content.append(title, detail)
        new maplibregl.Popup().setLngLat(event.lngLat).setDOMContent(content).addTo(instance)
      }
      if (isHeatmapMode(latest.current.workflowOptions.mode) && latest.current.heatmaps) {
        const options = latest.current.workflowOptions
        const native =
          options.mode === 'canopy-height' &&
          options.heightDetail &&
          detailRef.current &&
          instance.getZoom() >= 16 &&
          !!instance.getSource(DETAIL_LAYER) &&
          instance.isSourceLoaded(DETAIL_LAYER)
        const value = native
          ? detailedHeightAt(detailRef.current!, event.lngLat.lng, event.lngLat.lat)
          : sampleHeatmap(latest.current.heatmaps, heatmapKey(options), event.lngLat.lng, event.lngLat.lat)
        setHeight(
          value === null
            ? 'No supported heatmap value here · masked or insufficient coverage'
            : options.mode === 'canopy-height'
              ? native
                ? `${value.toFixed(2)} m above terrain · 1 m source cell`
                : `≈${value.toFixed(0)} m above terrain · heatmap display sample`
              : `≈${value.toFixed(0)}% canopy cover >${options.threshold} m · 21 m window`,
        )
      } else if (latest.current.surfaceVisible && latest.current.regional) {
        const layer = latest.current.regional
        const v =
          regionalGrid.current?.layer === layer ? regionalGrid.current.sample(event.lngLat.lng, event.lngLat.lat) : null
        setHeight(
          v === null
            ? 'No regional value here'
            : `${layer.title} · ${v.toFixed(layer.unit === 'fraction' ? 4 : 2)} ${layer.unit} · ${layer.resolution} m cell`,
        )
      } else if (latest.current.groundRaster) {
        latest.current.retryGround?.()
        setGroundPick([event.lngLat.lng, event.lngLat.lat])
      } else if (samples) {
        const value = heightAtLocation(samples, initial.summary.sample_grid, event.lngLat.lng, event.lngLat.lat)
        setHeight(
          value !== null
            ? `${value.toFixed(1)} m above terrain · resampled web-grid value`
            : 'No supported height value at this location',
        )
      }
    })
    const overPlot = (over: boolean) => () => {
      if (!latest.current.transectControl?.active) instance.getCanvas().style.cursor = over ? 'pointer' : ''
    }
    instance.on('mouseenter', PLOT_HIT_LAYER, overPlot(true))
    instance.on('mouseleave', PLOT_HIT_LAYER, overPlot(false))
    // Read-only camera diagnostics let acceptance checks verify preservation across tool routes.
    const reportCamera = () => {
      instance.getContainer().setAttribute('data-map-center', instance.getCenter().toArray().join(','))
      instance.getContainer().setAttribute('data-map-zoom', String(instance.getZoom()))
    }
    reportCamera()
    instance.on('moveend', reportCamera)
    instance.on('moveend', () => {
      if (active) shareCamera(instance)
    })
    const release = carryWithMap(instance, () => {
      const { summary, analysisBase, surfaceVisible, surfaceOpacity, workflowOptions, heatmaps, treeCrop } =
        latest.current
      const { regional, raster, cloud, pointAppearance } = latest.current
      const heatmap =
        heatmaps && isHeatmapMode(workflowOptions.mode)
          ? heatmapGrid(heatmaps, heatmapKey(workflowOptions), summary, analysisBase, workflowOptions.heatOpacity)
          : null
      return {
        names: ANALYSIS_LAYER_NAMES,
        // The page's legend is the grid's own, but for a workflow's and the crown regions'.
        legend: workflowOptions.mode ? !heatmap : surfaceVisible && !regional && raster === 'crowns',
        canvases: [controlCanvas(lidar.current)],
        grids: [
          ...(heatmap ? [heatmap] : []),
          ...(regional ? [regionalCarried(regional, surfaceOpacity)] : []),
          // The workflow's own heights are these with the roofs left out.
          ...analysisGrids(summary, analysisBase, surfaceVisible && !regional ? raster : null, surfaceOpacity).map(
            (grid) => (grid.id === 'height-1m' && heatmap?.id === 'canopy-height' ? { ...grid, optional: true } : grid),
          ),
        ],
        clouds: [
          ...(treeCrop
            ? [cropCloud(treeCrop, 'analysis-tree-points', latestOffset.current.onTerrain, pointAppearance)]
            : []),
          ...(cloud ? controlClouds(lidar.current, 'Original returns') : []),
        ],
      }
    })
    return () => {
      active = false
      release()
      abort.abort()
      lidar.current = null
      latest.current.onPointControl?.(null)
      map.current = null
    }
  }

  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    applyAnalysisLayers(instance, Object.keys(props.summary.rasters), {
      ...latest.current,
      surfaceVisible: props.surfaceVisible && !props.regional,
    })
  }, [
    ready,
    styleRevision,
    props.raster,
    props.regional,
    props.surfaceVisible,
    props.surfaceOpacity,
    props.trees,
    props.buildings,
    props.reference,
    props.minTreeHeight,
    props.summary,
  ])

  useEffect(() => {
    if (!ready || !map.current) return
    applyWorkflowLayers(map.current, props.workflowOptions, props.workflowFeatures, props.selectedWorkflowId)
  }, [ready, styleRevision, props.workflowOptions, props.workflowFeatures, props.selectedWorkflowId])

  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    if (props.heatmaps) installCanopyHeatmaps(instance, props.heatmaps)
    applyCanopyHeatmaps(instance, props.workflowOptions)
  }, [ready, styleRevision, props.heatmaps, props.workflowOptions])

  // After the heatmaps, which the kept layers are placed against.
  useEffect(() => {
    if (ready && map.current) applyStandLayers(map.current, props.standLayers ?? [])
  }, [ready, styleRevision, props.standLayers])
  useEffect(() => {
    if (ready && map.current) applyStandPlots(map.current, !!props.plots)
  }, [ready, styleRevision, props.plots])

  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    let active = true,
      loading = false
    const update = () => {
      const enabled =
        latest.current.workflowOptions.mode === 'canopy-height' && latest.current.workflowOptions.heightDetail
      const painted = !!instance.getSource(DETAIL_LAYER) && instance.isSourceLoaded(DETAIL_LAYER)
      applyHeightDetail(instance, enabled, latest.current.workflowOptions.heatOpacity, painted)
      if (!enabled || instance.getZoom() < 16) {
        setDetailStatus('Overview · about 3.5 m display cells')
        return
      }
      if (detailRef.current) {
        if (!instance.getLayer(DETAIL_LAYER)) installHeightDetail(instance, detailRef.current)
        setDetailStatus(painted ? 'Native detail · 1 m source cells' : 'Overview retained · preparing 1 m image…')
        return
      }
      if (loading) return
      loading = true
      setDetailStatus('Loading verified 1 m source detail…')
      loadHeightDetail(props.analysisBase, props.summary.source_sha256)
        .then((data) => {
          if (!active) return
          detailRef.current = data
          installHeightDetail(instance, data)
          update()
        })
        .catch((error) => {
          if (active) setDetailStatus(`Overview retained · native detail unavailable: ${String(error)}`)
        })
        .finally(() => {
          loading = false
        })
    }
    update()
    instance.on('zoomend', update)
    const sourced = (event: { sourceId?: string }) => {
      if (event.sourceId === DETAIL_LAYER) update()
    }
    instance.on('sourcedata', sourced)
    return () => {
      active = false
      instance.off('zoomend', update)
      instance.off('sourcedata', sourced)
    }
  }, [
    ready,
    styleRevision,
    props.analysisBase,
    props.summary.source_sha256,
    props.workflowOptions.mode,
    props.workflowOptions.heightDetail,
    props.workflowOptions.heatOpacity,
    props.heatmaps,
  ])
  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    if (instance.getLayer('analysis-tree-points')) instance.removeLayer('analysis-tree-points')
    if (props.treeCrop)
      try {
        instance.addLayer(treePointLayer(props.treeCrop, props.pointAppearance))
      } catch (error) {
        // Publish a synchronous MapLibre/WebGL failure as visible error UI.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setError(`Tree points could not render: ${String(error)}`)
      }
  }, [ready, styleRevision, props.treeCrop, props.pointAppearance])

  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    applyTreeInspectionMap(instance, props.inspectionOverlay, props.pickedReturn)
  }, [ready, styleRevision, props.inspectionOverlay, props.pickedReturn])

  useEffect(() => {
    const control = lidar.current
    if (!ready || !control || !props.transectControl?.active) return
    latest.current.onTransectProfile?.(null)
    startNativeTransect(control, latest.current.transectControl!.width)
    let previous: ElevationProfile | null = null
    const update = () => {
      const next = control.getCrossSectionProfile()
      if (next !== previous) {
        previous = next
        latest.current.onTransectProfile?.(next)
      }
    }
    update()
    const timer = setInterval(update, 500)
    return () => {
      clearInterval(timer)
      control.disableCrossSection()
    }
  }, [ready, props.transectControl?.active, props.transectControl?.revision])
  useEffect(() => {
    if (ready && props.transectControl?.active)
      if (lidar.current) refreshNativeTransect(lidar.current, props.transectControl.width)
  }, [ready, props.transectControl?.active, props.transectControl?.width, props.transectControl?.refresh])

  useEffect(() => {
    const instance = map.current
    if (!ready || !instance) return
    if (instance.getLayer('analysis-building-model')) instance.removeLayer('analysis-building-model')
    if (props.buildingModel) {
      try {
        instance.addLayer(buildingMeshLayer(props.buildingModel, -offset))
      } catch (e) {
        // Publish a synchronous MapLibre/WebGL failure as visible error UI.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setError(`Building mesh could not render: ${String(e)}`)
      }
    }
  }, [ready, styleRevision, props.buildingModel, offset])

  useEffect(() => {
    const control = lidar.current
    if (!ready || !control) return
    control.setZOffsetEnabled(true)
    control.setZOffset(offset)
  }, [ready, offset])

  // Points on the flat map follow the ground under the view's centre, read from the tile's 1 m DTM
  // after each move; without it they stay on the tile's lowest elevation, which the status names.
  const followView = ready && props.cloud && !onTerrain && props.sceneGround === null
  useEffect(() => {
    const instance = map.current
    if (!followView || !instance) return
    let active = true
    let grid: SourceGrid | null = null
    const read = () => {
      if (!grid) return
      const centre = instance.getCenter()
      const reading = groundNear(grid, centre.lng, centre.lat)
      setViewGround((current) => nextViewGround(current, reading))
    }
    readAnalysisGrid(props.analysisBase, 'dtm-1m.tif', fetch)
      .then((loaded) => {
        if (!active) return
        grid = loaded
        read()
      })
      .catch(() => {})
    instance.on('moveend', read)
    return () => {
      active = false
      instance.off('moveend', read)
    }
  }, [followView, props.analysisBase])

  useEffect(() => {
    const control = lidar.current
    if (!ready || !control) return
    control.setColorScheme(props.color)
    applyPointCloudVisibility(control, cloudId.current, props.cloud)
    if (props.cloud && !cloudId.current && !loadingCloud.current) {
      loadingCloud.current = true
      control
        .loadPointCloud(props.cloudUrl)
        .then((info) => {
          if (lidar.current !== control) return
          cloudId.current = info.id
          loadingCloud.current = false
          // Loading can replace the native automatic offset; restore the current local origin.
          control.setZOffsetEnabled(true)
          control.setZOffset(latestOffset.current.offset)
          applyPointCloudVisibility(control, info.id, latest.current.cloud)
          if (latest.current.cloud)
            map.current?.easeTo({ pitch: inspectionPitch(latest.current.inspectionView, true), duration: 700 })
        })
        .catch((e) => {
          if (lidar.current === control) {
            loadingCloud.current = false
            setError(String(e))
          }
        })
    }
  }, [ready, props.cloud, props.cloudUrl, props.color])

  useEffect(() => {
    const control = lidar.current
    if (!ready || !control)
      return // The plugin looks the colormap up by name each time it colours: replace the ramp under its
      // own name, then select it, or recolour when it was already selected.
    ;(COLORMAPS as Record<string, [number, number, number][]>)[POINT_RAMP_COLORMAP] = pluginRamp(
      pointRampColors(props.pointRamp),
    )
    if ((control.getColormap() as string) === POINT_RAMP_COLORMAP) control.refreshPointColors()
    else control.setColormap(POINT_RAMP_COLORMAP as ColormapName)
  }, [ready, props.pointRamp])

  useEffect(() => {
    // A shared link's view wins over the tool's starting view until it has been applied.
    if (!ready || sharedCamera.current) return
    map.current?.easeTo({
      pitch: inspectionPitch(props.inspectionView, !!(props.cloud || props.modelActive || props.treeCrop || onTerrain)),
      duration: 700,
    })
  }, [
    ready,
    onTerrain,
    props.cloud,
    props.modelActive,
    props.treeCrop,
    props.inspectionView,
    props.pointStatus,
    props.sceneGround,
    props.workflowOptions.mode,
    props.workflowOptions.threshold,
  ])

  useEffect(() => {
    if (!ready || !map.current) return
    if (sharedCamera.current) {
      sharedCamera.current = false
      return
    }
    const place = props.summary.highlights[props.focus.index]
    if (props.focus.center)
      map.current.easeTo({
        center: props.focus.center,
        zoom: props.focus.zoom ?? 18,
        pitch: inspectionPitch(
          latest.current.inspectionView,
          !!(
            latest.current.cloud ||
            latest.current.modelActive ||
            latest.current.treeCrop ||
            latestOffset.current.onTerrain
          ),
        ),
        duration: 900,
      })
    else if (place)
      map.current.easeTo({
        center: place.center,
        zoom: place.zoom,
        pitch: inspectionPitch(
          latest.current.inspectionView,
          !!(
            latest.current.cloud ||
            latest.current.modelActive ||
            latest.current.treeCrop ||
            latestOffset.current.onTerrain
          ),
        ),
        duration: 900,
      })
    else
      map.current.fitBounds(
        [
          [props.summary.bounds_wgs84[0], props.summary.bounds_wgs84[1]],
          [props.summary.bounds_wgs84[2], props.summary.bounds_wgs84[3]],
        ],
        {
          padding: 35,
          pitch: inspectionPitch(
            latest.current.inspectionView,
            !!(
              latest.current.cloud ||
              latest.current.modelActive ||
              latest.current.treeCrop ||
              latestOffset.current.onTerrain
            ),
          ),
        },
      )
  }, [ready, props.focus, props.summary])

  const groundNote =
    groundRaster &&
    (groundPick
      ? gridRead.data
        ? groundReading(gridRead.data, groundRaster, ...groundPick)
        : gridRead.error || 'Reading the 1 m ground grid…'
      : groundRaster === 'confidence'
        ? 'Click for ground support in the 1 m source cell'
        : 'Click for distance to the nearest ground cell')
  const mapNote =
    notice || groundNote || (height ?? (props.workflowOptions.mode === 'canopy-height' ? detailStatus : status))

  return (
    <div
      // GeoLibre's own control is a MapLibre one; drop it below the app's floating phone toolbar, as the shared controls do.
      className="relative h-full min-h-0 overflow-hidden max-md:[&_.maplibregl-ctrl-top-left]:top-[var(--map-mobile-toolbar-height,0px)]"
      data-lidar-map
    >
      <LidarMap
        key={mapGeneration}
        label="Interactive native LiDAR analysis map"
        basemap={props.basemap}
        labels={props.labels}
        overlays={props.mapOverlays}
        layerGroups={props.layerGroups}
        onStyleReady={installLayers}
        saveImage
        imageOverlays={() => pointCloudFrame(lidar.current)}
        status={
          <div
            className={`max-w-full truncate px-1.5 py-0.5 text-2xs leading-4 text-foreground max-md:hidden ${MAP_CHIP}`}
            role="status"
            title={mapNote}
          >
            {mapNote}
          </div>
        }
        {...(sharedView ?? {
          bounds: [
            [props.summary.bounds_wgs84[0], props.summary.bounds_wgs84[1]],
            [props.summary.bounds_wgs84[2], props.summary.bounds_wgs84[3]],
          ],
          fitBoundsOptions: { padding: 35 },
        })}
        onMapCreate={createMap}
        onCreateError={(e) => setError(e instanceof Error ? e.message : 'WebGL map could not start')}
      >
        {props.hillshade && <RegionalHillshade />}
        {props.children}
      </LidarMap>
      {/* Phones have no status bar; the note sits under the toolbar there. */}
      <div
        className={`pointer-events-none absolute left-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_3.75rem)] max-w-[calc(100%-4.5rem)] truncate px-1.5 py-0.5 text-2xs leading-4 text-foreground md:hidden ${MAP_CHIP}`}
        role="status"
        title={mapNote}
      >
        {mapNote}
      </div>
      {error && (
        <Notification
          id="lidar-map-error"
          tone="error"
          title="LiDAR map"
          message={error}
          dismissLabel="Dismiss map error"
          onDismiss={() => setError('')}
        />
      )}
    </div>
  )
}
