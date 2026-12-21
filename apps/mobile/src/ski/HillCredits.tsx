import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Alert, Linking } from 'react-native'
import { Supporting } from '../components/native/Supporting'
import { hillCredits, type SkiId } from './catalogue'

/** Licence names and provenance are readable offline. Only an explicit tap opens a source. */
export function HillCredits({ id }: { id: SkiId }) {
  return (
    <FieldGroup.Section title="Map credits">
      {hillCredits(id).map((source) => (
        <ListItem
          key={source.id}
          testID={'ski-credit-' + source.id}
          supportingText={<Supporting>{source.data + ' · ' + source.licence}</Supporting>}
          onPress={() => {
            void Linking.openURL(source.url).catch(() => Alert.alert('Could not open the source', source.url))
          }}
        >
          {(source.id === 'osm' ? '© ' : '') + source.name}
        </ListItem>
      ))}
      <FieldGroup.SectionFooter>
        <Text>Tap a source to open its website. Source websites need an internet connection.</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
