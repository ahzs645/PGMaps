import { Alert, Linking } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { CAMP_STATUS_LABELS, CROWN_CAMPING_URL } from '@/maps/outdoors/camping'
import { useCampCheck } from '@/maps/outdoors/useCampCheck'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'

const MARKS = { found: 'Check: ', clear: '', failed: 'Not read: ' }

/** What the public records say about a camp in the trip. It asks only when tapped. */
export function CampCheckSection({ lng, lat }: { lng: number; lat: number }) {
  const { check, busy, run } = useCampCheck(lng, lat)
  return (
    <FieldGroup.Section title="Camping here">
      <ListItem
        testID="camp-check"
        onPress={() => {
          if (!busy) run().catch((error: Error) => Alert.alert('Camping check', error.message))
        }}
        supportingText={
          <Supporting>
            {busy
              ? 'Reading the records…'
              : 'Sends this spot, and nothing else from your trip, to the province’s map service'}
          </Supporting>
        }
      >
        {check ? 'Check again' : 'Check closures and land'}
      </ListItem>
      {check ? (
        <ListItem testID="camp-check-result" supportingText={<Supporting>{check.headline}</Supporting>}>
          {CAMP_STATUS_LABELS[check.status]}
        </ListItem>
      ) : null}
      {check?.findings.map((finding) => {
        const { url } = finding
        return (
          <ListItem
            key={finding.id}
            supportingText={<Supporting>{MARKS[finding.state] + finding.detail}</Supporting>}
            trailing={url ? <RowIcon name={ROW_ICONS.online} /> : undefined}
            onPress={url ? () => void Linking.openURL(url) : undefined}
          >
            {finding.label}
          </ListItem>
        )
      })}
      {check ? (
        <ListItem onPress={() => void Linking.openURL(CROWN_CAMPING_URL)}>Crown land recreation rules</ListItem>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          {check
            ? 'Read ' +
              new Date(check.readAt).toLocaleString() +
              '. Leases, local bylaws and posted signs are not in these records.'
            : 'Needs a connection. It finds restrictions on record; it cannot tell you camping is allowed.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
