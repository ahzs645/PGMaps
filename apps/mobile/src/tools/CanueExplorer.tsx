import { Column, FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { useEffect, useMemo, useState } from 'react'
import { canueAggregate, type AreaLevel } from '@/lib/mapApps/boundaries'
import { reading } from '@/lib/mapApps/insights'
import { openingViews } from '@/lib/mapApps/defaults'
import type { Place } from '@/lib/mapApps/places'
import {
  CANUE_V2_CATALOG_URL,
  listCanueV2Selections,
  type CanueV2Catalog,
  type CanueVariableSelection,
} from '@/maps/pgdata/canueV2'
import { getCanueV2GridVariableKey } from '@/maps/pgdata/canue/names'
import {
  getCanueV2MeasureKey,
  getCanueV2MonthKey,
  getPreferredCanueV2Selection,
  getCanueV2Cadence,
} from '@/maps/pgdata/canue/variables'
import { useCanueV2Selection } from '@/maps/pgdata/useCanueV2Selection'
import { canueParams, canuePeriod, type Aggregate } from '../maps/canue'
import { reader } from '../maps/source'
import { SeriesChart, formatReading } from '../widgets/SeriesChart'
import { Supporting } from '../components/native/Supporting'
import type { ToolProps } from './registry'
import { Compare, type usePlaces } from './controls'

function useFile<T>(url?: string) {
  const [cache, set] = useState<{ url: string; data?: T }>()
  const [retry, reset] = useState(0)
  useEffect(() => {
    if (!url) return
    const c = new AbortController()
    void reader(c.signal)
      .json<T>(url)
      .then(
        (data) => {
          if (!c.signal.aborted) set({ url, data })
        },
        () => {
          if (!c.signal.aborted) set({ url })
        },
      )
    return () => c.abort()
  }, [url, retry])
  const active = cache && url === cache.url ? cache : undefined
  return {
    data: active?.data,
    error: !!active && !active.data,
    retry: () => {
      set(undefined)
      reset((n) => n + 1)
    },
  }
}

function Pick({
  name,
  value,
  options,
  change,
}: {
  name: string
  value: string | null
  options: { value: string; label: string }[]
  change: (v: string) => void
}) {
  if (!options.length) return null
  return (
    <Column spacing={3}>
      <Supporting>{name}</Supporting>
      <Picker accessibilityLabel={name} selectedValue={value ?? ''} onValueChange={change}>
        {options.map((o) => (
          <Picker.Item key={o.value} label={o.label} value={o.value} />
        ))}
      </Picker>
    </Column>
  )
}

export function CanueExplorer({
  host,
  pair,
  level,
}: {
  host: ToolProps
  pair: ReturnType<typeof usePlaces>
  level: AreaLevel
}) {
  const catalog = useFile<CanueV2Catalog>(CANUE_V2_CATALOG_URL)
  const previous = host.colourChoice?.kind === 'canueData' ? host.colourChoice : undefined
  const [searchParams] = useState(() =>
    previous
      ? canueParams(previous)
      : new URLSearchParams({
          family: openingViews.canue.family,
          gridYear: String(openingViews.canue.year),
          property: openingViews.canue.field,
        }),
  )
  const s = useCanueV2Selection({ catalog: catalog.data ?? null, metadata: null, searchParams })
  const [fixed, fix] = useState(previous?.grid?.fixed ?? !!previous?.scale)
  const [grid, showGrid] = useState(!!previous?.grid)
  const selected = s.selectedCanueV2Selection
  const file = useFile<Aggregate>(selected ? canueAggregate(level, selected) : undefined)
  const periods = useMemo(
    () =>
      s.canueV2MonthOptions.flatMap((m) =>
        s.selectedCanueV2MeasureSelections.filter(
          (p) => p.year === selected?.year && getCanueV2MonthKey(p.variable) === m.value,
        ),
      ),
    [s.canueV2MonthOptions, s.selectedCanueV2MeasureSelections, selected?.year],
  )
  const mapped = useMemo(
    () =>
      selected
        ? canuePeriod(file.data, level, selected, periods, fixed, grid ? catalog.data?.gridKm : undefined)
        : undefined,
    [file.data, level, selected, periods, fixed, grid, catalog.data?.gridKm],
  )
  const setMapChoice = host.setMapChoice
  useEffect(() => {
    if (mapped) setMapChoice(mapped)
  }, [mapped, setMapChoice])
  const { first, second } = pair
  const series = (place: Place) => {
    const row = file.data?.rows.find((row) => String(row.boundaryId) === place.facts?.geoUid)
    return periods.map((p) => reading(row?.values[p.property]))
  }
  function choose(options: CanueVariableSelection[]) {
    const next = getPreferredCanueV2Selection(options)
    s.setSelectedCanueV2Measure(next ? getCanueV2MeasureKey(next) : null)
    s.setSelectedCanueV2Property(null)
  }
  return (
    <>
      <FieldGroup.Section title="CANUE catalogue">
        {catalog.error ? (
          <ListItem onPress={catalog.retry}>Catalogue unavailable · Retry</ListItem>
        ) : !catalog.data ? (
          <Text>Loading catalogue…</Text>
        ) : (
          <>
            <Switch
              testID="canue-grid"
              label={`Show ${catalog.data.gridKm} km grid cells`}
              value={grid}
              onValueChange={showGrid}
            />
            <Pick
              name="Family"
              options={s.canueV2Families.map((f) => ({ value: f.id, label: f.label }))}
              value={s.selectedCanueV2Family}
              change={(family) => {
                s.setSelectedCanueV2Family(family)
                choose(listCanueV2Selections(catalog.data!).filter((entry) => entry.family === family))
              }}
            />
            <Pick
              name="Dataset"
              options={s.canueV2GridVariableOptions.map((o) => ({ value: o.value, label: o.sortLabel }))}
              value={s.selectedCanueV2GridVariableKey}
              change={(key) =>
                choose(
                  s.selectedCanueV2FamilySelections.filter((entry) => getCanueV2GridVariableKey(entry, null) === key),
                )
              }
            />
            {s.canueV2CadenceOptions.length > 1 ? (
              <Pick
                name="Frequency"
                options={s.canueV2CadenceOptions}
                value={s.selectedCanueV2Cadence}
                change={(v) =>
                  choose(s.selectedCanueV2GridVariableSelections.filter((entry) => getCanueV2Cadence(entry) === v))
                }
              />
            ) : null}
            {s.canueV2MeasureOptions.length > 1 ? (
              <Pick
                name="Measure"
                options={s.canueV2MeasureOptions.map((o) => ({ value: o.value, label: o.sortLabel }))}
                value={s.selectedCanueV2Measure}
                change={(v) => {
                  s.setSelectedCanueV2Property(null)
                  s.setSelectedCanueV2Measure(v)
                }}
              />
            ) : null}
            <Pick
              name="Year"
              options={s.canueV2YearOptions.map((y) => ({ label: String(y), value: String(y) }))}
              value={String(s.selectedCanueV2Year)}
              change={(v) => s.setSelectedCanueV2Year(Number(v))}
            />
            <Pick
              name="Month"
              value={s.selectedCanueV2Month}
              options={s.canueV2MonthOptions}
              change={s.setSelectedCanueV2Month}
            />
            {mapped?.grid ? (
              <Text>
                {mapped.label +
                  ' · ' +
                  mapped.period +
                  ' · Tap a grid cell for its reading. Charts and tables show area averages.'}
              </Text>
            ) : null}
            {file.error ? (
              <ListItem onPress={file.retry}>Area averages unavailable · Retry</ListItem>
            ) : !file.data ? (
              <Text>Loading area averages…</Text>
            ) : !mapped ? (
              <Text>No readings for this period. The previous map remains visible.</Text>
            ) : mapped.grid ? null : (
              <Text>
                {mapped.label + ' · ' + mapped.period + ' · ' + mapped.values.size.toLocaleString() + ' areas'}
              </Text>
            )}
            <FieldGroup.SectionFooter>
              <Text>{s.selectedCanueV2DatasetHelp ?? ''}</Text>
            </FieldGroup.SectionFooter>
          </>
        )}
      </FieldGroup.Section>
      {mapped && first && mapped.values.size ? (
        <>
          {periods.length ? (
            <>
              <SeriesChart
                title={mapped.label}
                dates={s.canueV2MonthOptions.map((m) => m.label)}
                first={series(first)}
                second={second && series(second)}
                names={[first.title, second?.title ?? '']}
                unit={mapped.unit}
                index={Math.max(
                  0,
                  s.canueV2MonthOptions.findIndex((m) => m.value === mapped.month),
                )}
                onSelect={(i) => s.setSelectedCanueV2Month(s.canueV2MonthOptions[i].value)}
                caption="Select a month to update the map."
              />
              <FieldGroup.Section>
                <Switch label="Compare months on one scale" value={fixed} onValueChange={fix} />
              </FieldGroup.Section>
            </>
          ) : (
            <FieldGroup.Section title={mapped.label}>
              {[first, ...(second ? [second] : [])].map((p) => (
                <Text key={p.facts!.geoUid}>
                  {p.title + ' · ' + formatReading(mapped.values.get(p.facts!.geoUid!) ?? null, mapped.unit)}
                </Text>
              ))}
            </FieldGroup.Section>
          )}
          <Compare pair={pair} label="Area" />
        </>
      ) : null}
    </>
  )
}
