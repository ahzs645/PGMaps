import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { FileDropField } from '@/components/ui/file-drop-field'
import type { PickedFile } from '@/components/ui/picked-files'
import { StepSection } from '@/components/ui/step-section'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { GroundCoverageRows } from '@/components/dev/GroundCoverageRows'
import { RasterFormatField, useRasterFormatChoice } from '@/components/ui/raster-format-field'
import { groundCoverage } from '@pgmaps/geo-toolkit/point-clouds/survey'
import { GROUND_COLORS } from '@/lib/lidar/groundClasses'
import { terrainGridIssue } from '@/lib/lidar/terrainGrid'
import { formatFor } from '@/lib/geotiff/tiffFormats'
import { loadTiffCodecs } from '@/lib/geotiffCodecs'
import { useEffect, useRef, useState } from 'react'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { Link, useNavigate } from 'react-router-dom'
import { Download, Sprout, FileArchive, FileJson, Grid2x2 } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { downloadBlob, downloadText } from '@/lib/download'
import {
  DEFAULT_OPTIONS,
  ALL_PRODUCTS as PRODUCTS,
  SCRIP_SOURCE,
  runRestorationWorker,
  type AnalysisProduct as Product,
  type Progress,
  type AnalysisResult,
} from '@/features/lidar-restoration'
import { RestorationMap } from '@/features/lidar-restoration/RestorationMap'
import { passTerrainFile } from '@/features/lidar-restoration/handoff'
import { PEM_SOURCE } from '@/features/lidar-restoration/pemStructure'
import {
  meanHeightPolygons,
  rasterGeoTiff,
  restorationManifest,
  restorationZip,
} from '@/features/lidar-restoration/outputs'
import { DEFAULT_LOCALE } from '@/lib/format'
import { LIDAR_BC_SAMPLE_LAZ } from '@/lib/lidar/bcLidarIndex'

export default function DevLidarRestoration() {
  const [files, setFiles] = useState<File[]>([])
  const [options, setOptions] = useState(DEFAULT_OPTIONS)
  const [result, setResult] = useState<AnalysisResult | null>(null)
  const [terrainOnly, setTerrainOnly] = useState(false)
  const navigate = useNavigate()
  const [product, setProduct] = useState<Product>('vegetation')
  const [formatId, chooseFormat] = useRasterFormatChoice('lidar-restoration', 'values')
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  useDocumentTitle('LiDAR road restoration · PGMaps')

  function invalidate() {
    setResult(null)
    setError('')
  }
  async function run() {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setError('')
    setResult(null)
    setProgress({ stage: 'ground', file: '', done: 0, total: 1 })
    try {
      const next = await runRestorationWorker(
        files,
        terrainOnly ? { terrainOnly: true, terrainCellM: options.terrainCellM } : options,
        controller.signal,
        setProgress,
      )
      if (!controller.signal.aborted) setResult(next)
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : String(error))
    } finally {
      if (active.current === controller) {
        active.current = null
        setProgress(null)
      }
    }
  }
  async function exportResult(kind: 'tif' | 'zip' | 'polygons' | 'manifest' | 'whitebox') {
    if (!result) return
    setError('')
    setExporting(true)
    try {
      // Keep the same lossless format for the selected file and the multi-product archive.
      const format = formatFor('values', formatId)
      const codecs = kind === 'tif' || kind === 'zip' ? await loadTiffCodecs(format) : undefined
      if (kind === 'whitebox') {
        passTerrainFile(new File([rasterGeoTiff(result, 'terrain')], 'terrain.tif', { type: 'image/tiff' }))
        navigate('/dev/lidar/terrain/?source=restoration')
      } else if (kind === 'zip')
        downloadBlob(
          await restorationZip(result, format, codecs),
          result.mode === 'terrain' ? 'pgmaps-terrain.zip' : 'pgmaps-restoration.zip',
        )
      else if (kind === 'tif')
        downloadBlob(
          new Blob([rasterGeoTiff(result, product, format, codecs)], { type: 'image/tiff' }),
          `${product}.tif`,
        )
      else if (kind === 'polygons' && result.mode === 'restoration')
        downloadText(JSON.stringify(meanHeightPolygons(result)), 'mean-height-cells.geojson', 'application/geo+json')
      else
        downloadText(
          JSON.stringify(restorationManifest(result), null, 2),
          'restoration-manifest.json',
          'application/json',
        )
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setExporting(false)
    }
  }
  function chooseFiles(picked: PickedFile[]) {
    // Drops and folders bypass the input's `accept`.
    const tiles = picked.map((entry) => entry.file).filter((file) => /\.la[sz]$/i.test(file.name))
    setFiles(tiles)
    invalidate()
    if (!tiles.length) setError('No .las or .laz files there.')
  }
  const busy = Boolean(progress)
  const terrain = result?.rasters.terrain
  const terrainIssue = terrain && terrainGridIssue(terrain.width, terrain.height, terrain.cellM)
  const coverage =
    result &&
    groundCoverage({
      measured: result.counts.observed,
      interpolated: result.counts.filled,
      footprint: result.rasters.terrain.values.length,
    })
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="LiDAR road restoration"
      subtitle="Local files · SCRIP + PEM-style screening"
      icon={Sprout}
      back={<ForestryBackLink />}
      density="compact"
    >
      <SidebarSection>
        <p className="text-sm text-muted-foreground">
          Create slope, canopy structure and return-density layers from classified LAS/LAZ files. Your files are
          processed in your browser. Also in the{' '}
          <Link to="/dev/lidar" className="underline">
            LiDAR tools
          </Link>
          .
        </p>
      </SidebarSection>
      <StepSection
        collapsible={false}
        step={1}
        title="Choose LiDAR"
        status={files.length ? 'done' : 'current'}
        summary="Class 2 ground required; horizontal and vertical coordinates in metres."
        contentClassName="px-3 pb-3"
      >
        <SelectField
          label="Analysis"
          value={terrainOnly ? 'terrain' : 'restoration'}
          disabled={busy || exporting}
          onChange={(e) => {
            const terrain = e.target.value === 'terrain'
            setTerrainOnly(terrain)
            setProduct(terrain ? 'terrain' : 'vegetation')
            invalidate()
          }}
        >
          <option value="restoration">Restoration metrics · two passes</option>
          <option value="terrain">Terrain and slope only · one pass</option>
        </SelectField>
        <p className="my-2 text-xs text-muted-foreground">
          {terrainOnly
            ? 'Stream LAS or chunked LAZ, up to 400 million returns and 12 million grid cells. Skips vegetation analysis.'
            : 'Up to 768 MiB and 150 million returns per run.'}{' '}
          Use adjacent tiles in the same CRS. Small overlaps in projected tile bounds are allowed.
        </p>
        <FileDropField
          label="LAS / LAZ tiles"
          accept=".las,.laz"
          folderLabel="Add folder"
          disabled={busy || exporting}
          onFiles={chooseFiles}
          onError={(cause) => setError(String(cause))}
          inputProps={{ 'aria-label': 'LAS / LAZ tiles' }}
        />
        {files.length > 0 && (
          <p className="mt-2 break-all text-xs">
            {files.map((f) => f.name).join(', ')} · {(files.reduce((n, f) => n + f.size, 0) / 1024 ** 2).toFixed(1)} MiB
          </p>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          The{' '}
          <a href={LIDAR_BC_SAMPLE_LAZ} target="_blank" rel="noreferrer" className="underline">
            LidarBC 093G086 sample
          </a>{' '}
          has 84.6 million returns (525 MiB). Download it from LidarBC, then choose it above. Large files can take
          several minutes and need a desktop browser with available memory.
        </p>
      </StepSection>
      <StepSection
        collapsible={false}
        step={2}
        title="Set grid sizes"
        status={result ? 'done' : files.length ? 'current' : 'todo'}
        contentClassName="px-3 pb-3"
      >
        <div className="space-y-3">
          {(
            [
              ['terrainCellM', 'Ground / slope cell'],
              ['densityCellM', 'Density / strata cell'],
              ['meanCellM', 'Mean-height cell'],
              ['structureCellM', 'PEM-style structural cell'],
            ] as const
          )
            .filter(([key]) => !terrainOnly || key === 'terrainCellM')
            .map(([key, label]) => (
              <NumberField
                key={key}
                label={label}
                unit="m"
                value={options[key]}
                min={0.5}
                max={100}
                step={0.5}
                disabled={busy || exporting}
                onValueChange={(v) => {
                  setOptions((old) => ({ ...old, [key]: v }))
                  invalidate()
                }}
              />
            ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button disabled={!files.length || busy || exporting} onClick={() => void run()}>
            {terrainOnly ? 'Build terrain and slope' : 'Run restoration metrics'}
          </Button>
          {busy && (
            <Button
              variant="outline"
              onClick={() => {
                active.current?.abort()
                active.current = null
                setProgress(null)
              }}
            >
              Cancel
            </Button>
          )}
        </div>
        {progress && (
          <div className="mt-3 text-sm" role="status">
            <p>
              {progress.stage === 'ground'
                ? 'Reading ground returns'
                : progress.stage === 'terrain'
                  ? 'Building ground grid'
                  : 'Counting normalized returns'}{' '}
              · {Math.floor((100 * progress.done) / progress.total)}% of {terrainOnly ? 'one pass' : 'both passes'}
            </p>
            <progress
              className="w-full"
              aria-label={terrainOnly ? 'Ground scan progress' : 'Returns read across both passes'}
              value={progress.done}
              max={progress.total}
            />
            {progress.fileNumber && (
              <p className="break-all text-xs">
                File {progress.fileNumber} of {files.length} · {progress.file}
              </p>
            )}
          </div>
        )}
        {error && (
          <div className="mt-3">
            <InlineAlert tone="error">{error}</InlineAlert>
          </div>
        )}
      </StepSection>
      {result && (
        <>
          <StepSection
            collapsible={false}
            step={3}
            title="Inspect results"
            status="current"
            contentClassName="px-3 pb-3"
          >
            <SelectField
              label="Restoration layer"
              value={product}
              onChange={(e) => setProduct(e.target.value as Product)}
            >
              {(Object.entries(PRODUCTS) as Array<[Product, (typeof PRODUCTS)[Product]]>)
                .filter(([id]) => id in result.rasters)
                .map(([id, p]) => (
                  <option key={id} value={id}>
                    {p.label} ({p.unit})
                  </option>
                ))}
            </SelectField>
            <p className="mt-2 text-xs text-muted-foreground">{PRODUCTS[product].description}</p>
            <dl className="mt-3 space-y-1 text-xs" aria-label="Run summary">
              <div>
                {(result.timingsMs.total / 1000).toFixed(1)} s in worker ·{' '}
                {result.mode === 'terrain' ? 'one pass' : 'two passes'}
              </div>
              <div>
                Read: <strong data-testid="returns-read">{result.counts.read.toLocaleString(DEFAULT_LOCALE)}</strong>{' '}
                returns
              </div>
              <div>Excluded noise / withheld: {result.counts.excluded.toLocaleString(DEFAULT_LOCALE)}</div>
              <div>Ground returns: {result.counts.ground.toLocaleString(DEFAULT_LOCALE)}</div>
              {result.mode === 'restoration' && (
                <div>
                  Terrain support: {((100 * result.counts.normalized) / (result.counts.accepted || 1)).toFixed(2)}% of
                  accepted returns
                </div>
              )}
              <div>
                EPSG:{result.epsg} · vertical: {result.verticalEpsg ? `EPSG:${result.verticalEpsg}` : 'not declared'}
              </div>
            </dl>
            {coverage && (
              <div className="my-3 space-y-2" role="group" aria-label="Ground cells">
                <p className="text-xs font-medium">Ground cells · full grid including margins</p>
                <GroundCoverageRows coverage={coverage} colors={GROUND_COLORS} />
                {product !== 'confidence' && (
                  <Button size="sm" variant="outline" onClick={() => setProduct('confidence')}>
                    Map ground classes
                  </Button>
                )}
              </div>
            )}
            {result.mode === 'terrain' && coverage?.missing.cells ? (
              <InlineAlert tone="warning">
                Ground coverage has gaps. Check the margins and upstream area before drawing a watershed.
              </InlineAlert>
            ) : null}
            {result.mode === 'restoration' && result.counts.normalized < result.counts.accepted && (
              <div className="mt-3">
                <InlineAlert tone="warning">
                  Some returns have no usable ground beneath them. Incomplete vegetation cells remain NoData; inspect
                  the support layer.
                </InlineAlert>
              </div>
            )}
          </StepSection>
          <StepSection
            collapsible={false}
            step={4}
            title="Export GIS products"
            status="todo"
            contentClassName="px-3 pb-3"
          >
            {terrain &&
              (!terrainIssue ? (
                <div className="mb-3">
                  <Button variant="outline" disabled={exporting} onClick={() => void exportResult('whitebox')}>
                    Open DEM in Terrain &amp; watersheds
                  </Button>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Opens Whitebox with the ground grid. Export any other layers before leaving this page.{' '}
                    {(terrain.values.length > 4_194_304 || Math.max(terrain.width, terrain.height) > 8192) &&
                      'Crop the DEM there or use a larger cell here to include the whole area.'}
                  </p>
                </div>
              ) : (
                <p className="mb-3 text-xs text-muted-foreground">{terrainIssue}</p>
              ))}
            <RasterFormatField
              className="mb-3"
              label="GeoTIFF format"
              kind="values"
              value={formatId}
              onChange={chooseFormat}
            />
            <ResponsiveToolbar
              label="GIS exports"
              moreLabel="More GIS exports"
              actions={[
                {
                  id: 'tif',
                  label: 'Selected GeoTIFF',
                  icon: Download,
                  variant: 'default',
                  iconOrder: 4,
                  disabled: exporting,
                  onSelect: () => void exportResult('tif'),
                },
                {
                  id: 'zip',
                  label: 'All rasters + methods ZIP',
                  icon: FileArchive,
                  iconOrder: 3,
                  menuOrder: 7,
                  disabled: exporting,
                  onSelect: () => void exportResult('zip'),
                },
                ...(result.mode === 'restoration'
                  ? [
                      {
                        id: 'polygons',
                        label: 'Mean-height cells GeoJSON',
                        icon: Grid2x2,
                        iconOrder: 2,
                        menuOrder: 6,
                        disabled: exporting,
                        onSelect: () => void exportResult('polygons'),
                      },
                    ]
                  : []),
                {
                  id: 'manifest',
                  label: 'Run manifest',
                  icon: FileJson,
                  iconOrder: 1,
                  menuOrder: 5,
                  disabled: exporting,
                  onSelect: () => void exportResult('manifest'),
                },
              ]}
            />
            <p className="mt-3 text-xs text-muted-foreground">
              GeoTIFFs retain the source CRS, grid size and NoData. Import the ground-elevation GeoTIFF into{' '}
              <Link to="/dev/forestry/road-design" className="underline">
                Road design
              </Link>{' '}
              to use it as terrain.{' '}
              {result.mode === 'restoration' &&
                'Mean-height polygons are individual cell footprints, capped at 50,000 cells.'}
            </p>
            {exporting && (
              <p role="status" className="mt-2 text-xs">
                Preparing GIS export…
              </p>
            )}
          </StepSection>
        </>
      )}
      <SidebarSection title="Methods and limits">
        <InlineAlert tone="warning">
          Screening approximation: the ground grid uses cell means and limited gap filling. SCRIP uses a ground TIN in
          R; these slope and height results are not an exact reproduction.
        </InlineAlert>
        {terrainOnly ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Ground elevation uses class 2 returns in metres. Withheld returns are excluded. Up to three local passes
            fill small gaps. Slope is percent rise on the 3 × 3 ground neighbourhood. Whitebox reports slope in degrees.
            Inspect gaps and upstream coverage before interpreting flow. No vertical datum conversion is performed.
          </p>
        ) : (
          <>
            <p className="mt-3 text-xs text-muted-foreground">
              Every accepted return is counted, without thinning. Noise (classes 7/18) and withheld returns are
              excluded. Understory is &gt;0.5–2 m; midstory &gt;2–10 m; overstory &gt;10 m. Their denominator is all
              accepted returns with ground support. Buildings can contribute elevated returns. These are return metrics,
              not biomass or verified restoration priorities.
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              No-return cells stay missing; observed zero ground density stays zero. Boundary densities use full cell
              area. No vertical datum conversion is performed. The map image is a preview; exported grids preserve exact
              source coordinates.
            </p>
            <a href={SCRIP_SOURCE} target="_blank" rel="noreferrer" className="mt-3 inline-block text-xs underline">
              BC Government SCRIP source · Apache 2.0
            </a>
            <p className="mt-3 text-xs text-muted-foreground">
              PEM-style summaries use non-ground returns at or below 100 m, with height moments strictly above 2 m.
              Sample deviation uses n − 1; RMS is the square root of mean squared height. First-return canopy cover has
              a first-return denominator. The separate coefficient of variation is an additional browser metric.
              Percentile CHMs and exact LAStools parity are not implemented.
            </p>
            <a href={PEM_SOURCE} target="_blank" rel="noreferrer" className="mt-2 block text-xs underline">
              PEMlidr method reference
            </a>
          </>
        )}
      </SidebarSection>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      mobilePeekTitle="LiDAR road restoration"
      mobilePeekSubtitle={
        result ? (terrainOnly ? 'Terrain ready' : 'Restoration metrics ready') : 'Choose local LAS / LAZ files'
      }
      mobileInitialSheetState="half"
    >
      <RestorationMap result={result} product={product} />
    </MapSectionLayout>
  )
}
