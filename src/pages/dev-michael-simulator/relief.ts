import textureUrl from './nevada.png?url'
import { width, height, terrainElevation } from './matching/terrainElevation'
export { west, east, north, south, density, width, height } from './matching/terrainElevation'
import type { Elevations } from './state/trip'
export type { Elevations } from './state/trip'

export async function readTerrain(): Promise<Elevations> {
  const image = new Image()
  image.src = textureUrl
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  if (image.naturalWidth !== width || image.naturalHeight !== height) throw Error('Unexpected Nevada elevation grid')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, width, height).data
  const data = new Uint8ClampedArray(width * height)
  for (let i = 0; i < data.length; i++) data[i] = pixels[i * 4]
  return { data, at: terrainElevation(data) }
}
