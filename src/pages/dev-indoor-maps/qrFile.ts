/** A QR code with a line or two under it, laid out once for the picture and the vector file. No DOM. */
import { qrPath, QUIET } from './qr'

/** In modules, the code's own unit. */
export function qrLayout(code: readonly (readonly boolean[])[], caption: readonly string[]) {
  const width = code.length + 2 * QUIET
  let y = width - 0.5
  const text = caption.map((line, i) => {
    // A long name is made smaller rather than cut.
    const size = Math.min(i ? 2.2 : 3.2, (width - 2) / (line.length * 0.56))
    y += size * 1.15
    return { line, size, y, bold: !i }
  })
  return { width, height: caption.length ? y + 2 : width, quiet: QUIET, text }
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const n = (value: number) => String(Math.round(value * 100) / 100)

export function qrSvg(code: readonly (readonly boolean[])[], caption: readonly string[] = []): string {
  const { width, height, text } = qrLayout(code, caption)
  const words = text.map(
    ({ line, size, y, bold }) =>
      `<text x="${n(width / 2)}" y="${n(y)}" font-size="${n(size)}"${bold ? ' font-weight="bold"' : ''}>${escape(line)}</text>`,
  )
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width * 8)}" height="${n(height * 8)}">` +
    `<path fill="#fff" d="M0 0h${n(width)}v${n(height)}h-${n(width)}z"/><path d="${qrPath(code)}" shape-rendering="crispEdges"/>` +
    `<g font-family="Helvetica, Arial, sans-serif" text-anchor="middle">${words.join('')}</g></svg>`
  )
}
