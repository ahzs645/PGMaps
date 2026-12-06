import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { cleanText, formatValue } from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type { BcerOperatorDetail, BcerWell } from '@/lib/bcer/types'
import { Panel, RankedChart } from './charts'
import type { BcerNav } from './nav'
import { ProfileIndex, ProfileWells, type IndexItem } from './ProfileParts'

/** Every operator in the well index, with its wells and 3-yr gas. */
function operatorIndex(wells: readonly BcerWell[]): IndexItem[] {
  const grouped = new Map<number, IndexItem>()
  for (const well of wells) {
    if (well.operatorId == null) continue
    const item = grouped.get(well.operatorId) ?? {
      key: String(well.operatorId),
      title: cleanText(well.operator) || `Operator ${well.operatorId}`,
      subtitle: cleanText(well.operatorAbbr) || undefined,
      wells: 0,
      gas: 0,
    }
    item.wells += 1
    item.gas += well.gasProd3Yr
    grouped.set(well.operatorId, item)
  }
  return [...grouped.values()]
}

export function OperatorsView({
  wells,
  wellsLoading,
  operatorId,
  nav,
}: {
  wells: readonly BcerWell[]
  wellsLoading: boolean
  operatorId: number | null
  nav: BcerNav
}) {
  const items = useMemo(() => operatorIndex(wells), [wells])
  const [rank, setRank] = useState<'wells' | 'gas'>('wells')
  const top = useMemo(
    () =>
      [...items]
        .sort((a, b) => (rank === 'gas' ? b.gas - a.gas : b.wells - a.wells))
        .slice(0, 15)
        .map((item) => ({
          key: item.key,
          label: item.subtitle ?? item.title,
          value: rank === 'gas' ? item.gas : item.wells,
        })),
    [items, rank],
  )
  return (
    <div className="grid items-start gap-3 p-3 lg:grid-cols-[clamp(320px,30vw,440px)_minmax(0,1fr)]">
      <ProfileIndex
        items={items}
        selectedKey={operatorId == null ? null : String(operatorId)}
        onSelect={(key) => nav.operator(Number(key))}
        noun={['operator', 'operators']}
        loading={wellsLoading}
        header={<h2 className="text-base font-semibold">Operators</h2>}
      />
      {operatorId != null ? (
        <OperatorProfile key={operatorId} operatorId={operatorId} nav={nav} />
      ) : (
        <Panel
          title="Top operators"
          aside={
            <SegmentedControl
              label="Rank operators by"
              size="sm"
              fullWidth={false}
              value={rank}
              onChange={setRank}
              options={[
                { value: 'wells', label: 'Wells' },
                { value: 'gas', label: '3-yr gas' },
              ]}
            />
          }
        >
          <RankedChart
            data={top}
            color={rank === 'gas' ? '#10b981' : '#06b6d4'}
            unit={rank === 'gas' ? '000 m³' : 'wells'}
            label="Top operators"
            onSelect={(key) => nav.operator(Number(key))}
          />
          <EmptyHint>Pick an operator, here or in the list, to open its profile.</EmptyHint>
        </Panel>
      )}
    </div>
  )
}

function OperatorProfile({ operatorId, nav }: { operatorId: number; nav: BcerNav }) {
  const detail = useBcerResource(`operator-${operatorId}`, () =>
    loadBcer<BcerOperatorDetail>(`operators/${operatorId}`),
  )
  if (detail.loading) return <ListState loading />
  if (detail.error || !detail.data)
    return (
      <InlineAlert tone="error" title="Operator profile unavailable">
        {detail.error ?? 'No profile for this operator.'}
        <Button variant="outline" size="sm" className="ml-2" onClick={detail.retry}>
          Retry
        </Button>
      </InlineAlert>
    )
  const { summary, wells, areaBreakdown, formationBreakdown, orientationBreakdown } = detail.data
  const areaCodes = new Map(wells.map((well) => [cleanText(well.areaDesc), well.areaCode]))
  const formationCodes = new Map(wells.map((well) => [cleanText(well.formDesc), well.formCode]))
  return (
    <article aria-label={`Operator ${summary.operator}`} className="min-w-0 space-y-3">
      <header className="rounded-xl border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          Operator {summary.operatorId}
          {summary.operatorAbbr?.trim() ? ` · ${summary.operatorAbbr.trim()}` : ''}
        </p>
        <h2 className="mt-0.5 text-xl font-semibold">{summary.operator}</h2>
        <StatGroup
          className="mt-3"
          variant="tiles"
          size="sm"
          items={[
            { label: 'Wells', value: formatValue(summary.wellCount, 0) },
            { label: 'Horizontal', value: formatValue(summary.horizontalCount, 0) },
            { label: 'Vertical', value: formatValue(summary.verticalCount, 0) },
            { label: '3-yr gas (000 m³)', value: formatValue(summary.totalGas3Yr, 0) },
            { label: '5-yr gas (000 m³)', value: formatValue(summary.totalGas5Yr, 0) },
            { label: 'Top area', value: summary.topArea ?? '—', compact: true },
            { label: 'Top formation', value: summary.topFormation ?? '—', compact: true },
          ]}
        />
      </header>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Wells by area" aside="Pick a bar to open the area">
          <RankedChart
            data={areaBreakdown
              .slice(0, 12)
              .map((item) => ({ key: item.areaDesc, label: item.areaDesc, value: item.count }))}
            color="#06b6d4"
            unit="wells"
            label="Operator wells by area"
            onSelect={(key) => {
              const code = areaCodes.get(cleanText(key))
              if (code != null) nav.area(code)
            }}
          />
        </Panel>
        <Panel title="Wells by formation" aside="Pick a bar to open the formation">
          <RankedChart
            data={formationBreakdown
              .slice(0, 12)
              .map((item) => ({ key: item.formDesc, label: item.formDesc, value: item.count }))}
            color="#10b981"
            unit="wells"
            label="Operator wells by formation"
            onSelect={(key) => {
              const code = formationCodes.get(cleanText(key))
              if (code != null) nav.formation(code)
            }}
          />
        </Panel>
        <Panel title="Orientation">
          <RankedChart
            data={orientationBreakdown.map((item) => ({
              key: item.orientation,
              label: item.orientation,
              value: item.count,
              color: item.orientation.startsWith('H') ? '#f97316' : '#2563eb',
            }))}
            color="#f97316"
            unit="wells"
            label="Operator wells by orientation"
          />
        </Panel>
        <Panel title="Wells" aside="Highest 3-yr gas first">
          <ProfileWells wells={wells} nav={nav} fileName={`bcer-operator-${operatorId}-wells`} />
        </Panel>
      </div>
    </article>
  )
}
