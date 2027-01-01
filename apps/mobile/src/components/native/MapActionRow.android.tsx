import { useContext } from 'react'
import { Column, Row } from '@expo/ui'
import { background, padding, weight } from '@expo/ui/jetpack-compose/modifiers'
import { IconAction } from './IconAction.android'
import { ROW_ICONS } from './RowIcon'
import type { MapActionRowProps } from './MapActionRow.types'
import { SectionRowContext } from './sectionRow'

export function MapActionRow({ children, onLocate }: MapActionRowProps) {
  // The item inside claims the section's row, which then draws no card: draw it under the button too.
  const card = useContext(SectionRowContext)?.containerColor
  return (
    <Row alignment="center" modifiers={card ? [background(card), padding(0, 0, 8, 0)] : []}>
      <Column modifiers={[weight(1)]}>{children}</Column>
      <IconAction name={ROW_ICONS.place} label="Show on map" onPress={onLocate} />
    </Row>
  )
}
