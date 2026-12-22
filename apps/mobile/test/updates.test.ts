import { describe, expect, it } from 'vitest'
import { aboutView, checkAndDownload, shortDate, type Running, type UpdateClient } from '../src/updates/appUpdates'
import { easProjectId, updatesSettings } from '../src/updates/updatesConfig'

const ID = '12345678-90ab-cdef-1234-567890abcdef'

describe('updates in the app config', () => {
  it('are off, and ask nothing, with no EAS project', () => {
    for (const variant of ['development', 'preview', 'production'] as const) {
      const s = updatesSettings(null, variant)
      expect(s.updates).toEqual({ enabled: false, checkAutomatically: 'NEVER', fallbackToCacheTimeout: 0 })
      expect(s.updates.url).toBeUndefined()
      expect(s.eas).toBeUndefined()
    }
  })

  it('ask the EAS project on the variant’s own channel, never waiting at start', () => {
    expect(updatesSettings(ID, 'preview')).toEqual({
      updates: {
        enabled: true,
        url: `https://u.expo.dev/${ID}`,
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
        requestHeaders: { 'expo-channel-name': 'preview' },
      },
      eas: { projectId: ID },
    })
    expect(updatesSettings(ID, 'production').updates.requestHeaders).toEqual({ 'expo-channel-name': 'production' })
    expect(updatesSettings(ID, 'development').updates.requestHeaders).toEqual({ 'expo-channel-name': 'development' })
  })

  it('takes the first project id given, and refuses one that is not a UUID', () => {
    expect(easProjectId(undefined, '', '  ')).toBeNull()
    expect(easProjectId(undefined, ID.toUpperCase(), 'ignored')).toBe(ID)
    expect(easProjectId(` ${ID} `)).toBe(ID)
    expect(() => easProjectId('my-project')).toThrow(/not a UUID/)
  })

  it('keeps the Expo project link without accepting an update on TestFlight', () => {
    expect(updatesSettings(ID, 'production', true)).toEqual({
      eas: { projectId: ID },
      updates: { enabled: false, checkAutomatically: 'NEVER', fallbackToCacheTimeout: 0 },
    })
  })
})

function client(
  check: Awaited<ReturnType<UpdateClient['checkForUpdateAsync']>> | Error,
  fetch?: Awaited<ReturnType<UpdateClient['fetchUpdateAsync']>> | Error,
) {
  const calls: string[] = []
  const c: UpdateClient = {
    async checkForUpdateAsync() {
      calls.push('check')
      if (check instanceof Error) throw check
      return check
    },
    async fetchUpdateAsync() {
      calls.push('fetch')
      if (!fetch) throw Error('fetch was not expected')
      if (fetch instanceof Error) throw fetch
      return fetch
    },
  }
  return { c, calls }
}

describe('a check the crew starts', () => {
  it('downloads nothing when the channel has nothing newer', async () => {
    const { c, calls } = client({ isAvailable: false, isRollBackToEmbedded: false })
    expect(await checkAndDownload(c)).toEqual({ kind: 'current' })
    expect(calls).toEqual(['check'])
  })

  it('downloads an update and leaves the restart to the crew', async () => {
    const { c, calls } = client({ isAvailable: true }, { isNew: true })
    expect(await checkAndDownload(c)).toEqual({ kind: 'downloaded', rollback: false })
    expect(calls).toEqual(['check', 'fetch'])
  })

  it('downloads a rollback although it is not "available"', async () => {
    const { c } = client(
      { isAvailable: false, isRollBackToEmbedded: true },
      { isNew: false, isRollBackToEmbedded: true },
    )
    expect(await checkAndDownload(c)).toEqual({ kind: 'downloaded', rollback: true })
  })

  it('reports no connection as a failure, never throwing', async () => {
    const offline = await checkAndDownload(client(Error('The Internet connection appears to be offline')).c)
    expect(offline).toEqual({
      kind: 'failed',
      message: 'Could not reach the update server. The Internet connection appears to be offline.',
    })
    const broken = await checkAndDownload(client({ isAvailable: true }, Error('')).c)
    expect(broken).toEqual({ kind: 'failed', message: 'Could not download the update. No reason was given.' })
  })

  it('treats an update already held as current', async () => {
    expect(await checkAndDownload(client({ isAvailable: true }, { isNew: false }).c)).toEqual({ kind: 'current' })
  })
})

const base: Running = {
  version: '0.1.0',
  variant: 'preview',
  enabled: true,
  development: false,
  embedded: true,
  updateId: null,
  createdAt: null,
  channel: 'preview',
  runtimeVersion: 'abc',
  emergency: false,
}

describe('the About section', () => {
  it('shows the installed store build number without hardcoding the distribution channel', () => {
    const about = aboutView({ ...base, variant: 'production', enabled: false, buildNumber: '42' }, { kind: 'idle' })
    expect(about.rows).toEqual([{ title: 'PGMaps Field', detail: 'Version 0.1.0 (42)' }])
    expect(about.action).toBeNull()
  })

  it('says updates are off and offers nothing when the build has none', () => {
    const v = aboutView({ ...base, enabled: false }, { kind: 'idle' })
    expect(v.rows).toEqual([
      { title: 'PGMaps Field', detail: 'Version 0.1.0 · preview build' },
      { title: 'Code', detail: 'As built' },
    ])
    expect(v.action).toBeNull()
    expect(v.footer).toMatch(/asks no update server anything/)
  })

  it('offers nothing in a development build', () => {
    expect(aboutView({ ...base, development: true }, { kind: 'idle' }).action).toBeNull()
  })

  it('names the running update, its date and channel, and offers a check', () => {
    const at = new Date(2026, 11, 11, 14, 5)
    const v = aboutView({ ...base, embedded: false, updateId: 'f00dbabe-1234', createdAt: at }, { kind: 'idle' })
    expect(v.rows[1]).toEqual({ title: 'Code', detail: 'Update f00dbabe of 11 Dec 2026, 14:05' })
    expect(v.rows[2]).toEqual({ title: 'Update channel', detail: 'preview' })
    expect(v.action).toMatchObject({ kind: 'check', disabled: false })
    expect(v.footer).toMatch(/never restarts by itself/)
  })

  it('offers the restart only once an update is downloaded, and only as the crew’s press', () => {
    expect(aboutView(base, { kind: 'checking' }).action).toMatchObject({ kind: 'check', disabled: true })
    expect(aboutView(base, { kind: 'pending', rollback: false }).action).toMatchObject({
      kind: 'restart',
      disabled: false,
    })
    expect(aboutView(base, { kind: 'pending', rollback: true }).action?.detail).toMatch(/code this build was made with/)
    expect(aboutView(base, { kind: 'restarting' }).action).toMatchObject({ kind: 'restart', disabled: true })
    expect(aboutView(base, { kind: 'failed', message: 'Could not reach the update server.' }).action?.detail).toBe(
      'Could not reach the update server.',
    )
  })

  it('says when the last update failed to start', () => {
    expect(aboutView({ ...base, emergency: true }, { kind: 'idle' }).footer).toMatch(/did not start/)
  })

  it('writes dates in the phone’s own clock', () => {
    expect(shortDate(new Date(2026, 0, 3, 9, 7))).toBe('3 Jan 2026, 09:07')
  })
})
