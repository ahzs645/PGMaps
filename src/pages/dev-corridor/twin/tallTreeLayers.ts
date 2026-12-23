/** Trees tall enough to reach a wire, drawn at their scanned place and height, as the scanned treetops are. */
import type { Layer } from '@deck.gl/core'
import { LineLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import { coniferMesh } from '@pgmaps/geo-toolkit/calculations/canopy'
import { chosen, rgb, type Ground, type Vertex } from './drawing'
import { reachColors, towardsWire, type TallTree } from './tallTrees'

// The shape is drawn, as for the scanned treetops; the place and the height are measured.
const mesh = coniferMesh(7, 3)

export interface TallTreeScene {
  trees: readonly TallTree[]
  picked: string | null
  onPick: (tree: TallTree) => void
  onHover: (tree: TallTree | null) => void
}

export function tallTreeLayers({ trees, picked, onPick, onHover }: TallTreeScene, ground: Ground): Layer[] {
  const standing = trees.flatMap((tree) => {
    const base = ground(tree.point, `tree:${tree.id}`)
    return base === null ? [] : [{ tree, base }]
  })
  type Standing = (typeof standing)[number]
  return [
    new SimpleMeshLayer<Standing>({
      id: 'tall-trees',
      data: standing,
      mesh,
      getPosition: ({ tree, base }): Vertex => [...tree.point, base],
      getScale: ({ tree: { height } }): Vertex => {
        const radius = Math.min(3.8, height * 0.24) * 0.9
        return [radius, radius, height]
      },
      getColor: ({ tree }) => (tree.id === picked ? chosen : rgb(reachColors[tree.reach])),
      updateTriggers: { getColor: picked },
      // Lit from every side: these are marks, and their colour has to read the same all round.
      material: { ambient: 0.85, diffuse: 0.4, shininess: 4, specularColor: [5, 5, 5] },
      pickable: true,
      onClick: ({ object }) => {
        if (object) onPick(object.tree)
      },
      onHover: ({ object }) => onHover(object?.tree ?? null),
    }),
    // The chosen one as it would lie at its closest to the wire: from its foot, its own length that way.
    new LineLayer<Standing>({
      id: 'tall-tree-fall',
      data: standing.filter(({ tree }) => tree.id === picked),
      getSourcePosition: ({ tree, base }): Vertex => [...tree.point, base],
      getTargetPosition: ({ tree, base }): Vertex => {
        const share = tree.height / tree.nearest.distance
        return [...towardsWire(tree, tree.nearest.level * share), base + tree.nearest.up * share]
      },
      getColor: chosen,
      getWidth: 3,
    }),
  ]
}
