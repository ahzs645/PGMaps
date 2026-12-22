import { useMemo, type ReactNode } from 'react'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { RecordDialog, RecordEmptyState, RecordEntry } from '@/components/ui/record-dialog'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { ExternalLink } from '@/components/ui/text-button'
import { formatDate, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { formatFullAddress } from '../address'
import { getHazardRating } from '../hazard'
import {
  countInspections,
  groupByPeriod,
  inspectionToOpen,
  newestFirst,
  spaceSentences,
  violationTitle,
  type InspectionGroup,
} from '../inspectionReport'
import { inspectionDate } from '../inspectionTimeline'
import { assessViolationRisk, getRiskBandLabel, summarizeViolationRisk } from '../risk'
import type { HazardRating, Inspection, RestaurantWithStats, Violation, ViolationRiskBand } from '../types'

interface InspectionPanelProps {
  restaurant: RestaurantWithStats
  periodLabel?: string
  useFilteredInspections?: boolean
  onClose: () => void
}

const BAND_TONES: Record<ViolationRiskBand, BadgeTone> = {
  Severe: 'danger',
  Elevated: 'orange',
  Moderate: 'warning',
  Administrative: 'info',
  Unknown: 'neutral',
}

const BAND_DOTS: Record<ViolationRiskBand, string> = {
  Severe: 'bg-danger',
  Elevated: 'bg-orange-500',
  Moderate: 'bg-warning',
  Administrative: 'bg-info',
  Unknown: 'bg-muted-foreground',
}

const HAZARD_TONES: Record<HazardRating, StatItem['tone']> = {
  Low: 'success',
  Moderate: 'warning',
  High: 'danger',
  Unknown: 'muted',
}

const plural = (count: number, noun: string) => `${formatNumber(count)} ${noun}${count === 1 ? '' : 's'}`

/**
 * One establishment's inspections as a single history, newest first, each opening in place. The
 * figures at the top cover the period chosen on the map; the list shows the whole record, marked
 * where that period starts and ends, so nothing on file is behind a switch.
 */
export function InspectionPanel({
  restaurant,
  periodLabel,
  useFilteredInspections = false,
  onClose,
}: InspectionPanelProps) {
  const all = useMemo(() => newestFirst(restaurant.inspections ?? []), [restaurant.inspections])
  // The period only matters when it leaves part of the record out.
  const split = useFilteredInspections && restaurant.filteredInspections.length !== all.length
  const groups = useMemo<InspectionGroup[]>(
    () => (split ? groupByPeriod(restaurant) : [{ id: 'period', inspections: all }]),
    [split, restaurant, all],
  )
  const counts = countInspections(split ? restaurant.filteredInspections : all)
  const total = countInspections(all)
  const opened = all.length === 1 ? all[0] : inspectionToOpen(groups)
  const rating = getHazardRating(restaurant)
  const period = periodLabel || 'the period on the map'

  const onFile = (count: number, whole: number) =>
    split && whole > count ? `${formatNumber(whole)} on file` : undefined
  const criticalNote = [
    onFile(counts.critical, total.critical),
    counts.criticalNotTallied > 0 && `${formatNumber(counts.criticalNotTallied)} more marked in the details`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <RecordDialog
      title={restaurant.name}
      subtitle={formatFullAddress(restaurant)}
      context={split ? `Counts for ${period}` : undefined}
      closeLabel="Close inspection panel"
      footerStart={
        <ExternalLink
          href={restaurant.details_url}
          className="font-normal text-muted-foreground underline-offset-2 hover:text-foreground dark:text-muted-foreground"
        >
          Northern Health HealthSpace
        </ExternalLink>
      }
      onClose={onClose}
      summary={
        all.length > 0 ? (
          <StatGroup
            variant="tiles"
            columns={4}
            aria-label="Inspection summary"
            items={[
              { label: 'Hazard now', value: rating, tone: HAZARD_TONES[rating] },
              {
                label: 'Inspections',
                value: formatNumber(counts.inspections),
                note: onFile(counts.inspections, total.inspections),
              },
              {
                label: 'Violations',
                value: formatNumber(counts.violations),
                note: onFile(counts.violations, total.violations),
              },
              {
                label: 'Critical',
                value: formatNumber(counts.critical),
                tone: counts.critical > 0 ? 'danger' : 'default',
                note: criticalNote || undefined,
              },
            ]}
          />
        ) : undefined
      }
    >
      {all.length === 0 ? (
        <RecordEmptyState
          title="No inspection records on file"
          description={`Northern Health has not published an inspection for this establishment. Its listed hazard rating is ${rating}.`}
        />
      ) : (
        <div className="space-y-5">
          {groups.map((entry) => (
            <InspectionSection
              key={entry.id}
              heading={
                split ? { later: 'Later', period, earlier: 'Earlier', other: 'Other dates' }[entry.id] : undefined
              }
              inspections={entry.inspections}
              opened={opened}
            />
          ))}
          {total.violations > 0 && (
            <p className="text-xs text-muted-foreground">
              Severe, Elevated and Moderate are PG Maps&rsquo; reading of each violation code. Critical is
              HealthSpace&rsquo;s own mark.
            </p>
          )}
        </div>
      )}
    </RecordDialog>
  )
}

function InspectionSection({
  heading,
  inspections,
  opened,
}: {
  heading?: string
  inspections: Inspection[]
  opened?: Inspection
}) {
  return (
    <section aria-label={heading ?? 'Inspections'}>
      {heading && <h3 className="mb-2 text-xs font-medium text-muted-foreground">{heading}</h3>}
      {inspections.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
          No inspections in this period.
        </p>
      ) : (
        <ol className="space-y-2">
          {inspections.map((inspection, index) => (
            <li key={index}>
              <InspectionEntry inspection={inspection} defaultOpen={inspection === opened} />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function InspectionEntry({ inspection, defaultOpen }: { inspection: Inspection; defaultOpen: boolean }) {
  const violations = inspection.violations ?? []
  const counts = countInspections([inspection])
  const { worstBand } = summarizeViolationRisk([inspection])
  const found = violations.length > 0 || counts.notItemized > 0
  const facts: ReactNode[] = [
    inspection.inspection_type || inspection.type || 'Inspection',
    violations.length > 0 ? plural(violations.length, 'violation') : !found && 'No violations',
    counts.notItemized > 0 && `${formatNumber(counts.notItemized)} not itemized`,
    counts.critical > 0 && <span className="text-danger">{formatNumber(counts.critical)} critical</span>,
    inspection.hazard_rating && `${inspection.hazard_rating} hazard`,
    inspection.follow_up_required === 'Yes' && <span className="font-medium text-danger">Follow-up required</span>,
  ].filter(Boolean)

  return (
    <RecordEntry
      defaultOpen={defaultOpen}
      marker={
        <span className={cn('size-2.5 rounded-full', found ? BAND_DOTS[worstBand] : 'bg-success')}>
          <span className="sr-only">{getRiskBandLabel(worstBand, found)}</span>
        </span>
      }
      title={formatDate(inspectionDate(inspection), {
        month: 'long',
        fallback: inspection.inspection_date || inspection.date || 'Date unavailable',
      })}
      meta={facts.map((fact, index) => (
        <span key={index}>
          {index > 0 && ' · '}
          {fact}
        </span>
      ))}
    >
      {violations.length > 0 && (
        <ol className="divide-y divide-border">
          {violations.map((violation, index) => (
            <li key={index} className="py-3">
              <ViolationDetails violation={violation} />
            </li>
          ))}
        </ol>
      )}
    </RecordEntry>
  )
}

function ViolationDetails({ violation }: { violation: Violation }) {
  const risk = assessViolationRisk(violation)
  const title = violationTitle(violation, risk.category)
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={BAND_TONES[risk.band]}>{risk.band === 'Unknown' ? 'Unclassified' : risk.band}</Badge>
        {violation.is_critical && (
          <Badge tone="danger" variant="outline">
            Critical
          </Badge>
        )}
        {violation.is_repeat && <Badge variant="outline">Repeat</Badge>}
        {violation.corrected_during_inspection && <Badge tone="success">Corrected</Badge>}
        <span className="ml-auto text-xs text-muted-foreground">
          {title !== risk.category && risk.category !== 'Other' && `${risk.category} · `}
          Code <span className="font-mono">{violation.code}</span>
        </span>
      </div>
      <h4 className="mt-2 text-sm font-medium leading-snug text-foreground">{title}</h4>
      <dl className="mt-2 grid gap-x-4 gap-y-0.5 text-sm leading-relaxed sm:grid-cols-[5rem_minmax(0,1fr)] sm:gap-y-1.5">
        {violation.observation && <Detail label="Observed">{spaceSentences(violation.observation)}</Detail>}
        {violation.corrective_action && <Detail label="Action">{spaceSentences(violation.corrective_action)}</Detail>}
      </dl>
    </>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-xs font-medium leading-[inherit] text-muted-foreground max-sm:mt-1.5">{label}</dt>
      <dd className="text-foreground/90">{children}</dd>
    </>
  )
}
