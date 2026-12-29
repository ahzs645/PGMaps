/**
 * What makes two library items "the same" across devices: a hash of their normalised content.
 *
 * The canonical text is the kind, the title (trimmed, NFC, runs of space as one) and the geometry's
 * longitude and latitude at `COORDINATE_DECIMALS` (elevations, notes, tags, colour and source are
 * left out, so editing a note never makes a shared item new). Two independent 32-bit FNV-1a style
 * streams make a 64-bit hash, written as 16 hex characters: pure JavaScript, so Hermes needs no
 * crypto module for it.
 *
 * Collisions: a hash only proposes a match. Where both items are at hand the caller confirms with
 * `sameContent`, which compares the canonical text itself, so a collision can never merge two
 * different items. Only an item matched by a sender's `originHash` (its geometry was simplified to
 * fit a link) is matched on the hash alone; at 64 bits the chance of an accidental match among a
 * person's items is about n² / 3.7 × 10¹⁹.
 */
import { roundCoordinate, type LibraryContent, type LibraryGeometry, type Position } from './model'

function flat(position: Position): string {
  return roundCoordinate(position[0]) + ',' + roundCoordinate(position[1])
}

function geometryText(geometry: LibraryGeometry | null): string {
  if (!geometry) return '-'
  if (geometry.type === 'Point') return 'P' + flat(geometry.coordinates)
  if (geometry.type === 'LineString') return 'L' + geometry.coordinates.map(flat).join(';')
  return 'A' + geometry.coordinates.map((ring) => ring.map(flat).join(';')).join('|')
}

/** The text the hash is taken of. */
export function canonicalContent(content: Pick<LibraryContent, 'kind' | 'title' | 'geometry'>): string {
  const title = content.title.normalize('NFC').replace(/\s+/g, ' ').trim()
  return content.kind + '\n' + title + '\n' + geometryText(content.geometry)
}

/** 64-bit hash of a string as 16 lower-case hex characters. */
export function hash64(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x5bd1e995)
    b ^= b >>> 15
  }
  // Final mix so short inputs spread over every bit.
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b)
  a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35)
  a ^= a >>> 16
  b = Math.imul(b ^ (b >>> 16), 0x27d4eb2f)
  b = Math.imul(b ^ (b >>> 13), 0x165667b1)
  b ^= b >>> 16
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}

export function contentHash(content: Pick<LibraryContent, 'kind' | 'title' | 'geometry'>): string {
  return hash64(canonicalContent(content))
}

/** True only when the canonical text is equal, not just the hash. */
export function sameContent(
  a: Pick<LibraryContent, 'kind' | 'title' | 'geometry'>,
  b: Pick<LibraryContent, 'kind' | 'title' | 'geometry'>,
): boolean {
  return canonicalContent(a) === canonicalContent(b)
}
