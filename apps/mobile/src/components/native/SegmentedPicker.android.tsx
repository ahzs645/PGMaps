import { SegmentedButton, SingleChoiceSegmentedButtonRow, Text } from '@expo/ui/jetpack-compose'
import { filterControlHeight } from '../theme'
import { defaultMinSize, fillMaxWidth, testID as tagged } from '@expo/ui/jetpack-compose/modifiers'
import type { SegmentedPickerProps } from './SegmentedPicker.types'

export function SegmentedPicker<T extends string>({
  options,
  value,
  disabled,
  onChange,
  testID,
}: SegmentedPickerProps<T>) {
  return (
    <SingleChoiceSegmentedButtonRow modifiers={testID ? [fillMaxWidth(), tagged(testID)] : [fillMaxWidth()]}>
      {options.map((option) => (
        <SegmentedButton
          key={option.value}
          modifiers={[defaultMinSize({ minHeight: filterControlHeight })]}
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
