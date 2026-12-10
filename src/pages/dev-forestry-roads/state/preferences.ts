/**
 * The road designer's browser preferences as atoms (`docs/state-atoms.md`, **`useSyncExternalStore`
 * stores**): the road colouring, the cost preferences and the import mappings saved for a file's
 * fields, and the plan's Terrain rasters choice. Each is kept in this browser under the key it always had, in the format it always had, and
 * never in a project file. Portable: storage is a capability atom (`preferenceStorageAtom`), the
 * browser's `localStorage` given by `state/web.ts` through `ToolState`.
 *
 * A storage that refuses (a private window, a full disk) keeps the value for this visit, as the
 * stores did before.
 */
import { Atom } from 'effect/reactivity'
import { BARE_EARTH_LOOKS, type TerrainLook } from '@/lib/rasterSources/terrain'
import { DEFAULT_ROAD_COLOURING, isRoadColourMode, parseRoadColouring, type RoadColouring } from '../roadColouring'
import { EMPTY_PREFERENCES, parseCostPreferences, type CostPreferences } from '../costPlaces/costPreferences'
import { parseSavedMappings, type SavedMapping } from '../importMappingRecords'

/** Text kept by key, as `localStorage` keeps it. Either call may throw; a throw keeps nothing. */
export interface PreferenceStorage {
  read(key: string): string | null
  write(key: string, text: string): void
  remove(key: string): void
}

/** Keeps nothing: what a registry has until a platform gives its storage (a test, a phone without it). */
export const sessionOnlyStorage: PreferenceStorage = {
  read: () => null,
  write: () => {
    throw Error('This registry keeps no preferences.')
  },
  remove: () => {},
}

export const preferenceStorageAtom = Atom.make<PreferenceStorage>(sessionOnlyStorage).pipe(
  Atom.keepAlive,
  Atom.withLabel('road-design:preference-storage'),
)

/** The storage keys, unchanged from the stores they replace. */
export const ROAD_COLOURING_KEY = 'pgmaps-road-colouring'
/** Before the settings: the mode alone, and before that a grade checkbox. Read once, never written. */
export const LEGACY_ROAD_COLOUR_MODE_KEY = 'pgmaps-road-colour-by'
export const LEGACY_ROAD_GRADE_KEY = 'pgmaps-road-grade-colours'
export const COST_PREFERENCES_KEY = 'pgmaps.roadCost.preferences.v1'
export const IMPORT_MAPPINGS_KEY = 'pgmaps-road-import-mappings'

function readRoadColouring(storage: PreferenceStorage): RoadColouring {
  try {
    const text = storage.read(ROAD_COLOURING_KEY)
    if (text) return parseRoadColouring(JSON.parse(text))
    const mode = storage.read(LEGACY_ROAD_COLOUR_MODE_KEY)
    if (isRoadColourMode(mode)) return { ...DEFAULT_ROAD_COLOURING, mode }
    return storage.read(LEGACY_ROAD_GRADE_KEY) === 'on'
      ? { ...DEFAULT_ROAD_COLOURING, mode: 'grade' }
      : DEFAULT_ROAD_COLOURING
  } catch {
    return DEFAULT_ROAD_COLOURING
  }
}

/** Writes `text` under `key`; a refusal keeps the value for this visit only. */
function keep(storage: PreferenceStorage, key: string, text: string) {
  try {
    storage.write(key, text)
  } catch {
    // Kept for this session only.
  }
}

/**
 * The one road-colouring value for the whole page (`roadColouring.ts`): the plan's map settings, the
 * cost dialog's **Colour road by this** and Save & export's Map PDF options all read and write it.
 * Writing the value it already holds writes nothing.
 */
export const roadColouringAtom = Atom.writable(
  (get): RoadColouring => readRoadColouring(get(preferenceStorageAtom)),
  (ctx, next: RoadColouring) => {
    if (next === ctx.get(roadColouringAtom)) return
    keep(ctx.get(preferenceStorageAtom), ROAD_COLOURING_KEY, JSON.stringify(next))
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('road-design:road-colouring'))

/** The person's cost preferences (`costPreferences.ts`); the cost and references dialogs share it. */
export const costPreferencesAtom = Atom.writable(
  (get): CostPreferences => {
    try {
      const raw = get(preferenceStorageAtom).read(COST_PREFERENCES_KEY)
      return raw ? parseCostPreferences(JSON.parse(raw)) : EMPTY_PREFERENCES
    } catch {
      return EMPTY_PREFERENCES
    }
  },
  (ctx, next: CostPreferences) => {
    keep(ctx.get(preferenceStorageAtom), COST_PREFERENCES_KEY, JSON.stringify(next))
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('road-design:cost-preferences'))

/**
 * Import mappings saved in this browser (guide `exports-and-project-files.md`, **Mapping a layer's
 * fields**). Never in a project file: a mapping describes the person's files, not the project.
 */
export const savedMappingsAtom = Atom.writable(
  (get): readonly SavedMapping[] => {
    try {
      const text = get(preferenceStorageAtom).read(IMPORT_MAPPINGS_KEY)
      return text ? parseSavedMappings(JSON.parse(text)) : []
    } catch {
      return []
    }
  },
  (ctx, next: readonly SavedMapping[]) => {
    // A refusal (private mode, full) only loses the memory: the import itself succeeded.
    keep(ctx.get(preferenceStorageAtom), IMPORT_MAPPINGS_KEY, JSON.stringify(next))
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('road-design:import-mappings'))

export const TERRAIN_DATA_KEY = 'pgmaps-road-terrain-data'

/** Which of the person's terrain rasters the plan's Terrain rasters layer draws, and how a bare earth is drawn. */
export interface TerrainDataChoice {
  id: string | null
  look: TerrainLook
}

/** The Terrain rasters layer's choice (`terrainData/useTerrainDataSource.ts`), kept while the source is. */
export const terrainDataChoiceAtom = Atom.writable(
  (get): TerrainDataChoice => {
    try {
      const value = JSON.parse(get(preferenceStorageAtom).read(TERRAIN_DATA_KEY) ?? 'null') as {
        id?: unknown
        look?: unknown
      } | null
      return {
        id: typeof value?.id === 'string' ? value.id : null,
        look: BARE_EARTH_LOOKS.includes(value?.look as TerrainLook) ? (value!.look as TerrainLook) : 'relief',
      }
    } catch {
      return { id: null, look: 'relief' }
    }
  },
  (ctx, next: TerrainDataChoice) => {
    // A browser that keeps nothing keeps the choice for this visit.
    keep(ctx.get(preferenceStorageAtom), TERRAIN_DATA_KEY, JSON.stringify(next))
    ctx.setSelf(next)
  },
).pipe(Atom.keepAlive, Atom.withLabel('road-design:terrain-data'))
