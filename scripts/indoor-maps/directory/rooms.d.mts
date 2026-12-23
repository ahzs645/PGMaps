import type { Campus } from '../../../src/pages/dev-indoor-maps/campus'
export function visitorDirectory(): Promise<Campus>
export function knownRooms(): Promise<{ has: (room: string) => boolean }>
