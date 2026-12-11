/**
 * How `app.config.ts` sets up over-the-air updates (README, "Updates"). Pure, so the rule is tested
 * in Node: with no EAS project id updates are off and the app makes no request for them; with one,
 * each variant asks its own channel only.
 */

export type AppVariant = 'development' | 'preview' | 'production'

/** EAS project ids are UUIDs (`eas init` writes one as `extra.eas.projectId`). */
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The project id from the first source that gives one: the environment, then what EAS wrote into
 * the config, then the id committed in `app.config.ts`. A blank value is none; anything else that is
 * not a UUID is refused, so a typo never builds an app that asks a wrong address.
 */
export function easProjectId(...candidates: readonly (string | null | undefined)[]): string | null {
  for (const raw of candidates) {
    const value = raw?.trim()
    if (!value) continue
    if (!PROJECT_ID.test(value)) throw Error(`EAS project id "${value}" is not a UUID (README, "Updates").`)
    return value.toLowerCase()
  }
  return null
}

export interface UpdatesSettings {
  /** The `updates` section of the Expo config. */
  updates: {
    enabled: boolean
    url?: string
    checkAutomatically: 'ON_LOAD' | 'NEVER'
    fallbackToCacheTimeout: 0
    requestHeaders?: Record<string, string>
  }
  /** `extra.eas`, which `eas update` and `eas build` read the project from. */
  eas?: { projectId: string }
}

export function updatesSettings(projectId: string | null, variant: AppVariant): UpdatesSettings {
  if (!projectId)
    // Off: the native module is linked but never starts a request, and the app runs only what its
    // build holds. `NEVER` as well, so nothing would check even if `enabled` were turned on by hand.
    return { updates: { enabled: false, checkAutomatically: 'NEVER', fallbackToCacheTimeout: 0 } }
  return {
    updates: {
      enabled: true,
      url: `https://u.expo.dev/${projectId}`,
      // Start at once from the update the phone holds (no wait for the network, so a phone with no
      // signal opens as fast as with one), ask in the background, and run a downloaded update only
      // at the next cold start or when the crew chooses to restart into it.
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      // The channel is the variant, written into the build itself, so a build made with
      // `expo run:*` asks the same channel as one EAS made with that profile (eas.json's `channel`).
      requestHeaders: { 'expo-channel-name': variant },
    },
    eas: { projectId },
  }
}
