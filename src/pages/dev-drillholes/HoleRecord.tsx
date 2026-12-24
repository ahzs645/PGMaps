import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { GROUPS, METALS, readHole, type Site } from '@/lib/drillholes/sites'
import { Holes3D } from './Holes3D'
import { LogStrip } from './LogStrip'

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const tenth = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const NOT_GIVEN = 'Not given'
const metres = (value: number | null) => (value === null ? NOT_GIVEN : `${tenth.format(value)} m`)

function factsOf(site: Site): [string, string][] {
  const year = site.year === null ? NOT_GIVEN : String(site.year)
  const report = site.report || NOT_GIVEN
  if (site.view === 'reports')
    return [
      ['Year', year],
      ['Attached data files', String(site.files)],
      ['Report', report],
    ]
  if (site.view === 'coal')
    return [
      ['Year', year],
      ['Depth', metres(site.length)],
      ['Report', report],
    ]
  const direction =
    site.dip === null
      ? NOT_GIVEN
      : `${site.azimuth === null ? '' : `${whole.format(site.azimuth)}°, `}dip ${whole.format(site.dip)}°`
  return [
    ['Length', metres(site.length)],
    ['Direction', direction],
    ['Drilled', year],
    ['Report', `AR ${report}`],
  ]
}

export function HoleRecord({
  data,
  site,
  sites,
  onSelect,
  onClose,
}: {
  data: DrillholePackage
  site: Site
  sites: readonly Site[]
  onSelect: (id: string) => void
  onClose: () => void
}) {
  const holes = useMemo(
    () =>
      site.view === 'holes'
        ? sites
            .filter((other) => other.view === 'holes' && other.report === site.report)
            .map((other) => ({ site: other, ...readHole(data, other) }))
        : [],
    [data, sites, site.view, site.report],
  )
  const hole = holes.find((each) => each.site.id === site.id)
  const article = useRef<HTMLElement>(null)
  // Below 1024 px the panes stack and the record is under the map and table: bring it into view.
  useEffect(() => {
    if (window.matchMedia('(max-width: 1023px)').matches) article.current?.scrollIntoView({ block: 'start' })
  }, [site.id])
  return (
    <article
      ref={article}
      aria-label={site.name}
      className="flex scroll-mt-[var(--pgmaps-toolbar-top)] min-h-0 min-w-0 flex-1 flex-col gap-2"
    >
      <header className="flex shrink-0 items-start gap-4 rounded-xl border bg-card p-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{site.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {site.property}
            {holes.length > 0 && ` · ${holes.length} ${holes.length === 1 ? 'hole' : 'holes'} in this report`}
          </p>
          <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
            {factsOf(site).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Close details">
          <X className="size-4" aria-hidden />
        </Button>
      </header>
      {hole ? (
        <div className="grid min-h-0 flex-1 gap-2 xl:grid-cols-[1.25fr_1fr]">
          <section
            aria-label="Underground"
            className="flex min-h-96 min-w-0 flex-col rounded-xl border bg-card p-3 xl:min-h-0"
          >
            <h3 className="text-sm font-semibold">Underground</h3>
            <p className="text-xs text-muted-foreground">Drag to turn, scroll to zoom, click a hole to open it</p>
            <Holes3D holes={holes} selected={site.id} onSelect={onSelect} />
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {GROUPS.map(({ label, color }) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: color }} aria-hidden />
                  {label}
                </li>
              ))}
            </ul>
          </section>
          <DepthLog key={site.id} hole={hole} />
        </div>
      ) : (
        <p className="rounded-xl border bg-card p-3 text-sm">
          {site.view === 'reports'
            ? 'This report describes drilling, but its holes are not in the provincial database. Any logs are in the scanned report.'
            : 'The coal index gives the location, year and depth only.'}
        </p>
      )}
    </article>
  )
}

function DepthLog({ hole }: { hole: { site: Site } & ReturnType<typeof readHole> }) {
  const { site, log, assays } = hole
  const [choice, setChoice] = useState<string | null>(null)
  const available = METALS.map((_, index) => index).filter((index) =>
    assays.some(({ values }) => values[index] !== null),
  )
  const copper = METALS.findIndex(({ column }) => column === 'Cu')
  const metal =
    available.find((index) => String(index) === choice) ??
    available.find((index) => index === copper) ??
    available[0] ??
    null
  const depth = Math.max(1, site.length ?? 0, ...log.map(({ to }) => to), ...assays.map(({ to }) => to))
  return (
    <section
      aria-label="Log by depth"
      className="flex min-h-96 min-w-0 flex-col rounded-xl border bg-card p-3 xl:min-h-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Log by depth</h3>
        {metal !== null && (
          <StyledSelect
            aria-label="Metal"
            value={String(metal)}
            onChange={(event) => setChoice(event.target.value)}
            className="h-8 w-36 rounded-md border bg-background px-2 text-xs"
          >
            {available.map((index) => (
              <option key={index} value={String(index)}>
                {METALS[index].label}
              </option>
            ))}
          </StyledSelect>
        )}
      </div>
      {log.length || assays.length ? (
        <LogStrip depth={depth} log={log} assays={assays} metal={metal} />
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          The database has this hole’s location and direction, with no log or assays.
        </p>
      )}
      {log.length > 0 && metal === null && (
        <p className="mt-2 text-xs text-muted-foreground">No assays for these metals in the database.</p>
      )}
    </section>
  )
}
