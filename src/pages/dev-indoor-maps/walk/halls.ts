/**
 * The tall halls for the first-person view. On the map a hall leaves out what would hide the open floor. Someone inside
 * sees all of its storeys from each of them, so a part can name other floors for the walk (`walk`). No DOM, no map.
 */
import type { Hall } from '../hallFrames'
import { halls as onMap } from '../indoorMaterials'

export const inWalk = (hall: Hall): Hall => ({
  ...hall,
  parts: hall.parts.flatMap((part) => (!part.walk ? [part] : part.walk.length ? [{ ...part, floors: part.walk }] : [])),
})

export const halls = onMap.map(inWalk)
