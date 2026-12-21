import { createLabelLayout, type PlacedLabel } from '@pgmaps/geo-toolkit/map/illustration/labels'
import { surface, type Camera, type Painting } from './background'
import { typography, type Gloss } from './lettering'
import { setDarkInk } from './terrain'
import type { Atlas } from './model'
export type LetteringSource = { atlas: Atlas; fontData: ArrayBuffer[]; darkMode: boolean }
let render: ReturnType<typeof typography>
const prepare = surface(false)

async function draw({ data }: MessageEvent<Camera & { source?: LetteringSource }>) {
  const { source, view, ratio, key, obstacles } = data
  if (source) {
    if (source.darkMode) setDarkInk()
    const fonts = (self as unknown as { fonts: FontFaceSet }).fonts
    await Promise.all(
      source.fontData.map(async (bytes, i) => {
        const face = new FontFace(i === 2 ? 'Upright' : 'Wynn', bytes, { weight: i === 1 ? '700' : '400' })
        fonts.add(await face.load())
      }),
    )
    render = typography(source.atlas)
  }
  const { canvas, context } = prepare(data)
  const layout = createLabelLayout<Gloss>({ ...view, zoom: view.scale, obstacles })
  const hits: PlacedLabel<Gloss>[] = []
  const place = layout.place
  layout.place = (item) => {
    const result = place(item)
    if (result?.value) hits.push(result)
    return result
  }
  // GeoToolkit's text helpers use only the 2D methods common to both canvas types.
  render.paint(context as unknown as CanvasRenderingContext2D, view, layout)
  const bitmap = canvas.transferToImageBitmap()
  self.postMessage({ view, ratio, key, bitmap, hits } satisfies Painting, { transfer: [bitmap] })
}

self.onmessage = (event) => {
  // Surface async font decoding failures to the loader's retry handler.
  void draw(event).catch((error) => {
    setTimeout(() => {
      throw error
    })
  })
}
