import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useMemo, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { BookOpen, MapPinned, Trees, ChartColumn, Layers, Flame } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { failureText, settledSuccess } from '@/lib/state/results'
import { landscapeArchiveAtom } from '../state/landscapeArchive'
import { entryOf, shapeOf, type Plan } from '../plan'
import { EXCLUDED_KINDS, EXCLUDED_LABELS } from '../oldForest/landBase'
import { boardAvailable, landscapeOn } from './landscapeArchive'
import type { HistoryEntry } from './history'
import { EvidencePanel } from './EvidencePanel'

type Props = { plan: Plan; entry: HistoryEntry; save: (item: HistoryEntry) => void }
type Located = Extract<ReturnType<typeof landscapeOn>, { kind: 'located' }>
type Hit = Located['hits'][number]
const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })
const area = (v: number) => number.format(v) + ' ha'
const percent = (n: number) => number.format(n) + '%'
const bins = ['< 50 ha', '51–100 ha', '101–1,000 ha', '> 1,000 ha', 'Unclassified']
const unavailable = {
  'no-map': 'The stored Prince George boundary was unavailable on this date.',
  'no-edition': 'No inventory or published figures were available in this archive by this event.',
  'late-footprint': 'This footprint reference cannot be used on the event date. Supply an earlier dated map.',
  outside: 'No cell centres fall inside the Prince George order map. Check boundary overlaps separately.',
  'too-small': 'The footprint contains no 25 m cell centres. Check it against the original boundary.',
}

function Footprint({ entry, save }: Pick<Props, 'entry' | 'save'>) {
  const [open, setOpen] = useState(false)
  const record = entry.footprintRecord
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-48 break-words">
          {record ? (
            <>
              Footprint reference · {record.available} · {record.source}
            </>
          ) : (
            <>
              <strong>Location only.</strong> Confirm this shape matches the map available at this event.
            </>
          )}
        </p>
        <Button size="sm" type="button" variant="outline" onClick={() => setOpen(!open)}>
          {open ? 'Cancel' : record ? 'Edit map reference' : 'Add map reference'}
        </Button>
      </div>
      {open && (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            save({
              ...entry,
              footprintRecord: {
                available: String(data.get('available')),
                source: String(data.get('reference')).trim(),
              },
            })
            setOpen(false)
          }}
        >
          <FormField label="Footprint available on">
            <input
              type="date"
              name="available"
              max={entry.review.date}
              required
              className={FORM_INPUT_CLASS}
              defaultValue={record?.available}
            />
          </FormField>
          <FormField label="Map and revision for this shape">
            <input
              type="text"
              name="reference"
              required
              pattern=".*\S.*"
              maxLength={2000}
              className={FORM_INPUT_CLASS}
              defaultValue={record?.source}
            />
          </FormField>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button size="sm" type="submit">
              Save map reference
            </Button>
            {record && (
              <Button
                size="sm"
                type="button"
                variant="outline"
                onClick={() => {
                  save({ ...entry, footprintRecord: undefined })
                  setOpen(false)
                }}
              >
                Remove reference
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  )
}

function Meter({ name, value, max }: { name: string; value: number; max: number }) {
  const share = (100 * value) / max
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap justify-between gap-x-2">
        <span>{name}</span>
        <span className="tabular-nums">
          {area(value)} · <strong>{percent(share)}</strong>
        </span>
      </div>
      <div aria-hidden className="h-1.5 rounded-full bg-muted-foreground/15">
        <div className="h-full rounded-full bg-chart-2" style={{ width: share + '%' }} />
      </div>
    </div>
  )
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

function Categories({ excluded }: { excluded: number[] }) {
  return (
    <dl className="space-y-1">
      {excluded.map(
        (value, i) =>
          value > 0 && (
            <div key={i} className="flex flex-wrap justify-between gap-x-2">
              <dt>{EXCLUDED_LABELS[EXCLUDED_KINDS[i]]}</dt>
              <dd className="font-medium tabular-nums">{area(value)}</dd>
            </div>
          ),
      )}
    </dl>
  )
}

function LandCoverage({ land }: { land: NonNullable<Located['land']> }) {
  const overlap = sum(land.excluded)
  const partial = land.source === 'agreements'
  return (
    <div className="space-y-1 rounded-lg border border-info-border bg-info-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="flex items-center gap-2 font-semibold text-info-foreground">
          <Layers className="size-4 shrink-0" />
          {partial ? 'Parcels and tree farm licences' : 'Ownership and licences'}
        </span>
        {!partial && <span>As of {land.observed}</span>}
      </div>
      <p>
        {partial ? (
          <>
            ParcelMap BC · {land.parcels?.observed} <br />
            Tree farm agreements · {land.observed}
            <br />
            Partial ownership coverage. Woodlots and community forests are unchecked.
          </>
        ) : (
          'Checks non-provincial land, tree farm licences, woodlots and community forests.'
        )}
      </p>
      {overlap ? (
        <div className="space-y-1 rounded-md border border-warning-border bg-warning-surface p-2 text-warning-foreground">
          <strong>
            {overlap === land.sampled
              ? 'All sampled cells overlap mapped exclusions.'
              : area(overlap) + ' overlaps mapped exclusions (' + area(land.sampled) + ' sampled).'}
          </strong>
          <Categories excluded={land.excluded} />
          <p>Check the boundary and legal scope before using the unit totals.</p>
        </div>
      ) : (
        <p>No overlap found on this footprint in the checked categories.</p>
      )}
      {land.unresolved > 0 && <p>{area(land.unresolved)} of the footprint has unknown ownership.</p>}
    </div>
  )
}

function Disturbance({ data }: { data: NonNullable<Located['disturbance']> }) {
  const fires = data.perimeters.filter((f) => f.ha > 0)
  const first = data.perimeters[0]?.year
  const last = data.perimeters.at(-1)?.year
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <Flame className="size-4 shrink-0 text-warning-foreground" />
        Fire and disturbance · footprint
      </h4>
      {fires.map((f) => (
        <p key={f.year} className="rounded-md bg-warning-surface px-2 py-1 text-warning-foreground">
          <strong>
            {area(f.ha)} inside a mapped {f.year} fire perimeter
          </strong>{' '}
          · eligible {f.available}
        </p>
      ))}
      {!first ? (
        <p>No dated fire perimeter map available.</p>
      ) : (
        !fires.length && <p>No overlap in the {first === last ? first : first + '–' + last} fire maps on file.</p>
      )}
      <dl className="space-y-1">
        {[
          ['Burn', data.burn],
          ['Other disturbance', data.other],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-2">
            <dt>Inventory · {label}</dt>
            <dd className="font-medium tabular-nums">{area(Number(value))}</dd>
          </div>
        ))}
      </dl>
      {data.severity.length ? (
        data.severity.map((f) => (
          <p key={f.year}>
            <strong>{f.year} burn severity</strong> · {area(f.high)} high, {area(f.medium)} medium, {area(f.low)} low
          </p>
        ))
      ) : (
        <p>No burn severity map available by this event.</p>
      )}
      <p className="text-foreground/75">
        Layers can overlap. A fire perimeter alone cannot establish stand loss or justify salvage.
      </p>
    </div>
  )
}

function DisturbanceSources({ data }: { data: NonNullable<Located['disturbance']> }) {
  return (
    <>
      <p>
        The inventory records the earliest non-logging event in each stand. Age supports {area(data.youngBurn)} of
        mapped burn and {area(data.youngOther)} of other disturbance on this footprint. Damage such as beetle attack
        alone leaves the estimate unchanged.
      </p>
      {data.perimeters.length > 0 && (
        <p>
          <a
            href="https://cwfis.cfs.nrcan.gc.ca/downloads/nbac/"
            target="_blank"
            rel="noreferrer"
            className="underline"
          >
            National Burned Area Composite
          </a>{' '}
          · Natural Resources Canada, Open Government Licence – Canada. Perimeters provide context only. Archived
          releases by fire year
        </p>
      )}
      {data.perimeters.map((p) => (
        <p key={p.year}>
          {p.year} · eligible {p.available}
        </p>
      ))}
      {data.severity.map((f) => (
        <p key={f.year}>
          <a
            className="underline"
            href={
              'https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/' +
              (f.year === 2023 ? 'Burn_Severity_Historic_2023/' : 'Burn_Severity_SameYear_2024/')
            }
            target="_blank"
            rel="noreferrer"
          >
            BC burn severity · {f.year}
          </a>{' '}
          · imagery through {f.observed}, eligible {f.available}. Only high severity on mapped forest is modelled as
          stand loss.
        </p>
      ))}
    </>
  )
}

function Deductions({
  kept,
  excluded,
  unresolved,
  stock,
}: {
  kept: number
  excluded: number[]
  unresolved: number
  stock?: Hit['stock']
}) {
  const removed = sum(excluded)
  if (!removed && !unresolved) return <p>No mapped exclusions in this total.</p>
  return (
    <EvidencePanel title={removed ? area(removed) + ' excluded' : 'Unknown ownership'}>
      <p>
        {area(kept + removed)} before exclusions · {area(kept)} retained
      </p>
      <Categories excluded={excluded} />
      {stock && (
        <p>
          Excluded area includes {area(stock.removedOld)} of old forest, of which {area(stock.removedInterior)} was
          interior.
        </p>
      )}
      {unresolved > 0 && <p>{area(unresolved)} with unknown ownership remains in the estimate.</p>}
    </EvidencePanel>
  )
}

type ScenarioProps = { hit: Hit; expanded: boolean }
function Stock({ hit, expanded }: ScenarioProps) {
  const { stock, old, unit, district } = hit
  const s = expanded && stock ? { ...stock, ...hit.effects?.stock } : stock
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-border p-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <Trees className="size-4 shrink-0 text-chart-2" />
        Old forest · {district} {unit || '· no mBEC'}
      </h4>
      {s && s.base > s.unknown ? (
        <>
          <p>
            Of {area(s.base)} treed management land · age {s.age}+
          </p>
          <Meter name="Old" value={s.old} max={s.base} />
          <Meter name="Old interior" value={s.interior} max={s.base} />
          {expanded && stock && (
            <p className="font-medium text-info-foreground">
              {stock.old === s.old && stock.interior === s.interior ? (
                'No change to old or interior forest.'
              ) : (
                <>
                  Compared with harvest only · {area(stock.old - s.old)} less old forest and{' '}
                  {area(stock.interior - s.interior)} less interior.
                </>
              )}
            </p>
          )}
          <p className="text-foreground/75">
            {area(s.unknown)} without age · {area(s.missing)} unmapped
          </p>
        </>
      ) : old && !s ? null : (
        <p>No usable treed inventory for this unit.</p>
      )}
      {s && <Deductions kept={s.base} excluded={s.excluded} unresolved={s.unresolved} stock={s} />}
      {old && (
        <p className="border-t border-border pt-2">
          <strong>Board · 2019</strong> &nbsp; {area(old.oldHa)} old · {area(old.interiorHa)} interior on{' '}
          {area(old.cflbHa)} Crown forest land base
        </p>
      )}
    </div>
  )
}

function Patches({ hit, expanded }: ScenarioProps) {
  const { young, ndu, district, missing } = hit
  const model = expanded ? hit.effects : undefined
  const { patches, excluded, unresolved } = model ?? hit
  const total = patches?.reduce((a, b) => a + b, 0) ?? 0
  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-border p-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <ChartColumn className="size-4 shrink-0 text-chart-2" />
        Young patches · {district}
      </h4>
      <p>{ndu}</p>
      {total && patches ? (
        <>
          <FigureMenu
            className="space-y-2"
            build={() =>
              plots.categories(
                'Young patches · ' + district,
                'Area',
                bins,
                [{ name: 'Young patches', values: patches }],
                true,
              )
            }
          >
            {patches.map((value, i) =>
              i === 4 && !value ? null : <Meter key={i} name={bins[i]} value={value} max={total} />,
            )}
          </FigureMenu>
          <p className="text-foreground/75">
            {area(total)} {model ? 'modelled young area' : 'dated harvest'} · {missing !== undefined && area(missing)}{' '}
            unmapped
          </p>
        </>
      ) : young && !patches ? null : (
        <p>No usable harvest distribution in the stored map.</p>
      )}
      {model && (
        <div className="rounded-md bg-info-surface p-2 text-info-foreground">
          <p className="font-semibold">{area(sum(model.added))} added across this unit</p>
          <p>Inventory burns · {area(model.added[0])}</p>
          <p>Other young stands · {area(model.added[1])}</p>
          {model.added[2] > 0 && <p>Additional high severity · {area(model.added[2])}</p>}
        </div>
      )}
      {excluded && <Deductions kept={total} excluded={excluded} unresolved={unresolved ?? 0} />}
      {young && (
        <p className="border-t border-border pt-2">
          <strong>Board · {young.year}</strong> &nbsp; {young.shares.map(percent).join(' · ')} by increasing size class.{' '}
          {young.method}.
        </p>
      )}
    </div>
  )
}

function UnitComparison({ result }: { result: Located }) {
  const { hits, disturbance } = result
  const [mode, setMode] = useState<'harvest' | 'disturbance'>('harvest')
  const expanded = mode === 'disturbance'
  return (
    <div className="space-y-3">
      {disturbance && (
        <>
          <h4 className="font-semibold">Compare whole reporting units</h4>
          <SegmentedControl<'harvest' | 'disturbance'>
            label="Landscape estimate"
            className="border border-info-border bg-info-surface [&>button]:min-h-11 [&>button]:whitespace-normal [&_button[aria-pressed=false]]:text-info-foreground"
            variant="solid"
            value={mode}
            onChange={setMode}
            options={[
              {
                value: 'harvest',
                label: 'Harvest only',
                activeClassName: 'bg-info font-semibold text-background shadow-sm',
              },
              {
                value: 'disturbance',
                label: 'With disturbance',
                activeClassName: 'bg-info font-semibold text-background shadow-sm',
              },
            ]}
          />
          <p aria-live="polite">
            {expanded ? (
              <>
                Scenario · adds age-supported disturbances
                {disturbance.severity.length ? ' and high-severity burns on forest' : ''}. Each cell counts once. Patch
                sizes are recalculated.
              </>
            ) : (
              'Uses dated harvest for young patches and inventory ages for old forest.'
            )}
          </p>
        </>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {hits
          .filter((h, i) => hits.findIndex((k) => k.district === h.district && k.unit === h.unit) === i)
          .map((h) => (
            <Stock key={h.district + h.unit} hit={h} expanded={expanded} />
          ))}
        {hits
          .filter((h, i) => hits.findIndex((k) => k.district === h.district && k.ndu === h.ndu) === i)
          .map((h) => (
            <Patches key={h.district + h.ndu} hit={h} expanded={expanded} />
          ))}
      </div>
    </div>
  )
}

export function ArchivePanel({ plan, entry, save }: Props) {
  const read = useAtomValue(landscapeArchiveAtom)
  const map = settledSuccess(read)
  const error = failureText(read, 'The archived map could not be read.')
  const block = plan.blocks.find((b) => b.id === entry.block)
  const geometry = block && shapeOf(block, entryOf(plan, entry.schedule, block.id)).geometry
  const date = entry.review.date
  const result = useMemo(
    () => map && geometry && landscapeOn(map, geometry, date, entry.footprintRecord),
    [date, map, geometry, entry.footprintRecord],
  )
  if (error) return <InlineAlert tone="warning">{error} You can still enter a dated analysis below.</InlineAlert>
  if (!result) return <p role="status">Reading archived landscape maps…</p>
  if (result.kind !== 'located')
    return (
      <div className="space-y-2 text-xs">
        <InlineAlert tone="info">{unavailable[result.kind]}</InlineAlert>
        {result.kind === 'late-footprint' && <Footprint entry={entry} save={save} />}
      </div>
    )
  const { hits, observed, available, outside, resolution, land } = result
  const year = observed?.slice(0, 4)
  const { district, ndu } = plan.area
  const differentArea = district && ndu && !hits.some((h) => h.district === district && h.ndu === ndu)
  return (
    <section
      data-testid="landscape-archive"
      className="min-w-0 space-y-3 rounded-xl border border-info-border bg-background p-3 text-xs leading-relaxed shadow-sm md:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-info-foreground">
          <MapPinned className="size-4" />
          Prince George · {year ? year + ' map estimate' : 'Published figures'}
        </h3>
        {available && (
          <span className="rounded-md bg-info-surface px-2 py-1 font-medium text-info-foreground">
            Inventory from {available}
          </span>
        )}
      </div>
      <Footprint entry={entry} save={save} />
      {land && <LandCoverage land={land} />}
      {result.disturbance && <Disturbance data={result.disturbance} />}
      {differentArea && (
        <InlineAlert tone="warning">
          The plan uses {district} · {ndu}. The mapped reporting unit differs. Check Area before comparing recorded
          figures.
        </InlineAlert>
      )}
      {(hits.length > 1 || outside > 0) && (
        <InlineAlert tone="warning">
          {hits.length} mapped {hits.length === 1 ? 'area' : 'areas'} intersect the footprint.{' '}
          {outside > 0 && 'Part falls outside the order map. '}Check each boundary. Totals cover whole units.
        </InlineAlert>
      )}
      <UnitComparison key={date} result={result} />
      <p>
        Latest eligible source in this archive at {date}. Use these estimates for screening only. The Board used a
        different land base and methods. These figures cannot establish a trend, compliance or conditions on the day.
      </p>
      <EvidencePanel icon={<BookOpen className="size-4 text-info" />} title="Sources and limits">
        {year && (
          <>
            <p>
              <a
                className="underline"
                href={'https://pub.data.gov.bc.ca/datasets/02dba161-fdb7-48ae-a4bb-bd6ef017c36d/' + year + '/'}
                target="_blank"
                rel="noreferrer"
              >
                BC Vegetation Resources Inventory · {year}
              </a>{' '}
              · rank 1. Observations bounded at {observed}. The cutoff follows both the catalogue listing and file
              modification. Changes since this edition are unknown.
            </p>
            {land && (
              <p>
                {land.source === 'agreements' ? (
                  <>
                    <a
                      className="underline"
                      href="https://catalogue.data.gov.bc.ca/dataset/7f07f3b5-0bd6-434c-9d44-dfe7a214ffc0"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Tree farm agreements
                    </a>{' '}
                    and amendments · the cutoff uses effective and update dates. Original publication and boundary
                    revisions are unconfirmed.{' '}
                    <a
                      className="underline"
                      href={
                        'https://web.archive.org/web/' +
                        land.parcels?.capture +
                        '/https://pub.data.gov.bc.ca/datasets/4cf233c2-f020-4f7a-9b87-1923252fbc24/pmbc_parcel_fabric_poly_svw.zip'
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      ParcelMap BC
                    </a>{' '}
                    · eligible {land.parcels?.available}. Only mapped active private, local government and federal
                    parcels are excluded. Unclassified or absent parcels may still be outside provincial Crown.
                  </>
                ) : (
                  <>
                    <a
                      className="underline"
                      href="https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Forest_Cover_Ownership/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      BC forest cover ownership
                    </a>{' '}
                    · one primary designation per cell. The cutoff uses the ministry file listing. For screening only.
                  </>
                )}{' '}
                Land cutoff {land.available}. Unit totals exclude mapped hectares after measuring interior and
                classifying whole patches. Verify changes since {land.observed}.
              </p>
            )}
            {result.disturbance && <DisturbanceSources data={result.disturbance} />}
            <p>
              Old forest uses treed forest management land. Interior excludes 200 m around mapped young or unaged edges
              and requires a 100 m core. Legal boundaries, corridors, reserves and disturbance corrections need separate
              records.
            </p>
            <p>
              Young patches use recorded harvest years {Number(year) - 20}–{year} and the five 2005 buffer stages.
              Missing dates and other disturbances may change the distribution. Unclassified area includes size gaps and
              clipped patches.
            </p>
          </>
        )}
        <p>
          <a
            className="underline"
            href="https://catalogue.data.gov.bc.ca/dataset/2c02040c-d7c5-4960-8d04-dea01d6d3e9f"
            target="_blank"
            rel="noreferrer"
          >
            Order Map 2
          </a>{' '}
          · {resolution} m cell centres can miss small or narrow overlaps. Verify the dated boundary and any amendments.
          Contains information licensed under the Open Government Licence – British Columbia.
        </p>
        {date >= boardAvailable && (
          <p>
            Forest Practices Board, FPB/IRC/235, appendices 1 and 4 · usable from {boardAvailable}. Published
            measurements are shown separately where available.
          </p>
        )}
      </EvidencePanel>
    </section>
  )
}
