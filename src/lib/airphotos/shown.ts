import type { QuarterTurn } from './flyTables'
import type { PlacedThumbnail } from './reads'
import type { FrameOverPoint } from './selection'

/** A frame as the reviewer has it in front of them: which, turned how, and at what ground pixel. */
export interface ShownAirphoto {
  hit: FrameOverPoint
  rotation: QuarterTurn
  /** Where the rotation came from: fly's measurement, or the reviewer's turn. */
  rotationSource: 'digital' | 'roll' | 'chosen'
  /** The thumbnail's ground pixel, metres, once loaded. */
  pixelM: number | null
  placed: PlacedThumbnail | null
}
