import { useMemo, useState } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { allWells, BCER_ORIENTATION_OPTIONS, BCER_PRODUCTION_OPTIONS } from '@/maps/pgdata/bcerData'
import { GAS_UNIT_OPTIONS } from '@/lib/bcer/data'
import { formatNumber } from '@/lib/format'
import { useRead } from '../tools/controls'
import { Menu } from '../components/native/Menu'
import { DensityToggle } from './DensityToggle'
import { readWell, recordPage, recordTabs, recordTitles } from './wells'
import type { Workspace } from './useMapWorkspace'

export function WellControls({ w }: { w: Workspace }) {
  const { wells, heat } = w.extras
  const summary = useMemo(() => {
    if (w.app.id !== 'bcer') return
    let horizontal = 0,
      producing = 0
    for (const p of w.results) {
      const well = p.facts?.well
      if (!well) continue
      if (well.orientation === 'horizontal') horizontal++
      if (well.gas5Yr > 0) producing++
    }
    return (
      formatNumber(w.results.length) +
      ' visible · ' +
      formatNumber(horizontal) +
      ' horizontal · ' +
      formatNumber(producing) +
      ' producing'
    )
  }, [w.results, w.app.id])
  if (!wells)
    return w.offline ? (
      <FieldGroup.Section>
        <Text>Save this area again from the live map to include well filters and production data.</Text>
      </FieldGroup.Section>
    ) : null
  const { areas, filters, applied, set, points, setPoints, setHeat } = wells
  return (
    <FieldGroup.Section title="BCER wells">
      <Menu
        testID="bcer-orientation"
        title="Orientation"
        options={BCER_ORIENTATION_OPTIONS.map((o) => 'Orientation · ' + o.label)}
        value={BCER_ORIENTATION_OPTIONS.findIndex((o) => o.value === filters.orientation)}
        onChange={(i) => set({ ...filters, orientation: BCER_ORIENTATION_OPTIONS[i].value })}
      />
      <Menu
        testID="bcer-area"
        title="Area"
        options={areas.map((a) => a.label)}
        value={areas.findIndex((a) => a.value === filters.area)}
        onChange={(i) => set({ ...filters, area: areas[i].value })}
      />
      <Menu
        testID="bcer-production"
        title="Production"
        options={BCER_PRODUCTION_OPTIONS.map((o) => 'Production · ' + o.label)}
        value={BCER_PRODUCTION_OPTIONS.findIndex((o) => o.value === filters.production)}
        onChange={(i) => set({ ...filters, production: BCER_PRODUCTION_OPTIONS[i].value })}
      />
      {applied && <ListItem onPress={() => set(allWells)}>Reset well filters</ListItem>}
      <DensityToggle id="bcer-heat" enabled={heat} toggle={() => setHeat(!heat)} label="Production heatmap" />
      {heat && (
        <DensityToggle
          id="bcer-points"
          enabled={points}
          toggle={() => setPoints(!points)}
          label="Show wells over heatmap"
        />
      )}
      <Text>{summary ?? ''}</Text>
      <FieldGroup.SectionFooter>
        <Text>
          BC Energy Regulator · Producing wells have a positive five-year gas total. The heatmap weights these totals on
          a logarithmic scale.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

export function WellRecord({ waNum }: { waNum: number }) {
  const [open, toggle] = useState(false)
  const [index, select] = useState(0)
  const [unit, pick] = useState(0)
  const [limit, setLimit] = useState(8)
  const { value, status } = useRead(open ? waNum : undefined, readWell)
  const tab = recordTabs[index]
  const page = useMemo(
    () => (value ? recordPage(value, tab, GAS_UNIT_OPTIONS[unit].value, limit) : undefined),
    [value, tab, unit, limit],
  )
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="bcer-record" onPress={() => toggle(!open)}>
          {(open ? 'Hide' : 'Open') + ' well record · WA ' + waNum}
        </ListItem>
        {open && value === null && <Text>No record for this well in the source export.</Text>}
      </FieldGroup.Section>
      {status}
      {open && value && page && (
        <FieldGroup.Section title={value.overview.wellClassification || 'Well record'}>
          <Menu
            testID="bcer-record-tab"
            title="Record type"
            options={recordTitles}
            value={index}
            onChange={(i) => {
              select(i)
              setLimit(8)
            }}
          />
          {tab.endsWith('Series') && (
            <Menu
              title="Gas units"
              options={GAS_UNIT_OPTIONS.map((o) => 'Gas · ' + o.label)}
              value={unit}
              onChange={pick}
            />
          )}
          {!page.total && <Text>No records in this export.</Text>}
          {page.text.map((text, i) => (
            <Text key={tab + i}>{text}</Text>
          ))}
          {page.total > limit && (
            <ListItem onPress={() => setLimit(limit + 12)}>{'Show more · ' + limit + ' of ' + page.total}</ListItem>
          )}
        </FieldGroup.Section>
      )}
    </>
  )
}
