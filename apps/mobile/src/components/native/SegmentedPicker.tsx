import { Picker, Text } from '@expo/ui/swift-ui'
import { filterControlHeight } from '../theme'
import { accessibilityLabel, controlSize, disabled, frame, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers'
import type { SegmentedPickerProps } from './SegmentedPicker.types'

export function SegmentedPicker<T extends string>({
  label,
  options,
  value,
  disabled: busy,
  onChange,
  testID,
}: SegmentedPickerProps<T>) {
  return (
    <Picker
      testID={testID}
      selection={value}
      onSelectionChange={onChange}
      modifiers={[
        pickerStyle('segmented'),
        controlSize('regular'),
        frame({ minHeight: filterControlHeight }),
        accessibilityLabel(label),
        disabled(!!busy),
      ]}
    >
      {options.map((option) => (
        <Text key={option.value} modifiers={[tag(option.value)]}>
          {option.label}
        </Text>
      ))}
    </Picker>
  )
}
