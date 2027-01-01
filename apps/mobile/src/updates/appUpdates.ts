/**
 * Which code the app is running and taking an update on purpose (README, "Updates"). Pure: the Expo
 * binding (`useAppUpdates.ts`) hands it what `expo-updates` reports, and the tests a stand-in.
 *
 * The app never restarts by itself: a crew member may be mid-observation. A downloaded update runs
 * at the next cold start, or when the crew presses **Restart into the update**.
 */

/** What `expo-updates` exposes that this module uses (its own functions satisfy it). */
export interface UpdateClient {
  checkForUpdateAsync(): Promise<{ isAvailable: boolean; isRollBackToEmbedded?: boolean }>
  fetchUpdateAsync(): Promise<{ isNew: boolean; isRollBackToEmbedded?: boolean }>
}

export type CheckOutcome =
  /** Nothing newer on the channel. */
  | { kind: 'current' }
  /** Downloaded; it runs at the next start or when the crew restarts into it. */
  | { kind: 'downloaded'; rollback: boolean }
  | { kind: 'failed'; message: string }

/**
 * Asks the update server once and downloads what it offers. A rollback (the server telling the
 * phone to go back to the code its build holds) is downloaded like an update: `isAvailable` is false
 * for one, so it is not the only test. Never throws and never restarts.
 */
export async function checkAndDownload(client: UpdateClient): Promise<CheckOutcome> {
  let check
  try {
    check = await client.checkForUpdateAsync()
  } catch (error) {
    return { kind: 'failed', message: `Could not reach the update server. ${reason(error)}` }
  }
  if (!check.isAvailable && !check.isRollBackToEmbedded) return { kind: 'current' }
  let fetched
  try {
    fetched = await client.fetchUpdateAsync()
  } catch (error) {
    return { kind: 'failed', message: `Could not download the update. ${reason(error)}` }
  }
  if (fetched.isRollBackToEmbedded) return { kind: 'downloaded', rollback: true }
  if (!fetched.isNew) return { kind: 'current' }
  return { kind: 'downloaded', rollback: false }
}

function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.trim() ? text.trim().replace(/\.?$/, '.') : 'No reason was given.'
}

/** The build and the code it runs, as `expo-updates` and the app config report them. */
export interface Running {
  version: string
  buildNumber?: string | null
  variant: string
  /** `Updates.isEnabled`: false in a build made before the EAS project existed. */
  enabled: boolean
  /** A development build runs the JavaScript the development server sends. */
  development: boolean
  /** Running the code the build was made with, not a downloaded update. */
  embedded: boolean
  updateId: string | null
  createdAt: Date | null
  channel: string | null
  runtimeVersion: string | null
  /** The last update failed to start, so the build's own code is running. */
  emergency: boolean
}

export type UpdateActivity =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'current'; at: Date }
  | { kind: 'failed'; message: string }
  | { kind: 'pending'; rollback: boolean }
  | { kind: 'restarting' }

export interface AboutRow {
  title: string
  detail: string
}

export interface AboutView {
  rows: AboutRow[]
  /** The one action offered, or none. */
  action: { kind: 'check' | 'restart'; label: string; detail: string; disabled: boolean } | null
  footer: string
}

/** "11 Dec 2026, 14:05": the phone's own time zone, which is where the crew reads it. */
export function shortDate(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The packs sheet's About section. */
export function aboutView(running: Running, activity: UpdateActivity): AboutView {
  const build = running.buildNumber ? ` (${running.buildNumber})` : ''
  const version = `Version ${running.version}${build}`
  if (running.variant === 'production' && !running.development && !running.enabled)
    return {
      rows: [{ title: 'PGMaps Field', detail: version }],
      action: null,
      footer: 'Include the version and build number when contacting support.',
    }
  const rows: AboutRow[] = [
    { title: 'PGMaps Field', detail: `${version} · ${running.variant} build` },
  ]
  if (running.development)
    return {
      rows: [...rows, { title: 'Code', detail: 'From the development server' }],
      action: null,
      footer: 'A development build runs the JavaScript its development server sends; it takes no updates.',
    }
  if (!running.enabled)
    return {
      rows: [...rows, { title: 'Code', detail: 'As built' }],
      action: null,
      footer:
        'Updates are off in this build: it runs only the code it was built with and asks no update server anything. A new build brings new code.',
    }

  const code = running.embedded
    ? 'As built'
    : `Update ${(running.updateId ?? '').slice(0, 8) || 'unnamed'}${running.createdAt ? ` of ${shortDate(running.createdAt)}` : ''}`
  rows.push({ title: 'Code', detail: code })
  rows.push({ title: 'Update channel', detail: running.channel || running.variant })

  const notes: string[] = []
  if (running.emergency) notes.push('The last update did not start, so this phone is running the code its build holds.')
  notes.push(
    'The app asks for an update when it opens and downloads it in the background; it never waits for a connection and never restarts by itself.',
  )

  switch (activity.kind) {
    case 'pending':
      return {
        rows,
        action: {
          kind: 'restart',
          label: 'Restart into the update',
          detail: activity.rollback
            ? 'Goes back to the code this build was made with. Everything saved stays.'
            : 'Downloaded. It also starts the next time the app is opened. Everything saved stays.',
          disabled: false,
        },
        footer: notes.join(' '),
      }
    case 'restarting':
      return {
        rows,
        action: { kind: 'restart', label: 'Restarting…', detail: '', disabled: true },
        footer: notes.join(' '),
      }
    case 'checking':
      return {
        rows,
        action: { kind: 'check', label: 'Checking for an update…', detail: '', disabled: true },
        footer: notes.join(' '),
      }
    case 'current':
      return {
        rows,
        action: {
          kind: 'check',
          label: 'Check for an update',
          detail: `Up to date at ${shortDate(activity.at)}.`,
          disabled: false,
        },
        footer: notes.join(' '),
      }
    case 'failed':
      return {
        rows,
        action: { kind: 'check', label: 'Check for an update', detail: activity.message, disabled: false },
        footer: notes.join(' '),
      }
    case 'idle':
      return {
        rows,
        action: { kind: 'check', label: 'Check for an update', detail: 'Needs a connection.', disabled: false },
        footer: notes.join(' '),
      }
  }
}
