import textureUrl from './nevada.png?url'
import ridgesUrl from './ridges.png?url'
import { fetchBytes } from '@/lib/fetchJson'
import { width, height, ridgeRows, ridgeWidth, terrainElevation } from './matching/terrainElevation'
export { west, east, north, south, density, width, height } from './matching/terrainElevation'
import type { Elevations } from './state/trip'
export type { Elevations } from './state/trip'

async function ridgeSamples() {
  const [{ decode }, { bytes }] = await Promise.all([import('fast-png'), fetchBytes(ridgesUrl)])
  const image = decode(bytes)
  if (
    image.width !== ridgeWidth ||
    image.height !== ridgeRows ||
    image.channels !== 1 ||
    !(image.data instanceof Uint16Array)
  )
    throw Error('Unexpected USGS detail grid')
  return image.data
}

export async function readTerrain(): Promise<Elevations> {
  // A lost or unavailable detail file leaves the regional map usable.
  const details = ridgeSamples().catch(() => undefined)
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
  const fine = await details
  return { data, fine, at: terrainElevation(data, fine) }
}
