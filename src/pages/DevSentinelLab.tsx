import { useAtom } from '@effect/atom-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ChartNoAxesColumn,
  Download,
  Droplets,
  Flame,
  Info,
  MapPin,
  RotateCcw,
  Satellite,
  Scan,
  SlidersHorizontal,
  SquareDashed,
  X,
} from 'lucide-react'
import { downloadBlob } from '@pgmaps/geo-toolkit/export'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { SelectField } from '@/components/ui/form-field'
import type { MapRef } from '@/components/ui/map'
import { InlineAlert, KeyValueRows, MapSidebarShell, MapOverlay, SidebarSection } from '@/components/ui/map-panels'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Slider } from '@/components/ui/slider'
import { StatGroup } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import {
  analyse,
  full,
  hectares,
  labels,
  methods,
  type Request,
  type Result,
  type Selection,
} from './dev-sentinel-lab/analysis'
import { ComparisonMap, fit } from './dev-sentinel-lab/ComparisonMap'
import { archive, filename } from './dev-sentinel-lab/export'
import { photos, type View } from './dev-sentinel-lab/paint'
import { requestAtom, studyAtom } from './dev-sentinel-lab/state/web'

const defaults = { dNBR: 27, MNDWI: 0 }
const views = [
  { value: 'swipe', label: 'Swipe' },
  { value: 'difference', label: 'Difference' },
  { value: 'imagery', label: 'Imagery' },
  { value: 'dates', label: 'Dates' },
] as const
function Methods() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="icon" variant="ghost" aria-label="Methods and data" title="Methods and data">
          <Info />
        </Button>
      </DialogTrigger>
      <DialogContent elevated className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Methods and data</DialogTitle>
          <DialogDescription>Two adjoining 2 km squares near Lytton, British Columbia</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm leading-relaxed">
          <p>
            Drag the divider over the town or river. Select a point to inspect both index values. To measure a smaller
            area, choose two opposite corners inside the white outline. Measurements include both selected 10 m cells.
            Panning leaves the area unchanged.
          </p>
          <p>
            <strong>Burn change</strong> uses the earlier minus the later normalized burn ratio, (B08 − B12) / (B08 +
            B12). Haze, clearing, seasonal change and water can resemble fire. The water switch omits cells classified
            as water on both dates.
          </p>
          <p>
            <strong>Surface water</strong> uses (B03 − B11) / (B03 + B11) on 7 September 2021. A single observation
            cannot establish flooding.
          </p>
          <p>
            <strong>Original</strong> combines observed 10 m green or infrared with the nearest 20 m shortwave infrared
            cell. Scene classes 4–7 are accepted. Missing pairs are omitted. The same inclusive threshold applies to
            both grids.
          </p>
          <p>
            <strong>SEN2SRLite</strong> used ten bands offline. The intermediate stage refines 20 m bands to 10 m. The
            final stage estimates 2.5 m detail. Bilinear interpolation provides a comparison without a learned model.
            Differences measure sensitivity. Independent reference labels would be needed to establish accuracy.
          </p>
          <p>
            Contains modified Copernicus Sentinel data 2020, 2021. Sentinel-2B L2A, 12 September 2020 and 7 September
            2021, tile 10UEA, orbit 056. The earlier image shows haze. No additional registration was applied.
          </p>
          <div className="flex flex-wrap gap-4">
            <ExternalLink href="https://doi.org/10.3390/geomatics6050097">Research paper</ExternalLink>
            <ExternalLink href="https://github.com/ESAOpenSR/SEN2SR">SEN2SR model</ExternalLink>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
function Results({ result: r }: { result: Result }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const name = r.method === 'interp' ? 'Bilinear' : 'Model'
  const save = async () => {
    setBusy(true)
    setFailed(false)
    try {
      downloadBlob(await archive(r), filename(r))
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <SidebarSection
      title="Area flagged"
      icon={ChartNoAxesColumn}
      actions={<span className="text-xs text-muted-foreground">{hectares(r.usable)} usable</span>}
    >
      <div className="space-y-3">
        <StatGroup
          variant="tiles"
          columns={2}
          aria-label="Flagged area"
          items={[
            { label: 'Original', value: <span data-testid="sentinel-original">{hectares(r.original)}</span> },
            { label: name, value: <span data-testid="sentinel-model">{hectares(r.model)}</span> },
          ]}
        />
        <KeyValueRows
          variant="divided"
          size="sm"
          rows={[
            {
              label: 'Classified differently',
              value: <strong data-testid="sentinel-different">{hectares(r.different)}</strong>,
            },
            { label: 'Original only', value: hectares(r.m.referenceOnly) },
            { label: name + ' only', value: hectares(r.m.candidateOnly) },
          ]}
        />
        {!r.usable ? (
          <InlineAlert tone="warning">No comparable pixels in this area.</InlineAlert>
        ) : (
          r.metric === 'dNBR' && (
            <InlineAlert>
              <strong>{hectares(r.wet)}</strong> of original flags {r.exclude ? 'excluded as water' : 'overlap water'}{' '}
              on both dates.
            </InlineAlert>
          )
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="flex-1" disabled={busy} onClick={save}>
            <Download />
            {busy ? 'Preparing…' : 'Download analysis'}
          </Button>
          <SaveAsButton
            variant="outline"
            size="sm"
            suggestedName={filename(r)}
            fileType={{ extension: 'zip', mime: 'application/zip', description: 'Sentinel-2 analysis' }}
            content={() => archive(r)}
          />
        </div>
        {failed && <InlineAlert tone="error">Could not create the ZIP. Try a smaller area.</InlineAlert>}
        <p className="text-xs text-muted-foreground">GeoTIFF, CSV and GeoJSON · UTM 10N</p>
      </div>
    </SidebarSection>
  )
}
function Lab() {
  const [request, setRequest] = useAtom(requestAtom)
  const { side, metric, method } = request
  const study = useRead(studyAtom)
  const [cutoffs, setCutoffs] = useState(defaults)
  const [exclude, setExclude] = useState(false)
  const [view, setView] = useState<View>('swipe')
  const [year, setYear] = useState('2021')
  const [box, setBox] = useState<{ side: Request['side']; area: Selection } | null>(null)
  const [drawing, setDrawing] = useState(false)
  const [snap, setSnap] = useState(0)
  const [map, setMap] = useState<MapRef | null>(null)
  const area = box?.side === side ? box.area : full
  const loaded = study.data
  const result = useMemo(
    () =>
      loaded
        ? analyse(loaded, {
            threshold: cutoffs[loaded.metric] / 100,
            exclude,
            area: box?.side === loaded.side ? box.area : full,
          })
        : null,
    [loaded, cutoffs, exclude, box],
  )
  const pending = study.loading || Boolean(study.error)
  const burn = metric === 'dNBR'
  const change = (patch: Partial<Request>) => {
    if (patch.side && patch.side !== side) {
      setBox(null)
      setDrawing(false)
    }
    if (patch.metric || (patch.method && photos(view))) setView('swipe')
    setRequest({ ...request, ...patch })
  }
  const threshold = (value: number) => {
    setCutoffs({ ...cutoffs, [metric]: value })
    if (photos(view)) setView('swipe')
  }
  const endDraw = (selected?: Selection) => {
    if (selected) setBox({ side, area: selected })
    setDrawing(false)
  }
  const sidebar = (
    <MapSidebarShell
      title="Sentinel-2 Lab"
      icon={Satellite}
      density="compact"
      className={MAP_SIDEBAR_CLASS}
      back={
        <Button asChild size="icon" variant="ghost">
          <Link to="/dev" aria-label="Back to developer tools">
            <ArrowLeft />
          </Link>
        </Button>
      }
      actions={<Methods />}
    >
      <SidebarSection
        icon={MapPin}
        title="Study area"
        actions={<span className="text-xs text-muted-foreground">{hectares(area.width * area.height * 100)}</span>}
      >
        <div className="space-y-2">
          <SelectField
            label="Location"
            value={side}
            onChange={(e) => change({ side: e.target.value as Request['side'] })}
          >
            {Object.entries(labels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}, BC
              </option>
            ))}
          </SelectField>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              disabled={pending}
              onClick={() => {
                setDrawing(!drawing)
                setSnap((v) => v + 1)
              }}
            >
              {drawing ? <X /> : <SquareDashed />}
              {drawing ? 'Cancel' : 'Draw area'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                fit(map, side, area)
                setSnap((v) => v + 1)
              }}
            >
              <Scan />
              Fit area
            </Button>
            {area !== full && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setBox(null)
                  setDrawing(false)
                }}
                title="Use full square"
                aria-label="Use full square"
              >
                <RotateCcw />
              </Button>
            )}
          </div>
        </div>
      </SidebarSection>
      <SidebarSection icon={SlidersHorizontal} title="Analysis">
        <div className="space-y-3">
          <SegmentedControl
            size="sm"
            label="Analysis type"
            options={[
              { value: 'dNBR', label: 'Burn change', icon: Flame },
              { value: 'MNDWI', label: 'Surface water', icon: Droplets },
            ]}
            value={metric}
            onChange={(metric) => change({ metric })}
          />
          <SelectField
            label="Compare original with"
            value={method}
            onChange={(e) => change({ method: e.target.value as Request['method'] })}
          >
            {Object.entries(methods).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm font-medium">
              <span>{metric} threshold</span>
              <Button
                variant="ghost"
                size="sm"
                className="tabular-nums"
                onClick={() => threshold(defaults[metric])}
                aria-label="Reset threshold"
                title="Reset threshold"
              >
                <RotateCcw />
                {(cutoffs[metric] / 100).toFixed(2)}
              </Button>
            </div>
            <Slider
              aria-label={metric + ' threshold'}
              min={burn ? 10 : -20}
              max={burn ? 66 : 30}
              step={1}
              formatValue={(v) => (v / 100).toFixed(2)}
              value={[cutoffs[metric]]}
              onValueChange={([v]) => threshold(v)}
            />
          </div>
          {burn ? (
            <ToggleRow
              icon={Droplets}
              tone="sky"
              label="Exclude water on both dates"
              active={exclude}
              onClick={() => {
                setExclude(!exclude)
                if (photos(view)) setView('swipe')
              }}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              One observation shows possible water, including rivers and lakes.
            </p>
          )}
          <SegmentedControl
            label="Map view"
            value={view}
            size="sm"
            options={views}
            onChange={(v) => {
              setView(v)
              setSnap((s) => s + 1)
            }}
          />
          {view === 'imagery' && (
            <SegmentedControl
              size="sm"
              label="Imagery date"
              value={year}
              options={[
                { label: '12 Sep 2020', value: '2020' },
                { label: '7 Sep 2021', value: '2021' },
              ]}
              onChange={setYear}
            />
          )}
          <p className="text-xs text-muted-foreground">
            {view === 'imagery'
              ? 'Original and modelled RGB · 10 m and 2.5 m'
              : view === 'dates'
                ? 'Original imagery · 10 m'
                : burn
                  ? '12 Sep 2020 → 7 Sep 2021'
                  : '7 Sep 2021'}{' '}
            · Select a pixel to inspect.
          </p>
        </div>
      </SidebarSection>
      {study.error ? (
        <InlineAlert tone="error">
          {study.error}{' '}
          <Button size="sm" onClick={study.retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : study.loading ? (
        <InlineAlert loading>Reading the Sentinel-2 grids…</InlineAlert>
      ) : (
        result && <Results result={result} />
      )}
      <SidebarSection>
        <p className="text-xs text-muted-foreground">
          Modelled detail is an estimate. Verify it against independent observations.
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      desktopSidebarWidth={364}
      sidebar={sidebar}
      mobileInitialSheetState="collapsed"
      mobileSnapKey={snap}
      mobileSnapTo="collapsed"
      mobilePeekTitle={'Sentinel-2 Lab · ' + labels[side]}
      mobilePeekSubtitle={
        pending
          ? study.error
            ? 'Comparison unavailable · Retry'
            : 'Loading comparison…'
          : result && hectares(result.different) + ' classified differently'
      }
    >
      {loaded && result && (
        <ComparisonMap
          study={loaded}
          result={result}
          view={view}
          year={year}
          drawing={drawing}
          endDraw={endDraw}
          onReady={setMap}
        />
      )}
      {pending && (
        <MapOverlay position="top-center" clearChrome className="p-2 text-xs" role="status">
          {study.error ? 'Comparison unavailable' : 'Loading imagery…'}
          {loaded ? ' Showing ' + labels[loaded.side] + ' · ' + loaded.metric + ' · ' + methods[loaded.method] : ''}
          {study.error && (
            <Button size="sm" onClick={study.retry}>
              Retry
            </Button>
          )}
        </MapOverlay>
      )}
    </MapSectionLayout>
  )
}
export default function DevSentinelLab() {
  useDocumentTitle('Sentinel-2 Lab · PGMaps Dev')
  return (
    <ToolState>
      <Lab />
    </ToolState>
  )
}
