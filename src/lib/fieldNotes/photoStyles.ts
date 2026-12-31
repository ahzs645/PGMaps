import type { PhotoEdits, PhotoSheet, PhotoStyle } from './photoSheet'

export type PhotoTarget = Pick<PhotoStyle, 'layer' | 'feature'>
const sameTarget = (a: PhotoTarget, b: PhotoTarget) => a.layer === b.layer && a.feature === b.feature

/** A layer is the default for its features. A local change only overrides the property being edited. */
export function styleFor(sheet: PhotoSheet, edits: PhotoEdits, target: PhotoTarget) {
  const layer = edits.styles.find((s) => s.layer === target.layer && s.feature === undefined)
  const feature = target.feature === undefined ? undefined : edits.styles.find((s) => sameTarget(s, target))
  return {
    color: feature?.color ?? layer?.color ?? sheet.layers[target.layer].color,
    fill: feature?.fill ?? layer?.fill ?? 0,
  }
}

export function stylePhoto(
  edits: PhotoEdits,
  target: PhotoTarget,
  change?: Pick<PhotoStyle, 'color' | 'fill'>,
): PhotoEdits {
  const previous = edits.styles.find((s) => sameTarget(s, target))
  const styles = edits.styles.filter((s) => !sameTarget(s, target))
  if (change) styles.push({ ...previous, layer: target.layer, feature: target.feature, ...change })
  return { ...edits, styles }
}

export function canFill(sheet: PhotoSheet, target: PhotoTarget) {
  const mask = sheet.layers[target.layer].mask
  return !!mask?.spans.some((span) => target.feature === undefined || span[3] === target.feature)
}
