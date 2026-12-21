import { surveyFonts } from './surveyText'
import { ink, paper, setDarkInk } from './terrain'

export type Run = {
  text: string
  face: 'Wynn' | 'Upright'
  bold: boolean
  fine: boolean
  spacing: number
  cut?: 'gap' | 'over' | 'forest' | 'ink'
}
export type LetteringSource = { runs: Run[]; fontData: ArrayBuffer[]; darkMode: boolean }
export type Sprite = { x: number; y: number; width: number; advance: number; maskY?: number; wide?: boolean }
export type LetterSheet = { bitmap: ImageBitmap; small: ImageBitmap; sprites: Sprite[]; em: number; height: number }

// Typeset whole lines once, except where a curved baseline needs separate
// glyphs. Even source rectangles also address the half-size sheet exactly.
async function typeset({ runs, fontData, darkMode }: LetteringSource) {
  if (darkMode) setDarkInk()
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
  await Promise.all(
    fontData.map(async (bytes, i) => {
      const [, family, weight] = surveyFonts[i]
      const face = new FontFace(family, bytes, { weight })
      fonts.add(await face.load())
    }),
  )
  const em = 32,
    height = 2 * em
  const canvas = new OffscreenCanvas(4096, 1)
  const c = canvas.getContext('2d')!
  function font(run: Run) {
    c.font = (run.bold ? '700 ' : run.fine ? '300 ' : '400 ') + em + 'px ' + run.face
    c.letterSpacing = run.spacing * em + 'px'
  }
  let x = 0,
    y = 0
  const sprites: Sprite[] = runs.map((run) => {
    font(run)
    const advance = c.measureText(run.text).width / em
    const width = 2 * Math.ceil(((advance + (run.cut ? 1.5 : 1)) * em) / 2)
    if (x + width > canvas.width) {
      x = 0
      y += height
    }
    const sprite = { x, y, width, advance }
    x += width
    return sprite
  })
  const maskTop = y + height
  canvas.height = maskTop * 2
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.strokeStyle = paper
  runs.forEach((run, i) => {
    const s = sprites[i]
    const cx = s.x + s.width / 2,
      cy = s.y + height / 2
    font(run)
    // Clear along the glyphs. A separate rectangle on each initial made
    // diagonal names look like a stack of tiles at intermediate scales.
    c.lineWidth = em * (run.cut === 'forest' ? 0.94 : run.cut ? 0.48 : 0.35)
    c.fillStyle = ink
    const origin = cx + (run.spacing * em) / 2
    if (run.cut !== 'ink') {
      s.maskY = s.y + maskTop
      s.wide = run.cut === 'forest'
      c.strokeText(run.text, origin, cy + maskTop)
      // The alpha channel is the precise paper stencil. Its RGB channels
      // also hold a single-pass version for fast animated zoom frames.
      if (run.cut === 'over') c.fillStyle = paper
      c.fillText(run.text, origin, cy + maskTop)
    }
    if (run.cut !== 'over') c.fillText(run.text, origin, cy)
  })
  const bitmap = canvas.transferToImageBitmap()
  const small = await createImageBitmap(bitmap, {
    resizeWidth: bitmap.width / 2,
    resizeHeight: bitmap.height / 2,
    resizeQuality: 'high',
  })
  self.postMessage({ bitmap, small, sprites, em, height } satisfies LetterSheet, { transfer: [bitmap, small] })
}

self.onmessage = ({ data }: MessageEvent<LetteringSource>) => {
  void typeset(data).catch((error) => {
    setTimeout(() => {
      throw error
    })
  })
}
