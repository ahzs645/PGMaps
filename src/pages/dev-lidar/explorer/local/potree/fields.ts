import { groupFields } from '../modelFields'
import type { Field } from './header'

/** Read below under names of their own. */
const STANDARD = new Set(
  (
    'position rgb nir infrared intensity classification classificationflags returnnumber numberofreturns gpstime ' +
    'userdata pointsourceid scanangle scananglerank originalpointindex'
  ).split(' '),
)
export type KeyedField = Field & { key: string }

/** Models by the names of their fields, and every other number. Settled by the metadata, so each node agrees. */
export function fieldPlan(named: Map<string, Field>) {
  const fields = Array.from(named, ([key, field]): KeyedField => ({ ...field, key })).filter(
    ({ key, elements }) => !STANDARD.has(key) && elements === 1,
  )
  const whole = ({ type, scale }: KeyedField) => /int/.test(type) && scale === 1
  const found = groupFields(fields).models.filter(({ id, instance }) => !id.startsWith('id-') || whole(instance))
  return groupFields(
    fields,
    found.map(({ instance }) => instance),
  )
}
