import { useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Box, ChevronLeft, ChevronRight, LocateFixed, MapPin, X } from 'lucide-react'
import { cssPictureColour } from '@/lib/theme/picture'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { defineTableSource } from '@/components/map/useMapTable'
import { SolarPlot } from './Charts'
import { mixedCallTint, powerCalls, projectedAwards } from './energyMarkers'
import {
  fireSeason,
  fireSizes,
  fmt,
  group,
  mineSiteLink,
  models,
  topics,
  type Annual,
  type FireSize,
  type FireView,
  type Mode,
  type Site,
} from './model'
import { places } from './Scene'
import { siteShape } from './presentation'
import type { Related } from './stops'

const isCommunity = (row: Site) => !!row.award || row.river?.plants.length === 0

export function sourceFor(mode: Mode, rows: Site[], fire: FireView = 'incidents', size: FireSize = '100') {
  const numeric = mode !== 'mines' && mode !== 'geology'
  const dated = fire === 'season' || fire === 'current'
  const edition =
    fire === 'season' ? fireSeason + ' so far' : fire === 'current' ? 'current' : fire + ' ' + fireSizes[size]
  const suffix = fire === 'season' ? 'season-' + fireSeason : dated ? fire : fire + '-' + size + 'ha'
  return defineTableSource<Site>({
    id: 'inventory',
    label: mode === 'fires' ? 'Wildfire · ' + edition : topics[mode].label,
    rows,
    getRowCenter: (row) => row.at,
    getRowId: (row) => row.id,
    exportFileName: 'bc-' + mode + (mode === 'fires' ? '-' + suffix : ''),
    columns: [
      { id: 'name', header: mode === 'harvest' ? 'Mapsheet' : 'Name', getValue: (row) => row.name },
      {
        id: 'group',
        header: mode === 'fires' ? (dated ? 'Status' : 'Cause') : 'Category',
        getValue: (row) => row.group,
      },
      {
        id: 'value',
        header: topics[mode].measure,
        getValue: (row) => (row.value === '' ? null : row.value),
        type: numeric ? 'numeric' : 'text',
      },
      ...(mode === 'run-of-river' || mode === 'future'
        ? [
            {
              id: 'supply',
              header: 'Listed annual energy (GWh)',
              type: 'numeric' as const,
              getValue: (row: Site) => row.river?.gwh ?? row.award?.gwh,
            },
            {
              id: 'location',
              header: 'Point represents',
              getValue: (row: Site) => (isCommunity(row) ? 'Approximate community' : 'Plant register'),
            },
          ]
        : []),
      { id: 'lon', header: 'Longitude', getValue: (row) => Number(row.at[0].toFixed(5)), type: 'numeric' },
      { id: 'lat', header: 'Latitude', getValue: (row) => Number(row.at[1].toFixed(5)), type: 'numeric' },
      {
        id: 'facts',
        header: 'Details',
        getValue: (row) =>
          row.details
            .filter(([, v]) => v != null && v !== '')
            .map(([k, v]) => k + ' ' + v)
            .join(' · '),
      },
    ],
  })
}

export function totals(mode: Mode, rows: Site[], fire: FireView = 'incidents', reportCount = 0) {
  const sum = rows.reduce((v, r) => v + (typeof r.value === 'number' ? r.value : 0), 0)
  const count = fmt(rows.length)
  switch (mode) {
    case 'mines': {
      const projects = rows.filter((r) => r.group === 'Exploration').length
      const works = rows.filter((r) => r.group === 'Smelters').length
      return rows.length - projects - works + ' mines · ' + projects + ' projects · ' + works + ' smelters'
    }
    case 'geology':
      return count + ' mine locations'
    case 'harvest':
      return fmt(Math.round(sum)) + ' ha gross · ' + count + ' mapsheets'
    case 'fires':
      if (fire === 'current')
        return reportCount
          ? count +
              (rows.length === 1 ? ' location shown · ' : ' locations shown · ') +
              fmt(reportCount) +
              (reportCount === 1 ? ' active report' : ' active reports')
          : 'No active fires listed'
      if (!rows.length) return 'No matching ' + fire
      return count + (fire === 'perimeters' ? ' perimeters · ' : ' fires · ') + fmt(Math.round(sum)) + ' ha reported'
    case 'stations':
      return count + ' plants · ' + fmt(sum) + ' MW'
    case 'run-of-river':
      return count + ' agreements · ' + fmt(sum) + ' MW'
    case 'future':
      return count + ' awards · ' + fmt(sum) + ' MW proposed'
    case 'turbines':
      return count + ' turbines · ' + fmt(sum / 1000) + ' MW rated'
    case 'dams':
      return count + ' dams · ≥ 15 m'
    case 'solar':
      return fmt(rows.filter((r) => r.group === group('match').group).length) + ' matching communities'
    case 'loss':
      return 'Tree cover loss · Landsat'
  }
}
export function AwardProjection({ rows, period }: { rows: Site[]; period?: Annual }) {
  const projection = projectedAwards(rows, period)
  if (!projection) return null
  return (
    <div className="space-y-2 text-xs">
      <p>
        If all shown projects proceed, <strong>{projection.possible} MW</strong> of {fmt(projection.awarded)} MW awarded
        could be in service by FY{projection.year}.
      </p>
      {projection.mixed && (
        <p className="rc-muted">
          <i
            aria-hidden="true"
            className="mr-1 inline-block size-2 rounded-full"
            style={{ background: mixedCallTint }}
          />
          Violet marks a community with awards from both calls.
        </p>
      )}
    </div>
  )
}

export function Filter({
  rows,
  mode,
  omitted,
  onToggle,
}: {
  rows: Site[]
  mode: Mode
  omitted: string[]
  onToggle: (name: string) => void
}) {
  const groups = new Map<string, { color: string; n: number; mw?: number; solar?: number }>()
  if (mode === 'future') {
    for (const { name, tint, count, mw, solar } of powerCalls(rows)) {
      groups.set(name, { color: tint, n: count, mw, solar })
    }
  } else {
    for (const row of rows) groups.set(row.group, { color: row.tint, n: (groups.get(row.group)?.n ?? 0) + 1 })
  }
  const staticKey = mode === 'harvest' || mode === 'solar' || mode === 'turbines'
  return (
    <div className="rc-bands" aria-label={staticKey ? 'Categories' : 'Filter by category'}>
      {[...groups.entries()].map(([name, { color, n, mw, solar }]) => {
        const text = (
          <>
            <i data-symbol={siteShape(name)} style={{ background: cssPictureColour(color) }} />
            {name}{' '}
            <b>
              {fmt(n)}
              {mw !== undefined && ' projects'}
            </b>
            {mw !== undefined && (
              <span className="ml-auto">
                {fmt(mw)} MW{solar ? ' (' + fmt(solar) + ' MW solar)' : ''}
              </span>
            )}
          </>
        )
        return staticKey ? (
          <span key={name}>{text}</span>
        ) : (
          <button
            type="button"
            key={name}
            className={mw !== undefined ? 'w-full flex-wrap' : undefined}
            onClick={() => onToggle(name)}
            aria-pressed={!omitted.includes(name)}
          >
            {text}
          </button>
        )
      })}
      {omitted.length > 0 && (
        <button type="button" onClick={() => onToggle('')}>
          Show all
        </button>
      )}
    </div>
  )
}
export function Potential({
  yieldMin,
  distance,
  passing,
  change,
}: {
  yieldMin: number
  distance: number
  passing: boolean
  change: (key: string, value: string | null) => void
}) {
  return (
    <div className="rc-limits">
      <div>
        <span>Minimum yield</span>
        <strong>{fmt(yieldMin)} kWh/kWp</strong>
      </div>
      <Slider
        aria-label="Minimum solar yield"
        value={[yieldMin]}
        min={750}
        max={1250}
        step={10}
        onValueChange={([v]) => change('yield', String(v))}
      />
      <div>
        <span>Maximum line distance</span>
        <strong>{distance} km</strong>
      </div>
      <Slider
        aria-label="Maximum line distance"
        value={[distance]}
        min={0}
        max={150}
        onValueChange={([v]) => change('distance', String(v))}
      />
      <Button
        variant={passing ? 'default' : 'outline'}
        size="xs"
        aria-pressed={passing}
        onClick={() => change('passing', passing ? null : '1')}
      >
        Only show matches
      </Button>
    </div>
  )
}

export function Record({
  row,
  close,
  step,
  recentre,
  links,
  open,
}: {
  links: Related[]
  open: (link: Related) => void
  row: Site
  close: () => void
  step: (delta: number) => void
  recentre: () => void
}) {
  const location = useLocation()
  return (
    <section className="rc-record" aria-label="Selected record">
      <header>
        <div>
          <small style={{ color: cssPictureColour(row.tint) }}>{row.group}</small>
          <h2>{row.name}</h2>
        </div>
        <Button variant="ghost" size="icon-field" aria-label="Clear selection" onClick={close}>
          <X size={17} />
        </Button>
      </header>
      <strong>{row.reading}</strong>
      {row.monthly && (
        <>
          <p>Monthly yield · kWh/kWp</p>
          <SolarPlot name={row.name} values={row.monthly} />
        </>
      )}
      <dl>
        {row.details.map(([k, v]) =>
          v !== null && v !== undefined && v !== '' ? (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {row.river && row.river.streams.length > 0 && (
        <p>Highlighted lines follow nearby streams. They show no intakes, penstocks or flow measurements.</p>
      )}
      {isCommunity(row) ? (
        <p>
          Approximate community marker. The project site may be some distance away.
          {row.award && ' The symbol shows the proposed energy source. Construction and output are unconfirmed.'}
        </p>
      ) : (
        <p>
          {row.at[1].toFixed(4)}° N · {Math.abs(row.at[0]).toFixed(4)}° W
        </p>
      )}
      <div className="rc-step">
        <Button variant="outline" size="icon-sm" aria-label="Previous record" onClick={() => step(-1)}>
          <ChevronLeft size={16} />
        </Button>
        <Button variant="outline" size="sm" onClick={recentre}>
          <LocateFixed size={15} />
          Recenter
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="Next record" onClick={() => step(1)}>
          <ChevronRight size={16} />
        </Button>
      </div>
      {links.map((link) => (
        <Button key={link.id} variant="link" size="sm" className="rc-related" onClick={() => open(link)}>
          {link.label} <ChevronRight size={14} />
        </Button>
      ))}
      {row.mine && models[row.id] && (
        <Link
          className="rc-model"
          to={mineSiteLink(models[row.id], new URLSearchParams(location.search).get('mode') === 'geology')}
          state={{ mining: location.search }}
        >
          <Box size={16} />
          Open terrain model <ChevronRight size={14} />
        </Link>
      )}
    </section>
  )
}
export function Directory({
  rows,
  selected,
  mode,
  choose,
  go,
}: {
  rows: Site[]
  selected?: Site
  mode: Mode
  choose: (row: Site) => void
  go: (place: number) => void
}) {
  const [input, setInput] = useState('')
  const query = input.toLowerCase().trim()
  const results = useMemo(
    () =>
      query
        ? rows.filter((row) =>
            (row.name + ' ' + row.id + ' ' + row.group + ' ' + row.details.map(([, v]) => v).join(' '))
              .toLowerCase()
              .includes(query),
          )
        : rows,
    [rows, query],
  )
  const towns = places
    .map(([name], i) => ({ name, i }))
    .filter(({ name }) => (query || mode === 'loss') && name.toLowerCase().includes(query))
  return (
    <section className="rc-directory">
      <div>
        <label htmlFor="resource-search">{mode === 'loss' ? 'Jump to a town' : 'Find a record'}</label>
        {mode !== 'loss' && <small>{fmt(results.length)}</small>}
      </div>
      <SearchInput
        id="resource-search"
        icon
        placeholder={mode === 'harvest' ? 'Mapsheet or town…' : 'Search records or towns…'}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onClear={() => setInput('')}
      />
      <div className="rc-results">
        {towns.map(({ name, i }) => (
          <button type="button" key={name} onClick={() => go(i)}>
            <MapPin size={13} />
            {name}
          </button>
        ))}
        {results.slice(0, 60).map((row) => (
          <button type="button" key={row.id} aria-pressed={row.id === selected?.id} onClick={() => choose(row)}>
            <i data-symbol={row.structure ?? siteShape(row.group)} style={{ background: cssPictureColour(row.tint) }} />
            <span>
              {row.name}
              {row.structure && (
                <small className="block">{row.structure === 'dams' ? 'Dam · 2026' : 'Turbine · 2025'}</small>
              )}
            </span>
            <small>{row.reading}</small>
          </button>
        ))}
      </div>
      {!towns.length && !results.length && <p>No matching records. Try a different search or filter.</p>}
      {results.length > 60 && (
        <p>First 60 shown. Open the table for all {fmt(results.length)} records matching the map filters.</p>
      )}
    </section>
  )
}
