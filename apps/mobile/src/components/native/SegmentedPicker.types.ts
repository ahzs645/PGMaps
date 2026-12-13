export interface SegmentedPickerProps<T extends string> {
  label: string
  disabled?: boolean
  options: readonly { value: T; label: string }[]
  value: T
  onChange(value: T): void
}
