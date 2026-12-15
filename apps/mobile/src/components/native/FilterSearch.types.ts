import type { useNativeState } from '@expo/ui/swift-ui'

export interface FilterSearchProps {
  value: ReturnType<typeof useNativeState<string>>
  prompt: string
  onChange(text: string): void
  hasText?: boolean
  regular?: boolean
  autoFocus?: boolean
  testID?: string
}
