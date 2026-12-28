import { FieldGroup, ListItem, Text, TextInput, useNativeState } from '@expo/ui'
import { useState } from 'react'
import { Keyboard } from 'react-native'
import { validRange, type Range } from '../maps/mapExtras'

export function ReportDates({
  range,
  setRange,
  hint,
}: {
  range: Range
  setRange: (value: Range) => void
  hint?: string
}) {
  const [draft, setDraft] = useState(range)
  const from = useNativeState(draft.from)
  const to = useNativeState(draft.to)
  const valid = validRange(draft)
  function clear() {
    const value = { from: '', to: '' }
    setDraft(value)
    from.set('')
    to.set('')
    setRange(value)
    Keyboard.dismiss()
  }
  return (
    <FieldGroup.Section title="Date range">
      <TextInput
        value={from}
        accessibilityLabel="From date"
        placeholder="From · YYYY-MM-DD"
        autoCorrect={false}
        onChangeText={(value) => setDraft((old) => ({ ...old, from: value.trim() }))}
      />
      <TextInput
        value={to}
        accessibilityLabel="Through date"
        placeholder="Through · YYYY-MM-DD"
        autoCorrect={false}
        onChangeText={(value) => setDraft((old) => ({ ...old, to: value.trim() }))}
      />
      {valid ? (
        <ListItem
          onPress={() => {
            setRange(draft)
            Keyboard.dismiss()
          }}
        >
          Apply dates
        </ListItem>
      ) : null}
      <ListItem onPress={clear}>All dates</ListItem>
      <FieldGroup.SectionFooter>
        <Text>
          {valid
            ? (hint ?? 'Choose a start or end date, or both.')
            : 'Use YYYY-MM-DD and put the earlier date first. Leave an end blank for no limit.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
