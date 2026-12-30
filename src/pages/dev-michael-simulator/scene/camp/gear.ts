import { fromBase64 } from '@/lib/bytes'
import { Shapes } from '../shapes'
import { gear } from './gear.generated'

// These are the small CC0 parts baked by scripts/michael-simulator/camp.
// Decode at scene construction. The engine receives ordinary indexed solids.
export function equipment(name: keyof typeof gear, palette: number[]) {
  const g = new Shapes()
  const bytes = new DataView(fromBase64(gear[name]).buffer)
  const vertices = bytes.getUint16(0, true)
  const metres = (at: number) => bytes.getInt16(at, true) / 1000
  let at = 2
  for (let i = 0; i < vertices; i++, at += 7) {
    g.point(metres(at), metres(at + 2), metres(at + 4), palette[bytes.getUint8(at + 6)])
  }
  const stride = vertices <= 256 ? 1 : 2
  for (; at < bytes.byteLength; at += stride) {
    g.i.push(stride === 1 ? bytes.getUint8(at) : bytes.getUint16(at, true))
  }
  return g
}
