import { AmendmentReviewList } from './AmendmentReviewList'
import { useState } from 'react'
import { ParcelTimeline, type DatedTimelineItem } from './ParcelTimeline'
import { CITY_PROPERTY_RECORDS, type LegalParcel } from './parcelRecords'
import { Button } from '@/components/ui/button'
import {
  amendmentLink,
  amendmentsOnExhibits,
  AMENDMENT_INDEX,
  AMENDMENT_YEARS,
  constructionTiming,
  NONCONFORMING,
  originalExhibitLink,
  parcelHistoryEvidence,
  ZONING_AMENDMENTS,
} from './zoningHistory'
import type { BylawLink } from './sources'
import { ZONING_EXHIBITS } from './zoningExhibits'

const date = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeZone: 'UTC' })
const basisLabel = {
  'legal-description': 'Legal description match',
  'published-pid': 'Published PID match',
  address: 'Civic address match · verify the legal parcel',
  exhibit: 'Published exhibit overlaps the selected parcel',
}
const timingLabel = {
  earlier: 'Assessment construction year predates adoption.',
  later: 'Assessment construction year follows adoption.',
  'same-year': 'Assessment construction year is the adoption year. The sequence needs dated records.',
  unknown: 'Assessment construction year unavailable.',
}

function Citation({ link }: { link: BylawLink }) {
  return (
    <a className="text-primary underline underline-offset-2" href={link.url} target="_blank" rel="noreferrer">
      {link.label}
    </a>
  )
}

export function ZoningAmendmentMap({
  year,
  onYear,
  shown,
  onToggle,
  parcels,
  includeAddressMatches,
  onIncludeAddressMatches,
}: {
  year: string
  onYear: (value: string) => void
  shown: boolean
  onToggle: () => void
  parcels: number
  includeAddressMatches: boolean
  onIncludeAddressMatches: (value: boolean) => void
}) {
  return (
    <details className="rounded-md border bg-background p-2 text-xs">
      <summary className="cursor-pointer font-semibold">Zoning amendment map</summary>
      <div className="mt-2 space-y-2">
        <p>
          {ZONING_AMENDMENTS.length} dated amendments in the published register. The overlay highlights current
          assessment footprints linked by PID or legal description. Reviewed exhibits use their native footprint, a
          registered scan or a match to whole legal lots.
        </p>
        <label className="flex items-center gap-2">
          Adoption year
          <select
            className="rounded border bg-background px-2 py-1"
            value={year}
            onChange={({ target }) => onYear(target.value)}
          >
            <option value="all">All years</option>
            {AMENDMENT_YEARS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <p>{parcels} linked assessment records in the current map filters.</p>
        <p>
          {ZONING_EXHIBITS.filter(({ adopted }) => year === 'all' || adopted.startsWith(year)).length} reviewed exhibit
          footprints for this year selection.
        </p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeAddressMatches}
            onChange={({ target }) => onIncludeAddressMatches(target.checked)}
          />
          Include civic-address matches in amber
        </label>
        <Button type="button" size="sm" variant="outline" aria-pressed={shown} onClick={onToggle}>
          {shown ? 'Hide zoning amendment parcels' : 'Show zoning amendment parcels'}
        </Button>
        <p>
          <Citation link={AMENDMENT_INDEX} />
        </p>
        <AmendmentReviewList year={year} />
      </div>
    </details>
  )
}

export function ParcelZoningHistory({
  pid,
  address,
  cityParcel,
  yearBuilt,
  exhibitNumbers,
}: {
  pid: string | null
  address: string
  cityParcel?: { addresses: string[]; legal: LegalParcel | null }
  yearBuilt: number | null
  exhibitNumbers: string[]
}) {
  const [opened, setOpened] = useState(false)
  const amendments: DatedTimelineItem[] = amendmentsOnExhibits(pid, exhibitNumbers).map(({ amendment, basis }) => {
    const exhibitLink = originalExhibitLink(amendment.number)
    return {
      id: amendment.number,
      date: amendment.adopted,
      content: (
        <>
          <p>
            <Citation link={amendmentLink(amendment)} /> · adopted {date.format(new Date(amendment.adopted))}
          </p>
          <p>{basisLabel[basis]}</p>
          <p>{amendment.purpose}</p>
          {exhibitLink && (
            <p>
              <Citation link={exhibitLink} />
            </p>
          )}
          {exhibitLink && basis !== 'exhibit' && (
            <p>The register links this parcel. The reviewed exhibit has no measured overlap on the selected outline.</p>
          )}
          <p className="text-muted-foreground">{timingLabel[constructionTiming(yearBuilt, amendment.adopted)]}</p>
        </>
      ),
    }
  })
  const evidence = parcelHistoryEvidence(pid)
  const review = evidence.some(({ type }) => type === 'Legal description discrepancy · review required')
  return (
    <details className="rounded-md border bg-background p-2" onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        Zoning history and grandfathering
        {review ? ' · review required' : evidence.length ? ` · ${evidence.length} records` : ''}
      </summary>
      <div className="mt-2 space-y-2">
        {evidence.map(({ amendment, type, detail, sources, documentedUse }) => (
          <div key={`${amendment}-${type}`} className="space-y-1 rounded border p-2">
            <p className="font-medium text-warning">{type}</p>
            <p>{detail}</p>
            {documentedUse && (
              <dl className="space-y-1">
                <div>
                  <dt className="inline font-medium">Recorded use</dt> <dd className="inline">{documentedUse.use}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Dated evidence</dt>{' '}
                  <dd className="inline">{documentedUse.period}</dd>
                </div>
                <div>
                  <dt className="inline font-medium">Continuity</dt>{' '}
                  <dd className="inline">{documentedUse.continuity}</dd>
                </div>
              </dl>
            )}
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {sources.map((link) => (
                <Citation key={link.url} link={link} />
              ))}
            </div>
          </div>
        ))}
        <ParcelTimeline enabled={opened} pid={pid} address={address} cityParcel={cityParcel} amendments={amendments} />
        <p>
          <Citation link={AMENDMENT_INDEX} />
        </p>
        <p className="font-medium">Lawful non-conforming status · review required</p>
        <p>
          Public permit records add dates and authorized work to the timeline. Current status still needs dated evidence
          of lawful use at adoption, later use and any discontinuance. <Citation link={CITY_PROPERTY_RECORDS} />
        </p>
        <p>
          The City also recognizes development authorized by a variance, temporary use permit, or Board of Variance
          order. <Citation link={NONCONFORMING.city} />
        </p>
        <ul className="list-disc space-y-1 pl-4">
          <li>
            Establish the actual use and whether it was lawful at adoption. Check six continuous months of
            discontinuance, subject to seasonal and agricultural provisions. A permit can establish the intended use of
            lawful construction underway at adoption. <Citation link={NONCONFORMING.use} />
          </li>
          <li>
            For an existing siting, size, dimension, parking or loading issue, check the date of construction,
            conforming use and density, and whether proposed work increases the non-conformity.{' '}
            <Citation link={NONCONFORMING.structure} />
          </li>
          <li>
            Expansion, alterations or reconstruction can have separate limits. A terminated land use contract has its
            own timing rules. A change of owner or occupant alone does not affect the use.{' '}
            <Citation link={NONCONFORMING.expansion} /> · <Citation link={NONCONFORMING.contract} /> ·{' '}
            <Citation link={NONCONFORMING.contractSunset} /> · <Citation link={NONCONFORMING.ownership} />
          </li>
        </ul>
      </div>
    </details>
  )
}
