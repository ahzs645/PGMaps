import { Picker, Text } from '@expo/ui/swift-ui'
import { accessibilityLabel, disabled, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers'
import type { SegmentedPickerProps } from './SegmentedPicker.types'

export function SegmentedPicker<T extends string>({
  label,
  options,
  value,
  disabled: busy,
  onChange,
}: SegmentedPickerProps<T>) {
  return (
    <Picker
      selection={value}
      onSelectionChange={onChange}
      modifiers={[pickerStyle('segmented'), accessibilityLabel(label), disabled(!!busy)]}
    >
      {options.map((option) => (
        <Text key={option.value} modifiers={[tag(option.value)]}>
          {option.label}
        </Text>
      ))}
    </Picker>
  )
}
