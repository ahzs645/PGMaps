import { useMemo, useState } from 'react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TilePane } from '@/components/ui/tiled-workspace'
import { cleanText, formatValue } from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type { BcerOperatorDetail, BcerWell } from '@/lib/bcer/types'
import { RankedChart } from './charts'
import type { BcerNav } from './nav'
import {
  Profile,
  ProfileView,
  RANKING_ROWS,
  type IndexItem,
  type ProfileLayout,
  type ProfileRecord,
} from './ProfileParts'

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
        .slice(0, RANKING_ROWS)
        .map((item) => ({
          key: item.key,
          label: item.subtitle ?? item.title,
          value: rank === 'gas' ? item.gas : item.wells,
        })),
    [items, rank],
  )
  const open = (key: string) => nav.operator(Number(key))
  return (
    <ProfileView
      kind="operator"
      items={items}
      loading={wellsLoading}
      selectedKey={operatorId == null ? null : String(operatorId)}
      onSelect={open}
      ranking={
        <TilePane
          title="Top operators"
          loading={wellsLoading}
          help="Pick a bar or a table row to open an operator’s profile."
          actions={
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
          {() => (
            <RankedChart
              height="fill"
              data={top}
              color={rank === 'gas' ? '#10b981' : '#06b6d4'}
              unit={rank === 'gas' ? '000 m³' : 'wells'}
              label="Top operators"
              onSelect={open}
            />
          )}
        </TilePane>
      }
    >
      {(layout) =>
        operatorId != null && <OperatorProfile key={operatorId} operatorId={operatorId} nav={nav} layout={layout} />
      }
    </ProfileView>
  )
}

function OperatorProfile({ operatorId, nav, layout }: { operatorId: number; nav: BcerNav; layout: ProfileLayout }) {
  const detail = useBcerResource(`operator-${operatorId}`, () =>
    loadBcer<BcerOperatorDetail>(`operators/${operatorId}`),
  )
  const read = ({
    summary,
    wells,
    areaBreakdown,
    formationBreakdown,
    orientationBreakdown,
  }: BcerOperatorDetail): ProfileRecord => {
    const areaCodes = new Map(wells.map((well) => [cleanText(well.areaDesc), well.areaCode]))
    const formationCodes = new Map(wells.map((well) => [cleanText(well.formDesc), well.formCode]))
    const abbr = summary.operatorAbbr?.trim()
    return {
      eyebrow: `Operator ${summary.operatorId}${abbr ? ` · ${abbr}` : ''}`,
      name: summary.operator,
      figures: [
        { label: 'Wells', value: formatValue(summary.wellCount, 0) },
        { label: 'Horizontal', value: formatValue(summary.horizontalCount, 0) },
        { label: 'Vertical', value: formatValue(summary.verticalCount, 0) },
        { label: '3-yr gas (000 m³)', value: formatValue(summary.totalGas3Yr, 0) },
        { label: '5-yr gas (000 m³)', value: formatValue(summary.totalGas5Yr, 0) },
      ],
      leads: [
        { label: 'Top area', value: summary.topArea },
        { label: 'Top formation', value: summary.topFormation },
      ],
      leaders: {
        data: areaBreakdown.map((item) => ({ key: item.areaDesc, label: item.areaDesc, value: item.count })),
        color: '#06b6d4',
        label: 'Operator wells by area',
        opens: 'area',
        onSelect: (key) => {
          const code = areaCodes.get(cleanText(key))
          if (code != null) nav.area(code)
        },
      },
      breakdown: {
        data: formationBreakdown.map((item) => ({ key: item.formDesc, label: item.formDesc, value: item.count })),
        color: '#10b981',
        label: 'Operator wells by formation',
        opens: 'formation',
        onSelect: (key) => {
          const code = formationCodes.get(cleanText(key))
          if (code != null) nav.formation(code)
        },
      },
      orientation: { data: orientationBreakdown, label: 'Operator wells by orientation' },
      wells,
      fileName: `bcer-operator-${operatorId}-wells`,
    }
  }
  return (
    <Profile
      kind="operator"
      resource={detail}
      read={read}
      label={(record) => `Operator ${record.name}`}
      onClose={() => nav.operator(null)}
      layout={layout}
      nav={nav}
    />
  )
}
