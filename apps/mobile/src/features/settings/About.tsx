import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Supporting } from '../../components/native/Supporting'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import { haptic } from '../../components/haptics'
import type { AboutView } from '../../updates/appUpdates'
import { Diagnostics } from '../diagnostics/Diagnostics'
import { fieldLinks } from './fieldLinks'
import { ComponentCatalogue } from '../../dev/ComponentCatalogue'

export function About(props: { about: AboutView; onCheckForUpdate(): void; onRestartIntoUpdate(): void }) {
  return (
    <>
      <FieldGroup.Section title="About">
        {props.about.rows.map((row) => (
          <ListItem key={row.title} supportingText={<Supporting>{row.detail}</Supporting>}>
            {row.title}
          </ListItem>
        ))}
        {props.about.action ? (
          <ListItem
            testID={props.about.action.kind === 'restart' ? 'restart-into-update' : 'check-for-update'}
            onPress={
              props.about.action.disabled
                ? undefined
                : props.about.action.kind === 'restart'
                  ? () => {
                      haptic.press()
                      props.onRestartIntoUpdate()
                    }
                  : () => {
                      haptic.select()
                      props.onCheckForUpdate()
                    }
            }
            leading={<RowIcon name={props.about.action.kind === 'restart' ? ROW_ICONS.restart : ROW_ICONS.update} />}
            supportingText={
              props.about.action.detail ? <Supporting>{props.about.action.detail}</Supporting> : undefined
            }
          >
            {props.about.action.label}
          </ListItem>
        ) : null}
        {fieldLinks.map(({ label, onPress }) => (
          <ListItem key={label} onPress={onPress} trailing={<RowIcon name={ROW_ICONS.online} tone="muted" />}>
            {label}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>{props.about.footer}</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <Diagnostics />
      {__DEV__ ? <ComponentCatalogue /> : null}
    </>
  )
}
