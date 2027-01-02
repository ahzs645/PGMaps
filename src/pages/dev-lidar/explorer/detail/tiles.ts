import type { SceneTile } from '@pgmaps/geo-toolkit/visualizations/react'
import { channelFor, pointColors, type Attribute, type Channel, type Ramp, type Range } from '../attributes'
import { evaluateBoundaries, type Outline } from '../boundaries/geometry'
import type { Cloud } from '../cloud'
import {
  colorPoints,
  dimmedColors,
  instanceScores,
  pointLayout,
  selectRows,
  type Filters,
  type Selection,
} from '../sceneData'

/** Which returns are drawn. The same filters as the overview's, tested on each node's own returns. */
export interface Choice {
  filters: Filters
  model: string
  /** The attribute that `field` and `hidden` are about. */
  filterBy: Attribute
  outlines: Outline[] | null
}
/** Their colours. Range, categories and palette are the overview's, so a node never stands out from it. */
export interface Look {
  channel: Channel
  model: string
  ramp: Ramp
  reverse: boolean
  range: Range
  dim: boolean
}

const modelOf = (cloud: Cloud, id: string) => cloud.models.find((m) => m.id === id) ?? cloud.models[0]

/** An attribute of a node, read with the names, colours and range that the overview gives it. */
export const nodeChannel = (
  node: Cloud,
  model: string,
  { key, domain, categories, categoryColor }: Channel,
): Channel => ({
  ...channelFor(node, modelOf(node, model), key),
  domain,
  categories,
  categoryColor,
})

/** A return picked from a piece of the file, with the attribute it is coloured by. */
export interface DetailPick {
  cloud: Cloud
  row: number
  channel: Channel
}

interface Made {
  choice: Choice
  selection: Selection
  layout: ReturnType<typeof pointLayout>
  look?: Look
  colors: Uint8Array
}

/** Filters and colours a node once for each setting. A new colour keeps its positions, which stay on the GPU. */
export function tileMaker() {
  const made = new WeakMap<Cloud, Made>()
  return (node: Cloud, choice: Choice, look: Look, firstIndex: number): SceneTile & { rows: Uint32Array } => {
    let held = made.get(node)
    if (!held || held.choice !== choice) {
      const model = modelOf(node, choice.model)
      const boundary = choice.outlines && evaluateBoundaries(node, choice.outlines).mask
      const selection = selectRows(node, channelFor(node, model, choice.filterBy), model, choice.filters, boundary)
      held = {
        choice,
        selection,
        layout: pointLayout(node, selection, false, Infinity),
        colors: new Uint8Array(),
      }
      made.set(node, held)
    }
    if (held.look !== look) {
      const channel = nodeChannel(node, look.model, look.channel)
      const base = pointColors(node, channel, look.ramp, look.reverse, look.range)
      const scores = look.dim ? instanceScores(node, 'points', look.model, channel.key) : undefined
      held.look = look
      held.colors = colorPoints(held.layout, scores ? dimmedColors(base, scores) : base, held.selection.visible).colors
    }
    return { positions: held.layout.positions, colors: held.colors, rows: held.layout.indices, firstIndex }
  }
}
