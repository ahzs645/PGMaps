import { Column } from '@expo/ui/jetpack-compose'
import { background, fillMaxWidth, padding } from '@expo/ui/jetpack-compose/modifiers'
import { useContext } from 'react'
import { InsetRowContext, RowClaimedContext, SectionRowContext } from './sectionRow'
import type { RowContentProps } from './RowContent.types'

/**
 * Content beside the `ListItem`s of a component in a form section. Android: the component is one
 * row (`ExpoUiFieldSection.android.tsx`), and once a `ListItem` claims that row it has no card or
 * padding of its own, so this content draws a card piece of the row's colour, as each item does.
 * Before then the row pads it already. The element stays a `Column` either way, so a claim never
 * remounts the content.
 */
export function RowContent({ children }: RowContentProps) {
  const row = useContext(SectionRowContext)
  const claimed = useContext(RowClaimedContext)
  const inset = useContext(InsetRowContext)
  const card = !!row && claimed
  return (
    <Column
      verticalArrangement={{ spacedBy: 8 }}
      modifiers={[fillMaxWidth(), ...(card ? [background(row.containerColor), padding(16, 12, 16, 12)] : [])]}
    >
      <InsetRowContext.Provider value={card || inset}>{children}</InsetRowContext.Provider>
    </Column>
  )
}
