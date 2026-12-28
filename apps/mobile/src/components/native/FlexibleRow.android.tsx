import { Row, Column } from '@expo/ui'
import { weight } from '@expo/ui/jetpack-compose/modifiers'
import type { FlexibleRowProps } from './FlexibleRow.types'

export function FlexibleRow({ children, trailing }: FlexibleRowProps) {
  return (
    <Row alignment="center">
      <Column modifiers={[weight(1)]}>{children}</Column>
      {trailing}
    </Row>
  )
}
