import { useRef, useState } from 'react'
import { Alert, Linking } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import type { OutdoorsPlan } from '@/maps/outdoors/planModel'
import { readinessSummary, type ReadinessItem, type ReadinessState } from '@/maps/outdoors/tripReadiness'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import type { Area } from '../offline/area'
import { checkTrip } from './readiness'

const MARKS: Record<ReadinessState, string> = { check: 'To sort out: ', note: '', ready: '✓ ' }

/** What the phone holds for this trip with no signal. It reads the open plan, saved or not, when tapped. */
export function BeforeYouGoSection({ plan, areas }: { plan: OutdoorsPlan; areas: readonly Area[] }) {
  const [result, show] = useState<{ plan: OutdoorsPlan; items: ReadinessItem[]; at: Date }>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  async function run() {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const at = new Date()
      show({ plan, items: await checkTrip(plan, areas, at), at })
    } catch (e) {
      Alert.alert('Before you go', (e as Error).message)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return (
    <FieldGroup.Section title="Before you go">
      <ListItem
        testID="trip-readiness"
        leading={<RowIcon name={ROW_ICONS.offline} />}
        onPress={() => void run()}
        supportingText={
          <Supporting>
            {busy
              ? 'Reading saved maps…'
              : result
                ? result.plan === plan
                  ? readinessSummary(result.items)
                  : 'The trip has changed since this check'
                : 'Offline maps, forecast, location, battery and storage'}
          </Supporting>
        }
      >
        {result ? 'Check again' : 'Check this phone'}
      </ListItem>
      {result?.items.map((item) => (
        <ListItem
          key={item.id}
          testID={'trip-readiness-' + item.id}
          supportingText={<Supporting>{item.detail}</Supporting>}
          trailing={item.settings ? <RowIcon name={ROW_ICONS.forward} /> : undefined}
          onPress={item.settings ? () => void Linking.openSettings() : undefined}
        >
          {MARKS[item.state] + item.title}
        </ListItem>
      ))}
      <FieldGroup.SectionFooter>
        <Text>
          {result
            ? 'Checked at ' +
              result.at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) +
              '. It checks what this phone holds, not the weather, the route or your gear.'
            : 'Nothing is sent. It works without a connection.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
