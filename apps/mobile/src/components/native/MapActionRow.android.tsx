import { Column, Row } from '@expo/ui'
import { IconButton, RNHostView } from '@expo/ui/jetpack-compose'
import { semantics, weight } from '@expo/ui/jetpack-compose/modifiers'
import { RowIcon, ROW_ICONS } from './RowIcon'
import type { MapActionRowProps } from './MapActionRow.types'

export function MapActionRow({ children, onLocate }: MapActionRowProps) {
  return (
    <Row alignment="center">
      <Column modifiers={[weight(1)]}>{children}</Column>
      <IconButton onClick={onLocate} modifiers={[semantics({ contentDescription: 'Show on map' })]}>
        <RNHostView matchContents>
          <RowIcon name={ROW_ICONS.place} />
        </RNHostView>
      </IconButton>
    </Row>
  )
}
