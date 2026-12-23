import type { AcknowledgementPurpose } from '@/lib/acknowledgement/engine'
import { createLocation, defaultSources, type BuilderLocation } from './builder'
import { defaultWordingOptions } from './data'
import type { GeocodeResult, SpeakerPerspective, WordingMode, SourceKey, MatchType, WordingOptions } from './types'

export const DRAFT_STORAGE_KEY = 'pgmaps.acknowledgement-draft.v1'
const previousDefaultSources: Record<SourceKey, boolean> = {
  verified: true,
  published: false,
  nativeLand: false,
  cad: false,
  treaty: false,
  reserve: false,
  local: false,
}
export type DraftSource = { title: string; url: string }
export type AuthoredDraft = { text: string; context: string; sources?: DraftSource[] }
export type GeneratedDraft = AuthoredDraft & { generationKey?: string }
export type SavedBuilder = {
  locations: BuilderLocation[]
  authored: AuthoredDraft | null
  preview?: GeneratedDraft | null
  perspective: SpeakerPerspective
  organizationName: string
  wordingMode: WordingMode
  enabledSources: Record<SourceKey, boolean>
  matchTypes: Record<MatchType, boolean>
  wordingOptions: WordingOptions
  scope: 'specific' | 'regional'
  purpose?: AcknowledgementPurpose
  venueId?: string | null
  regionName: string
  /** Sentences typed but not yet added to the draft. */
  ownWords?: { why: string; action: string }
}
function flags<T extends string>(raw: unknown, defaults: Record<T, boolean>): Record<T, boolean> {
  const output = { ...defaults }
  if (raw && typeof raw === 'object')
    for (const key of Object.keys(defaults) as T[]) {
      const value = (raw as Record<string, unknown>)[key]
      if (typeof value === 'boolean') output[key] = value
    }
  return output
}

function readDraft(value: unknown): GeneratedDraft | null {
  const draft = value as Partial<GeneratedDraft> | null | undefined
  if (typeof draft?.text !== 'string' || typeof draft.context !== 'string') return null
  return {
    text: draft.text,
    context: draft.context,
    sources: Array.isArray(draft.sources)
      ? draft.sources.filter(
          (source) =>
            typeof source?.title === 'string' && typeof source?.url === 'string' && /^https?:\/\//.test(source.url),
        )
      : [],
    generationKey: typeof draft.generationKey === 'string' ? draft.generationKey : undefined,
  }
}

export function readSavedBuilder(): SavedBuilder | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) ?? 'null')
    if (!raw || (raw.version !== 1 && raw.version !== 2) || !Array.isArray(raw.locations)) return null
    const storedSources = flags(raw.enabledSources, raw.version === 1 ? previousDefaultSources : defaultSources)
    const isPreviousDefault =
      raw.version === 1 &&
      (Object.keys(previousDefaultSources) as SourceKey[]).every(
        // `published` came later, so an older save cannot have chosen it.
        (key) => key === 'published' || storedSources[key] === previousDefaultSources[key],
      )
    const locations = raw.locations
      .filter((item: { result?: Partial<GeocodeResult> }) => {
        const result = item?.result
        return (
          result &&
          typeof result.fullAddress === 'string' &&
          Number.isFinite(result.latitude) &&
          Number.isFinite(result.longitude) &&
          Math.abs(result.latitude!) <= 90 &&
          Math.abs(result.longitude!) <= 180
        )
      })
      .map((item: { id?: string; result: GeocodeResult; selectedIds?: string[] | null }) => ({
        ...createLocation(item.result, typeof item.id === 'string' ? item.id : undefined),
        selectedIds: Array.isArray(item.selectedIds) ? item.selectedIds.filter((id) => typeof id === 'string') : null,
      }))
    return {
      locations,
      enabledSources: isPreviousDefault ? defaultSources : storedSources,
      matchTypes: flags(raw.matchTypes, { place: true, municipality: true, boundary: true }),
      wordingOptions: flags(raw.wordingOptions, {
        includeTreatyContext: defaultWordingOptions.includeTreatyContext,
        includePeopleGroupContext: defaultWordingOptions.includePeopleGroupContext,
      }),
      authored: readDraft(raw.authored),
      preview: readDraft(raw.preview),
      ownWords: {
        why: typeof raw.ownWords?.why === 'string' ? raw.ownWords.why : '',
        action: typeof raw.ownWords?.action === 'string' ? raw.ownWords.action : '',
      },
      perspective: ['collective', 'individual', 'organization'].includes(raw.perspective)
        ? raw.perspective
        : 'collective',
      organizationName: typeof raw.organizationName === 'string' ? raw.organizationName : '',
      wordingMode: ['short', 'event', 'formal'].includes(raw.wordingMode) ? raw.wordingMode : 'event',
      purpose: ['venue', 'operations', 'distributed'].includes(raw.purpose) ? raw.purpose : 'venue',
      venueId: typeof raw.venueId === 'string' ? raw.venueId : null,
      scope: raw.scope === 'regional' ? 'regional' : 'specific',
      regionName: typeof raw.regionName === 'string' ? raw.regionName : 'British Columbia',
    }
  } catch {
    return null
  }
}
export function saveBuilder(value: SavedBuilder) {
  localStorage.setItem(
    DRAFT_STORAGE_KEY,
    JSON.stringify({
      ...value,
      version: 2,
      locations: value.locations.map(({ id, result, selectedIds }) => ({ id, result, selectedIds })),
    }),
  )
}
