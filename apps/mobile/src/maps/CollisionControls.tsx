import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { getIcbcDatasetLabel, ICBC_DATASET_HELP, ICBC_TIMELINE_WINDOW_OPTIONS } from '@/maps/pgdata/icbcData'
import { MONTH_NAMES } from '@/maps/pgdata/warsData'
import { WARS_HEATMAP_PALETTES, type WarsHeatmapSettings } from '@/maps/pgdata/warsDensity'
import { SeriesChart } from '../widgets/SeriesChart'
import type { useIcbc, useWars } from './useCollisions'

type Crashes = NonNullable<ReturnType<typeof useIcbc>>
type Wildlife = NonNullable<ReturnType<typeof useWars>>
function Display({ state: s }: { state: Crashes | Wildlife }) {
  const mode = s.heat ? (s.points ? 'both' : 'heat') : 'points'
  return (
    <Picker
      testID="collision-display"
      accessibilityLabel="Display collisions"
      selectedValue={mode}
      onValueChange={(value: string) => {
        s.setHeat(value !== 'points')
        s.setPoints(value !== 'heat')
      }}
    >
      <Picker.Item value="points" label="Points" />
      <Picker.Item value="heat" label="Density" />
      <Picker.Item value="both" label="Points and density" />
    </Picker>
  )
}

export function IcbcControls({ state: c }: { state: Crashes }) {
  const years = c.years.slice().reverse()
  return (
    <>
      <FieldGroup.Section title="ICBC crash locations">
        <Picker
          testID="icbc-dataset"
          accessibilityLabel="Crash type"
          selectedValue={c.choice.id}
          onValueChange={c.choose}
        >
          {c.manifest.datasets.map((d) => (
            <Picker.Item key={d.id} value={d.id} label={getIcbcDatasetLabel(d)} />
          ))}
        </Picker>
        {c.loading || c.failed ? (
          <Text>{(c.loading ? 'Loading… ' : 'Unavailable. ') + 'Showing ' + c.shown + '.'}</Text>
        ) : null}
        {c.failed ? <ListItem onPress={() => c.choose(c.choice.id)}>Retry dataset</ListItem> : null}
        <Picker testID="icbc-year" accessibilityLabel="Year" selectedValue={c.year} onValueChange={c.setYear}>
          <Picker.Item value={0} label="All years" />
          {c.years.map((y) => (
            <Picker.Item key={y} value={y} label={String(y)} />
          ))}
        </Picker>
        {c.year ? (
          <Picker
            testID="icbc-window"
            accessibilityLabel="Year window"
            selectedValue={c.size}
            onValueChange={c.setSize}
          >
            {ICBC_TIMELINE_WINDOW_OPTIONS.map((o) => (
              <Picker.Item key={o.value} value={o.value} label={o.value === -1 ? 'Through selected year' : o.label} />
            ))}
          </Picker>
        ) : null}
        <Display state={c} />
        {c.loadingTypes ? <Text>Loading crash types. Showing all locations.</Text> : null}
        {c.failedTypes ? <ListItem onPress={c.retryTypes}>Showing all locations · Retry crash types</ListItem> : null}
        {c.points ? (
          <Text>
            {c.typed
              ? 'Marker size follows crash count. Tap a location for counts by type.'
              : 'Marker size follows crash count.'}
          </Text>
        ) : null}
        <Text>
          {c.crashes.toLocaleString() + ' crashes at ' + c.places.length.toLocaleString() + ' mapped locations.'}
        </Text>
        <FieldGroup.SectionFooter>
          <Text>
            {[c.note, ICBC_DATASET_HELP[c.shownId], 'Updated ' + c.manifest.generatedAt.slice(0, 10)].join(' · ')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <SeriesChart
        title="Crashes by year"
        dates={years.map(String)}
        first={years.map((y) => c.annual.get(String(y)) ?? 0)}
        names={[c.shown]}
        unit="crashes"
        index={c.year ? years.indexOf(c.year) : undefined}
        onSelect={(i) => c.setYear(years[i])}
        caption="Tap a year to start the selected time window."
      />
    </>
  )
}

function Settings({ state: { change, settings } }: { state: Wildlife }) {
  return (
    <>
      <Picker
        testID="wars-density-scale"
        accessibilityLabel="Density scale"
        selectedValue={settings.scale}
        onValueChange={(scale: WarsHeatmapSettings['scale']) => change({ ...settings, scale })}
      >
        <Picker.Item value="relative" label="Relative to current view" />
        <Picker.Item value="fixed" label="Fixed scale" />
      </Picker>
      <Picker
        accessibilityLabel="Weight by"
        selectedValue={settings.weighting}
        onValueChange={(weighting: WarsHeatmapSettings['weighting']) => change({ ...settings, weighting })}
      >
        <Picker.Item value="records" label="Reports" />
        <Picker.Item value="animals" label="Animals" />
      </Picker>
      <Picker
        accessibilityLabel="Density colours"
        selectedValue={settings.palette}
        onValueChange={(palette: WarsHeatmapSettings['palette']) => change({ ...settings, palette })}
      >
        {Object.entries(WARS_HEATMAP_PALETTES).map(([id, p]) => (
          <Picker.Item key={id} value={id} label={p.label} />
        ))}
      </Picker>
      <Picker
        accessibilityLabel="Heatmap radius"
        selectedValue={settings.radius}
        onValueChange={(radius: number) => change({ ...settings, radius })}
      >
        {[10, 20, 30, 40, 50, 60].map((n) => (
          <Picker.Item key={n} value={n} label={n + ' px radius'} />
        ))}
      </Picker>
      <Picker
        accessibilityLabel="Heatmap intensity"
        selectedValue={settings.intensity}
        onValueChange={(intensity: number) => change({ ...settings, intensity })}
      >
        {[10, 20, 35, 50, 75, 100].map((n) => (
          <Picker.Item key={n} value={n} label={n + '% intensity'} />
        ))}
      </Picker>
      <Picker
        accessibilityLabel="Heatmap opacity"
        selectedValue={settings.opacity}
        onValueChange={(opacity: number) => change({ ...settings, opacity })}
      >
        {[25, 50, 65, 75, 100].map((n) => (
          <Picker.Item key={n} value={n} label={n + '% opacity'} />
        ))}
      </Picker>
    </>
  )
}

export function WarsControls({ state: w }: { state: Wildlife }) {
  const { selection: s, set, winter } = w
  const name = s.species === 'all' ? 'All species' : s.species
  const year = w.annual.findIndex((row) => String(row.year) === s.year)
  const months = s.months.map((i) => MONTH_NAMES[i]).join(', ')
  return (
    <>
      <FieldGroup.Section title="Wildlife collisions">
        <Picker
          testID="wars-species"
          accessibilityLabel="Species"
          selectedValue={s.species}
          onValueChange={(species: string) => set({ ...s, species })}
        >
          <Picker.Item value="all" label="All species" />
          {w.species.map(([id, n]) => (
            <Picker.Item key={id} value={id} label={id + ' · ' + n.toLocaleString()} />
          ))}
        </Picker>
        <Picker
          testID="wars-year"
          accessibilityLabel="Year"
          selectedValue={s.year}
          onValueChange={(year: string) => set({ ...s, year })}
        >
          <Picker.Item value="all" label="All years" />
          <Picker.Item value="recent" label="Latest ten years" />
          {w.years.map((y) => (
            <Picker.Item key={y} value={String(y)} label={String(y)} />
          ))}
        </Picker>
        <Text>{w.filtered.length.toLocaleString() + ' reports · ' + w.animals.toLocaleString() + ' animals'}</Text>
        <Display state={w} />
        {w.heat ? <Settings state={w} /> : null}
        {w.online ? (
          <Switch
            testID="wars-winter-range"
            label="Ungulate winter range · 14 MB"
            value={winter.show}
            onValueChange={winter.toggle}
          />
        ) : null}
        {winter.show && !winter.overlay ? (
          winter.failed ? (
            <ListItem onPress={winter.retry}>Winter range unavailable · Retry</ListItem>
          ) : (
            <Text>Loading winter range…</Text>
          )
        ) : null}
        {winter.show && winter.overlay ? (
          <>
            <Text>
              {winter.overlap
                ? winter.overlap.insideRange.toLocaleString() +
                  ' of ' +
                  winter.overlap.withinExtent.toLocaleString() +
                  ' filtered reports inside the mapped moose range extent fall in designated polygons.' +
                  (winter.overlap.withinExtent
                    ? ' (' + ((100 * winter.overlap.insideRange) / winter.overlap.withinExtent).toFixed(1) + '%)'
                    : '')
                : 'Overlap unavailable for this extract.'}
            </Text>
            <Text>
              Winter range is a forestry designation. Highway corridors are excluded. The overlap measures the mapped
              boundary.
            </Text>
          </>
        ) : null}
      </FieldGroup.Section>
      <SeriesChart
        title="Reports by month"
        dates={MONTH_NAMES}
        first={w.monthly}
        unit="reports"
        names={[name]}
        caption="Tap a month to add or remove it. Counts follow your species and year."
        onSelect={(month) =>
          set({
            ...s,
            months: s.months.includes(month)
              ? s.months.filter((i) => i !== month)
              : [...s.months, month].sort((a, b) => a - b),
          })
        }
        control={
          <ListItem onPress={() => set({ ...s, months: [] })}>
            {months ? 'Clear months · ' + months : 'Reports by month'}
          </ListItem>
        }
      />
      <SeriesChart
        title="Annual reports"
        dates={w.annual.map((row) => String(row.year))}
        first={w.annual.map((row) => row.count)}
        unit="reports"
        names={[name]}
        index={year === -1 ? undefined : year}
        onSelect={(i) => set({ ...s, year: String(w.annual[i].year) })}
        caption="Tap a year to filter the map. The chart includes all years with reports for the selected species and months."
      />
    </>
  )
}
