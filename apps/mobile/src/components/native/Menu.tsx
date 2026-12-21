import { Picker } from '@expo/ui'
export function Menu({
  testID,
  title,
  options,
  value,
  onChange,
}: {
  testID?: string
  title: string
  options: string[]
  value: number
  onChange: (index: number) => void
}) {
  return (
    <Picker testID={testID} accessibilityLabel={title} selectedValue={value} onValueChange={onChange}>
      {options.map((label, i) => (
        <Picker.Item key={i} value={i} label={label} />
      ))}
    </Picker>
  )
}

/** UIKit expects a selectable item even during option refresh. Keep the
 * default at index zero and never send a missing or empty tag to SwiftUI. */
export function OptionalMenu({
  testID,
  title,
  placeholder,
  options,
  value,
  onChange,
}: {
  testID?: string
  title: string
  placeholder: string
  options: { value: string; label: string }[]
  value?: string | null
  onChange: (next: string) => void
}) {
  return (
    <Menu
      testID={testID}
      title={title}
      options={[placeholder, ...options.map((o) => o.label)]}
      value={1 + options.findIndex((o) => o.value === value)}
      onChange={(i) => onChange(options[i - 1]?.value ?? '')}
    />
  )
}
