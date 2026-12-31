/**
 * Adds a raster source of the person's own, three ways: a link to a cloud-optimized GeoTIFF (checked
 * here before it is kept: the host must let the page read it, and its CRS must be one PGMaps reads),
 * a source file in the built-in sources' format (`src/lib/rasterSources/sources/*.json`), or GeoTIFFs
 * from the computer for this visit. A link or a file is kept in this browser only. A terrain raster
 * says what it holds (a bare earth, a hillshade or a slope), which sets its unit and colours; a bare
 * earth's colours span the range its coarsest overview reads (`sourceValueRange`).
 */
import { useState } from 'react'
import { FileJson, FileUp, Link2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { CANOPY_HEIGHT_CLASSES } from '@/lib/forestry/blockSheet/styles'
import { crsDefinition } from '@/lib/geo/projectedCrs'
import { parseRasterSource } from '@/lib/rasterSources/parse'
import { sourceLonLatBounds, sourceValueRange } from '@/lib/rasterSources/read'
import { TERRAIN_KIND_LABELS, TERRAIN_UNITS, terrainStyle, type TerrainKind } from '@/lib/rasterSources/terrain'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { RASTER_THEME_LABELS, type RasterSource, type RasterStyle, type RasterTheme } from '@/lib/rasterSources/types'
import { myRasterId, myRasterSources } from './myRasterSources'
import { rasterDeps } from './rasterDeps'

type Colouring = 'canopy' | 'ramp' | TerrainKind

const RAMP = ['#f7fcb9', '#addd8e', '#41ab5d', '#006837', '#00441b']

/** A bare earth whose range cannot be read is coloured over BC's own range of heights until it is. */
const FALLBACK_ELEVATION_RANGE: [number, number] = [0, 2500]

const isTerrain = (colouring: Colouring): colouring is TerrainKind => colouring in TERRAIN_UNITS

function styleFor(colouring: Colouring, min: number, max: number): RasterStyle {
  if (isTerrain(colouring)) return terrainStyle(colouring, [min, max])
  return colouring === 'canopy'
    ? { kind: 'classes', classes: CANOPY_HEIGHT_CLASSES.map((c) => ({ ...c })) }
    : { kind: 'ramp', min, max, colors: RAMP }
}

/** What a theme is added as unless the person says otherwise. */
const colouringFor = (theme: RasterTheme): Colouring =>
  theme === 'canopy-height' ? 'canopy' : theme === 'terrain' ? 'elevation' : 'ramp'

/** The colourings a theme offers: a terrain raster says what it holds. */
const colouringsFor = (theme: RasterTheme): [Colouring, string][] =>
  theme === 'terrain'
    ? (Object.keys(TERRAIN_UNITS) as TerrainKind[]).map((kind) => [kind, TERRAIN_KIND_LABELS[kind]])
    : [
        ['canopy', 'Canopy height classes'],
        ['ramp', 'Ramp from … to …'],
      ]

/** The first image's CRS, size and cell type, or why the link will not do. */
async function checkLink(url: string) {
  const tiff = await rasterDeps().openUrl(url)
  if (!tiff) throw Error('No file is at that link (the host answered 404 or 403).')
  const image = await tiff.getImage(0)
  const keys = image.getGeoKeys() ?? {}
  const epsg = Number(keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey)
  if (!Number.isInteger(epsg) || !crsDefinition(epsg))
    throw Error(
      `Its CRS (EPSG:${keys.ProjectedCSTypeGeoKey ?? keys.GeographicTypeGeoKey ?? 'none'}) is not one PGMaps reads: use WGS 84, Web Mercator, UTM or BC Albers.`,
    )
  const count = await tiff.getImageCount()
  return { epsg, width: image.getWidth(), height: image.getHeight(), overviews: count - 1 }
}

export function AddRasterSource({
  themes,
  defaultTheme,
  onAdded,
  onFit,
}: {
  /** The themes the host shows; a source of another theme is kept but shown elsewhere. */
  themes: readonly RasterTheme[]
  defaultTheme: RasterTheme
  onAdded: (source: RasterSource) => void
  /** Fits the map to a link or files once added, so a file elsewhere is found. */
  onFit?: (bounds: LonLatBounds) => void
}) {
  const [theme, setTheme] = useState<RasterTheme>(defaultTheme)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [colouring, setColouring] = useState<Colouring>(colouringFor(defaultTheme))
  const [range, setRange] = useState<[number, number]>([0, 40])
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])
  const [note, setNote] = useState('')
  const base = (label: string): Omit<RasterSource, 'access'> => ({
    id: myRasterId(label),
    label,
    theme,
    detail: 'Your own source',
    page: url.startsWith('https://') ? url : 'https://pgmaps.ahmadjalil.com/',
    credit: label,
    licence: 'As its owner licenses it',
    values: {
      unit: isTerrain(colouring) ? TERRAIN_UNITS[colouring] : theme === 'canopy-height' ? 'm' : '',
      type: 'float32',
    },
    style: styleFor(colouring, range[0], range[1]),
  })
  /** A bare earth coloured over the range its values mostly fall in, and a line saying what that is. */
  const withRange = async (
    source: RasterSource,
    files?: (Blob & { name: string })[],
  ): Promise<{ source: RasterSource; said: string }> => {
    if (colouring !== 'elevation') return { source, said: '' }
    const found = await sourceValueRange(source, rasterDeps(), files).catch(() => null)
    const [low, high] = found ?? FALLBACK_ELEVATION_RANGE
    return {
      source: { ...source, style: terrainStyle('elevation', [low, high]) },
      said: found
        ? ` Coloured from ${Math.floor(low)} to ${Math.ceil(high)} m, the range most of its ground falls in.`
        : ` Its range could not be read from an overview, so it is coloured from ${low} to ${high} m.`,
    }
  }
  const done = (source: RasterSource, text: string, files?: (Blob & { name: string })[]) => {
    setProblems([])
    setNote(text)
    onAdded(source)
    if (onFit)
      void sourceLonLatBounds(source, rasterDeps(), files)
        .then((bounds) => bounds && onFit(bounds))
        .catch((error) => setProblems([error instanceof Error ? error.message : 'Its extent could not be read.']))
  }
  const addLink = async () => {
    setBusy(true)
    setNote('')
    try {
      if (!/^https:\/\/\S+$/.test(url)) throw Error('Paste an https link to a GeoTIFF.')
      const found = await checkLink(url)
      const label = name.trim() || decodeURIComponent(url.split('/').pop()!.split('?')[0])
      const { source, said } = await withRange({ ...base(label), access: { kind: 'cog', url } })
      myRasterSources.keep(source)
      done(
        source,
        `Added ${label}: EPSG:${found.epsg}, ${found.width} × ${found.height} cells${found.overviews ? `, ${found.overviews} overviews` : ', no overviews (zoom in to draw it)'}.${said}`,
      )
    } catch (error) {
      setProblems([error instanceof Error ? error.message : 'The link could not be read.'])
    } finally {
      setBusy(false)
    }
  }
  const addSourceFile = async (file: File) => {
    try {
      const { source, problems: found } = parseRasterSource(JSON.parse(await file.text()))
      if (!source) return setProblems(found.map((p) => `${file.name}: ${p}`))
      const own = source.id.startsWith('my:') ? source : { ...source, id: `my:${source.id}` }
      myRasterSources.keep(own)
      done(own, `Added ${own.label} from ${file.name}.`)
    } catch {
      setProblems([`${file.name} is not a JSON source file.`])
    }
  }
  const addFiles = async (files: File[]) => {
    const tiffs = files.filter((f) => /\.tiff?$/i.test(f.name))
    if (!tiffs.length) return setProblems(['Choose GeoTIFF files (.tif).'])
    const label = name.trim() || (tiffs.length === 1 ? tiffs[0].name : `${tiffs.length} GeoTIFFs`)
    setBusy(true)
    try {
      const { source, said } = await withRange({ ...base(label), access: { kind: 'files' } }, tiffs)
      myRasterSources.addFiles(source, tiffs)
      done(source, `Added ${label} for this visit.${said}`, tiffs)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-1.5 rounded-md border p-2" data-testid="raster-add-source">
      <div className="grid grid-cols-2 gap-1">
        <StyledSelect
          value={theme}
          onValueChange={(v) => {
            setTheme(v as RasterTheme)
            setColouring(colouringFor(v as RasterTheme))
          }}
          aria-label="What it shows"
        >
          {themes.map((t) => (
            <option key={t} value={t}>
              {RASTER_THEME_LABELS[t]}
            </option>
          ))}
        </StyledSelect>
        <input
          className="h-7 min-w-0 rounded-md border bg-background px-2 text-xs"
          placeholder="Name (optional)"
          aria-label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {/* Geophysics takes its colours from the map's own stretch. */}
      {theme !== 'geophysics' && (
        <div className="flex items-center gap-1">
          <StyledSelect
            className="min-w-0 flex-1"
            value={colouring}
            onValueChange={(v) => setColouring(v as Colouring)}
            aria-label={theme === 'terrain' ? 'What it holds' : 'Colours'}
          >
            {colouringsFor(theme).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </StyledSelect>
          {colouring === 'ramp' &&
            ([0, 1] as const).map((i) => (
              <input
                key={i}
                type="number"
                className="h-7 w-14 rounded-md border bg-background px-1 text-xs"
                aria-label={i ? 'Ramp to' : 'Ramp from'}
                value={range[i]}
                onChange={(e) => setRange((r) => (i ? [r[0], Number(e.target.value)] : [Number(e.target.value), r[1]]))}
              />
            ))}
        </div>
      )}
      <div className="flex gap-1">
        <input
          className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs"
          placeholder="https://…/file.tif"
          aria-label="GeoTIFF link"
          value={url}
          onChange={(e) => setUrl(e.target.value.trim())}
        />
        <Button size="2xs" variant="outline" disabled={busy || !url} onClick={() => void addLink()}>
          <Link2 className="size-3" aria-hidden="true" />
          {busy ? 'Checking…' : 'Add link'}
        </Button>
      </div>
      <div className="flex gap-1">
        <FileButton
          label="Add GeoTIFF files"
          className="flex-1"
          size="2xs"
          accept=".tif,.tiff,image/tiff"
          multiple
          disabled={busy}
          onFiles={(files) => void addFiles(files)}
        >
          <FileUp className="size-3" aria-hidden="true" />
          GeoTIFF files…
        </FileButton>
        <FileButton
          label="Add a source file"
          className="flex-1"
          size="2xs"
          accept=".json,application/json"
          onFiles={(files) => files[0] && void addSourceFile(files[0])}
        >
          <FileJson className="size-3" aria-hidden="true" />
          Source file…
        </FileButton>
      </div>
      <p className="text-2xs text-muted-foreground">
        A link must be a GeoTIFF whose host lets web pages read it (CORS); a cloud-optimized one draws at any zoom.
        Links and source files are kept in this browser; files from your computer for this visit only.
      </p>
      {note && (
        <p className="text-2xs text-muted-foreground" role="status">
          {note}
        </p>
      )}
      {problems.map((problem) => (
        <InlineAlert key={problem} tone="error">
          {problem}
        </InlineAlert>
      ))}
    </div>
  )
}
