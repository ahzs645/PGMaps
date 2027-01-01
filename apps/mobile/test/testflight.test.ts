import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigContext } from 'expo/config'
import appConfig from '../app.config'
// @ts-expect-error The Node command exports its argument parser for this test.
import { buildNumber } from '../scripts/testflight-mini.mjs'
// @ts-expect-error The upload command is also plain Node.
import { submission } from '../scripts/testflight-submit.mjs'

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

  it('sets an explicit Apple build number only on TestFlight', () => {
    vi.stubEnv('PGMAPS_FIELD_BUILD_NUMBER', '20')
    expect(read().ios?.buildNumber).toBe('20')
    vi.stubEnv('PGMAPS_FIELD_BUILD_NUMBER', '1.2')
    expect(read).toThrow('build number')
    vi.stubEnv('PGMAPS_FIELD_TESTFLIGHT', undefined)
    expect(read().ios?.buildNumber).toBeUndefined()
  })

  it('rejects an Expo builder even with the production variant', () => {
    vi.stubEnv('EAS_BUILD', 'true')
    expect(read).toThrow('ios-mini')
  })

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

describe('the Field release commands', () => {
  const text = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
  it('checks out the vendor sources Metro watches on both clean builders', () => {
    const { watch } = JSON.parse(text('../shared-paths.json')) as { watch: string[] }
    for (const file of [
      '../xcode-cloud/ci_scripts/ci_post_clone.sh',
      '../../../.github/workflows/field-ios-release.yml',
    ]) {
      const checkout = text(file)
        .split('\n')
        .find((line) => line.includes('submodule update --init'))
      for (const dir of watch.filter((entry) => entry.startsWith('vendor/'))) {
        expect(checkout?.split(/\s+/), file).toContain(dir.split('/').slice(0, 2).join('/'))
      }
    }
  })

  it('exposes the production app and a shared Release archive scheme to Xcode Cloud', () => {
    const cloud = '../xcode-cloud/'
    const workspace = text(cloud + 'PGMapsField.xcworkspace/contents.xcworkspacedata')
    expect(workspace).toContain('group:PGMapsField.xcodeproj')
    expect(workspace).toContain('group:Pods/Pods.xcodeproj')
    const target = text(cloud + 'PGMapsField.xcodeproj/project.pbxproj')
    const scheme = text(cloud + 'PGMapsField.xcodeproj/xcshareddata/xcschemes/PGMapsField.xcscheme')
    const blueprint = scheme.match(/BlueprintIdentifier\s*=\s*"([A-F0-9]{24})"/)?.[1]
    expect(blueprint).toBeDefined()
    expect(target).toContain(blueprint + ' /* PGMapsField */ = {')
    expect(target).toContain('PRODUCT_BUNDLE_IDENTIFIER = "' + id + '";')
    expect(target).toContain('DEVELOPMENT_TEAM = 6347A46LMY;')
    expect(scheme).toContain('buildForArchiving = "YES"')
    expect(scheme).toMatch(/<ArchiveAction\s+buildConfiguration = "Release"/)
    const hooks = text(cloud + 'ci_scripts/ci_post_clone.sh') + text(cloud + 'ci_scripts/ci_post_xcodebuild.sh')
    expect(hooks).toContain('PGMAPS_FIELD_TESTFLIGHT=1')
    expect(hooks).toContain('PGMAPS_FIELD_BUILD_NUMBER="$CI_BUILD_NUMBER"')
    expect(hooks).toContain('check Expo EXUpdatesEnabled false')
    expect(hooks).not.toMatch(/EXPO_TOKEN|eas-cli|--sign|--upload|testflight:mini:/)
  })

  it('keeps the mini, unsigned CI checks and explicit submission separate', () => {
    const { scripts } = JSON.parse(text('../package.json'))
    const expo = JSON.parse(text('../eas.json'))
    const workflow = text('../../../.github/workflows/field-ios-release.yml')
    expect(expo.build).toBeUndefined()
    expect(expo.submit.testflight.ios).toEqual({
      ascAppId: '6846574919',
      appleTeamId: '6347A46LMY',
      bundleIdentifier: id,
    })
    expect(scripts['testflight:cloud:check']).toBe('node scripts/testflight-mini.mjs cloud-check')
    expect(scripts['testflight:mini:build']).toContain('testflight-mini.mjs build')
    expect(scripts['testflight:native']).toContain('testflight-mini.mjs check')
    expect(scripts['testflight:mini:submit']).toBe('node scripts/testflight-submit.mjs')
    expect(Object.values(scripts).join(' ')).not.toMatch(/\beas(?:-cli@[^ ]+)? +build\b/)
    expect(workflow).toContain('workflow_dispatch:')
    expect(workflow).toContain('check-testflight.mjs --native')
    expect(workflow).not.toMatch(/EXPO_TOKEN|--sign|testflight:mini:|eas-cli|^  (push|pull_request):/m)
  })

  it('accepts one explicit local IPA and keeps inspection offline', () => {
    const ipa = '/private/Field Candidate/PGMapsField.ipa'
    expect(submission(['--path', ipa, '--dry-run'])).toEqual({ ipa, dryRun: true })
    expect(submission(['--path', ipa])).toEqual({ ipa, dryRun: false })
    for (const args of [[], ['--latest'], ['--id', 'build'], ['--path', 'a.ipa'], ['--path', ipa, '--latest']])
      expect(() => submission(args)).toThrow('--path')
  })

  it('requires an explicit number and rejects upload options before contacting the mini', () => {
    expect(buildNumber(['check'])).toBeNull()
    expect(buildNumber(['build', '--build-number', '20'])).toBe('20')
    for (const args of [
      ['build'],
      ['build', '--build-number', '0'],
      ['build', '--build-number', '2;echo'],
      ['build', '--build-number', '20', '--auto-submit'],
      ['check', '--sign'],
    ])
      expect(() => buildNumber(args)).toThrow('build-number')
  })
})
