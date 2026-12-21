import { ink, paper, setDarkInk } from './terrain'

export type Run = { text: string; face: 'Wynn' | 'Upright'; bold: boolean; spacing: number; cut: boolean }
export type LetteringSource = { runs: Run[]; fontData: ArrayBuffer[]; darkMode: boolean }
export type Sprite = { x: number; y: number; width: number; advance: number }
export type LetterSheet = { bitmap: ImageBitmap; small: ImageBitmap; sprites: Sprite[]; em: number; height: number }

// Typeset whole lines once, except where a curved baseline needs separate
// glyphs. Even source rectangles also address the half-size sheet exactly.
async function typeset({ runs, fontData, darkMode }: LetteringSource) {
  if (darkMode) setDarkInk()
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
  await Promise.all(
    fontData.map(async (bytes, i) => {
      const face = new FontFace(i === 2 ? 'Upright' : 'Wynn', bytes, { weight: i === 1 ? '700' : '400' })
      fonts.add(await face.load())
    }),
  )
  const em = 32,
    height = 2 * em
  const canvas = new OffscreenCanvas(4096, 1)
  const c = canvas.getContext('2d')!
  function font(run: Run) {
    c.font = (run.bold ? '700 ' : '400 ') + em + 'px ' + run.face
    c.letterSpacing = run.spacing * em + 'px'
  }
  let x = 0,
    y = 0
  const sprites = runs.map((run) => {
    font(run)
    const advance = c.measureText(run.text).width / em
    const width = 2 * Math.ceil(((advance + 1) * em) / 2)
    if (x + width > canvas.width) {
      x = 0
      y += height
    }
    const sprite = { x, y, width, advance }
    x += width
    return sprite
  })
  canvas.height = y + height
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = em * 0.29
  c.strokeStyle = paper
  runs.forEach((run, i) => {
    const s = sprites[i]
    const cx = s.x + s.width / 2,
      cy = s.y + height / 2
    font(run)
    if (run.cut) {
      c.fillStyle = paper
      c.beginPath()
      c.roundRect(cx - em * 0.64, cy - em * 0.72, em * 1.28, em * 1.44, em * 0.42)
      c.fill()
    }
    c.fillStyle = ink
    c.strokeText(run.text, cx, cy)
    c.fillText(run.text, cx, cy)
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
