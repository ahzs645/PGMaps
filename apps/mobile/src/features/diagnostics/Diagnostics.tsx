import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { Alert, Share } from 'react-native'
import Constants from 'expo-constants'
import { databaseVersion } from '../../persistence/fieldDatabase'
import { Supporting } from '../../components/native/Supporting'
import { DangerButton } from '../../components/native/DangerButton'
import { readLog, clearLog } from './log'
import { report, type Incident } from './events'

export function Diagnostics() {
  const [items, set] = useState<Incident[]>()
  const message = items && report(items, Constants.expoConfig?.version ?? '')
  function toggle() {
    try {
      set(items ? undefined : readLog())
    } catch {
      Alert.alert('Diagnostics unavailable', 'The local log could not be read.')
    }
  }
  return (
    <FieldGroup.Section title="Diagnostics">
      <ListItem
        testID="diagnostics"
        onPress={toggle}
        supportingText={<Supporting>{`Field library · SQLite v${databaseVersion}`}</Supporting>}
      >
        {items ? 'Hide local report' : 'View local report'}
      </ListItem>
      {items?.length ? (
        <>
          <Text>{message}</Text>
          <ListItem
            onPress={() => {
              if (message) void Share.share({ message }).catch(() => Alert.alert('Sharing unavailable'))
            }}
          >
            Share this report…
          </ListItem>
          <DangerButton
            label="Clear report"
            onPress={() => {
              try {
                clearLog()
                set([])
              } catch {
                Alert.alert('Could not clear the report')
              }
            }}
          />
        </>
      ) : items ? (
        <Text>No issues recorded.</Text>
      ) : null}
      <FieldGroup.SectionFooter>
        <Text>
          Only times and issue types are kept here. PGMaps keeps the 20 most recent issues on this device. Sharing is
          optional.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
