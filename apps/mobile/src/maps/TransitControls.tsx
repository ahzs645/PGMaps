import { OptionalMenu } from '../components/native/Menu'
import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { transitStops } from '@/lib/mapApps/transitLegend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Swatch } from './Legend'
import { allTransit } from './transitFilters'
import type { Workspace } from './useMapWorkspace'

type Transit = NonNullable<Workspace['extras']['transit']>
const check = (on: boolean) => (on ? <RowIcon name={ROW_ICONS.selected} /> : undefined)

export function TransitFilters({ transit: t }: { transit: Transit }) {
  return (
    <>
      <FieldGroup.Section title="Stop filters">
        <Picker
          selectedValue={t.filter}
          accessibilityLabel="Filter stops"
          testID="transit-stop-filter"
          onValueChange={(filter: string) => t.set((s) => ({ ...s, filter }))}
        >
          {t.filters.map((option) => (
            <Picker.Item key={option.value} {...option} />
          ))}
        </Picker>
        {Object.entries(transitStops).map(([id, item]) => (
          <ListItem
            key={id}
            leading={<Swatch color={item.color} />}
            trailing={check(!t.categories.has(id))}
            onPress={() => t.toggleCategory(id)}
          >
            {item.label}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>
            {t.city
              ? 'Accessibility uses city inventory and sidewalk indicators. Confirm conditions before travelling.'
              : 'City inventory is missing. Active and accessible filters need city stop records.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {t.routes.length ? (
        <FieldGroup.Section title="Route visibility">
          <OptionalMenu
            testID="transit-one-route"
            title="Show one route"
            placeholder="Show individual routes"
            value={t.focus}
            options={t.routes.map(({ id, name }) => ({ value: id, label: 'Only ' + id + ' · ' + name }))}
            onChange={(focus) => t.set((s) => ({ ...s, focus, hidden: [] }))}
          />
          {!t.focus
            ? t.routes.map(({ id, name, color }) => (
                <ListItem
                  key={id}
                  testID={'transit-route-' + id}
                  leading={<Swatch color={color} symbol="line" />}
                  trailing={check(!t.hidden.has(id))}
                  onPress={() => t.toggleRoute(id)}
                >
                  {id + ' · ' + name}
                </ListItem>
              ))
            : null}
          <FieldGroup.SectionFooter>
            <Text>
              {t.assignments
                ? 'Stops stay visible while any selected route serves them.'
                : 'Stop assignments are unavailable. Route filters change the lines only.'}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {t.focus || t.hidden.size || t.categories.size || t.filter !== 'all' ? (
        <FieldGroup.Section>
          <ListItem onPress={() => t.set(allTransit)}>Reset transit filters</ListItem>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
