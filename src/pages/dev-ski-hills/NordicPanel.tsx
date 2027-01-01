import { useState, type ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StackedShareBar } from '@/components/ui/share-bars'
import { StatGroup } from '@/components/ui/stat-group'
import { formatNumber } from '@/lib/format'
import { operators } from './snowReports'
import { rise, type SkiHill } from './skiHill'
import { readOtwayReport, type NordicReport, type NordicSummary, type NordicTrail } from './nordicPulse'
import { distanceShares, groomingTime, NORDIC_COLOURS, snapshotDate, STATUS, type NordicColour } from './nordicReport'

export const trailKm = (metres: number) =>
  formatNumber(metres / 1000, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' km'

export function NordicSource() {
  return (
    <a className="underline underline-offset-2" target="_blank" rel="noreferrer" href={operators.otway.operationsUrl}>
      Data by Nordic Pulse
    </a>
  )
}

export function TrailStatus({ trail }: { trail: NordicTrail }) {
  return (
    <Badge tone={trail.status === 'closed' ? 'danger' : trail.status === 'open' ? 'success' : 'neutral'}>
      {STATUS[trail.status].label}
    </Badge>
  )
}

function Snapshot({ report }: { report: NordicReport }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 text-2xs text-muted-foreground">
      <span>
        {report.total ? 'Snapshot' : 'Example'} · {snapshotDate(report)}
      </span>
      <NordicSource />
    </div>
  )
}

function GroomingCharts({ summary, report }: { summary: NordicSummary; report: NordicReport }) {
  return (
    <div className="space-y-3 text-xs tabular-nums">
      {(['groomed', 'trackset'] as const).map((key) => {
        const label = key === 'groomed' ? 'Last groomed' : 'Last trackset'
        const data = summary[key]
        const segments = distanceShares(data)
        return (
          <section key={key} aria-label={label} className="space-y-1.5">
            <div className="flex flex-wrap justify-between gap-1">
              <strong>{label}</strong>
              <span>{groomingTime(data.last, report)}</span>
            </div>
            <StackedShareBar segments={segments} aria-hidden="true" />
            <ul className="grid grid-cols-2 gap-x-2 gap-y-1 text-2xs">
              {segments.map(({ key, color, label, percent }) => (
                <li key={key} className="flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: color }}
                    className="size-2 shrink-0 rounded-sm ring-1 ring-inset ring-foreground/15"
                  />
                  <span className="text-muted-foreground">{label}</span>
                  <b className="ml-auto">{percent}</b>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      <p className="text-2xs text-muted-foreground">
        Shares of {trailKm(summary.distance)} by distance. “Today” means {snapshotDate(report)}. Times are local.
      </p>
    </div>
  )
}

function TrailFacts({ trail }: { trail: NordicTrail }) {
  const activities = trail.activities.map((s) => s[0].toUpperCase() + s.slice(1))
  return (
    <KeyValueRows
      rows={[
        { label: 'Min elevation', value: rise(trail.low) },
        { label: 'Max elevation', value: rise(trail.high) },
        { label: 'Start elevation', value: rise(trail.start) },
        { label: 'End elevation', value: rise(trail.end) },
        { label: 'Activities', value: activities.join(', ') || 'Unreported' },
        { label: 'Lighting', value: trail.lit == null ? 'Unreported' : trail.lit ? 'Lit for night skiing' : 'Unlit' },
        { label: 'Technique', value: trail.technique ?? 'Unreported' },
        ...(trail.dogs === null ? [] : [{ label: 'Dogs', value: trail.dogs ? 'Allowed' : 'Not allowed' }]),
      ]}
    />
  )
}

export function NordicTrailDetail({
  trail,
  report,
  distance,
  osmExtraM,
  children,
  colours,
}: {
  trail: NordicTrail
  report: NordicReport
  distance?: number
  osmExtraM?: number
  children?: ReactNode
  colours?: ReactNode
}) {
  return (
    <div className="space-y-3 text-xs" data-testid="nordic-trail">
      <Snapshot report={report} />
      <div className="flex flex-wrap items-center gap-2">
        <strong>Status</strong>
        <TrailStatus trail={trail} />
        {trail.hazard && <Badge tone="warning">Hazard reported</Badge>}
        <a
          className="text-muted-foreground underline underline-offset-2"
          target="_blank"
          rel="noreferrer"
          href={operators.otway.operationsUrl}
        >
          Check current conditions
        </a>
      </div>
      {!!osmExtraM && (
        <p className="text-muted-foreground">
          {trail.parts.length
            ? 'Status and grooming apply to the reported path. ' +
              trailKm(osmExtraM) +
              ' of additional OpenStreetMap sections have no report.'
            : 'The map and profile use OpenStreetMap. The club reports this trail by name only. Status on the mapped sections is unknown.'}
        </p>
      )}
      <StatGroup
        items={[
          { label: 'Distance', value: trailKm(trail.distance) },
          { label: 'Total ascent', value: rise(trail.ascent) },
          { label: 'Total descent', value: rise(trail.descent) },
        ]}
        variant="tiles"
        size="sm"
        columns={3}
        aria-label="Trail figures"
      />
      <GroomingCharts summary={trail} report={report} />
      {colours}
      {distance != null && (
        <div className="space-y-1">
          {children}
          {(!report.total || Math.abs(distance - trail.distance) > Math.max(5, trail.distance * 0.01)) && (
            <p className="text-2xs text-muted-foreground">
              {trail.parts.length ? 'Report' : 'OpenStreetMap'} profile · {trailKm(distance)} traced ·{' '}
              {trailKm(trail.distance)} reported.
            </p>
          )}
        </div>
      )}
      <TrailFacts trail={trail} />
    </div>
  )
}

function Counts({ report }: { report: NordicReport }) {
  const trails = report.trails.filter((t) => !t.route)
  const count = (status: NordicTrail['status']) => trails.filter((t) => t.status === status).length
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
      <strong>
        {trails.length} reported {trails.length === 1 ? 'trail' : 'trails'}
      </strong>
      <Badge tone="success">{count('open')} open</Badge>
      <Badge tone="danger">{count('closed')} closed</Badge>
      {!!count('unknown') && <Badge>{count('unknown')} unreported</Badge>}
    </div>
  )
}

/** The club supplies the network totals. The Loop overlaps named trails and is not counted again. */
function NordicOverview({ report, onSelect }: { report: NordicReport; onSelect?: (id: string) => void }) {
  return (
    <div className="space-y-2 text-xs">
      {report.total ? (
        <GroomingCharts summary={report.total} report={report} />
      ) : (
        <p>The sample covers Larch Loop only. Section grooming times are unreported.</p>
      )}
      {report.trails
        .filter((t) => t.route)
        .map((trail) =>
          onSelect && trail.parts.length ? (
            <Button key={trail.id} variant="outline" size="sm" onClick={() => onSelect(trail.id)}>
              Show {trail.name} on the map
            </Button>
          ) : (
            <DisclosureRow key={trail.id} title={trail.name} summary="Overlapping route">
              <NordicTrailDetail trail={trail} report={report} />
            </DisclosureRow>
          ),
        )}
    </div>
  )
}

export function NordicConditions({ report }: { report: NordicReport }) {
  return (
    <div className="space-y-3 border-t pt-3">
      <Snapshot report={report} />
      {report.total && <Counts report={report} />}
      <NordicOverview report={report} />
    </div>
  )
}

export function NordicColours({
  value,
  onChange,
  example,
}: {
  value: NordicColour
  onChange: (next: NordicColour) => void
  example: boolean
}) {
  return (
    <SegmentedControl
      label="Trail colours"
      options={NORDIC_COLOURS.filter(({ value }) => !example || value === 'status' || value === 'difficulty')}
      value={value}
      onChange={onChange}
      size="sm"
      className="[&>button]:px-1"
    />
  )
}

export function NordicPanel({
  hill,
  onLoad,
  onExample,
  onSelect,
  children,
}: {
  hill: SkiHill
  onLoad: (next: NordicReport | null) => void
  onExample: () => void
  onSelect: (id: string) => void
  children: ReactNode
}) {
  const report = hill.nordicReport
  const named = hill.runs.filter((r) => r.name).length
  const routes = hill.nordicRoutes?.length ?? 0
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const open = async ([file]: File[]) => {
    setError(null)
    setLoading(true)
    try {
      if (file.size > 12 * 1024 * 1024) throw Error('Choose a saved HTML page under 12 MB.')
      onLoad(readOtwayReport(await file.text()))
    } catch (reason) {
      setError(
        reason instanceof Error && !(reason instanceof SyntaxError)
          ? reason.message
          : 'Could not read the saved report.',
      )
    } finally {
      setLoading(false)
    }
  }
  const picker = (
    <FileButton label="Open saved Nordic Pulse report" accept=".html,.htm,text/html" onFiles={open} disabled={loading}>
      {loading ? 'Reading…' : 'Open saved report'}
    </FileButton>
  )
  return (
    <section className="space-y-2 text-xs" aria-label="Nordic trail report">
      {!report && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button size="sm" variant="outline" onClick={onExample}>
            Larch Loop demo
          </Button>
          {picker}
        </div>
      )}
      {report ? (
        <>
          <Snapshot report={report} />
          {report.total && <Counts report={report} />}
          {children}
          <p className="text-2xs text-muted-foreground">
            {named} named trails · {hill.runs.length - named} unnamed links
            {routes > 0 && ' · ' + routes + (routes === 1 ? ' route' : ' routes')}
            <br />
            Unmatched OpenStreetMap sections have no report.
          </p>
          <DisclosureRow title="Grooming by distance" summary={report.total && trailKm(report.total.distance)}>
            <NordicOverview report={report} onSelect={onSelect} />
            <div className="flex flex-wrap gap-2">
              {picker}
              <Button variant="ghost" size="sm" onClick={() => onLoad(null)}>
                Clear report
              </Button>
            </div>
            <p className="text-2xs text-muted-foreground">
              Choose a saved Nordic Pulse HTML page. It stays in this tab.
            </p>
          </DisclosureRow>
        </>
      ) : (
        <p className="text-2xs text-muted-foreground">
          Open a saved Nordic Pulse HTML page to add conditions to these OpenStreetMap trails. The file stays in this
          tab.
        </p>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
    </section>
  )
}
