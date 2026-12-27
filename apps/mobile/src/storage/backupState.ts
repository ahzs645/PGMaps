/**
 * What an encrypted backup keeps of this phone's document, and how it goes back (`docs/library-and-sharing.md`,
 * **Backups**). A restore only adds: whatever this phone already holds under the same id stays as it is.
 * Pure.
 */
import { addForm } from '@/lib/fieldNotes/forms'
import { surveyId } from '../field/survey'
import { FIELD_REVIEW_LIMITS } from '../shared/roadDesigner'
import { readFieldPack } from '../pack/readPack'
import { samePlace } from '../state/favourites'
import { EMPTY_STATE, MAX_PACKS, type AppState } from './state'

/** The parts a person made. Downloads, imported map files and device settings are left out. */
export function backupState(state: AppState): AppState {
  const { packs, activeIssueId, observations, surveys, forms, models, saved, outdoorsPlan, activity } = state
  return {
    ...EMPTY_STATE,
    packs,
    activeIssueId,
    observations,
    ...(surveys ? { surveys } : {}),
    ...(forms ? { forms } : {}),
    ...(models ? { models } : {}),
    ...(saved ? { saved } : {}),
    ...(outdoorsPlan ? { outdoorsPlan } : {}),
    ...(activity ? { activity } : {}),
  }
}

/** Every photo file the document names. */
export function statePhotos(state: AppState): string[] {
  const names = [...state.observations, ...(state.surveys ?? [])].flatMap((o) => [
    ...(o.photo ? [o.photo] : []),
    ...(o.morePhotos ?? []).map((p) => p.photo),
  ])
  return [...new Set(names)]
}

export interface RestoreSummary {
  notes: number
  packs: number
  forms: number
  favourites: number
  /** The trip plan came back; `kept` says this phone had its own, which stays. */
  plan?: 'restored' | 'kept'
}

const issueId = (kml: string) => {
  try {
    return readFieldPack(kml).issue.id
  } catch {
    return kml
  }
}

export function restoreState(state: AppState, backup: AppState): { state: AppState; summary: RestoreSummary } {
  const known = new Set([...state.observations.map((o) => o.id), ...(state.surveys ?? []).map(surveyId)])
  const observations = backup.observations.filter((o) => !known.has(o.id))
  const surveys = (backup.surveys ?? []).filter((s) => !known.has(surveyId(s)))
  if (state.observations.length + observations.length > FIELD_REVIEW_LIMITS.observations)
    throw Error('This phone and the backup hold too many points together. Export and clear some first.')
  const issues = new Set(state.packs.map((p) => issueId(p.kml)))
  const packs = backup.packs.filter((p) => !issues.has(issueId(p.kml)))
  if (state.packs.length + packs.length > MAX_PACKS)
    throw Error(`The app holds at most ${MAX_PACKS} packs; remove some first.`)
  let forms = state.forms ?? []
  for (const form of backup.forms ?? []) {
    try {
      forms = addForm(forms, form)
    } catch {
      // The same id and version was edited here since: this phone's copy stays.
    }
  }
  const saved = [
    ...(state.saved ?? []),
    ...(backup.saved ?? []).filter((item) => !state.saved?.some((mine) => samePlace(mine, item))),
  ]
  const models = { ...backup.models, ...state.models }
  const plan = !backup.outdoorsPlan
    ? undefined
    : !state.outdoorsPlan
      ? 'restored'
      : JSON.stringify(state.outdoorsPlan) === JSON.stringify(backup.outdoorsPlan)
        ? undefined
        : 'kept'
  return {
    state: {
      ...state,
      observations: [...state.observations, ...observations],
      packs: [...state.packs, ...packs],
      activeIssueId: state.activeIssueId ?? backup.activeIssueId,
      ...(surveys.length ? { surveys: [...(state.surveys ?? []), ...surveys] } : {}),
      ...(forms.length ? { forms } : {}),
      ...(saved.length ? { saved } : {}),
      ...(Object.keys(models).length ? { models } : {}),
      ...(plan === 'restored' ? { outdoorsPlan: backup.outdoorsPlan } : {}),
      ...(state.activity || !backup.activity ? {} : { activity: backup.activity }),
    },
    summary: {
      notes: observations.length + surveys.length,
      packs: packs.length,
      forms: forms.length - (state.forms?.length ?? 0),
      favourites: saved.length - (state.saved?.length ?? 0),
      plan,
    },
  }
}
