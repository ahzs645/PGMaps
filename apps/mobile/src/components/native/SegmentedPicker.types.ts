export interface SegmentedPickerProps<T extends string> {
  label: string
  /** Finds the control in tests and through the debugger. */
  testID?: string
  disabled?: boolean
  options: readonly { value: T; label: string }[]
  value: T
  onChange(value: T): void
}
