/** Which layers a viewer has on over their photos, kept in this browser. Each place has a key of its own. */

/** What was kept, for the place to read against the layers it has now; null when nothing was. */
export function keptLayerChoices(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

export function keepLayerChoices(key: string, choices: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(choices))
  } catch {
    /* A private window: the choice lasts this visit. */
  }
}
