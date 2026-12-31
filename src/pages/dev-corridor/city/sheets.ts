import { CanvasTexture } from 'three'
import type { CityData } from './sceneData'

/** Half the side in metres of the square round downtown that has a sheet of its own, at twice the detail. */
export const CENTRE = 2000

type Box = CityData['bounds']
type Paint = (canvas: HTMLCanvasElement, box: Box) => void

/** Two canvases painted alike: one over the whole model, one over its centre. */
export function paintedSheets(bounds: Box, size: number) {
  const boxes: Box[] = [bounds, [-CENTRE, -CENTRE, CENTRE, CENTRE]]
  const [whole, middle] = boxes.map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const texture = new CanvasTexture(canvas)
    texture.anisotropy = 2
    return texture
  })
  const textures = [whole, middle]
  return {
    whole,
    middle,
    paint(paint: Paint) {
      textures.forEach((texture, i) => {
        paint(texture.image, boxes[i])
        texture.needsUpdate = true
      })
    },
    dispose() {
      for (const texture of textures) {
        texture.dispose()
        texture.image.width = texture.image.height = 1
      }
    },
  }
}
