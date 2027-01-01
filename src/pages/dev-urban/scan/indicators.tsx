import { type BuildingSummary, type BuildingUseSummary } from '@pgmaps/geo-toolkit/planning'
import { NumberField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { StatGroup } from '@/components/ui/stat-group'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { formatLength, formatNumber, formatPercent } from '@/lib/format'
import type { GroundResult } from '../ground'
import type { SelectBuilding, StudyBuilding } from '../types'
import {
  ACCESS_SOURCES,
  farthestDistance,
  homeCapacity,
  recordsPerHectare,
  streetKmPerKm2,
  supportedFloorArea,
  withinRadius,
  type ScanContext,
  type AccessDistances,
} from './analysis'

interface BuildingSelection {
  buildings: StudyBuilding[]
  selectedId: string | null
  onSelect: SelectBuilding
}

function pickHighest(
  { buildings, selectedId, onSelect }: BuildingSelection,
  metric: (b: StudyBuilding) => number | null,
) {
  let highest: StudyBuilding | undefined
  let maximum = -Infinity
  for (const building of buildings) {
    const value = metric(building)
    if (value != null && value > maximum) {
      highest = building
      maximum = value
    }
  }
  if (!highest) return {}
  const id = highest.id
  const pressed = selectedId === id
  return {
    onToggle: () => onSelect(pressed ? null : id, true),
    pressed,
    note: <span className="[overflow-wrap:anywhere]">{highest.name}</span>,
  }
}

const number = (n: number | null, digits = 1) => formatNumber(n, { maximumFractionDigits: digits, fallback: '—' })
const length = (m: number | null) => (m == null ? '—' : formatLength(m) || '0 m')

export function FormIndicators({
  summary,
  areaM2,
  ...selection
}: BuildingSelection & { summary: BuildingSummary; areaM2: number }) {
  const largest = selection.buildings.reduce((value, building) => Math.max(value, building.footprintM2), 0)
  const years = selection.buildings.flatMap(({ year }) => (year == null ? [] : [year]))
  return (
    <>
      <StatGroup
        variant="tiles"
        size="sm"
        columns={2}
        items={[
          {
            label: 'Tallest',
            value: summary.maxHeightM === null ? '—' : `${number(summary.maxHeightM)} m`,
            ...pickHighest(selection, (building) => building.heightM),
            toggleLabel: 'Locate tallest building',
          },
          {
            label: 'Largest footprint',
            value: `${number(largest, 0)} m²`,
            ...pickHighest(selection, (building) => building.footprintM2),
            toggleLabel: 'Locate largest footprint',
          },
        ]}
      />
      <KeyValueRows
        rows={[
          { label: 'Records per hectare', value: number(recordsPerHectare(summary.count, areaM2), 2) },
          { label: 'Reported height', value: `${summary.heightCount} of ${summary.count}` },
          {
            label: 'Mean reported height',
            value: summary.meanHeightM == null ? '—' : `${number(summary.meanHeightM)} m`,
          },
          { label: 'Floors supplied / estimated', value: `${summary.knownFloors} / ${summary.estimatedFloors}` },
          { label: 'Area-weighted floors', value: number(summary.layers, 2) },
          years.length > 0 && { label: 'Years on record', value: `${Math.min(...years)}–${Math.max(...years)}` },
        ]}
      />
      <p className="text-muted-foreground">
        Choose a tile to locate its record. Tallest uses reported heights. Floor averages weight each usable record by
        its footprint.
        {years.length > 0 && ' Civic dates describe asset installation.'}
      </p>
    </>
  )
}

export function GroundIndicators({ result }: { result: GroundResult | undefined }) {
  if (!result) return <InlineAlert loading>Calculating ground coverage…</InlineAlert>
  if ('error' in result) return <InlineAlert tone="warning">{result.error}</InlineAlert>
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <p className="font-medium">Ground coverage</p>
      <KeyValueRows
        rows={[
          { label: 'Net coverage', value: formatPercent(result.netCoverage, { maximumFractionDigits: 2 }) },
          { label: 'Ground under footprints', value: `${number(result.coveredM2)} m²` },
          { label: 'Repeated footprint area', value: `${number(result.repeatedM2)} m²` },
          { label: 'Outside mapped footprints', value: `${number(result.uncoveredM2)} m²` },
        ]}
      />
      <p className="text-muted-foreground">
        Net coverage counts overlapping ground once. Repeated area is the extra footprint area in the comparison above.
        Land outside mapped footprints may include roads and unrecorded buildings.
      </p>
    </div>
  )
}

interface UseProps {
  summary: BuildingSummary
  grossM2PerHome: number | null
  onGrossM2PerHome(value: number | null): void
}

export function UseIndicators({ summary, grossM2PerHome, onGrossM2PerHome }: UseProps) {
  const groupRow = (group: BuildingUseSummary) => {
    const share = group.footprintM2 / summary.footprintM2
    const floor = supportedFloorArea(group)
    return (
      <div className="space-y-1 py-1.5">
        <div className="flex justify-between gap-2">
          <span className="break-words [overflow-wrap:anywhere]">
            {group.use ?? 'Unspecified'} · {number(group.count, 0)} {group.count === 1 ? 'building' : 'buildings'}
          </span>
          <span className="tabular-nums">{formatPercent(share)}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
        </div>
        <p className="text-muted-foreground">
          {number(group.footprintM2, 0)} m² footprint ·{' '}
          {floor == null ? 'Floor space unknown' : `${number(floor, 0)} m² floor space`}
        </p>
      </div>
    )
  }
  const homes = grossM2PerHome === null ? null : homeCapacity(summary, grossM2PerHome)
  return (
    <>
      <div>
        <div className="flex items-center gap-1 font-medium">
          Footprint share by ground-floor use
          <InfoTip label="How use counts work">
            A mixed building counts once in each use found on its floors. Only the ground floor contributes to the
            footprint share. Floor space includes every level assigned to that use.
          </InfoTip>
        </div>
        {summary.byUse.length > 50 ? (
          <VirtualResultList
            label="Use distribution"
            items={summary.byUse}
            getKey={(group) => JSON.stringify(group.use)}
            estimateSize={64}
          >
            {groupRow}
          </VirtualResultList>
        ) : (
          summary.byUse.map((group) => <div key={JSON.stringify(group.use)}>{groupRow(group)}</div>)
        )}
      </div>
      <KeyValueRows rows={[{ label: 'Floor area mix', value: number(summary.mix, 2) }]} />
      <p className="text-muted-foreground">
        A building can count in several uses. The mix score runs from 0 for one use to 1 for equal floor space across
        uses. It includes only floors with a known use.
      </p>
      <ToggleRow
        label="Estimate housing capacity"
        active={grossM2PerHome !== null}
        onClick={() => onGrossM2PerHome(grossM2PerHome === null ? 90 : null)}
      />
      {grossM2PerHome !== null && (
        <>
          <NumberField
            label="Gross area per home"
            value={grossM2PerHome}
            min={1}
            max={1_000}
            unit="m²"
            updateOn="commit"
            clampOn="commit"
            onValueChange={onGrossM2PerHome}
          />
          {homes == null ? (
            <InlineAlert>
              No usable residential floor area. In Site plan, assign Residential to a building or a range in Floor uses.
            </InlineAlert>
          ) : (
            <InlineAlert title={`${number(homes, 0)} potential homes`}>
              Residential floor area divided by gross area per home, rounded down. Residential floors in mixed buildings
              count. Floors labelled Mixed use or left unknown are excluded. Zoning and layout are unchecked.
            </InlineAlert>
          )}
        </>
      )}
    </>
  )
}

interface AccessProps extends BuildingSelection {
  metrics: ScanContext
  areaM2: number
  radiusM: number
  onRadius(value: number): void
  distances: AccessDistances | null
}

const accessLabels = {
  stops: { feature: 'Transit stop', closest: 'Closest stop', action: 'Locate footprint farthest from transit' },
  trees: { feature: 'Mapped tree', closest: 'Closest tree', action: 'Locate footprint farthest from a mapped tree' },
  parks: {
    feature: 'Park or open space',
    closest: 'Closest park or space',
    action: 'Locate footprint farthest from a park or open space',
  },
}

export function AccessIndicators({ metrics, areaM2, radiusM, onRadius, distances, ...selection }: AccessProps) {
  const { streetsM, cyclingM, trees, stops, parksM2 } = metrics
  const density = streetKmPerKm2(streetsM, areaM2)
  const rows = ACCESS_SOURCES.map((key) => {
    const source = distances?.[key]
    const farthest = farthestDistance(source)
    const selected = selection.selectedId ? source?.get(selection.selectedId) : null
    return {
      ...accessLabels[key],
      farthest,
      selected,
      count: source?.size ? `${withinRadius(source, radiusM)} of ${source.size}` : '—',
    }
  })
  const ready = rows.some((row) => row.farthest)
  return (
    <>
      <NumericRangeField
        label="Access radius"
        value={radiusM}
        min={100}
        max={1200}
        step={50}
        onChange={onRadius}
        unit="m"
        disabled={!ready}
      />
      {ready ? (
        <>
          <table className="w-full text-right tabular-nums" aria-label="Footprint proximity to mapped features">
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="pb-1 text-left font-medium">
                  Feature
                </th>
                <th scope="col" className="pb-1 font-medium">
                  In radius
                </th>
                <th scope="col" className="pb-1 font-medium">
                  Farthest
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ feature, count, action, farthest }) => (
                <tr key={feature} className="border-t border-border/70">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    {feature}
                  </th>
                  <td>{count}</td>
                  <td>
                    {farthest ? (
                      <TextButton
                        aria-label={action}
                        aria-pressed={selection.selectedId === farthest.id}
                        onClick={() =>
                          selection.onSelect(selection.selectedId === farthest.id ? null : farthest.id, true)
                        }
                      >
                        {length(farthest.metres)}
                      </TextButton>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.some((row) => row.selected) && (
            <KeyValueRows
              rows={rows.map(({ closest, selected }) => ({
                label: closest,
                value: selected ? `${selected.name} · ${length(selected.metres)}` : '—',
              }))}
            />
          )}
          <p className="text-muted-foreground">
            Counts use the centre of each full footprint’s bounds. Straight-line distances include features outside the
            site. Select a farthest distance to locate that footprint.
          </p>
          <p className="text-muted-foreground">
            Municipal tree records are incomplete. Park distance is zero inside mapped land and otherwise runs to the
            nearest boundary. Entrances and public access are unverified.
          </p>
        </>
      ) : (
        <InlineAlert>Proximity requires footprints and at least one mapped inventory.</InlineAlert>
      )}
      <KeyValueRows
        variant="divided"
        rows={[
          { label: 'Streets and paths', value: length(streetsM) },
          {
            label: 'Network density',
            value: density == null ? '—' : `${number(density)} km/km²`,
          },
          { label: 'Cycle network', value: length(cyclingM) },
          { label: 'Stops in site', value: number(stops) },
          { label: 'Mapped trees', value: number(trees) },
          { label: 'Parks and open space', value: parksM2 == null ? '—' : `${number(parksM2, 0)} m²` },
        ]}
      />
      <p className="text-muted-foreground">
        Prince George inventories cover mapped features only. Lengths and park areas are clipped to the site. Park
        totals include undeveloped land and overlaps. Dashes indicate missing inputs. Open Travel access for route
        estimates or Nearby services for destinations and transit.
      </p>
    </>
  )
}
