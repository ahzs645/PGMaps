import { COLOR_RAMP_KIND_LABELS, COLOR_RAMPS } from '@pgmaps/geo-toolkit/scales/colorRamps'

/** How a field of readings is drawn. */
export interface FieldLook {
  ramp: string
  reverse: boolean
  /** What the colours are spread over. */
  range: 'whole' | 'view'
  /** Each colour covers the same ground, rather than the same span of readings. */
  equalise: boolean
  /** The bearing light comes from, in degrees; null for flat colour. */
  sun: number | null
  opacity: number
}

/** Maps are lit from the north-west by habit: from the south, hills read as hollows. */
export const USUAL_SUN = 315
/** Blue low, red high, as geophysical maps are usually drawn. */
export const FIELD_LOOK: FieldLook = {
  ramp: 'rdylbu',
  reverse: true,
  range: 'whole',
  equalise: true,
  sun: USUAL_SUN,
  opacity: 0.7,
}

export const FIELD_RAMPS = COLOR_RAMPS.map(({ id, label, colors, kind }) => ({
  id,
  label,
  colors,
  group: COLOR_RAMP_KIND_LABELS[kind],
}))

export function fieldColors({ ramp, reverse }: Pick<FieldLook, 'ramp' | 'reverse'>): readonly string[] {
  const { colors } = FIELD_RAMPS.find(({ id }) => id === ramp) ?? FIELD_RAMPS[0]
  return reverse ? [...colors].reverse() : colors
}
