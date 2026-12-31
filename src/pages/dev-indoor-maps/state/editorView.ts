import { Atom } from 'effect/reactivity'
import type { LucideIcon } from 'lucide-react'
import { plainLayers, readLayers, type LayerChoices } from '../editor/layers'
import type { KeyRequest } from '../editor/editorKeys'
import type { Spot } from '../editor/registry'
import type { DisplayStorey } from '../mapFloors'
import type { XY } from '../walking'

// What the campus editor's workspace and its map tell each other. The map belongs to the page, so they meet here.

const key = 'pgmaps-campus-editor-layers'
/** The Layers menu's choices, remembered in this browser. */
export const editorLayersAtom = Atom.writable(
  (): LayerChoices => {
    try {
      return readLayers(localStorage.getItem(key))
    } catch {
      return plainLayers
    }
  },
  (ctx, choices: LayerChoices) => {
    try {
      localStorage.setItem(key, JSON.stringify(choices))
    } catch {
      // They still hold until the page is left.
    }
    ctx.setSelf(choices)
  },
).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:editor-layers'))

/** One of the things under a tap. */
export type PickItem = { id: string; kind: string; name: string; detail?: string; icon: LucideIcon; open: () => void }
/** The list shown where a tap landed on several things. */
export const pickListAtom = Atom.make<{ at: XY; items: readonly PickItem[] } | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:editor-pick'),
)

/** What the workspace can ask of the map while it is there. */
export type EditorMap = {
  /** Which way is up, in degrees from north. */
  bearing: () => number
  /** Whether the cross for drawing by keyboard is on the map. */
  cross: () => boolean
  /** Brings places outdoors into view. */
  fit: (places: readonly XY[]) => void
  /** The same place on the floor that is shown, if one is. */
  onFloor: (at: XY) => Spot['floor']
  /** Where a place on a floor is on the map. */
  offFloor: (storey: DisplayStorey, metres: XY) => XY
}
export const editorMapAtom = Atom.make<EditorMap | undefined>(undefined).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:editor-map'),
)

/** Whether the Layers menu on the map is open. Its key and its command are outside the map. */
export const layersOpenAtom = Atom.make(false).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:editor-layers-open'))
/** The workspace, for what is chosen inside the map: does what a key asks for, and says what was done. */
export const editorRunAtom = Atom.make<
  { run: (request: KeyRequest) => void; say: (notice: { text: string; error?: boolean }) => void } | undefined
>(undefined).pipe(Atom.keepAlive, Atom.withLabel('indoor-maps:editor-run'))
