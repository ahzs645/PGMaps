const SETTING = 'pgmaps-forestry-lookups'

/** Whether a block may be read against public records as it opens. On unless the person turned it off. */
export function automaticLookups() {
  try {
    return globalThis.localStorage?.getItem(SETTING) !== 'off'
  } catch {
    return true
  }
}
export function setAutomaticLookups(on: boolean) {
  try {
    localStorage.setItem(SETTING, on ? 'on' : 'off')
  } catch {
    // The choice then lasts for this visit.
  }
}
