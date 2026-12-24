import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { checkHole } from '@/lib/drillholes/checks'
import type { DrillholePackage } from '@/lib/drillholes/package'
import { readHole, type Site } from '@/lib/drillholes/sites'
import { DepthLog } from './DepthLog'
import { Findings } from './Findings'
import type { Paint } from './paints'
import { Underground, type Mark } from './Underground'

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
  const findings = useMemo(() => (hole ? checkHole(site, hole, sites) : []), [hole, site, sites])
  // Kept from one hole to the next, so a report can be read for one metal.
  const [metal, setMetal] = useState<number | null>(null)
  const [paint, setPaint] = useState<Paint>('rock')
  const [mark, setMark] = useState<Mark | null>(null)
  const markHere = (depth: number) => setMark({ id: site.id, depth })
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
          <Findings key={site.id} findings={findings} onMark={markHere} />
        </div>
        <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Close details">
          <X className="size-4" aria-hidden />
        </Button>
      </header>
      {hole ? (
        <div className="grid min-h-0 flex-1 gap-2 xl:grid-cols-[1.25fr_1fr]">
          <Underground
            key={site.report}
            holes={holes}
            selected={site.id}
            paint={paint}
            onPaint={(next) => {
              setPaint(next)
              if (next !== 'rock') setMetal(next)
            }}
            mark={mark?.id === site.id ? mark : null}
            onPick={(id, depth) => {
              setMark({ id, depth })
              if (id !== site.id) onSelect(id)
            }}
          />
          <DepthLog
            hole={hole}
            chosen={metal}
            onMetal={(next) => {
              setMetal(next)
              if (paint !== 'rock') setPaint(next)
            }}
            mark={mark?.id === site.id ? mark.depth : null}
            onMark={markHere}
          />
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
