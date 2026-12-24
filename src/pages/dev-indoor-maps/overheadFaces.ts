/**
 * The type of the overhead campus map. UNBC sets it in Helvetica Neue, which is bought from its maker and is not
 * in PGMaps. Each face names it first, for a computer that has it; the fonts in `fonts/` are open ones close to it,
 * and a person can choose font files of their own (`docs/indoor-maps.md`, "To print"). No DOM.
 */
import type { SheetFace } from '@/lib/mapSheet/drawOps'
import type { SheetFont } from '@/lib/mapSheet/sheetFont'
import type { SheetFontStyle } from '@/lib/mapSheet/textMetrics'

export type FaceId = 'black' | 'bold' | 'condensed-bold' | 'condensed-italic' | 'light-italic'

interface FaceDefinition {
  /** What it is for on the map. */
  use: string
  /** As its maker names it. */
  exact: string
  /** Its PostScript and full names in the editions there are, UNBC's first. */
  local: readonly string[]
  /** The open font it is drawn from otherwise. */
  nearest: string
  /** That font's name in the project's own file. */
  open: string
  face: SheetFace
  /** Where nothing better can be had. */
  plain: SheetFontStyle
}

const define = (
  id: FaceId,
  weight: number,
  look: { italic?: boolean; condensed?: boolean },
  words: Pick<FaceDefinition, 'use' | 'exact' | 'nearest' | 'local' | 'plain'>,
): FaceDefinition => {
  const open = 'Campus Sheet ' + id.replace(/(^|-)./g, (part) => part.replace('-', ' ').toUpperCase())
  return {
    ...words,
    open,
    face: {
      id,
      weight,
      ...look,
      families: [...words.local, open, 'Helvetica Neue', 'Helvetica', 'Arial', 'sans-serif'],
    },
  }
}

export const sheetFaces: Readonly<Record<FaceId, FaceDefinition>> = {
  black: define(
    'black',
    900,
    {},
    {
      use: 'Title and numbers',
      exact: '95 Black',
      nearest: 'Aileron Black',
      local: [
        'HelveticaNeueLTPro-Blk',
        'Helvetica Neue LT Pro 95 Black',
        'HelveticaNeueLTStd-Blk',
        'Helvetica Neue LT Std 95 Black',
        'HelveticaNeue-Black',
      ],
      plain: 'bold',
    },
  ),
  bold: define(
    'bold',
    700,
    {},
    {
      use: 'Building names',
      exact: '75 Bold',
      nearest: 'TeX Gyre Heros Bold',
      local: [
        'HelveticaNeueLTPro-Bd',
        'Helvetica Neue LT Pro 75 Bold',
        'HelveticaNeueLTStd-Bd',
        'Helvetica Neue LT Std 75 Bold',
        'HelveticaNeue-Bold',
      ],
      plain: 'bold',
    },
  ),
  'condensed-bold': define(
    'condensed-bold',
    700,
    { condensed: true },
    {
      use: 'Roads and parking lots',
      exact: '77 Condensed Bold',
      nearest: 'TeX Gyre Heros Condensed Bold',
      local: [
        'HelveticaNeue-CondensedBold',
        'Helvetica Neue Condensed Bold',
        'HelveticaNeueLTPro-BdCn',
        'Helvetica Neue LT Pro 77 Bold Condensed',
        'HelveticaNeueLTStd-BdCn',
        'Helvetica Neue LT Std 77 Bold Condensed',
      ],
      plain: 'bold',
    },
  ),
  'condensed-italic': define(
    'condensed-italic',
    400,
    { condensed: true, italic: true },
    {
      use: 'Where the roads go',
      exact: '57 Condensed Oblique',
      nearest: 'TeX Gyre Heros Condensed Italic',
      local: [
        'HelveticaNeueLTPro-CnO',
        'Helvetica Neue LT Pro 57 Condensed Oblique',
        'HelveticaNeueLTStd-CnO',
        'Helvetica Neue LT Std 57 Condensed Oblique',
      ],
      plain: 'italic',
    },
  ),
  'light-italic': define(
    'light-italic',
    300,
    { italic: true },
    {
      use: 'Date',
      exact: '46 Light Italic',
      nearest: 'Aileron Light Italic',
      local: [
        'HelveticaNeueLTPro-LtIt',
        'Helvetica Neue LT Pro 46 Light Italic',
        'HelveticaNeueLTStd-LtIt',
        'Helvetica Neue LT Std 46 Light Italic',
        'HelveticaNeue-LightItalic',
      ],
      plain: 'italic',
    },
  ),
}
export const faceIds = Object.keys(sheetFaces) as FaceId[]

/** Which of the map's faces a font is, by what its file says of itself. */
export function faceOf(font: Pick<SheetFont, 'postScriptName' | 'fullName' | 'weight' | 'condensed' | 'italic'>) {
  const known = faceIds.find((id) => sheetFaces[id].local.some((n) => n === font.postScriptName || n === font.fullName))
  if (known) return known
  const words = font.fullName + ' ' + font.postScriptName.replace(/([a-z])([A-Z])/g, '$1 $2')
  const condensed = font.condensed || /\b(cond|cn|narrow)|(Bd|Lt|Md)Cn|Cn(O|It)?\b/i.test(words)
  const italic = font.italic || /italic|oblique/i.test(words)
  const { weight } = font
  if (condensed)
    return italic ? (weight < 600 ? 'condensed-italic' : null) : weight >= 600 && weight < 850 ? 'condensed-bold' : null
  if (italic) return weight <= 350 ? 'light-italic' : null
  return weight >= 800 ? 'black' : weight >= 600 ? 'bold' : null
}

export type ChosenFonts = Partial<Record<FaceId, SheetFont>>
