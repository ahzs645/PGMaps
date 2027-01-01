import { VStack } from '@expo/ui/swift-ui'
import { listRowBackground, listRowInsets, listRowSeparator } from '@expo/ui/swift-ui/modifiers'
import type { BareRowProps } from './BareRow.types'

// Standalone controls already provide their own surface inside a grouped form.
export function BareRow({ children, inCard }: BareRowProps) {
  const side = inCard ? 16 : 0
  return (
    <VStack
      spacing={0}
      modifiers={[
        ...(inCard ? [] : [listRowBackground('#00000000'), listRowSeparator('hidden')]),
        listRowInsets({ top: 3, bottom: 3, leading: side, trailing: side }),
      ]}
    >
      {children}
    </VStack>
  )
}
