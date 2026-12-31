import { markKinds, plainMarks, type CampusMark } from '../campusMarks'
import type { EditorStep } from './steps'

// What the campus editor shows on its map. Only the editor reads this; visitors see the map as it always was. No DOM.

/** Each can be switched in the Layers menu. */
export const editorLayers = {
  buildings: { name: 'Buildings', description: 'Walls, roofs and canopies. Off leaves their outlines' },
  marks: { name: 'Marks', description: 'Exits, washrooms, pay stations and other public places' },
  reserved: {
    name: 'Safety points and reserved parking',
    description: 'Assembly points, help phones, naloxone, accessible and pregnancy parking. Visitors have these off',
  },
  signs: { name: 'Signs', description: 'Signs and road signs in 3D. Visitors have these off' },
  fences: { name: 'Fences', description: 'Fences in 3D. Visitors have these off' },
  trees: { name: 'Trees', description: 'They cover paths and doors, so they start off' },
  paths: { name: 'Outdoor paths', description: 'The walks between the buildings' },
  doors: { name: 'Doors', description: 'Entrances on the paths, and the doors drawn on the floors' },
  areas: { name: 'Blocked areas', description: 'What is closed or best avoided now' },
  floors: { name: 'Open floor', description: 'Takes the walls and roofs off down to one floor when the map is close' },
  labels: { name: 'Room labels', description: 'Room numbers and names on the floors' },
  indoor: { name: 'Indoor walking lines', description: 'The lines directions follow in the corridors' },
} as const
export type EditorLayer = keyof typeof editorLayers
const layerKeys = Object.keys(editorLayers) as EditorLayer[]
/** Those of the floors. The rest are outdoors. */
export const insideLayers: readonly EditorLayer[] = ['floors', 'labels', 'indoor']
export const outdoorLayers = layerKeys.filter((layer) => !insideLayers.includes(layer))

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

/** What a step shows besides the usual, and the layers it works on, which stay on the map there. */
const steps: Partial<Record<string, { shows?: readonly EditorLayer[]; needs?: readonly EditorLayer[] }>> = {
  paths: { needs: ['paths'] },
  doors: { needs: ['paths', 'doors'] },
  places: { needs: ['marks', 'reserved', 'signs'] },
  access: { shows: ['paths'], needs: ['doors', 'areas', 'fences'] },
  // Its maps are a picture of their own, on the bare campus.
  plan: {},
  walk: { shows: ['paths'] },
}
/**
 * The buildings are whole, with all that can be edited on them, until something is switched off. A floor opens only
 * when it is picked or its switch is on.
 */
const always: readonly EditorLayer[] = ['buildings', 'marks', 'reserved', 'signs', 'fences', 'doors', 'areas', 'labels']
const usual = (step: EditorStep, layer: EditorLayer) => always.includes(layer) || !!steps[step]?.shows?.includes(layer)
/** Whether a step works on this layer. */
export const layerNeeded = (step: EditorStep, layer: EditorLayer) => !!steps[step]?.needs?.includes(layer)

export const layerShown = ({ shown }: LayerChoices, step: EditorStep, layer: EditorLayer) =>
  layerNeeded(step, layer) || (shown[layer] ?? usual(step, layer))

export const switchLayer = (choices: LayerChoices, layer: EditorLayer, on: boolean): LayerChoices => ({
  ...choices,
  shown: { ...choices.shown, [layer]: on },
})
/**
 * The symbols on the map, except in Places, which has every mark. The signs, hydrants, flagpoles and speed bumps stand
 * there in 3D instead. The one that is `chosen` always shows.
 */
export const marksShown = (
  marks: readonly CampusMark[],
  shown: { marks: boolean; reserved: boolean },
  chosen?: string,
) =>
  plainMarks(marks, chosen, shown.reserved).filter(
    ({ id, kind }) => shown.marks || id === chosen || !!markKinds[kind].quiet,
  )
/** The steps where a tap on a symbol outdoors is meant for what is under it. */
export const marksPassive = (step: EditorStep) => ['paths', 'doors', 'offices', 'access'].includes(step)
/** The steps that also work on the floors, where a line says how to open one. */
export const usesFloors = (step: EditorStep) => ['offices', 'places', 'access'].includes(step)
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
