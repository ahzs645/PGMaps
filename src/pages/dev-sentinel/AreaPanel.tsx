import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Flame, Layers, Pentagon, Satellite, Trees } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SelectField } from '@/components/ui/form-field'
import { downloadText } from '@/lib/download'
import { areaHa, lookupAreaHistory, type AreaHistory } from './areaHistory'
import {
  completeSummer,
  eventDate,
  historyRows,
  measureGrowth,
  message,
  summerPlan,
  type Event,
  type Growth,
  type Spectra,
} from './areaAnalysis'
import type { AreaInventory } from './areaInventory'
import { decodeCanlad, summarizeCanlad } from './canlad'
import canladUrl from './canlad.png'

const ha = (n: number) =>
  n > 0 && n < 0.01 ? '<0.01 ha' : n.toLocaleString('en-CA', { maximumFractionDigits: 2 }) + ' ha'
const pct = (f: number) => (f > 0 && f < 0.001 ? '<0.1%' : +(100 * f).toFixed(1) + '%')
const yearRange = (years: [number, number] | null) => years && (years[0] === years[1] ? years[0] : years.join('–'))
const since = (year: number | null) => {
  if (year === null) return 'Year unknown'
  const gap = new Date().getUTCFullYear() - year
  return year + ' · ' + (gap === 0 ? 'this year' : gap + ' ' + (gap === 1 ? 'year' : 'years') + ' ago')
}
const label = (event: Event) =>
  (event.kind === 'fire' ? 'Fire' : 'Harvest') + ' · ' + (eventDate(event) ?? 'undated') + ' · ' + event.id
type LocalSummary = ReturnType<typeof summarizeCanlad>
type Study = {
  polygon: GeoJSON.Polygon
  hectares: number
  history?: AreaHistory
  local?: LocalSummary
  error?: string
  saved?: boolean
}
const samples: Record<string, GeoJSON.Polygon> = {
  fire: {
    type: 'Polygon',
    coordinates: [
      [
        [-122.31, 53.64],
        [-122.3, 53.64],
        [-122.3, 53.644],
        [-122.31, 53.644],
        [-122.31, 53.64],
      ],
    ],
  },
  harvest: {
    type: 'Polygon',
    coordinates: [
      [
        [-122.261, 53.57],
        [-122.254, 53.57],
        [-122.254, 53.574],
        [-122.261, 53.574],
        [-122.261, 53.57],
      ],
    ],
  },
}

export function useStudy() {
  const [study, setStudy] = useState<Study>()
  const [row, setRow] = useState(-1)
  const [manualYear, setManualYear] = useState<number | null>(null)
  const [progress, setProgress] = useState('')
  const [growth, setGrowth] = useState<Growth>()
  const job = useRef<AbortController | null>(null)
  const local = useRef<AbortController | null>(null)
  const stop = useCallback(() => {
    job.current?.abort()
    job.current = null
    setProgress('')
  }, [])
  useEffect(
    () => () => {
      job.current?.abort()
      local.current?.abort()
    },
    [],
  )
  const draw = useCallback(
    (polygon: GeoJSON.Polygon | null, saved = false) => {
      stop()
      local.current?.abort()
      setRow(-1)
      setManualYear(null)
      setGrowth(undefined)
      setStudy(undefined)
      if (!polygon) return
      const hectares = areaHa(polygon)
      setStudy({ polygon, hectares, saved })
      const patch = (data: Partial<Study>) =>
        setStudy((prev) => (prev?.polygon === polygon ? { ...prev, ...data } : prev))
      const reader = new AbortController()
      local.current = reader
      fetch(canladUrl, { signal: reader.signal })
        .then((r) => r.arrayBuffer())
        .then((bytes) => {
          if (!reader.signal.aborted) patch({ local: summarizeCanlad(decodeCanlad(bytes), polygon) })
        })
        .catch(() => {
          if (!reader.signal.aborted) patch({ local: null })
        })
      if (saved) return
      const task = new AbortController()
      job.current = task
      setProgress('Checking fire and harvest records…')
      lookupAreaHistory(polygon, task.signal)
        .then((history) => {
          if (task.signal.aborted) return
          patch({ history })
          const latest = historyRows(history).findIndex((e) => eventDate(e) !== null)
          setRow(latest)
        })
        .catch((err) => {
          if (!task.signal.aborted) patch({ error: message(err) })
        })
        .finally(() => {
          if (!task.signal.aborted) setProgress('')
        })
    },
    [stop],
  )
  const rows = useMemo(() => (study?.history ? historyRows(study.history) : []), [study])
  const selected = rows[row] as Event | undefined
  const events = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (selected ? [selected] : rows).map((e) => ({
        type: 'Feature',
        properties: { kind: e.kind },
        geometry: e.geometry,
      })),
    }),
    [rows, selected],
  )
  const first = selected ? (selected.startYear ?? selected.year) : manualYear
  const last = selected ? eventDate(selected) : manualYear
  function measure() {
    if (!study) return
    stop()
    const task = new AbortController()
    job.current = task
    setProgress('Reading vegetation inventory…')
    setGrowth({})
    measureGrowth(
      selected?.geometry ?? study.polygon,
      first,
      last,
      task.signal,
      (patch) => setGrowth((prev) => ({ ...prev, ...patch })),
      setProgress,
    ).finally(() => {
      if (!task.signal.aborted) setProgress('')
    })
  }
  function select(i: number, year: number | null = null) {
    stop()
    setGrowth(undefined)
    setRow(i)
    setManualYear(year)
  }
  return {
    draw,
    stop,
    select,
    measure,
    progress,
    study,
    rows,
    events,
    row,
    selected,
    manualYear,
    growth,
    years: summerPlan(first, last),
  }
}

function Signals({ imagery }: { imagery: Spectra }) {
  const { dates, comparison: c } = imagery
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Sentinel-2 · summer vegetation</h3>
      {c && c.regained !== null && (
        <div className="rounded-lg bg-muted p-3">
          <strong className="text-xl tabular-nums">{Math.round(c.regained)}%</strong> of the observed NBR drop regained
          <p className="mt-1 text-muted-foreground">
            The signal can fall further or exceed its earlier level. Shrubs and moisture can change it before trees
            return.
          </p>
        </div>
      )}
      {dates.length === 3 && !c && (
        <p>Too little common clear ground for a comparison. Each row uses its own clear cells.</p>
      )}
      {c && (
        <p>
          {c.count.toLocaleString()} shared cells · {pct(c.coverage)} of the footprint.{' '}
          {c.regained === null ? 'The initial NBR drop was below 0.10. No recovery percentage.' : ''}
        </p>
      )}
      <div className="grid grid-cols-[1.5fr_1fr_1fr_1fr] gap-1 text-right tabular-nums">
        {['Scene', 'NBR', 'NDVI', 'Clear'].map((l, i) => (
          <span key={l} className={i ? 'font-semibold' : 'text-left font-semibold'}>
            {l}
          </span>
        ))}
        {dates.map((d) => (
          <div className="contents" key={d.year}>
            <span className="text-left" title={d.id}>
              {d.date}
            </span>
            <strong>{d.nbr?.toFixed(3) ?? '—'}</strong>
            <span>{d.ndvi?.toFixed(3) ?? '—'}</span>
            <span>{pct(d.coverage)}</span>
          </div>
        ))}
      </div>
      <p className="text-muted-foreground">
        NBR responds to canopy and moisture. NDVI tracks greenness. One scene per summer. A dash means too few clear
        cells.
      </p>
    </div>
  )
}
function Stand({ inventory: v }: { inventory: AreaInventory }) {
  return (
    <div className="space-y-1">
      <h3 className="font-semibold">B.C. vegetation inventory</h3>
      <p>
        {ha(v.mappedHa)} mapped · {ha(v.treedHa)} classified as treed
      </p>
      {v.heightMeters !== null && (
        <p>
          <strong className="text-lg">{v.heightMeters.toFixed(1)} m</strong> projected height over {ha(v.heightHa)}
        </p>
      )}
      {v.ageYears !== null && (
        <p>
          <strong>{v.ageYears.toFixed(1)} years</strong> projected age over {ha(v.ageHa)}
        </p>
      )}
      {v.staleHa > 0 && <p>{ha(v.staleHa)} excluded because the survey predates the change or has unclear dates.</p>}
      {v.heightMeters === null && v.ageYears === null && (
        <p>No eligible stand height or age. Young regrowth may be absent from the inventory.</p>
      )}
      {v.referenceYears && (
        <p className="text-muted-foreground">
          Reference {yearRange(v.referenceYears)} · projection {yearRange(v.projectedYears) ?? 'unknown'}. Area-weighted
          estimates for the leading tree species.
        </p>
      )}
    </div>
  )
}
function LocalEvidence({ data }: { data: NonNullable<LocalSummary> }) {
  if (!data.total) return <InlineAlert>No saved 30 m cell centres fall inside this drawing.</InlineAlert>
  return (
    <SidebarSection
      title="Landsat near Prince George"
      subtitle="Saved CanLaD · 1985–2025"
      className="space-y-2 text-xs"
    >
      {(['fire', 'harvest'] as const).map((k) => {
        const hits = data[k]
        const first = hits[0]
        return (
          <div key={k}>
            <strong>{k === 'fire' ? 'Wildfire' : 'Harvest or clearing'}</strong> ·{' '}
            {first ? since(first.year) : 'No detection'}
            {first && (
              <p>
                {first.count} of {data.total} cells mapped in {first.year} ({pct(first.count / data.total)}).
              </p>
            )}
            {hits.length > 1 && (
              <details>
                <summary className="cursor-pointer text-muted-foreground">Earlier detections on other cells</summary>
                {hits.slice(1).map((h) => (
                  <p key={h.year}>
                    {h.year} · {h.count} cells
                  </p>
                ))}
              </details>
            )}
          </div>
        )
      })}
      <p className="text-muted-foreground">
        Each 30 m cell records only its latest mapped disturbance. Detection can lag, and small cuts can be missed.
      </p>
    </SidebarSection>
  )
}
function Report({ model }: { model: ReturnType<typeof useStudy> }) {
  const { study, rows, selected, years, growth, measure, progress, select, row } = model
  if (!study) return null
  const history = study.history
  const shape = selected?.geometry ?? study.polygon
  const title = selected ? label(selected) : 'Whole polygon'
  function save() {
    const report = {
      type: 'Feature',
      geometry: study!.polygon,
      properties: {
        created: new Date().toISOString(),
        areaHa: study!.hectares,
        records: rows.map((e) => ({
          id: e.id,
          kind: e.kind,
          basis: e.basis,
          year: e.year,
          start: e.startYear,
          end: e.endYear,
          areaHa: e.affectedHa,
          share: e.share,
        })),
        sources: history
          ? Object.fromEntries(
              (['fire', 'harvest'] as const).map((k) => [
                k,
                {
                  error: history[k].error,
                  truncated: history[k].truncated,
                  areaHa: history[k].error ? null : history[k].affectedHa,
                },
              ]),
            )
          : null,
        localCanlad: study!.local,
        analysisArea: title,
        userSuppliedYear: model.manualYear,
        summerYears: years,
        growth,
        notes:
          'B.C. perimeter and cutblock records may overlap or be incomplete. VRI is projected. NBR recovery is a spectral proxy, not a fraction of trees restored. Contains modified Copernicus Sentinel data and OGL-BC information. CanLaD by Perbet et al., CC BY 4.0.',
      },
    }
    downloadText(JSON.stringify(report, null, 2), 'bc-land-history.geojson', 'application/geo+json')
  }
  return (
    <>
      <SidebarSection
        title="Your area"
        icon={Pentagon}
        actions={
          <Button size="sm" variant="ghost" onClick={save} disabled={!!progress}>
            <Download />
            GeoJSON
          </Button>
        }
        className="space-y-2 text-xs leading-relaxed"
      >
        <div className="flex items-center justify-between gap-3">
          <strong className="text-xl tabular-nums">{ha(study.hectares)}</strong>
          {!progress && (
            <Button size="sm" variant="outline" onClick={() => model.draw(study.polygon)}>
              {history ? 'Refresh records' : 'Check B.C. records'}
            </Button>
          )}
        </div>
        {progress && (
          <div className="flex items-center justify-between gap-1">
            <InlineAlert loading>{progress}</InlineAlert>
            <Button size="sm" variant="ghost" onClick={model.stop}>
              Cancel
            </Button>
          </div>
        )}
        {study.error && <InlineAlert tone="error">{study.error}</InlineAlert>}
        {history && (
          <>
            {(['fire', 'harvest'] as const).map((kind) => {
              const r = history[kind],
                Icon = kind === 'fire' ? Flame : Trees
              const latest = rows.find((e) => e.kind === kind)
              return (
                <div key={kind} className="flex items-start gap-2 border-t pt-2">
                  <Icon
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0"
                    color={kind === 'fire' ? '#dc5b39' : '#b98912'}
                  />
                  <div>
                    <strong>{kind === 'fire' ? 'Fire' : 'Harvest'}</strong> ·{' '}
                    {r.error ?? (latest ? since(eventDate(latest)) : 'No matching record')}
                    {latest && (
                      <p>
                        {ha(r.affectedHa)} · {pct(r.share)} of the area · {r.events.length}{' '}
                        {r.events.length === 1 ? 'record' : 'records'}
                      </p>
                    )}
                    {r.truncated && <strong>Partial results. More records may exist.</strong>}
                  </div>
                </div>
              )
            })}
            <p className="text-muted-foreground">
              Calendar years since the latest match. Totals combine footprints of the same kind. Fire and harvest can
              overlap.
            </p>
          </>
        )}
      </SidebarSection>
      {study.local && <LocalEvidence data={study.local} />}
      <SidebarSection title="Vegetation recovery" icon={Satellite} className="space-y-3 text-xs leading-relaxed">
        {rows.length > 0 && (
          <SelectField label="Area to compare" value={String(row)} onChange={(e) => select(Number(e.target.value))}>
            <option value="-1">Whole polygon</option>
            {rows.map((e, i) => (
              <option key={i} value={i}>
                {label(e)} · {ha(e.affectedHa)}
              </option>
            ))}
          </SelectField>
        )}
        {!selected && !progress && (
          <SelectField
            label="Known disturbance year (optional)"
            value={String(model.manualYear ?? 0)}
            onChange={(e) => select(-1, Number(e.target.value) || null)}
          >
            <option value="0">Current conditions only</option>
            {Array.from({ length: Math.max(0, completeSummer() - 2019) }, (_, i) => completeSummer() - 2 - i).map(
              (year) => (
                <option key={year} value={String(year)}>
                  {year} · whole polygon
                </option>
              ),
            )}
          </SelectField>
        )}
        {model.manualYear && <p>Using the year you supplied for the whole polygon.</p>}
        {selected && (
          <p>
            {ha(selected.affectedHa)} highlighted · {pct(selected.share)} of the polygon.{' '}
            {selected.kind === 'fire'
              ? 'A perimeter can contain unburned ground.'
              : selected.endYear
                ? 'Harvest period ' + (selected.startYear ?? 'unknown') + '–' + selected.endYear + '.'
                : selected.basis + ' used. Completion is unknown.'}
          </p>
        )}
        {selected && row > 0 && <p>Other events in the area can affect this comparison.</p>}
        <p>
          {years.length === 3
            ? 'Compare the same clear cells in ' + years.join(', ') + '.'
            : 'Read current conditions for ' +
              completeSummer() +
              '. A recovery percentage needs a dated event with a summer before it since 2017 and two complete summers after it.'}
        </p>
        {!progress && (
          <Button size="sm" className="w-full" onClick={measure}>
            <Satellite />
            {years.length === 3 ? 'Measure recovery' : 'Check vegetation'}
          </Button>
        )}
        {growth?.inventory && <Stand inventory={growth.inventory} />}
        {growth?.inventoryError && <InlineAlert tone="warning">Inventory · {growth.inventoryError}</InlineAlert>}
        {growth?.imagery && <Signals imagery={growth.imagery} />}
        {growth?.imageryError && <InlineAlert tone="warning">Imagery · {growth.imageryError}</InlineAlert>}
        <p className="text-muted-foreground">
          The inventory uses the {shape === study.polygon ? 'drawn' : 'highlighted'} area. Satellite readings work up to
          5 km across. Data requests share bounds with DataBC and the approximate centre with Earth Search or Planetary
          Computer.
        </p>
      </SidebarSection>
    </>
  )
}

export function AreaPanel({ model, showMap }: { model: ReturnType<typeof useStudy>; showMap: () => void }) {
  function sample(polygon: GeoJSON.Polygon) {
    model.draw(polygon, true)
    showMap()
  }
  return (
    <>
      {!model.study ? (
        <SidebarSection className="space-y-3 border-t">
          <h2 className="text-lg font-semibold tracking-tight">When did this forest change?</h2>
          <p className="text-sm leading-relaxed">
            Find a place in B.C., then choose <strong>Draw polygon</strong>. Mark at least three corners. Finish to
            check the area against provincial records.
          </p>
          <div className="space-y-2 text-xs text-muted-foreground">
            <p className="flex items-center gap-2">
              <Flame className="size-4" color="#dc5b39" />
              Fire perimeters and years since fire
            </p>
            <p className="flex items-center gap-2">
              <Trees className="size-4" color="#b98912" />
              Harvest dates and hectares affected
            </p>
            <p className="flex items-center gap-2">
              <Satellite className="size-4" />
              Vegetation recovery and projected tree height
            </p>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Finish sends the bounding box to DataBC. Draw up to 50 km across for records or 5 km for Sentinel-2.
          </p>
        </SidebarSection>
      ) : (
        <Report model={model} />
      )}
      <SidebarSection
        title="Try a saved area"
        subtitle="Prince George region · Landsat"
        icon={Layers}
        className="space-y-2"
      >
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="flex-1" onClick={() => sample(samples.fire)}>
            <Flame />
            Fire area
          </Button>
          <Button variant="outline" size="sm" className="flex-1" onClick={() => sample(samples.harvest)}>
            <Trees />
            Harvest area
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          The examples open with local satellite data. Choose Check B.C. records for the full history available online.
        </p>
      </SidebarSection>
    </>
  )
}
