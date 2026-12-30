import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DASHBOARD_QUERY } from '@/components/ui/dashboard-workspace'
import { directionOf, type Finding } from '@/lib/drillholes/checks'
import { AREA_REPORT } from '@/lib/drillholes/publicWells'
import type { Site } from '@/lib/drillholes/sites'
import { cn } from '@/lib/utils'
import { Findings } from './Findings'

const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const tenth = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const REPORT = 'Report'
const DIRECTION = 'Direction'
/** The Province's page for an assessment report, with its scans. Coal reports are numbered apart from these. */
const ARIS_REPORT = 'https://apps.nrs.gov.bc.ca/pub/aris/Detail/'
const NOT_GIVEN = 'Not given'
const metres = (value: number | null) => (value === null ? NOT_GIVEN : `${tenth.format(value)} m`)

function factsOf(site: Site): [string, string][] {
  const year = site.year === null ? NOT_GIVEN : String(site.year)
  const report = site.report || NOT_GIVEN
  if (site.view === 'reports')
    return [
      ['Year', year],
      ['Attached data files', String(site.files)],
      [REPORT, report],
    ]
  if (site.view === 'coal')
    return [
      ['Year', year],
      ['Depth', metres(site.length)],
      [REPORT, report],
    ]
  const direction =
    site.dip === null
      ? NOT_GIVEN
      : `${site.azimuth === null ? '' : `${whole.format(site.azimuth)}°, `}dip ${whole.format(site.dip)}°`
  const facts: [string, string][] = [
    ['Length', metres(site.length)],
    [DIRECTION, direction],
    ['Drilled', year],
  ]
  // Public wells and scanned logs come from no assessment report.
  return site.report === AREA_REPORT ? facts : [...facts, [REPORT, site.report ? `AR ${report}` : report]]
}

/** The open record: what it is, what to know before trusting it, and the way out of it. */
export function HoleBar({
  site,
  holes,
  findings,
  onMark,
  onClose,
}: {
  site: Site
  /** Holes in its report. */
  holes: number
  findings: readonly Finding[]
  onMark: (depth: number) => void
  onClose: () => void
}) {
  const bar = useRef<HTMLElement>(null)
  const known = directionOf(site)
  // Below 1024 px the page scrolls: bring the record to someone who chose it further down.
  useEffect(() => {
    if (!window.matchMedia(DASHBOARD_QUERY).matches) bar.current?.scrollIntoView({ block: 'start' })
  }, [site.id])
  return (
    <section
      ref={bar}
      aria-label={site.name}
      className="flex min-w-0 flex-1 basis-[36rem] scroll-mt-[var(--pgmaps-toolbar-top)] items-start gap-2 max-lg:border-t max-lg:pt-2 lg:border-l lg:pl-4"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-2 max-sm:gap-x-3 max-sm:gap-y-1">
        <div className="min-w-0 max-sm:basis-full">
          <h2 className="truncate text-sm font-semibold">{site.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {site.property}
            {holes > 0 &&
              ` · ${holes} ${holes === 1 ? 'hole' : 'holes'}${site.report === AREA_REPORT ? '' : ' in this report'}`}
          </p>
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 max-sm:contents">
          {factsOf(site).map(([label, value]) => (
            <div key={label}>
              {/* On a phone a hole's facts stand without their names: 100 m, 90°, 2000. */}
              <dt className={cn('text-xs text-muted-foreground', site.view === 'holes' && 'max-sm:sr-only')}>
                {label}
              </dt>
              <dd className="text-sm font-medium tabular-nums">
                {label === REPORT && site.view !== 'coal' && site.report ? (
                  <a href={`${ARIS_REPORT}${site.report}`} target="_blank" rel="noreferrer" className="underline">
                    {value}
                  </a>
                ) : (
                  value
                )}
                {label === DIRECTION && (
                  <span
                    title={known.text}
                    className={cn('ml-1.5 text-xs font-normal', known.sure ? 'text-muted-foreground' : 'text-warning')}
                  >
                    {known.sure ? 'recorded' : 'partly an estimate'}
                    <span className="sr-only">. {known.text}</span>
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <Findings key={site.id} findings={findings} onMark={onMark} />
        {site.view !== 'holes' && (
          <p className="text-xs text-muted-foreground">
            {site.view === 'reports'
              ? 'This report describes drilling, but its holes are not in the provincial database. Any logs are in the scanned report.'
              : 'The coal index gives the location, year and depth only.'}
          </p>
        )}
      </div>
      <Button variant="ghost" size="icon-xs" onClick={onClose} aria-label="Close details">
        <X className="size-4" aria-hidden />
      </Button>
    </section>
  )
}
