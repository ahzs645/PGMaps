import { Column, FieldGroup, Spacer } from '@expo/ui'
import { BareRow } from './BareRow'
import type { ListEndSpaceProps } from './ListEndSpace.types'

/** iOS: an empty row with no background or separator (`BareRow`), so nothing is drawn. */
export function ListEndSpace({ height }: ListEndSpaceProps) {
  return (
    <FieldGroup.Section>
      <BareRow>
        <Column style={{ height }}>
          <Spacer />
        </Column>
      </BareRow>
    </FieldGroup.Section>
  )
}
