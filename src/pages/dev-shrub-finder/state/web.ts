import * as Effect from 'effect/Effect'
import { Atom } from 'effect/reactivity'

import { gridFromPicture, type ShrubGrid, type ShrubPlots } from '@/lib/forestry/shrubs/findShrubs'
import { toolRuntime } from '@/lib/state/runtime'
import { DataFiles } from '@/lib/state/services'

const FOLDER = '/data/forestry-shrubs'

export const shrubPlotsAtom = toolRuntime
  .atom(
    Effect.flatMap(DataFiles, (files) =>
      Effect.tryPromise((signal) => files.json<ShrubPlots>(`${FOLDER}/plots.json`, signal)),
    ),
  )
  .pipe(Atom.keepAlive, Atom.withLabel('shrub-finder:plots'))

/** The picture's numbers, read without the browser's colour handling, which would change them. */
async function decode(bytes: Uint8Array): Promise<ShrubGrid> {
  const picture = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  })
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser could not read the example’s picture.')
  context.drawImage(picture, 0, 0)
  picture.close()
  return gridFromPicture(canvas.width, canvas.height, context.getImageData(0, 0, canvas.width, canvas.height).data)
}

export const shrubGridAtom = Atom.family((id: number) =>
  toolRuntime
    .atom(
      Effect.flatMap(DataFiles, (files) =>
        Effect.tryPromise(async (signal) => decode(await files.bytes(`${FOLDER}/${id}.png`, signal))),
      ),
    )
    .pipe(Atom.keepAlive, Atom.withLabel(`shrub-finder:grid:${id}`)),
)
