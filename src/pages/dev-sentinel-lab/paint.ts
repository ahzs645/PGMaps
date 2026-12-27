import { codes, type Result } from './analysis'

export type View = 'swipe' | 'difference' | 'imagery' | 'dates'
export const photos = (view: View) => view === 'dates' || view === 'imagery'
export function legend(r: Result, view: View) {
  const burn = r.metric === 'dNBR'
  const item = (code: number, label: string, color: string, opacity: number) => ({ code, label, color, opacity })
  return [
    ...(view === 'difference'
      ? [
          item(codes.original, 'Original only', '#ffbb39', 245),
          item(codes.comparison, r.method === 'interp' ? 'Bilinear only' : 'Model only', '#54dcff', 255),
          item(codes.both, 'Both', '#ee7656', 98),
        ]
      : [
          burn
            ? item(codes.both, 'Possible burn or clearing', '#ff6531', 132)
            : item(codes.both, 'Possible water', '#19c2fc', 175),
        ]),
    ...(r.exclude ? [item(codes.excluded, 'Excluded water', '#1b95e7', 150)] : []),
    item(codes.missing, 'No data', '#cacfd3', 188),
  ]
}
/** A transparent pixel leaves the September 2021 photograph visible. */
export function paint(r: Result, view: View, right: boolean) {
  const { grid } = r
  const img = new ImageData(grid.width, grid.height)
  const colors = new Uint32Array(256)
  for (const { code, color, opacity } of legend(r, view)) {
    const rgb = parseInt(color.slice(1), 16)
    colors[code] = new Uint32Array(new Uint8Array([rgb >> 16, rgb >> 8, rgb, opacity]).buffer)[0]
  }
  if (view === 'swipe') colors[right ? codes.comparison : codes.original] = colors[codes.both]
  const pixels = new Uint32Array(img.data.buffer)
  for (let i = 0; i < pixels.length; i++) pixels[i] = colors[grid.values[i]]
  return img
}
