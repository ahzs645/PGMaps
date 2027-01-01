import { Row, Spacer } from '@expo/ui'
import type { FlexibleRowProps } from './FlexibleRow.types'

export function FlexibleRow({ children, trailing }: FlexibleRowProps) {
  return (
    <Row alignment="center" spacing={6}>
      {children}
      <Spacer />
      {trailing}
    </Row>
  )
}
