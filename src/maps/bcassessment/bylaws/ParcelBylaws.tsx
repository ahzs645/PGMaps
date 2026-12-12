import { MunicipalReview } from './municipal/MunicipalReview'
import { ParcelComparisonPanel, type ComparisonSelection } from './ParcelComparisonPanel'
import { parcelReviewItems } from './parcelReviewEvidence'
import type { Shape } from '@/lib/geo/albersOverlay'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { normalizePid } from './cityLayers'
import { heritageEvidence, HERITAGE_REGISTER } from './heritageEvidence'
import { reviewHousing } from './housing'
import { alignmentTolerance } from './measure'
import { areaCutoffsDiffer, PARCEL_MAP } from './parcelMap'
import { scheduleKSheet, type ScheduleKResult } from './scheduleK'
import { SIX_UNIT_TRANSIT_AUDIT } from './transitEvidence'
import {
  CITY_CADASTRE,
  historicalParcelLink,
  HOUSING_SOURCES,
  OVERLAYS,
  URBAN_CONTAINMENT_ID,
  zoneProvision,
  type BylawLink,
  type OverlaySource,
} from './sources'
import type { OverlayResult, ParcelScreen } from './screen'
import { UTILITY_SOURCES, type UtilityEvidence } from './utilityEvidence'
import { ParcelZoningHistory } from './ZoningHistoryPanel'
import { zoningExhibitNumbers, zoningExhibitSource } from './zoningExhibits'

const areaFormat = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const statuses = {
  mapped: { label: 'Mapped', tone: 'info' },
  review: { label: 'Review required', tone: 'warning' },
  unavailable: { label: 'Data unavailable', tone: 'warning' },
  'no-overlap': { label: 'No mapped overlap', tone: 'neutral' },
} as const

function SourceLink({ link }: { link: BylawLink }) {
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noreferrer"
      className="break-words text-primary underline underline-offset-2"
    >
      {link.label}
    </a>
  )
}

interface ParcelBylawsProps {
  result: ParcelScreen | undefined
  error: string | undefined
  pid: string | null
  address: string
  geometry: Shape
  comparison: ComparisonSelection
  onComparison: (selection: ComparisonSelection) => void
  highlightedOverlap?: Shape | null
  overlayLabel?: string
  overlaySource?: BylawLink
  yearBuilt: number | null
  active: string | null
  onShow: (id: string) => void
  onRetry: () => void
}

export function ParcelBylaws({
  result,
  error,
  pid,
  address,
  geometry,
  comparison,
  onComparison,
  highlightedOverlap,
  overlayLabel,
  overlaySource,
  yearBuilt,
  active,
  onShow,
  onRetry,
}: ParcelBylawsProps) {
  const reviewItems = parcelReviewItems(normalizePid(pid), result)
  const historical = historicalParcelLink(normalizePid(pid))
  const matched = result?.overlays.filter((item) => item.status !== 'no-overlap') ?? []
  const other = result?.overlays.filter((item) => item.status === 'no-overlap') ?? []
  const needsReview = !!historical || !!result?.notes.length || matched.some(({ status }) => status !== 'mapped')

  return (
    <section aria-label="Parcel bylaws and overlays" className="space-y-2 text-xs text-foreground">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Bylaws and overlays</h3>
        {needsReview && <Badge tone="warning">Review required</Badge>}
      </div>
      <p className="text-muted-foreground">
        City layers are screened against the assessment parcel. Confirm the project and any exceptions with the cited
        provisions.
      </p>
      {result && !result.outsideCity && (
        <MunicipalReview key={(pid ?? '') + address} screen={result} pid={normalizePid(pid)} address={address} />
      )}
      {!result?.outsideCity && (
        <ParcelComparisonPanel
          pid={normalizePid(pid)}
          address={address}
          geometry={geometry}
          selection={comparison}
          onSelection={onComparison}
          result={result}
          screenPending={!result && !error}
          overlay={highlightedOverlap}
          overlayLabel={overlayLabel}
          overlaySource={overlaySource}
        />
      )}
      {!!reviewItems.length && (
        <details className="rounded-md border bg-background p-2">
          <summary className="cursor-pointer font-semibold">Open review flags · {reviewItems.length}</summary>
          <ul className="mt-2 space-y-2">
            {reviewItems.map((item) => (
              <li key={item.id} className="space-y-1 border-t pt-2">
                <p className="font-semibold">{item.title}</p>
                {item.details.map((detail) => (
                  <p key={detail}>{detail}</p>
                ))}
                <p>
                  <strong>Next evidence</strong> {item.nextEvidence}
                </p>
                <div className="flex flex-wrap gap-x-2">
                  {item.sources.map((source, i) => (
                    <SourceLink key={`${source.url}-${i}`} link={source} />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {!result && !error && <InlineAlert loading>Checking City layers…</InlineAlert>}
      {error && <InlineAlert tone="warning">{error}</InlineAlert>}
      {result?.outsideCity && <InlineAlert>The footprint is outside the mapped City boundary.</InlineAlert>}
      {result && (!!result.notes.length || result.cityFootprint) && (
        <div className="space-y-1">
          {!!result.notes.length && (
            <InlineAlert tone="warning" title="Parcel and jurisdiction review">
              <ul className="list-disc space-y-1 pl-4">
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </InlineAlert>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {result.cityFootprint && (
              <GeometryButton id="city-cadastre" label="City parcel outline" active={active} onShow={onShow} />
            )}
            <SourceLink link={{ label: 'City cadastre layer', url: CITY_CADASTRE }} />
          </div>
        </div>
      )}
      {historical && (
        <InlineAlert tone="warning" title="Historical road closure">
          <p>{historical.note}</p>
          <SourceLink link={historical.bylaw} />
        </InlineAlert>
      )}
      {(error ||
        matched.some(({ status }) => status === 'unavailable') ||
        result?.scheduleK === null ||
        result?.parcelMapArea?.status === 'unavailable' ||
        (result?.utilityEvidence &&
          (result.utilityEvidence.water === null || result.utilityEvidence.sanitary === null))) && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry City layers
        </Button>
      )}
      {result && <SmallScaleHousing parcel={result} pid={normalizePid(pid)} active={active} onShow={onShow} />}
      {result && !result.outsideCity && (
        <ParcelZoningHistory
          pid={normalizePid(pid)}
          address={address}
          cityParcel={result.cityParcel}
          yearBuilt={yearBuilt}
          exhibitNumbers={zoningExhibitNumbers(result.overlays)}
        />
      )}
      {!!matched.length && (
        <ul className="space-y-2">
          {matched.map((item) => (
            <OverlayRow
              key={item.id}
              item={item}
              source={(zoningExhibitSource(item.id) ?? OVERLAYS.find(({ id }) => id === item.id))!}
              active={active === item.id}
              onShow={onShow}
            />
          ))}
        </ul>
      )}
      {!!other.length && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            {other.length} overlays with no mapped overlap
          </summary>
          <ul className="mt-2 space-y-2">
            {other.map((item) => (
              <OverlayRow
                key={item.id}
                item={item}
                source={(zoningExhibitSource(item.id) ?? OVERLAYS.find(({ id }) => id === item.id))!}
                active={false}
                onShow={onShow}
              />
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

function GeometryButton({
  id,
  label,
  active,
  onShow,
}: { id: string; label: string } & Pick<ParcelBylawsProps, 'active' | 'onShow'>) {
  return (
    <Button size="sm" variant="outline" aria-pressed={active === id} onClick={() => onShow(id)}>
      {active === id ? 'Hide' : 'Show'} {label}
    </Button>
  )
}

function scheduleKDescription(result: ScheduleKResult) {
  if (result.coverage === 'outside') return 'Outside the georeferenced sheet coverage.'
  const overlap = {
    mapped: `${areaFormat.format(result.squareMetres)} m² of mapped eligibility fill.`,
    small: `Small overlap of ${areaFormat.format(result.squareMetres)} m². Check the mapped boundary.`,
    edge: 'Touches an eligibility fill boundary. Check the published sheet.',
    none: 'No eligibility fill on the sheets examined.',
  }[result.overlap]
  return result.coverage === 'partial' ? `${overlap} The sheets only cover part of this footprint.` : overlap
}

function ScheduleKReview({
  value,
  parcelArea,
  active,
  onShow,
}: {
  value: ParcelScreen['scheduleK']
  parcelArea: number
} & Pick<ParcelBylawsProps, 'active' | 'onShow'>) {
  const pages = [...new Set([...(value?.assessment.pages ?? []), ...(value?.city?.pages ?? [])])].sort((a, b) => a - b)
  const differs =
    value?.city &&
    (value.city.overlap !== value.assessment.overlap ||
      value.city.coverage !== value.assessment.coverage ||
      Math.abs(value.city.squareMetres - value.assessment.squareMetres) > alignmentTolerance(parcelArea))
  return (
    <div className="space-y-1 border-t pt-2">
      <p className="font-medium">Schedule K · published eligibility map</p>
      {value ? (
        <>
          <p>Assessment outline · {scheduleKDescription(value.assessment)}</p>
          {value.city && <p>City outline · {scheduleKDescription(value.city)}</p>}
          {differs && <p className="text-warning">The Schedule K screen differs between the two parcel outlines.</p>}
        </>
      ) : (
        <p className="text-warning">Schedule K could not be screened. Check the published sheets.</p>
      )}
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        {pages.map((page) => (
          <SourceLink key={page} link={scheduleKSheet(page)} />
        ))}
        <SourceLink link={HOUSING_SOURCES.citySchedule} />
      </div>
      <div className="flex flex-wrap gap-2">
        {value?.assessment.geometry && (
          <GeometryButton id="schedule-k" label="Schedule K overlap" active={active} onShow={onShow} />
        )}
        {value?.city?.geometry && (differs || !value.assessment.geometry) && (
          <GeometryButton id="schedule-k-city" label="Schedule K on City outline" active={active} onShow={onShow} />
        )}
      </div>
    </div>
  )
}

function ServicingEvidence({ evidence }: { evidence: UtilityEvidence }) {
  return (
    <div className="space-y-1 border-t pt-2">
      <p className="font-medium">Municipal connections · review required</p>
      <p>
        Mapped customer laterals screened against the {evidence.footprint === 'city' ? 'same-PID City' : 'assessment'}{' '}
        outline.
      </p>
      <ul className="list-disc space-y-1 pl-4">
        {(['water', 'sanitary'] as const).map((key) => {
          const count = evidence[key]
          return (
            <li key={key}>
              <SourceLink link={UTILITY_SOURCES[key]} /> ·{' '}
              {count === null
                ? 'Data unavailable'
                : count
                  ? `${count} mapped candidate${count === 1 ? '' : 's'}`
                  : 'No mapped lateral with an interior endpoint'}
            </li>
          )
        })}
      </ul>
      <p>
        A candidate has one endpoint more than 1 m inside the outline and one outside. Confirm both service connections
        with City records.
      </p>
    </div>
  )
}

function SmallScaleHousing({
  parcel,
  pid,
  active,
  onShow,
}: {
  parcel: ParcelScreen
  pid: string | null
} & Pick<ParcelBylawsProps, 'active' | 'onShow'>) {
  const housing = reviewHousing(parcel)
  if (!housing) return null
  const source = HOUSING_SOURCES
  const heritage = heritageEvidence(pid)
  const parcelMap = parcel.parcelMapArea
  const parcelMapDifference = parcelMap?.status === 'found' ? Math.abs(parcel.parcelArea - parcelMap.squareMetres) : 0
  return (
    <details className="rounded-md border bg-background p-2">
      <summary className="cursor-pointer font-semibold">
        Small-scale multi-unit housing <Badge tone="warning">Review required</Badge>
      </summary>
      <div className="mt-2 space-y-2">
        <p>{housing.zoneSummary}</p>
        {housing.zoneLinks.map((link) => (
          <p key={link.label}>
            <SourceLink link={link} />
          </p>
        ))}
        <p>{housing.urbanSummary}</p>
        <p>
          Assessment footprint · {areaFormat.format(parcel.parcelArea)} m².
          {housing.areaBand && <> Area-based minimum · {housing.areaBand} units if the statutory conditions are met.</>}
        </p>
        {parcelMap?.status === 'found' && (
          <div className="space-y-1">
            <p>
              <SourceLink link={PARCEL_MAP} /> · {areaFormat.format(parcelMap.squareMetres)} m² mapped
              {parcelMap.plan && <> · plan {parcelMap.plan}</>}.
            </p>
            {parcelMapDifference > alignmentTolerance(parcel.parcelArea) && (
              <p className="text-warning">
                The assessment footprint and the matched provincial feature differ by{' '}
                {areaFormat.format(parcelMapDifference)} m². Check which legal lots the assessment footprint represents.
              </p>
            )}
            {areaCutoffsDiffer(parcel.parcelArea, parcelMap.squareMetres) && (
              <p className="text-warning">
                The mapped areas fall on different sides of a housing size cutoff. Check the survey plan.
              </p>
            )}
          </div>
        )}
        {parcelMap && parcelMap.status !== 'found' && (
          <p>
            <SourceLink link={PARCEL_MAP} /> ·{' '}
            {
              {
                'no-match': 'No active PID match',
                ambiguous: 'Multiple active matches',
                unavailable: 'Area data unavailable',
              }[parcelMap.status]
            }
            .
          </p>
        )}
        {housing.areaNote && <p className="text-warning">{housing.areaNote}</p>}
        {!!housing.subdivision.length && (
          <div className="space-y-1 border-t pt-2">
            <p className="font-medium">Minimum area for newly subdivided lots</p>
            <ul className="list-disc space-y-1 pl-4">
              {housing.subdivision.map(({ code, minimum, review, link }) => (
                <li key={code}>
                  <p>
                    {code} · {minimum}. <SourceLink link={link} />
                  </p>
                  {review && <p className="text-warning">{review}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <ScheduleKReview value={parcel.scheduleK} parcelArea={parcel.parcelArea} active={active} onShow={onShow} />
        {housing.scheduleKOutsideUrban && (
          <InlineAlert tone="warning" title="Schedule K and OCP boundary differ">
            <p>
              Schedule K shows mapped eligibility fill here. The current OCP urban containment layer shows no overlap.
              Verify each boundary for the provision that uses it.
            </p>
            <SourceLink link={OVERLAYS.find(({ id }) => id === URBAN_CONTAINMENT_ID)!.bylaw} /> ·{' '}
            <SourceLink link={source.cityConditions} /> · <SourceLink link={source.act} />
          </InlineAlert>
        )}
        {parcel.utilityEvidence && <ServicingEvidence evidence={parcel.utilityEvidence} />}
        <ul className="list-disc space-y-1 pl-4">
          <li>
            Confirm registered lot area and any heritage protection. <SourceLink link={source.cityConditions} /> ·{' '}
            <SourceLink link={HERITAGE_REGISTER} />
            {heritage && (
              <p className="text-warning">
                This PID appears in the City’s historical heritage layer. Confirm the protected footprint and current
                status. <SourceLink link={heritage.historical} />
                {heritage.designation && (
                  <>
                    {' '}
                    · {heritage.designation.description}. <SourceLink link={heritage.designation.link} />
                  </>
                )}
              </p>
            )}
          </li>
          <li>
            The six-unit rule requires an otherwise eligible parcel of at least 281 m² with some part within 400 m of a
            prescribed stop.{' '}
            {housing.transitSizeMet
              ? 'The mapped area meets the size screen.'
              : 'The mapped area falls below the size screen.'}{' '}
            The Prince George GTFS audit found {SIX_UNIT_TRANSIT_AUDIT.qualifyingStops} qualifying stops for the tested
            schedules. Confirm any formal transit-oriented area designation separately.
            {housing.transitOrientedCue && ' The OCP land-use layer shows a transit-oriented designation here.'}{' '}
            <SourceLink link={source.regulation} /> · <SourceLink link={source.cityTransit} />
            {Math.round(parcel.parcelArea) === 281 && (
              <p className="text-warning">
                Confirm the registered area. The Act and regulation include exactly 281 m². The manual’s Table 1 says
                greater than 281 m². <SourceLink link={source.act} /> · <SourceLink link={source.manualSixUnits} />
              </p>
            )}
          </li>
          {!!housing.permitAreas.length && (
            <li>
              Mapped development-permit areas · {housing.permitAreas.join(', ')}. A hazard exemption requires the
              conditions and professional certification in the regulation. <SourceLink link={source.manualPermits} /> ·{' '}
              <SourceLink link={source.regulationExemptions} />
            </li>
          )}
          <li>
            Check the City’s parking siting provision and the statutory rule barring residential parking or loading
            requirements for units covered by the six-unit provision. <SourceLink link={source.cityParking} /> ·{' '}
            <SourceLink link={source.actParking} />
          </li>
          <li>
            Part 4 recommends site standards. At exactly 280 m², the regulation gives three units, while Part 4 says
            four. <SourceLink link={source.manualSites} />
          </li>
        </ul>
        <p>
          Section 481.3(3) also sets a separate secondary suite or accessory dwelling requirement in restricted
          single-family zones. <SourceLink link={source.act} /> · <SourceLink link={source.actExemptions} />
        </p>
        <p>
          <SourceLink link={source.manual} /> · <SourceLink link={source.manualGis} /> ·{' '}
          <SourceLink link={source.manualServicing} />
        </p>
      </div>
    </details>
  )
}

function OverlayRow({
  item,
  source,
  active,
  onShow,
}: {
  item: OverlayResult
  source: OverlaySource
  active: boolean
  onShow: (id: string) => void
}) {
  const status = statuses[item.status]
  return (
    <li className="space-y-1 rounded-md border bg-background p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{source.label}</span>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {!!item.labels.length && (
        <ul className="text-muted-foreground">
          {item.labels.map(({ name, squareMetres }) => {
            const provision = source.id === 'zoning' ? zoneProvision(name) : undefined
            return (
              <li key={name}>
                {name} · {areaFormat.format(squareMetres)} m²
                {provision && (
                  <>
                    {' '}
                    · <SourceLink link={provision} />
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!item.labels.length && item.squareMetres !== null && item.squareMetres > 0.01 && (
        <p className="text-muted-foreground">{areaFormat.format(item.squareMetres)} m² mapped overlap</p>
      )}
      {item.notes.map((note) => (
        <p className="text-warning" key={note}>
          {note}
        </p>
      ))}
      <ul className="space-y-1">
        {[source.bylaw, ...(source.also ?? []), ...(item.links ?? [])].map((link) => (
          <li key={link.url}>
            <SourceLink link={link} />
          </li>
        ))}
      </ul>
      {item.geometry && item.squareMetres !== null && item.squareMetres > 0.01 && (
        <Button type="button" size="sm" variant="outline" aria-pressed={active} onClick={() => onShow(item.id)}>
          {active ? 'Hide overlap' : 'Show overlap on map'}
        </Button>
      )}
    </li>
  )
}
