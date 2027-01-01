export function binaryGrid(data: string, size: number, format: 'byte'): Uint8Array
export function binaryGrid(data: string, size: number, format: 'short'): Int16Array
export function binaryGrid(data: string, size: number, format: 'unsigned'): Uint16Array
export function binaryGrid(
  data: string,
  size: number,
  format: 'byte' | 'short' | 'unsigned',
): Uint8Array | Int16Array | Uint16Array {
  const raw = atob(data)
  if (raw.length !== size * (format === 'byte' ? 1 : 2)) throw Error('Incomplete observation grid')
  if (format === 'byte') return Uint8Array.from(raw, (c) => c.charCodeAt(0))
  const values = format === 'short' ? new Int16Array(size) : new Uint16Array(size)
  for (let i = 0; i < size; i++) values[i] = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)
  return values
}
export type EventGrid = {
  width: number
  height: number
  bounds: [number, number, number, number]
  days: Uint16Array
  error: Uint8Array
}
export function eventAt({ bounds: [w, s, e, n], width, height, days, error }: EventGrid, lng: number, lat: number) {
  const x = Math.floor(((lng - w) * width) / (e - w)),
    y = Math.floor(((n - lat) * height) / (n - s))
  const k = y * width + x
  return x >= 0 && x < width && y >= 0 && y < height && days[k] ? { day: days[k], error: error[k] } : null
}
export function eventLabel(year: number, day: number) {
  return new Date(Date.UTC(year, 0, day)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/** Last change to the map's recent/older event classes, independent of the timeline cursor. */
export function eventFrame(days: Uint16Array, day: number, highlightDays = 2) {
  let frame = 0
  for (const d of days) {
    if (!d || d > day) continue
    frame = Math.max(frame, d + highlightDays <= day ? d + highlightDays : d)
  }
  return frame
}
