/**
 * Advance widths of the PDF standard Helvetica faces, so a sheet can be laid out without a browser
 * or a PDF library: header fields placed side by side, table cells and legend labels fitted. The
 * numbers are the per-1000-em widths jsPDF itself uses for characters 32–126, which accented
 * letters share with their base letter; anything else is measured as an average glyph. No DOM or
 * network access. Great Forest is measured from its own advances (`greatForestMetrics.generated.json`).
 */
import greatForest from './greatForestMetrics.generated.json' with { type: 'json' }

/* prettier-ignore */
const HELVETICA = [
  280,280,350,550,550,890,660,190,330,330,390,580,280,330,280,280,550,550,550,550,550,550,550,550,550,550,280,280,
  580,580,580,550,1010,660,660,720,720,660,610,780,720,280,500,660,550,830,720,780,660,780,720,660,610,720,660,940,
  660,660,610,280,280,280,470,550,330,550,550,500,550,550,280,550,550,220,220,500,220,830,550,550,550,550,330,500,
  280,550,500,720,500,500,500,330,260,330,580,
]
/* prettier-ignore */
const HELVETICA_BOLD = [
  280,330,470,550,550,890,720,240,330,330,390,580,280,330,280,280,550,550,550,550,550,550,550,550,550,550,330,330,
  580,580,580,610,970,720,720,720,720,660,610,780,720,280,550,720,610,830,720,780,660,780,720,660,610,720,660,940,
  660,660,610,330,280,330,580,550,330,550,610,550,610,550,330,610,610,280,280,550,280,890,610,610,610,610,390,550,
  330,610,550,780,550,550,500,390,280,390,580,
]
const DEGREE = 400
const OTHER = 556

export type SheetFontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic'

/**
 * The faces a sheet sets text in. Helvetica and Times are the PDF standard fonts. The Great Forest
 * faces (`public/illustrated-map/fonts/great-forest`) are embedded where they are used: Small Caps
 * for names, Simplified for display lettering.
 */
export type SheetFontFamily = 'helvetica' | 'times' | 'great-forest' | 'great-forest-display'

const GREAT_FOREST: Record<
  'great-forest' | 'great-forest-display',
  { unitsPerEm: number; advances: Record<string, number> }
> = { 'great-forest': greatForest.smallcaps, 'great-forest-display': greatForest.simplified }
const isGreatForest = (family?: SheetFontFamily): family is 'great-forest' | 'great-forest-display' =>
  family === 'great-forest' || family === 'great-forest-display'

/** Great Forest metrics: its own advances; a character it lacks is as wide as its `n`. */
function greatForestWidth(text: string, size: number, family: 'great-forest' | 'great-forest-display') {
  const { unitsPerEm, advances } = GREAT_FOREST[family]
  let units = 0
  for (const character of text) units += advances[character] ?? advances[character.normalize('NFD')[0]] ?? advances.n
  return (units * size) / unitsPerEm
}

/** Width of `text` in points at `size` points. Italic is measured as the upright face. */
export function textWidth(
  text: string,
  size: number,
  style: SheetFontStyle = 'normal',
  family?: SheetFontFamily,
): number {
  if (isGreatForest(family)) return greatForestWidth(text, size, family)
  const table = style === 'bold' || style === 'bolditalic' ? HELVETICA_BOLD : HELVETICA
  let units = 0
  for (const character of text) {
    // An accented letter (é, ñ, Å) is as wide as its letter in Helvetica.
    const code = character.normalize('NFD').charCodeAt(0)
    units += code >= 32 && code < 127 ? table[code - 32] : character === '°' ? DEGREE : OTHER
  }
  return (units * size) / 1000
}

/** `text` cut to fit `maxWidth`, ending in "..." when it was shortened. */
export function fitText(text: string, size: number, maxWidth: number, style: SheetFontStyle = 'normal'): string {
  if (textWidth(text, size, style) <= maxWidth) return text
  const ellipsis = '...'
  let end = text.length
  while (end > 0 && textWidth(text.slice(0, end) + ellipsis, size, style) > maxWidth) end--
  return end > 0 ? text.slice(0, end).trimEnd() + ellipsis : ''
}

/** Greedy word wrap to `maxWidth`; a word longer than a line is cut to fit it. */
export function wrapText(text: string, size: number, maxWidth: number, style: SheetFontStyle = 'normal'): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word
      if (textWidth(candidate, size, style) <= maxWidth) line = candidate
      else {
        if (line) lines.push(line)
        line = textWidth(word, size, style) <= maxWidth ? word : fitText(word, size, maxWidth, style)
      }
    }
    lines.push(line)
  }
  return lines
}

/** Line height as a share of the type size, for labels set in more than one line. */
export const LABEL_LINE_HEIGHT = 1.1

/**
 * A label fitted to a box: wrap to two lines, then shrink (to `minScale` of `size`), then shorten
 * with "...", never overflow. A sheet legend cut "Riparian management zone (screen)" to
 * "Riparian management zon..." in a box that holds it on two lines.
 */
export function fitLabel(
  text: string,
  size: number,
  maxWidth: number,
  maxHeight: number,
  { minScale = 0.8, style = 'normal' as SheetFontStyle } = {},
): { lines: string[]; size: number } {
  if (textWidth(text, size, style) <= maxWidth) return { lines: [text], size }
  for (const scale of [1, 0.95, 0.9, 0.85, minScale]) {
    const s = size * scale
    if (2 * s * LABEL_LINE_HEIGHT > maxHeight) continue
    const lines = wrapText(text, s, maxWidth, style)
    if (lines.length <= 2 && lines.every((line) => textWidth(line, s, style) <= maxWidth)) return { lines, size: s }
  }
  const s = Math.max(size * minScale, Math.min(size, (size * maxWidth) / textWidth(text, size, style)))
  return { lines: [fitText(text, s, maxWidth, style)], size: s }
}
