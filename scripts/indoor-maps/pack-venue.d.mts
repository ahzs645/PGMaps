import type { Venue } from '../../src/pages/dev-indoor-maps/venue/places'

export interface VenueReceipt {
  format: string
  version: number
  sha256: string
  visitor: { revision: string; sha256: string }
  network: string
  logos: Record<string, { file: string; source: string }>
}
export function withDrawRoute(source: string): string
export function withBearing(source: string): string
export function packVenue(): Promise<{ bytes: Uint8Array; venue: Venue; receipt: VenueReceipt }>
