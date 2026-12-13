import { SegmentedButton, SingleChoiceSegmentedButtonRow, Text } from '@expo/ui/jetpack-compose'
import { fillMaxWidth } from '@expo/ui/jetpack-compose/modifiers'
import type { SegmentedPickerProps } from './SegmentedPicker.types'

export function SegmentedPicker<T extends string>({ options, value, disabled, onChange }: SegmentedPickerProps<T>) {
  return (
    <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
      {options.map((option) => (
        <SegmentedButton
          key={option.value}
          enabled={!disabled}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
        >
          <SegmentedButton.Label>
            <Text>{option.label}</Text>
          </SegmentedButton.Label>
        </SegmentedButton>
      ))}
    </SingleChoiceSegmentedButtonRow>
  )
}
