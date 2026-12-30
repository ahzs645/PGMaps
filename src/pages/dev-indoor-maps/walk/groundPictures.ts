/** What each kind of ground of the first-person view looks like, for its own picture and for an engine. No DOM. */
import { groundTile, type GroundImage, type GroundKind } from '../groundTextures'
import { groundColour } from './outdoors'

/** The picture of each kind of ground. What is not here is drawn in one colour. */
const pictures: Record<string, GroundKind> = {
  ...{ grass: 'grass', woods: 'woods', garden: 'garden', bed: 'bed', water: 'water', track: 'track', gravel: 'gravel' },
  ...{ road: 'asphalt', parking: 'asphalt', asphalt: 'asphalt', plaza: 'concrete', walk: 'concrete', plot: 'plot' },
  ...{
    pavers16: 'pavers16',
    'pavers-15': 'pavers-15',
    pavers0: 'pavers0',
    brick: 'pavers0',
    old: 'old',
    stone: 'stone',
    chips: 'chips',
  },
}

/** It repeats every `GROUND_PERIOD` metres. */
export function groundPicture(kind: string): GroundImage | undefined {
  const known = pictures[kind]
  return known && groundTile(known, groundColour(kind, 'real'))
}
