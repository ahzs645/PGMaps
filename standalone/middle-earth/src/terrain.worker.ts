import { terrain, type TerrainSource } from './terrain'
import { surface, type Camera, type Painting } from './background'
let render: ReturnType<typeof terrain>
const prepare = surface()
self.onmessage = ({ data }: MessageEvent<Camera & { source?: TerrainSource }>) => {
  if (data.source) render = terrain(data.source)
  const { canvas, context, view } = prepare(data)
  const blank = render(context, view)
  const bitmap = canvas.transferToImageBitmap()
  self.postMessage({ view: data.view, ratio: data.ratio, bitmap, blank } satisfies Painting, {
    transfer: [bitmap, blank],
  })
}
