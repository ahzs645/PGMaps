import { FieldGroup, ListItem, Text } from '@expo/ui'
import { useState } from 'react'
import { Progress } from '../components/native/Progress'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { Input, Choice } from '../field/Fields'

export function ComponentCatalogue() {
  const [open, show] = useState(false)
  const [value, select] = useState('50')
  const [text, change] = useState('')
  return (
    <FieldGroup.Section title="Development">
      <ListItem testID="component-catalogue" onPress={() => show(!open)}>
        {open ? 'Hide components' : 'Component catalogue'}
      </ListItem>
      {open ? (
        <>
          <Input initial={text} label="Sample label" change={change} max={80} />
          <Choice
            label="Progress"
            value={value}
            change={select}
            options={['0', '25', '50', '75', '100'].map((v) => ({ value: v, label: v + '%' }))}
          />
          <ListItem
            leading={<RowIcon name={ROW_ICONS.offline} />}
            supportingText={<Supporting>{value + '% complete'}</Supporting>}
          >
            {text || 'Sample download'}
          </ListItem>
          <Progress value={Number(value) / 100} />
          <Text>Preview only. No field data is changed.</Text>
        </>
      ) : null}
    </FieldGroup.Section>
  )
}
