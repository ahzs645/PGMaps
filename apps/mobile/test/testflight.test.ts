import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigContext } from 'expo/config'
import appConfig from '../app.config'

const read = () => appConfig({ config: {} } as ConfigContext)
const id = 'com.ahmadjalil.pgmaps'
const project = 'b4cc3fd6-0fc7-4981-a03a-1c0282c5589b'

describe('the iOS distribution config', () => {
  beforeEach(() => {
    vi.stubEnv('PGMAPS_FIELD_IOS_BUNDLE_ID', undefined)
    vi.stubEnv('PGMAPS_FIELD_EAS_PROJECT_ID', undefined)
    vi.stubEnv('PGMAPS_FIELD_TESTFLIGHT', '1')
    vi.stubEnv('APP_VARIANT', 'production')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('uses the linked project with updates disabled for the beta', () => {
    const beta = read()
    expect(beta.owner).toBe('firstform')
    expect(beta.slug).toBe('pgmaps')
    expect(beta.ios?.appleTeamId).toBe('6347A46LMY')
    expect(beta.android?.package).toBe('com.pgmaps.mobile')
    expect(beta.updates?.enabled).toBe(false)
    expect(beta.scheme).toBe('pgmaps-field')
  })

  it('keeps the production app identity and link scheme, separate from production updates', () => {
    const beta = read()
    expect(beta.ios?.bundleIdentifier).toBe(id)
    expect(beta.extra?.eas.projectId).toBe(project)
    expect(beta.extra?.testflight).toBe(true)
    expect(beta.updates?.enabled).toBe(false)
    vi.stubEnv('PGMAPS_FIELD_TESTFLIGHT', undefined)
    const release = read()
    expect(release.ios?.bundleIdentifier).toBe(id)
    expect(release.scheme).toBe(beta.scheme)
    expect(release.updates?.enabled).toBe(true)
    expect(release.extra?.testflight).toBeUndefined()
  })

  it.each(['development', 'preview'])('keeps %s out of TestFlight', (variant) => {
    vi.stubEnv('APP_VARIANT', variant)
    expect(read).toThrow('APP_VARIANT=production')
    vi.stubEnv('PGMAPS_FIELD_TESTFLIGHT', undefined)
    expect(read().ios?.bundleIdentifier).not.toBe(id)
  })

  it('rejects a different Expo project even with a valid UUID', () => {
    vi.stubEnv('PGMAPS_FIELD_EAS_PROJECT_ID', '00000000-0000-4000-8000-000000000001')
    expect(read).toThrow('@firstform/pgmaps')
  })

  it.each(['com.example.other', 'invalid id', 'com.pgmaps.mobile.dev', 'com.pgmaps.mobile.preview', 'org.example.*'])(
    'refuses %s as a TestFlight ID',
    (invalid) => {
      vi.stubEnv('PGMAPS_FIELD_IOS_BUNDLE_ID', invalid)
      expect(read).toThrow('registered iOS bundle ID')
    },
  )
})
