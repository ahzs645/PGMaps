// Submission is deliberately separate from compilation. Never ask for "latest".
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

const mobile = resolve(import.meta.dirname, '..')

export function checkIpa(ipa, number) {
  const target = JSON.parse(readFileSync(resolve(mobile, 'eas.json'))).submit.testflight.ios
  assert.deepEqual(target, {
    ascAppId: '6846574919',
    appleTeamId: '6347A46LMY',
    bundleIdentifier: 'com.ahmadjalil.pgmaps',
  })
  const dir = mkdtempSync(join(tmpdir(), 'pgmaps-ipa-'))
  try {
    execFileSync('/usr/bin/unzip', ['-q', ipa, 'Payload/*', '-d', dir])
    assert.deepEqual(readdirSync(join(dir, 'Payload')), ['PGMapsField.app'])
    const app = join(dir, 'Payload', 'PGMapsField.app')
    execFileSync('/usr/bin/codesign', [
      '--verify',
      '--deep',
      '--strict',
      '-R',
      `=anchor apple generic and identifier "${target.bundleIdentifier}" and certificate leaf[subject.OU] = "${target.appleTeamId}"`,
      app,
    ])
    checkPayload(app, target, number)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function checkPayload(app, target, number) {
  const entry = (path) => readFileSync(join(app, path))
  const plist = (input) => JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input }))
  const info = plist(entry('Info.plist'))
  assert.equal(info.CFBundleIdentifier, target.bundleIdentifier)
  assert.equal(info.DTPlatformName, 'iphoneos')
  assert.equal(info.CFBundleShortVersionString, JSON.parse(readFileSync(resolve(mobile, 'package.json'))).version)
  assert.match(info.CFBundleVersion, /^[1-9]\d*$/)
  if (number) assert.equal(info.CFBundleVersion, number)
  const updates = plist(entry('Expo.plist'))
  assert.equal(updates.EXUpdatesEnabled, false)
  assert.equal(updates.EXUpdatesCheckOnLaunch, 'NEVER')
  const profile = execFileSync('/usr/bin/security', ['cms', '-D'], { input: entry('embedded.mobileprovision') })
  const entitlements = plist(
    execFileSync('/usr/bin/plutil', ['-extract', 'Entitlements', 'xml1', '-o', '-', '-'], { input: profile }),
  )
  assert.equal(entitlements['application-identifier'], target.appleTeamId + '.' + target.bundleIdentifier)
  assert.equal(entitlements['beta-reports-active'], true)
  assert.equal(entitlements['get-task-allow'], false)
  console.log(`PGMaps Field ${info.CFBundleShortVersionString} (${info.CFBundleVersion}) passed IPA checks.`)
}

export function submission([flag, file, ...rest]) {
  assert(
    flag === '--path' &&
      file?.endsWith('.ipa') &&
      isAbsolute(file) &&
      (!rest.length || (rest.length === 1 && rest[0] === '--dry-run')),
    'Use testflight:mini:submit -- --path /absolute/path/to/PGMapsField.ipa [--dry-run]',
  )
  return { ipa: file, dryRun: rest.length === 1 }
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const { ipa, dryRun } = submission(process.argv.slice(2))
  checkIpa(ipa)
  if (!dryRun) {
    execFileSync(
      'npx',
      [
        '--yes',
        'eas-cli@28.3.1',
        'submit',
        '--platform',
        'ios',
        '--profile',
        'testflight',
        '--path',
        ipa,
        '--non-interactive',
        '--no-auto-testflight-setup',
        '--wait',
      ],
      {
        cwd: mobile,
        stdio: 'inherit',
        env: { ...process.env, APP_VARIANT: 'production', PGMAPS_FIELD_TESTFLIGHT: '1', EXPO_NO_DOTENV: '1' },
      },
    )
  }
}
