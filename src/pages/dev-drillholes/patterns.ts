import type { CSSProperties } from 'react'
import { GROUPS } from '@/lib/drillholes/sites'

/**
 * A mark for each rock group, after the signs geologists already read: dots for loose cover, dashes for
 * bedding, v for lava, crosses for intrusions, waves for banding, triangles for broken rock. One tile in
 * SVG, `SIZE` pixels square; a group with none stays plain.
 */
const SIZE = 12
const MARKS: Record<(typeof GROUPS)[number]['label'], string | null> = {
  'Overburden or casing': '<circle cx="3" cy="3" r="1.1" fill="INK"/><circle cx="9" cy="9" r="1.1" fill="INK"/>',
  'Not grouped': null,
  Sedimentary: '<path d="M0 3h7M6 9h6" stroke="INK"/>',
  Volcanic: '<path d="M1 2l2 4 2-4M7 8l2 4 2-4" stroke="INK" fill="none"/>',
  Intrusive: '<path d="M3 .5v5M.5 3h5M9 6.5v5M6.5 9h5" stroke="INK"/>',
  Metamorphic: '<path d="M0 4q3-3 6 0t6 0M0 10q3-3 6 0t6 0" stroke="INK" fill="none"/>',
  'Fault or breccia': '<path d="M.5 5.5l2.5-4 2.5 4zM6.5 11.5l2.5-4 2.5 4z" stroke="INK" fill="none"/>',
  'Vein or mineralized': '<path d="M-1 13L13-1M-1 1L1-1M11 13l2-2" stroke="INK"/>',
}
/** Between the darkest and lightest colour a person can choose. */
const LIGHT = 0.6

/** Black on light colours and white on dark ones, since a person can choose the colour. */
export function inkOn(color: string): string {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255)
  return 0.299 * red + 0.587 * green + 0.114 * blue > LIGHT ? '#000000' : '#ffffff'
}

/** A rock group's colour, with its mark on top. */
export function rockFill(group: number, color: string, marked: boolean): CSSProperties {
  const mark = MARKS[GROUPS[group].label]
  if (!marked || !mark) return { background: color }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" opacity=".6">${mark.replace(/INK/g, inkOn(color))}</svg>`
  return { backgroundColor: color, backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }
}
