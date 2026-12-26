import { FieldGroup, ListItem, Text } from '@expo/ui'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import type { ShownCategories } from './useShownCategories'

/** Rows that show or hide each category of the open map, with how many places it holds. */
export function CategoryFilter({
  id,
  title,
  state,
  label = (key) => key,
  footer,
}: {
  id: string
  title: string
  state: ShownCategories
  label?: (key: string) => string
  footer: string
}) {
  return (
    <FieldGroup.Section title={title}>
      {state.counts.map(({ key, count }) => (
        <ListItem
          key={key}
          testID={id + '-category-' + key}
          trailing={state.hidden.includes(key) ? undefined : <RowIcon name={ROW_ICONS.selected} />}
          onPress={() => state.toggle(key)}
        >
          {label(key) + ' · ' + count.toLocaleString()}
        </ListItem>
      ))}
      {state.hidden.length ? <ListItem onPress={state.showAll}>Show all categories</ListItem> : null}
      <FieldGroup.SectionFooter>
        <Text>{footer}</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
