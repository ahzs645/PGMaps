import { VStack } from '@expo/ui/swift-ui'
import { listRowBackground, listRowInsets, listRowSeparator } from '@expo/ui/swift-ui/modifiers'
import type { BareRowProps } from './BareRow.types'

// Standalone controls already provide their own surface inside a grouped form.
export function BareRow({ children }: BareRowProps) {
  return (
    <VStack
      spacing={0}
      modifiers={[
        listRowBackground('#00000000'),
        listRowSeparator('hidden'),
        listRowInsets({ top: 3, bottom: 3, leading: 0, trailing: 0 }),
      ]}
    >
      {children}
    </VStack>
  )
}
