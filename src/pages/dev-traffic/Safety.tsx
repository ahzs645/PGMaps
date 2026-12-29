import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { useMemo, useState } from 'react'
import { StyledSelect } from '@/components/ui/form-field'
import { MapCircleLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { formatNumber } from '@/lib/format'
import { Frame, type AnalysisProps } from './Frame'
import { features, readCorridors, query } from './database'
import { filterRows, localRoads, normalize, pgCenter } from './data'
import { TrafficLayers } from './TrafficLayers'

type EventRow = {
  id: string
  source: 'ICBC' | 'WARS'
  label: string
  detail: string
  amount: number
  lon: number
  lat: number
  metres: number | null
  segment: string | null
}
const palette = { ICBC: '#c33c1d', WARS: '#007562' }
export function Safety(props: AnalysisProps) {
  const { db } = props
  const roads = useMemo(() => localRoads(normalize('roads', features(db, 'roads')), readCorridors(db)), [db])
  const [year, setYear] = useState(2024)
  const [segment, setSegment] = useState('544')
  const [agencies, setAgencies] = useState({ ICBC: true, WARS: true })
  const [selection, setSelection] = useState('')
  const [nearOnly, setNearOnly] = useState(true)
  const comparable = useMemo(
    () =>
      query<{ year: number }>(
        db,
        `SELECT DISTINCT year FROM volumes WHERE year IN (SELECT year FROM safety WHERE source='ICBC' AND local=1)
  AND year IN (SELECT year FROM safety WHERE source='WARS' AND local=1) ORDER BY year DESC`,
      ),
    [db],
  )
  const sections = useMemo(() => filterRows(roads, '', year, 'annual'), [roads, year])
  const section = sections.find((s) => s.id === segment) ?? sections[0]
  const records = useMemo(
    () =>
      query<EventRow>(
        db,
        `SELECT source||ref AS id,source,label,detail,amount,lon,lat,metres,segment FROM safety
   WHERE local=1 AND year=? AND (? IS NULL OR segment=?) ORDER BY amount DESC, label`,
        [year, nearOnly ? section.id : null, section.id],
      ),
    [db, year, nearOnly, section.id],
  )
  const displayed = useMemo(() => records.filter((r) => agencies[r.source]), [records, agencies])
  const sources = useMemo(
    () => [
      defineTableSource<EventRow>({
        id: 'safety',
        label: 'Mapped records · ' + year,
        rows: displayed,
        columns: [
          textColumn('source', 'Source', (r) => r.source),
          textColumn('label', 'Location or species', (r) => r.label),
          numberColumn('crashes', 'ICBC crashes', (r) => (r.source === 'ICBC' ? r.amount : null)),
          numberColumn('animals', 'WARS animals', (r) => (r.source === 'WARS' ? r.amount : null)),
          textColumn('detail', 'Detail', (r) => r.detail),
          textColumn('segment', 'Segment', (r) => r.segment),
        ],
        getRowId: (r) => r.id,
        getRowCenter: (r) => [r.lon, r.lat],
      }),
    ],
    [displayed, year],
  )
  const table = useMapTable({
    sources,
    selectedRowId: selection,
    onSelectRow: (r: EventRow) => setSelection(r.id),
    inlineButton: true,
    buttonText: null,
    flyOnSelect: false,
    url: false,
  })
  const selected = displayed.find((r) => r.id === selection)
  const count = {
    ICBC: records.filter((r) => r.source === 'ICBC').reduce((v, r) => v + r.amount, 0),
    WARS: records.filter((r) => r.source === 'WARS').length,
  }
  const lines = nearOnly ? [section] : sections
  const points = displayed.map((r) => ({
    type: 'Feature' as const,
    geometry: { type: 'Point' as const, coordinates: [r.lon, r.lat] },
    properties: {
      id: r.id,
      color: palette[r.source],
      size: r.source === 'ICBC' ? Math.min(15, 4 + Math.sqrt(r.amount) * 1.6) : 6,
    },
  }))
  function choose(id: string) {
    setSegment(id)
    setSelection('')
    setNearOnly(true)
  }
  const events = (
    <MapCircleLayer
      data={{ type: 'FeatureCollection', features: points }}
      layerOrder={5}
      selectedId={selected?.id}
      onFeatureClick={setSelection}
      color={['get', 'color']}
      radius={['get', 'size']}
      opacity={0.84}
      strokeWidth={1.7}
      hoverHtml={(p) => {
        const r = displayed.find((v) => v.id === p.id)
        return r
          ? mapTooltipHtml({
              title: r.label,
              subtitle:
                r.source === 'ICBC' ? r.amount + ' reported crashes · ' + year : r.detail + ' · Wildlife report',
            })
          : null
      }}
    />
  )
  return (
    <Frame
      {...props}
      table={table}
      center={selected ? [selected.lon, selected.lat] : nearOnly ? section.anchor : pgCenter}
      zoom={selected ? 15 : nearOnly ? 12.4 : 10.5}
      peek={section.title + ' · ' + year}
      subtitle={formatNumber(section.volume) + ' vehicles/day'}
      mapContent={
        <>
          <TrafficLayers rows={lines} layer="roads" selected={section} onSelect={(s) => choose(s.id)} />
          {events}
        </>
      }
    >
      <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
        <StyledSelect
          aria-label="Safety year"
          value={year}
          onChange={(e) => {
            setYear(+e.target.value)
            setSelection('')
          }}
        >
          {comparable.map((r) => (
            <option key={r.year}>{r.year}</option>
          ))}
        </StyledSelect>
        <StyledSelect
          aria-label="Safety area"
          value={nearOnly ? section.id : 'all'}
          onChange={(e) => {
            if (e.target.value === 'all') {
              setNearOnly(false)
              setSelection('')
            } else choose(e.target.value)
          }}
        >
          <option value="all">All mapped PG records</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title} · {s.id} · {s.detail}
            </option>
          ))}
        </StyledSelect>
      </div>
      {nearOnly ? (
        <section>
          <div className="font-semibold">
            {section.title} · Section {section.id}
          </div>
          <p className="text-xs text-muted-foreground">{section.detail}</p>
          <div className="mt-3 text-2xl font-bold tracking-tight">
            {formatNumber(section.volume)}{' '}
            <span className="text-sm font-normal text-muted-foreground">vehicles/day · {year}</span>
          </div>
        </section>
      ) : (
        <p className="text-xs">
          All mapped Prince George records for {year}. Only road sections with a daily volume for this year are drawn.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(['ICBC', 'WARS'] as const).map((a) => (
          <label key={a} className="cursor-pointer rounded-xl border p-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="size-3 rounded-full" style={{ background: palette[a] }} />
              {a}
              <input
                aria-label={a}
                className="ml-auto accent-indigo-600"
                type="checkbox"
                checked={agencies[a]}
                onChange={() => setAgencies({ ...agencies, [a]: !agencies[a] })}
              />
            </div>
            <div className="mt-2 text-xl font-semibold">{formatNumber(count[a])}</div>
            <div className="text-xs text-muted-foreground">
              {a === 'ICBC' ? 'Reported crashes' : 'Wildlife reports'}
            </div>
          </label>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {nearOnly
          ? 'Each point is assigned to its nearest mapped highway section within 75 m, inside the PG area. Nearby streets can be included. '
          : ''}
        Mapped records only. The two sources can overlap. These counts cannot establish a collision rate.
      </p>
      {selected && (
        <div className="rounded-lg bg-muted p-3 text-xs">
          <button type="button" className="float-right underline" onClick={() => setSelection('')}>
            Clear
          </button>
          <strong>
            {selected.source} · {selected.source === 'ICBC' ? year : selected.detail}
          </strong>
          <p className="mt-1">{selected.label}</p>
          {selected.metres !== null && (
            <p>
              {Math.round(selected.metres)} m from section {selected.segment}
            </p>
          )}
        </div>
      )}
      <h3 className="font-semibold">Mapped locations · {displayed.length}</h3>
      {!displayed.length && (
        <p className="text-xs text-muted-foreground">No records match the visible layers for this area and year.</p>
      )}
      <div className="divide-y">
        {displayed.map((r) => (
          <button
            type="button"
            key={r.id}
            onClick={() => setSelection(r.id)}
            aria-pressed={selection === r.id}
            className="flex w-full items-center gap-2 py-2.5 text-left text-xs hover:bg-muted aria-pressed:bg-muted"
          >
            <span className="size-2 shrink-0 rounded-full" style={{ background: palette[r.source] }} />
            <span className="flex-1">{r.label}</span>
            <strong>{r.source === 'ICBC' ? r.amount : r.detail}</strong>
          </button>
        ))}
      </div>
    </Frame>
  )
}
