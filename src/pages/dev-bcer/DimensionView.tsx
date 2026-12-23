import { useMemo } from 'react'
import { TilePane } from '@/components/ui/tiled-workspace'
import { GAS_UNIT_LABELS, cleanText, convertGas, formatValue } from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type { BcerDimensionDetail, BcerDimensionIndex, BcerDimensionKind, BcerGasUnit } from '@/lib/bcer/types'
import { RankedChart } from './charts'
import { GasUnitField } from './DashboardView'
import type { BcerNav } from './nav'
import { LoadFailed, Profile, ProfileView, RANKING_ROWS, type ProfileLayout, type ProfileRecord } from './ProfileParts'
import { PROFILE_WORDS } from './profileWorkspace'

const FOLDERS: Record<BcerDimensionKind, string> = { area: 'areas', formation: 'formations' }

/** Areas or formations: the BCER code list beside one code's profile. */
export function DimensionView({
  kind,
  code,
  nav,
  unit,
  onUnitChange,
}: {
  kind: BcerDimensionKind
  code: number | null
  nav: BcerNav
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
}) {
  const words = PROFILE_WORDS[kind]
  const index = useBcerResource(`${kind}-index`, () => loadBcer<BcerDimensionIndex>(`${FOLDERS[kind]}/index`))
  const items = useMemo(
    () =>
      (index.data?.items ?? []).map((item) => ({
        key: String(item.code),
        title: cleanText(item.desc) || `Code ${item.code}`,
        wells: item.wellCount,
        gas: item.totalGas3Yr,
      })),
    [index.data],
  )
  const top = useMemo(
    () =>
      [...items]
        .sort((a, b) => b.wells - a.wells)
        .slice(0, RANKING_ROWS)
        .map((item) => ({ key: item.key, label: item.title, value: item.wells })),
    [items],
  )
  const open = (key: string) => (kind === 'area' ? nav.area(Number(key)) : nav.formation(Number(key)))

  return (
    <ProfileView
      kind={kind}
      items={items}
      loading={index.loading}
      failed={index.error ? <LoadFailed message={index.error} retry={index.retry} /> : undefined}
      selectedKey={code == null ? null : String(code)}
      onSelect={open}
      actions={<GasUnitField unit={unit} onChange={onUnitChange} />}
      ranking={
        <TilePane
          title={`Largest ${words.many} by well count`}
          loading={index.loading}
          help={`Pick a bar or a table row to see wells, operators, ${kind === 'area' ? 'formations' : 'areas'} and production by fiscal year.`}
        >
          {() => (
            <RankedChart
              height="fill"
              data={top}
              color={kind === 'area' ? '#06b6d4' : '#10b981'}
              unit="wells"
              label={`Largest ${words.many}`}
              onSelect={open}
            />
          )}
        </TilePane>
      }
    >
      {(layout) =>
        code != null && (
          <DimensionProfile key={`${kind}-${code}`} kind={kind} code={code} nav={nav} unit={unit} layout={layout} />
        )
      }
    </ProfileView>
  )
}

function DimensionProfile({
  kind,
  code,
  nav,
  unit,
  layout,
}: {
  kind: BcerDimensionKind
  code: number
  nav: BcerNav
  unit: BcerGasUnit
  layout: ProfileLayout
}) {
  const words = PROFILE_WORDS[kind]
  const detail = useBcerResource(`${kind}-${code}`, () => loadBcer<BcerDimensionDetail>(`${FOLDERS[kind]}/${code}`))
  const gasLabel = GAS_UNIT_LABELS[unit]
  const read = ({
    summary,
    wells,
    operatorBreakdown,
    crossBreakdown,
    orientationBreakdown,
    fiscalYearProduction,
  }: BcerDimensionDetail): ProfileRecord => {
    const crossCodes = new Map(
      wells.map((well) =>
        kind === 'area' ? [cleanText(well.formDesc), well.formCode] : [cleanText(well.areaDesc), well.areaCode],
      ),
    )
    const gas = (value: number) => formatValue(convertGas(value, unit), 0)
    return {
      eyebrow: `${kind === 'area' ? 'Area' : 'Formation'} code ${summary.code}`,
      name: summary.desc,
      figures: [
        { label: 'Wells', value: formatValue(summary.wellCount, 0) },
        { label: 'Horizontal', value: formatValue(summary.horizontalCount, 0) },
        { label: 'Vertical', value: formatValue(summary.verticalCount, 0) },
        { label: 'Operators', value: formatValue(summary.operatorCount, 0) },
        { label: `3-yr gas (${gasLabel})`, value: gas(summary.totalGas3Yr) },
        { label: `5-yr gas (${gasLabel})`, value: gas(summary.totalGas5Yr) },
      ],
      leads: [
        { label: 'Top operator', value: summary.topOperator },
        { label: kind === 'area' ? 'Top formation' : 'Top area', value: summary.topCross },
      ],
      gas: {
        data: fiscalYearProduction.map((point) => ({ label: point.label, value: convertGas(point.value, unit) })),
        unit: gasLabel,
        label: `Gas by fiscal year for ${summary.desc}`,
      },
      leaders: {
        data: operatorBreakdown.map((item) => ({
          key: String(item.operatorId),
          label: item.operator,
          value: item.count,
        })),
        color: '#06b6d4',
        label: 'Top operators by wells',
        opens: 'operator',
        onSelect: (key) => nav.operator(Number(key)),
      },
      breakdown: {
        data: crossBreakdown.map((item) => ({ key: item.desc, label: item.desc, value: item.count })),
        color: '#10b981',
        label: words.breakdown,
        opens: kind === 'area' ? 'formation' : 'area',
        onSelect: (key) => {
          const next = crossCodes.get(cleanText(key))
          if (next == null) return
          if (kind === 'area') nav.formation(next)
          else nav.area(next)
        },
      },
      orientation: { data: orientationBreakdown, label: 'Wells by orientation' },
      wells,
      fileName: `bcer-${kind}-${code}-wells`,
    }
  }
  return (
    <Profile
      kind={kind}
      resource={detail}
      read={read}
      label={(record) => `${words.one} ${record.name}`}
      onClose={() => (kind === 'area' ? nav.area(null) : nav.formation(null))}
      layout={layout}
      nav={nav}
    />
  )
}
