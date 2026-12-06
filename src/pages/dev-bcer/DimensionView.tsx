import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { StatGroup } from '@/components/ui/stat-group'
import { GAS_UNIT_LABELS, cleanText, convertGas, formatValue } from '@/lib/bcer/data'
import { loadBcer, useBcerResource } from '@/lib/bcer/load'
import type { BcerDimensionDetail, BcerDimensionIndex, BcerDimensionKind, BcerGasUnit } from '@/lib/bcer/types'
import { ColumnChart, Panel, RankedChart } from './charts'
import type { BcerNav } from './nav'
import { ProfileIndex, ProfileWells } from './ProfileParts'

const WORDS: Record<BcerDimensionKind, { one: string; many: string; folder: string; cross: string }> = {
  area: { one: 'area', many: 'areas', folder: 'areas', cross: 'Formations in this area' },
  formation: { one: 'formation', many: 'formations', folder: 'formations', cross: 'Areas producing this formation' },
}

/** Areas or formations: the BCER code list beside one code's profile. */
export function DimensionView({
  kind,
  code,
  nav,
  unit,
}: {
  kind: BcerDimensionKind
  code: number | null
  nav: BcerNav
  unit: BcerGasUnit
}) {
  const words = WORDS[kind]
  const index = useBcerResource(`${kind}-index`, () => loadBcer<BcerDimensionIndex>(`${words.folder}/index`))
  const items = useMemo(
    () =>
      (index.data?.items ?? []).map((item) => ({
        key: String(item.code),
        title: cleanText(item.desc) || `Code ${item.code}`,
        subtitle: `Code ${item.code}`,
        wells: item.wellCount,
        gas: item.totalGas3Yr,
      })),
    [index.data],
  )
  const open = (next: number) => (kind === 'area' ? nav.area(next) : nav.formation(next))
  const title = words.many.charAt(0).toUpperCase() + words.many.slice(1)

  return (
    <div className="grid items-start gap-3 p-3 lg:grid-cols-[clamp(320px,30vw,440px)_minmax(0,1fr)]">
      <ProfileIndex
        items={items}
        selectedKey={code == null ? null : String(code)}
        onSelect={(key) => open(Number(key))}
        noun={[words.one, words.many]}
        loading={index.loading}
        header={
          <>
            <h2 className="text-base font-semibold">{title}</h2>
            {index.error && (
              <InlineAlert tone="error">
                {index.error}
                <Button variant="outline" size="sm" className="ml-2" onClick={index.retry}>
                  Retry
                </Button>
              </InlineAlert>
            )}
          </>
        }
      />
      {code != null ? (
        <DimensionProfile key={`${kind}-${code}`} kind={kind} code={code} nav={nav} unit={unit} />
      ) : (
        <Panel title={`Largest ${words.many} by well count`} aside={`Pick a bar to open the ${words.one}`}>
          <RankedChart
            data={[...items]
              .sort((a, b) => b.wells - a.wells)
              .slice(0, 15)
              .map((item) => ({ key: item.key, label: item.title, value: item.wells }))}
            color={kind === 'area' ? '#06b6d4' : '#10b981'}
            unit="wells"
            label={`Largest ${words.many}`}
            onSelect={(key) => open(Number(key))}
          />
          <EmptyHint>
            Pick an {words.one === 'area' ? 'area' : words.one} to see its wells, operators,{' '}
            {kind === 'area' ? 'formations' : 'areas'} and production by fiscal year.
          </EmptyHint>
        </Panel>
      )}
    </div>
  )
}

function DimensionProfile({
  kind,
  code,
  nav,
  unit,
}: {
  kind: BcerDimensionKind
  code: number
  nav: BcerNav
  unit: BcerGasUnit
}) {
  const words = WORDS[kind]
  const detail = useBcerResource(`${kind}-${code}`, () => loadBcer<BcerDimensionDetail>(`${words.folder}/${code}`))
  if (detail.loading) return <ListState loading />
  if (detail.error || !detail.data)
    return (
      <InlineAlert tone="error" title={`No profile for this ${words.one}`}>
        {detail.error ?? 'The export has no file for this code.'}
        <Button variant="outline" size="sm" className="ml-2" onClick={detail.retry}>
          Retry
        </Button>
      </InlineAlert>
    )
  const { summary, wells, operatorBreakdown, crossBreakdown, orientationBreakdown, fiscalYearProduction } = detail.data
  const gasLabel = GAS_UNIT_LABELS[unit]
  const crossCodes = new Map(
    wells.map((well) =>
      kind === 'area' ? [cleanText(well.formDesc), well.formCode] : [cleanText(well.areaDesc), well.areaCode],
    ),
  )
  return (
    <article aria-label={`${words.one} ${summary.desc}`} className="min-w-0 space-y-3">
      <header className="rounded-xl border bg-card p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          {words.one} · code {summary.code}
        </p>
        <h2 className="mt-0.5 text-xl font-semibold">{summary.desc}</h2>
        <StatGroup
          className="mt-3"
          variant="tiles"
          size="sm"
          items={[
            { label: 'Wells', value: formatValue(summary.wellCount, 0) },
            { label: 'Horizontal', value: formatValue(summary.horizontalCount, 0) },
            { label: 'Vertical', value: formatValue(summary.verticalCount, 0) },
            { label: 'Operators', value: formatValue(summary.operatorCount, 0) },
            { label: '3-yr gas (000 m³)', value: formatValue(summary.totalGas3Yr, 0) },
            { label: '5-yr gas (000 m³)', value: formatValue(summary.totalGas5Yr, 0) },
            { label: 'Top operator', value: summary.topOperator ?? '—', compact: true },
            { label: kind === 'area' ? 'Top formation' : 'Top area', value: summary.topCross ?? '—', compact: true },
          ]}
        />
      </header>
      <Panel title="Gas by fiscal year" aside={gasLabel}>
        {fiscalYearProduction.length ? (
          <ColumnChart
            data={fiscalYearProduction.map((point) => ({ label: point.label, value: convertGas(point.value, unit) }))}
            color="#0ea5e9"
            unit={gasLabel}
            label={`Gas by fiscal year for ${summary.desc}`}
            angle={35}
          />
        ) : (
          <EmptyHint>No fiscal-year production.</EmptyHint>
        )}
      </Panel>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Top operators" aside="Pick a bar to open the operator">
          <RankedChart
            data={operatorBreakdown.slice(0, 12).map((item) => ({
              key: String(item.operatorId),
              label: item.operator,
              value: item.count,
            }))}
            color="#06b6d4"
            unit="wells"
            label="Top operators by wells"
            onSelect={(key) => nav.operator(Number(key))}
          />
        </Panel>
        <Panel title={words.cross} aside={`Pick a bar to open the ${kind === 'area' ? 'formation' : 'area'}`}>
          <RankedChart
            data={crossBreakdown.slice(0, 12).map((item) => ({ key: item.desc, label: item.desc, value: item.count }))}
            color="#10b981"
            unit="wells"
            label={words.cross}
            onSelect={(key) => {
              const next = crossCodes.get(cleanText(key))
              if (next == null) return
              if (kind === 'area') nav.formation(next)
              else nav.area(next)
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
            label="Wells by orientation"
          />
        </Panel>
        <Panel title="Wells" aside="Highest 3-yr gas first">
          <ProfileWells wells={wells} nav={nav} fileName={`bcer-${kind}-${code}-wells`} />
        </Panel>
      </div>
    </article>
  )
}
