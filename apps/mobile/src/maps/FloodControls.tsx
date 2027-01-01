import { FieldGroup, ListItem, Picker, Switch, Text } from '@expo/ui'
import { FLOOD_MODE_OPTIONS, FLOOD_RISK_OPTIONS, floodModeLabel } from '@/maps/pgdata/floodData'
import type { useFlood } from './useFlood'

export function FloodControls({ state: f }: { state: NonNullable<ReturnType<typeof useFlood>> }) {
  const model = floodModeLabel(f.mode)
  return (
    <FieldGroup.Section title="BC River Forecast Centre">
      <Picker testID="flood-mode" accessibilityLabel="RFC layer" selectedValue={f.mode} onValueChange={f.choose}>
        {FLOOD_MODE_OPTIONS.map((o) => (
          <Picker.Item key={o.value} value={o.value} label={o.label} />
        ))}
      </Picker>
      {f.loading || f.failed ? (
        <Text>
          {[f.loading ? 'Loading ' + model + '…' : model + ' unavailable.', 'Showing ' + f.shownLabel + '.'].join(' ')}
        </Text>
      ) : null}
      {f.failed ? <ListItem onPress={f.retry}>Retry forecast</ListItem> : null}
      <Picker testID="flood-risk" accessibilityLabel="Return period" selectedValue={f.risk} onValueChange={f.setRisk}>
        {FLOOD_RISK_OPTIONS.map((o) => (
          <Picker.Item key={o.value} value={o.value} label={o.label} />
        ))}
      </Picker>
      <Text>{f.filtered.length + ' of ' + f.places.length + ' stations meet the filter.'}</Text>
      <Switch testID="flood-basins" label="Snow basins" value={f.showBasins} onValueChange={f.setBasins} />
      {f.showBasins && f.basinFailed ? (
        <ListItem onPress={f.retryBasins}>Snow basins unavailable · Retry</ListItem>
      ) : null}
      {f.showBasins && !f.overlay && !f.basinFailed ? <Text>Loading snow basins…</Text> : null}
      <FieldGroup.SectionFooter>
        <Text>
          Tap a station for readings and issue dates. Snow basins show catchments. Check official flood advisories for
          warnings.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
