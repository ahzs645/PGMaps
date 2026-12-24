import type { EditorStep } from './steps'

// What the campus editor shows on its map. Only the editor reads this; visitors see the map as it always was. No DOM.

/** Each can be switched in the Layers menu. */
export const editorLayers = {
  labels: { name: 'Room labels', description: 'Room numbers and names on the floors' },
  indoor: { name: 'Indoor walking lines', description: 'The lines directions follow in the corridors' },
  paths: { name: 'Outdoor paths', description: 'The walks between the buildings' },
  doors: { name: 'Doors', description: 'Entrances on the paths, and the doors drawn on the floors' },
  marks: { name: 'Marks', description: 'Exits, washrooms, pay stations and other public places' },
  areas: { name: 'Blocked areas', description: 'What is closed or best avoided now' },
} as const
export type EditorLayer = keyof typeof editorLayers
const layerKeys = Object.keys(editorLayers) as EditorLayer[]

export type LayerChoices = {
  /** Only what the person has switched. The rest is as the open step has it. */
  shown: Partial<Record<EditorLayer, boolean>>
  /** From 0.2, nearly see-through, to 1. */
  floor: number
  outside: number
  base: 'map' | 'satellite'
}
export const plainLayers: LayerChoices = { shown: {}, floor: 1, outside: 1, base: 'map' }
export const FAINTEST = 0.2

/**
 * What a step shows besides the labels, doors and blocked areas until something is switched, and the layers it works
 * on, which stay on the map there. A step that is not listed has neither.
 */
const steps: Partial<Record<string, { shows?: readonly EditorLayer[]; needs?: readonly EditorLayer[] }>> = {
  paths: { needs: ['paths'] },
  doors: { needs: ['paths', 'doors'] },
  places: { needs: ['marks'] },
  access: { shows: ['paths'], needs: ['doors', 'areas'] },
  // Its maps are a picture of their own, on the bare campus.
  plan: {},
  walk: { shows: ['paths', 'marks'] },
}
const always: readonly EditorLayer[] = ['labels', 'doors', 'areas']
const usual = (step: EditorStep, layer: EditorLayer) => always.includes(layer) || !!steps[step]?.shows?.includes(layer)
/** Whether a step works on this layer. */
export const layerNeeded = (step: EditorStep, layer: EditorLayer) => !!steps[step]?.needs?.includes(layer)

export const layerShown = ({ shown }: LayerChoices, step: EditorStep, layer: EditorLayer) =>
  layerNeeded(step, layer) || (shown[layer] ?? usual(step, layer))

export const switchLayer = (choices: LayerChoices, layer: EditorLayer, on: boolean): LayerChoices => ({
  ...choices,
  shown: { ...choices.shown, [layer]: on },
})
export const layersChanged = (choices: LayerChoices) => JSON.stringify(choices) !== JSON.stringify(plainLayers)

/** What this browser kept, without anything it cannot use. */
export function readLayers(stored: string | null): LayerChoices {
  let kept: Partial<Record<keyof LayerChoices, unknown>>
  try {
    kept = JSON.parse(stored ?? '{}') ?? {}
  } catch {
    return plainLayers
  }
  const own = (typeof kept.shown === 'object' && kept.shown) || {}
  const strength = (value: unknown) => (typeof value === 'number' && value >= FAINTEST && value <= 1 ? value : 1)
  return {
    shown: Object.fromEntries(
      layerKeys.flatMap((key) => {
        const on = (own as Record<string, unknown>)[key]
        return typeof on === 'boolean' ? [[key, on]] : []
      }),
    ),
    floor: strength(kept.floor),
    outside: strength(kept.outside),
    base: kept.base === 'satellite' ? 'satellite' : 'map',
  }
}
