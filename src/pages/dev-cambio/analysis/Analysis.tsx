import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, FileUp, MapPin, RotateCcw } from 'lucide-react'
import {
  annualPeakFrequency,
  delineateWatershed,
  screenInfrastructure,
  type AnnualPeak,
} from '@pgmaps/geo-toolkit/hydrology-analysis'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton, ExternalLink } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import { Diagram, FrequencyPlot, fmt } from './Figures'
import {
  teachingValley,
  terrainCredits,
  readStudy,
  readPeaks,
  drainage,
  simulate,
  snap,
  periods,
  resultsFile,
  type Study,
} from './model'
import { terrainAtom, idleTerrain, projectAssets, streamsGeoJSON } from './state/terrain'
// Water Survey of Canada HYDAT test subset from tidyhydat. Provenance in docs/hydrology-analysis.md.
import hopeCsv from './hope-08MF005.csv?raw'

const hope = readPeaks(hopeCsv)
const demo = teachingValley()
type Mode = 'drainage' | 'frequency' | 'assets' | 'depth'

function OpenFile({
  label,
  accept,
  read,
}: {
  label: string
  accept: string
  read: (text: string, fileName: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
        <FileUp className="size-4" />
        {label}
      </Button>
      <input
        type="file"
        hidden
        ref={input}
        aria-label={label + ' file'}
        accept={accept}
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          setError('')
          setBusy(true)
          try {
            if (file.size > 16 * 1024 * 1024) throw new Error('Choose a file up to 16 MiB.')
            read(await file.text(), file.name)
          } catch (reason) {
            setError(
              reason instanceof Error && !(reason instanceof SyntaxError) ? reason.message : 'Check the file format.',
            )
          } finally {
            setBusy(false)
          }
        }}
      />
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </>
  )
}
function ReturnPeriod({ period, onChange }: { period: number; onChange: (period: number) => void }) {
  return (
    <SelectField label="Return period" value={String(period)} onValueChange={(value) => onChange(Number(value))}>
      {periods.map((t) => (
        <option key={t} value={t}>
          {t} years · {fmt(100 / t)}% annual chance
        </option>
      ))}
    </SelectField>
  )
}

function Values({ items }: { items: [string, ReactNode][] }) {
  return (
    <KeyValueRows
      variant="divided"
      className="text-sm tabular-nums"
      rows={items.map(([label, value]) => ({ label, value }))}
    />
  )
}

function PeakStudy({
  study,
  period,
  setPeriod,
}: {
  study: Study
  period: number
  setPeriod: (period: number) => void
}) {
  const [file, setFile] = useState<{ name: string; peaks: AnnualPeak[] }>()
  const [source, setSource] = useState(study.peaks ? 'site' : 'hope')
  const series = source === 'site' ? study.peaks : source === 'file' ? file?.peaks : hope
  const fit = useMemo(() => annualPeakFrequency(series ?? hope, periods), [series])
  const q = fit.estimates.find((e) => e.years === period)!
  const [reference, setReference] = useState(10)
  const t = source === 'site' ? period : reference
  const estimate = source === 'site' ? q : fit.estimates.find((e) => e.years === t)!
  return (
    <div className="grid gap-5 md:grid-cols-[1.35fr_1fr]">
      <div className="space-y-3">
        <FrequencyPlot fit={fit} period={t} />
        <p className="text-sm">
          {fit.n} annual maxima · {fit.firstYear}–{fit.lastYear}.{' '}
          {fit.missingYears.length
            ? 'Missing years include ' + fit.missingYears.slice(0, 10).join(', ') + '.'
            : 'No year gaps.'}
        </p>
        {source === 'hope' && (
          <p className="text-xs text-muted-foreground">
            Historical HYDAT sample for Fraser River at Hope, 08MF005. Data from Water Survey of Canada under the Open
            Government Licence – Canada.{' '}
            <ExternalLink href="https://open.canada.ca/data/en/dataset/1ee9e14d-0814-5201-a3be-705809d8ee0e">
              Source
            </ExternalLink>
          </p>
        )}
      </div>
      <div className="space-y-3">
        <SelectField label="Annual peak record" value={source} onValueChange={setSource}>
          {study.peaks && <option value="site">{study.name}</option>}
          <option value="hope">Fraser at Hope · historical</option>
          {file && <option value="file">{file.name}</option>}
        </SelectField>
        <ReturnPeriod period={t} onChange={source === 'site' ? setPeriod : setReference} />
        <Values
          items={[
            ['Estimated peak', fmt(estimate.dischargeM3s) + ' m³/s'],
            ['90% resampling band', fmt(estimate.lowerM3s, 1) + '–' + fmt(estimate.upperM3s, 1) + ' m³/s'],
            ['Observed maximum', fmt(fit.empirical[0].dischargeM3s) + ' m³/s'],
          ]}
        />
        {(fit.shortRecord || estimate.extrapolated) && (
          <InlineAlert tone="warning">
            {fit.shortRecord ? 'Short record. ' : ''}
            {estimate.extrapolated ? 'Period exceeds the length of the record.' : ''}
          </InlineAlert>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {source === 'site' && study.reach
            ? 'This estimate drives the reach scenario.'
            : 'Frequency only. This record cannot change the flood map.'}{' '}
          Review missing years, regulation, outliers and changing climate before interpreting the fit.
        </p>
        <div className="flex flex-wrap gap-3">
          <OpenFile
            label="Open peak CSV"
            accept=".csv"
            read={(text, name) => {
              setFile({ name, peaks: readPeaks(text) })
              setSource('file')
            }}
          />
          <TextButton onClick={() => downloadText(hopeCsv, 'hope-08MF005.csv', 'text/csv')}>Example CSV</TextButton>
          <TextButton
            onClick={() =>
              downloadText(
                JSON.stringify({
                  record:
                    source === 'site'
                      ? study.name
                      : source === 'hope'
                        ? 'WSC HYDAT 08MF005 via tidyhydat · OGL Canada'
                        : file?.name,
                  method: 'Gumbel maximum by sample moments · screening',
                  fit,
                }),
                'peak-estimates.json',
                'application/json',
              )
            }
          >
            Save estimates
          </TextButton>
        </div>
        <p className="text-xs text-muted-foreground">
          CSV header <code>year,dischargeM3s</code>. Use one annual instantaneous maximum per year from a single
          station.
        </p>
      </div>
    </div>
  )
}

function Scenario({ study }: { study: Study }) {
  const [mode, setMode] = useState<Mode>('drainage')
  const [area, setArea] = useState(study.thresholdM2)
  const [period, setPeriod] = useState(study.periodYears ?? 10)
  const [roughness, setRoughness] = useState(study.reach?.roughness ?? 0.04)
  const [tailwater, setTailwater] = useState(study.reach?.tailwaterM ?? 0)
  const [accumulation, setAccumulation] = useState(false)
  const [selected, setSelected] = useState('')
  const [assets, replace] = useState(study.assets)
  const network = useMemo(() => drainage(study, area), [study, area])
  const { flow, lines, largest } = network
  const [outlet, setOutlet] = useState(study.outlet ?? largest)
  const basin = useMemo(() => delineateWatershed(flow, outlet), [flow, outlet])
  const fit = useMemo(() => (study.peaks ? annualPeakFrequency(study.peaks, periods) : null), [study])
  const q = fit?.estimates.find((e) => e.years === period)
  const flood = useMemo(() => simulate(study, q?.dischargeM3s, roughness, tailwater), [study, q, roughness, tailwater])
  const exposure = useMemo(() => screenInfrastructure(flow, assets, flood.result?.depthM), [flow, assets, flood])
  const asset = exposure.find((a) => a.id === selected) ?? exposure[0]
  const wet = exposure.filter((a) => (a.maxDepthM ?? 0) > 0)
  const { width, height, cellM } = study.grid
  const save = () =>
    downloadText(
      resultsFile({
        study: { ...study, assets },
        flow,
        outlet,
        thresholdM2: area,
        period,
        roughness,
        tailwaterM: tailwater,
        flood,
        exposure,
      }),
      'hydrology-study.json',
      'application/json',
    )
  const depths = mode === 'depth' || mode === 'assets'
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-full min-w-0 truncate font-semibold">{study.name}</div>
        <Button variant="outline" size="sm" onClick={save}>
          <Download className="size-4" />
          Save study
        </Button>
      </div>
      <SegmentedControl
        label="Analysis view"
        value={mode}
        onChange={setMode}
        size="sm"
        options={[
          { label: 'Drainage', value: 'drainage' },
          { label: 'Peak flows', value: 'frequency' },
          { label: 'Assets', value: 'assets' },
          { label: 'Depth', value: 'depth' },
        ]}
      />
      <div hidden={mode !== 'frequency'}>
        <PeakStudy study={study} period={period} setPeriod={setPeriod} />
      </div>
      {mode !== 'frequency' && (
        <div className="grid items-start gap-5 md:grid-cols-[1.35fr_1fr]">
          <div className="space-y-3">
            <Diagram
              study={{ ...study, assets }}
              network={network}
              basin={basin.mask}
              outlet={outlet}
              depth={depths ? flood.result?.depthM : undefined}
              exposure={exposure}
              activeAsset={mode === 'assets' ? asset?.id : undefined}
              accumulation={mode === 'drainage' && accumulation}
              onPick={mode === 'drainage' ? (i, precise) => setOutlet(precise ? i : snap(flow, i)) : undefined}
            />
            {study.origin && (
              <p className="text-xs text-muted-foreground">
                North up · Terrain tiles from AWS Open Data. Approximate ground spacing at the centre. Verify against a
                local ground survey before decisions.
              </p>
            )}
          </div>
          <div className="space-y-3 text-sm">
            {mode === 'drainage' ? (
              <>
                <h3 className="font-semibold">Trace a contributing area</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Pick the outlet on the diagram. It snaps to a derived channel within four cells. Arrow keys move one
                  cell along the grid.
                </p>
                <SegmentedControl
                  label="Background"
                  size="sm"
                  value={accumulation ? 'area' : 'ground'}
                  onChange={(v) => setAccumulation(v === 'area')}
                  options={[
                    { label: 'Elevation', value: 'ground' },
                    { label: 'Accumulation', value: 'area' },
                  ]}
                />
                <NumberField
                  label="Channel initiation area"
                  value={area}
                  unit="m²"
                  min={1}
                  onValueChange={setArea}
                  updateOn="commit"
                />
                <Values
                  items={[
                    ['Contributing area', fmt(basin.areaM2 / 1e6, 5) + ' km²'],
                    ['Outlet row / column', Math.floor(outlet / width) + 1 + ' / ' + ((outlet % width) + 1)],
                    ['Strahler order', flow.order[outlet] || 'Off network'],
                    ['Derived links', fmt(lines.length)],
                    ['Maximum pit fill', fmt(flow.maxFillM) + ' m'],
                  ]}
                />
                {!lines.length && (
                  <InlineAlert tone="warning">
                    No stream links at this threshold. Lower the initiation area.
                  </InlineAlert>
                )}
                {basin.edgeAffected && (
                  <InlineAlert tone="warning">
                    Upstream cells touch an edge or data gap. Drainage may extend beyond this grid.
                  </InlineAlert>
                )}
                <div className="flex flex-wrap gap-3">
                  <TextButton onClick={() => setOutlet(largest)}>Largest outlet</TextButton>
                  {study.origin && lines.length > 0 && (
                    <TextButton
                      onClick={() =>
                        downloadText(
                          JSON.stringify(streamsGeoJSON(study, lines, flow)),
                          'derived-streams.geojson',
                          'application/geo+json',
                        )
                      }
                    >
                      Save stream GeoJSON
                    </TextButton>
                  )}
                </div>
              </>
            ) : mode === 'assets' ? (
              <>
                <h3 className="font-semibold">Infrastructure screening</h3>
                {study.origin && (
                  <OpenFile
                    label="Open asset GeoJSON"
                    accept=".json,.geojson"
                    read={(text) => {
                      replace(projectAssets(study, text))
                      setSelected('')
                    }}
                  />
                )}
                {asset ? (
                  <>
                    <SelectField label="Inspect asset" value={asset.id} onValueChange={setSelected}>
                      {exposure.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id}
                        </option>
                      ))}
                    </SelectField>
                    <Values
                      items={[
                        ['Channel contacts', asset.crossings.length],
                        ['Grid coverage', asset.coverage],
                        ['Length assessed', asset.lengthM ? fmt(asset.assessedM) + ' m' : 'Point'],
                        ['Length over wet cells', asset.wetLengthM == null ? '—' : fmt(asset.wetLengthM) + ' m'],
                        ['Peak terrain depth', asset.maxDepthM == null ? 'Unassessed' : fmt(asset.maxDepthM) + ' m'],
                      ]}
                    />
                    {asset.followsStream && (
                      <InlineAlert tone="warning">
                        Part of this line follows the stream. Check overlap and shared vertices.
                      </InlineAlert>
                    )}
                    {flood.result && (
                      <p>
                        {wet.length} of {assets.length} assets touch wet terrain at the {period}-year flow.
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Contacts include touches. A bridge deck can be dry above a wet cell. Outside and unmodelled depths
                      are unknown. Save the study for every asset and crossing location.
                    </p>
                  </>
                ) : (
                  <p>Load WGS84 points or lines overlapping this window. Assign each asset a unique ID.</p>
                )}
                {!flood.result && <InlineAlert tone="warning">Crossings only. {flood.error}</InlineAlert>}
              </>
            ) : (
              <>
                <h3 className="font-semibold">Steady water surface</h3>
                {study.reach && q ? (
                  <>
                    <ReturnPeriod period={period} onChange={setPeriod} />
                    <div className="grid grid-cols-2 gap-3">
                      <NumberField
                        label="Manning n"
                        value={roughness}
                        onValueChange={setRoughness}
                        min={0.001}
                        step={0.001}
                        updateOn="commit"
                      />
                      <NumberField
                        label="Tailwater (m)"
                        value={tailwater}
                        onValueChange={setTailwater}
                        step={0.05}
                        updateOn="commit"
                      />
                    </div>
                    <Values
                      items={[
                        ['Estimated peak', fmt(q.dischargeM3s) + ' m³/s'],
                        ...(flood.result
                          ? ([
                              ['Wet area with channel', fmt(flood.result.wetAreaM2 / 10000) + ' ha'],
                              ['Maximum depth', fmt(flood.result.maxDepthM) + ' m'],
                              ['Upstream level', fmt(flood.result.profile[0].stageM) + ' m'],
                              ['Peak Froude number', fmt(Math.max(...flood.result.profile.map((s) => s.froude)), 3)],
                            ] as [string, string][])
                          : []),
                      ]}
                    />
                    {(q.extrapolated || fit?.shortRecord) && (
                      <InlineAlert tone="warning">
                        Short record or estimate beyond the observation period. High uncertainty.
                      </InlineAlert>
                    )}
                  </>
                ) : null}
                {!flood.result && <InlineAlert tone="warning">{flood.error} Showing drainage only.</InlineAlert>}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {study.reach
                    ? `One-dimensional subcritical flow over ${height} equally spaced sections, ${fmt((height - 1) * cellM)} m along the reach. Tailwater is a water elevation in the bed datum. Adjust it for each scenario.`
                    : 'Open a study with surveyed cross sections ordered from upstream to downstream, a known channel bed, roughness, downstream water level and annual peaks.'}{' '}
                  No bridges, culverts, levee failures or time-varying flows are modelled.
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function Analysis({ center }: { center: [number, number] }) {
  const [input, setInput] = useState<Study | [number, number]>(demo)
  const online = Array.isArray(input)
  const terrain = useRead(online ? terrainAtom(input) : idleTerrain)
  const [revision, setRevision] = useState(0)
  const choose = (next: Study | [number, number]) => {
    setInput(next)
    setRevision((v) => v + 1)
  }
  const study = online ? terrain.data : input
  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={online ? 'default' : 'outline'} onClick={() => choose(center)}>
          <MapPin className="size-4" />
          Use map terrain
        </Button>
        <OpenFile label="Open study" accept=".json" read={(text) => choose(readStudy(text))} />
        <Button size="sm" variant="ghost" onClick={() => choose(demo)}>
          <RotateCcw className="size-4" />
          Reset example
        </Button>
      </div>
      {online && terrain.loading && <InlineAlert loading>Reading terrain at the map centre…</InlineAlert>}
      {online && terrain.error && (
        <InlineAlert tone="error">
          Terrain unavailable. <TextButton onClick={terrain.retry}>Retry</TextButton>
        </InlineAlert>
      )}
      {study && <Scenario key={revision} study={study} />}
      {study?.origin && (
        <DisclosureRow title="Terrain credits" summary={terrainCredits.source}>
          <ExternalLink href={terrainCredits.url}>Terrain data providers and licences</ExternalLink>
          {terrainCredits.providers.map((credit) => (
            <p key={credit}>{credit}</p>
          ))}
        </DisclosureRow>
      )}
      <div className="space-y-1 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
        <p>
          For exploration only. Never use this screen for design, evacuation or official flood boundaries. Save your
          study before closing or changing datasets.
        </p>
        <ExternalLink href="https://github.com/ahzs645/PGMaps/blob/main/docs/hydrology-analysis.md">
          Methods, sources and input files
        </ExternalLink>
      </div>
    </div>
  )
}
