import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Download, Play, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileDropField } from '@/components/ui/file-drop-field'
import { NullableNumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows, SidebarSection } from '@/components/ui/map-panels'
import { RasterFormatField, useRasterFormatChoice } from '@/components/ui/raster-format-field'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { pendingTerrainFile, releaseTerrainFile } from '@/features/lidar-restoration/handoff'
import { isTerrainHandoff } from '../workspaceTools'
import { downloadBlob } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { OUTLET_SEARCH_M, STREAM_THRESHOLDS_HA, TERRAIN_LAYERS, type TerrainLayer } from '@/lib/lidar/whiteboxTerrain'
import { usePanelRead } from '@/lib/state/web/hooks'
import type { Coordinate } from '@/lib/watershed/surfaceGrid'
import type { Basemap } from '../basemaps'
import { LidarToolLayout } from '../LidarToolLayout'
import { terrainRunAtom } from '../state/web/terrain'
import type { TerrainResult } from './analysis'
import { CROP_SIDE } from './readTerrain'
import { TerrainCharts } from './TerrainCharts'
import { TerrainMap } from './TerrainMap'

const number = (v: number) => v.toLocaleString(DEFAULT_LOCALE)
const coordinate = (xy: Coordinate) => xy.map((v) => +v.toFixed(3)).join(', ')
type Tab = 'setup' | 'results' | 'charts'

function Results({ result, onOutlet }: { result: TerrainResult; onOutlet: (xy: Coordinate) => void }) {
  const { info, drainage, log, archive } = result
  const cells = info.width * info.height
  const summary = drainage?.summary
  const distanceToEdge = ([east, north]: Coordinate) =>
    Math.min(
      east - info.west,
      info.west + info.width * info.cellM - east,
      info.north - north,
      north - (info.north - info.height * info.cellM),
    )
  const nearbyMargin = summary ? distanceToEdge(summary.nearby.xy) : Infinity
  const filename = log.source.name.replace(/\.tiff?$/i, '') + '-whitebox.zip'
  const content = () => new Blob([archive as BlobPart], { type: 'application/zip' })
  const cropped = info.width < info.sourceWidth || info.height < info.sourceHeight
  return (
    <>
      <SidebarSection title={cropped ? 'Cropped terrain' : 'Terrain coverage'} subtitle={log.source.name}>
        <KeyValueRows
          rows={[
            { label: 'Grid', value: number(info.width) + ' × ' + number(info.height) + ' · ' + info.cellM + ' m' },
            { label: 'CRS', value: 'EPSG ' + info.epsg },
            {
              label: 'Ground',
              value: number(info.valid) + ' cells · ' + ((100 * info.valid) / cells).toFixed(2) + '%',
            },
            { label: 'Analysis', value: log.analysisSeconds.toFixed(1) + ' s' },
            { label: 'Total with exports', value: result.wallSeconds.toFixed(1) + ' s' },
          ]}
        />
        {info.valid < cells && (
          <InlineAlert tone="warning" className="mt-2">
            {number(cells - info.valid)} {cells - info.valid === 1 ? 'cell has' : 'cells have'} no ground. Gaps can
            divert flow or stop it.
          </InlineAlert>
        )}
      </SidebarSection>
      {summary && (
        <SidebarSection
          title="Watershed"
          subtitle={log.options.outlet ? 'Fixed outlet · no stream snapping' : 'Suggested outlet · verify its location'}
        >
          <KeyValueRows
            rows={[
              { label: 'Outlet (m)', value: coordinate(summary.outletProjected) },
              {
                label: 'Upstream',
                value:
                  summary.areaHa.toFixed(4) +
                  ' ha · ' +
                  number(summary.cells) +
                  (summary.cells === 1 ? ' cell' : ' cells'),
              },
              {
                label: 'Threshold',
                value: log.options.thresholdHa + ' ha · ' + number(summary.thresholdCells) + ' cells',
              },
              {
                label: 'Full network',
                value:
                  number(summary.reaches) +
                  (summary.reaches === 1 ? ' reach · ' : ' reaches · ') +
                  (summary.lengthM / 1000).toFixed(2) +
                  ' km',
              },
            ]}
          />
          <div className="mt-2 space-y-2 text-xs text-muted-foreground">
            {summary.truncated && (
              <InlineAlert tone="warning">
                The watershed touches{' '}
                {summary.touchesGridEdge && summary.touchesNoData
                  ? 'the grid edge and missing ground'
                  : summary.touchesGridEdge
                    ? 'the grid edge'
                    : 'missing ground'}
                . Upstream area may be incomplete. Rerun with more terrain at the same outlet.
              </InlineAlert>
            )}
            {!summary.onStream && (
              <InlineAlert tone="warning">
                Outlet below the stream threshold. Check for a nearby channel before using this area.
              </InlineAlert>
            )}
            {!summary.onStream && summary.nearby.cells >= summary.thresholdCells && (
              <>
                <p>
                  The largest contributing area within {OUTLET_SEARCH_M} m is {summary.nearby.distanceM.toFixed(1)} m
                  away. It may belong to another channel.
                </p>
                {nearbyMargin < OUTLET_SEARCH_M && (
                  <InlineAlert tone="warning">
                    This suggestion is {nearbyMargin.toFixed(1)} m from the grid edge. A wider DEM can change the flow
                    path. Recheck the original outlet with more terrain before moving it.
                  </InlineAlert>
                )}
                <Button size="sm" variant="outline" onClick={() => onOutlet(summary.nearby.xy)}>
                  Try {coordinate(summary.nearby.xy)}
                </Button>
              </>
            )}
            <p>
              Modelled drainage uses filled depressions and D8 flow. Verify streams and culverts against mapping and
              field evidence.
            </p>
          </div>
        </SidebarSection>
      )}
      <SidebarSection
        title="GIS files"
        subtitle={'Whitebox WASM ' + log.source.whiteboxVersion + ' · ' + (archive.byteLength / 1e6).toFixed(1) + ' MB'}
      >
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => downloadBlob(content(), filename)}>
            <Download aria-hidden="true" />
            Download GIS package
          </Button>
          <SaveAsButton
            size="sm"
            suggestedName={filename}
            fileType={{ mime: 'application/zip', extension: 'zip', description: 'Terrain results' }}
            content={content}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          GeoTIFF layers{drainage && ', outlet, WGS84 stream and basin GeoJSON, profile and area-by-elevation CSVs'} and
          run log with parameters and times.
        </p>
      </SidebarSection>
    </>
  )
}

export default function TerrainWorkspace({ basemap }: { basemap: Basemap }) {
  const location = useLocation()
  const [file, setFile] = useState<File | null>(() => {
    const source = new URLSearchParams(location.search).get('source')
    return isTerrainHandoff(source) ? pendingTerrainFile() : null
  })
  useEffect(() => {
    if (file) releaseTerrainFile(file)
  }, [file])
  const [problem, setProblem] = useState('')
  const [crop, setCrop] = useState(false)
  const [thresholdHa, setThreshold] = useState(1)
  const [routing, setRouting] = useState(true)
  const [x, setX] = useState<number | null>(null)
  const [y, setY] = useState<number | null>(null)
  const [format, setFormat] = useRasterFormatChoice('lidar-terrain', 'values')
  const [tab, setTab] = useState<Tab>('setup')
  const [selected, setSelected] = useState<TerrainLayer>('slope')
  const [showNetwork, setShowNetwork] = useState(true)
  const { state, start, cancel } = usePanelRead(terrainRunAtom, null)
  const result = state?.type === 'complete' ? state.data : null
  const sidebarRef = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    sidebarRef.current?.parentElement?.querySelector('[data-map-sidebar-scroll]')?.scrollTo({ top: 0 })
  }, [tab, state?.type])
  const incomplete = routing && (x == null) !== (y == null)
  const onOutlet = ([east, north]: Coordinate) => {
    setRouting(true)
    setX(east)
    setY(north)
    setTab('setup')
  }
  function run() {
    if (!file || incomplete) return
    const outlet: Coordinate | null = routing && x != null && y != null ? [x, y] : null
    setSelected('slope')
    setShowNetwork(true)
    setTab('results')
    start({ file, options: { crop, thresholdHa: routing ? thresholdHa : null, outlet, format } })
  }
  const controls = (
    <>
      <SidebarSection title="Bare-earth DEM" subtitle="Single-band GeoTIFF · BC Albers or UTM · elevations in metres">
        <FileDropField
          label="DEM"
          inputProps={{ 'aria-label': 'DEM GeoTIFF' }}
          filesLabel="Choose DEM"
          multiple={false}
          dropHint="Or drop a .tif here"
          accept=".tif,.tiff"
          onError={() => setProblem('Could not read this file.')}
          onFiles={(files) => {
            if (files.length !== 1 || !/\.tiff?$/i.test(files[0].file.name)) {
              setProblem('Choose a single GeoTIFF file.')
              return
            }
            cancel()
            setProblem('')
            setFile(files[0].file)
          }}
        />
        {problem && <InlineAlert tone="error">{problem}</InlineAlert>}
        {file ? (
          <p className="mt-2 break-all text-xs font-medium">
            {file.name} · {(file.size / 1e6).toFixed(1)} MB
          </p>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            Make a DEM from LAS or LAZ in{' '}
            <Link className="underline" to="/dev/lidar/restoration">
              road restoration
            </Link>{' '}
            or download one from{' '}
            <Link className="underline" to="/dev/lidar/catalogue/">
              the BC catalogue
            </Link>
            .
          </p>
        )}
        <ToggleRow
          className="mt-2"
          active={crop}
          label={'Crop to ' + number(CROP_SIDE) + ' × ' + number(CROP_SIDE) + ' cells'}
          description={
            crop ? 'Centred near your outlet or the middle of the file.' : 'For grids above 4,194,304 cells.'
          }
          onClick={() => setCrop(!crop)}
        />
      </SidebarSection>
      <SidebarSection title="Analysis" subtitle="Slope, aspect, profile and plan curvature, hillshade">
        <div className="space-y-3">
          <ToggleRow
            active={routing}
            label="Streams and watershed"
            description="Fill depressions, route D8 flow and order streams."
            onClick={() => setRouting(!routing)}
          />
          {routing && (
            <>
              <SelectField
                label="Stream threshold"
                value={String(thresholdHa)}
                onChange={(e) => setThreshold(Number(e.target.value))}
              >
                {STREAM_THRESHOLDS_HA.map((ha) => (
                  <option key={ha} value={ha}>
                    {ha} ha
                  </option>
                ))}
              </SelectField>
              <div className="grid grid-cols-2 gap-2">
                <NullableNumberField label="Easting (m)" placeholder="Auto" value={x} step={0.1} onValueChange={setX} />
                <NullableNumberField
                  label="Northing (m)"
                  placeholder="Auto"
                  value={y}
                  step={0.1}
                  onValueChange={setY}
                />
              </div>
              {incomplete ? (
                <InlineAlert tone="warning">Enter both outlet coordinates or clear both.</InlineAlert>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Use the DEM’s projected outlet or leave both blank for the largest interior flow. Click the finished
                  map to try another outlet.
                </p>
              )}
            </>
          )}
          <Button size="sm" className="w-full" disabled={!file || incomplete || !!problem} onClick={run}>
            <Play aria-hidden="true" />
            Run Whitebox
          </Button>
          {state?.type === 'error' && <InlineAlert tone="error">{state.message}</InlineAlert>}
          <RasterFormatField kind="values" label="GeoTIFF format" value={format} onChange={setFormat} />
        </div>
      </SidebarSection>
    </>
  )
  const tabs = result && (
    <SegmentedControl<Tab>
      className="m-3"
      label="Terrain workspace"
      value={tab}
      onChange={setTab}
      options={[
        { value: 'setup', label: 'Setup' },
        { value: 'results', label: 'Results' },
        { value: 'charts', label: 'Graphs' },
      ]}
    />
  )
  const sidebar =
    state?.type === 'progress' ? (
      <SidebarSection title="Running Whitebox" subtitle={file?.name}>
        <InlineAlert loading>{state.stage}…</InlineAlert>
        <Button className="mt-2" size="sm" variant="outline" onClick={cancel}>
          <Square aria-hidden="true" />
          Cancel
        </Button>
      </SidebarSection>
    ) : !result || tab === 'setup' ? (
      controls
    ) : tab === 'charts' ? (
      <TerrainCharts result={result} />
    ) : (
      <>
        <SidebarSection title="Map" subtitle="Click a cell for values or to choose a new outlet.">
          <SelectField
            label="Terrain layer"
            value={selected}
            onChange={(e) => setSelected(e.target.value as TerrainLayer)}
          >
            {result.layers.map(({ id }) => (
              <option key={id} value={id}>
                {TERRAIN_LAYERS[id][0]}
              </option>
            ))}
          </SelectField>
          {result.drainage && (
            <ToggleRow
              className="mt-2"
              label="Streams, watershed and outlet"
              active={showNetwork}
              onClick={() => setShowNetwork(!showNetwork)}
            />
          )}
        </SidebarSection>
        <Results result={result} onOutlet={onOutlet} />
      </>
    )
  return (
    <LidarToolLayout
      toolId="terrain"
      sidebarRef={sidebarRef}
      metadata={tabs}
      sidebar={sidebar}
      subtitle="Whitebox terrain analysis in this browser"
      mobilePeekSubtitle={
        state?.type === 'progress' ? state.stage : result ? 'Results and graphs' : 'Choose a bare-earth GeoTIFF'
      }
    >
      <TerrainMap basemap={basemap} result={result} selected={selected} showNetwork={showNetwork} onOutlet={onOutlet} />
    </LidarToolLayout>
  )
}
