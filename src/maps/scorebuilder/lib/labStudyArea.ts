/**
 * The study area the Labs cards reopen on, kept in the browser's session storage. Apart from
 * `labs.ts` so that module stays free of browser globals (the score builder's portable state reads it).
 */
import type { LabStudyArea } from './labs'

const STUDY_AREA_STORAGE_KEY = 'pgmaps.labs.studyArea'

/** Remembers the study area for the session, so the Labs cards can reopen on it. */
export function rememberLabStudyArea(area: LabStudyArea) {
  try {
    window.sessionStorage.setItem(STUDY_AREA_STORAGE_KEY, JSON.stringify(area))
  } catch {
    // Private browsing or full storage: labs simply open on their default study area.
  }
}

export function recallLabStudyArea(): LabStudyArea | null {
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(STUDY_AREA_STORAGE_KEY) ?? 'null')
    const area = parsed as Partial<LabStudyArea> | null
    return typeof area?.source === 'string' && typeof area.level === 'string'
      ? { source: area.source, level: area.level }
      : null
  } catch {
    return null
  }
}

export function forgetLabStudyArea() {
  try {
    window.sessionStorage.removeItem(STUDY_AREA_STORAGE_KEY)
  } catch {
    // Nothing was stored.
  }
}
