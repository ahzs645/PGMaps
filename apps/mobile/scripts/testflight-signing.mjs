// Only imported by the signed archive on ios-mini. One temporary keychain,
// one target-specific profile, no changes to the development project or Apple account.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const team = '6347A46LMY'
const bundle = 'com.ahmadjalil.pgmaps'

export function withSigning(work, credentials, run, archive) {
  const { p12, password, profile } = JSON.parse(credentials)
  const file = join(work, 'Field.mobileprovision')
  writeFileSync(file, Buffer.from(profile, 'base64'), { mode: 0o600 })
  const input = execFileSync('security', ['cms', '-D', '-i', file])
  const value = (key) =>
    execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', '-'], { input, encoding: 'utf8' }).trim()
  assert.equal(value('Entitlements.application-identifier'), team + '.' + bundle)
  assert.equal(value('Entitlements.beta-reports-active'), 'true')
  const uuid = value('UUID')
  assert.match(uuid, /^[0-9a-f-]{36}$/i)

  const profiles = join(homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles')
  mkdirSync(profiles, { recursive: true })
  const profilePath = join(profiles, uuid + '.mobileprovision')
  const keychain = join(work, 'Field.keychain-db')
  const key = randomBytes(32).toString('hex')
  // Over SSH, create-keychain leaves the user search list unchanged. Xcode
  // looks there even if codesign could find the identity by path.
  const searchList = (...args) =>
    execFileSync('security', ['list-keychains', '-d', 'user', ...args], { encoding: 'utf8' })
  const previous = Array.from(searchList().matchAll(/"([^"]+)"/g), (m) => m[1])
  assert(previous.length, 'Cannot read the existing user keychain search list.')
  // Feed security's command interpreter through stdin so neither password is
  // visible in a process listing, in Xcode logs or in a thrown command line.
  const security = (command) => {
    const result = spawnSync('/usr/bin/security', ['-i'], { input: command + '\n', stdio: ['pipe', 'ignore', 'pipe'] })
    if (result.status !== 0) throw Error('Failed to prepare the temporary signing keychain.')
  }
  assert(!/["'\\\r\n\0]/.test(password), 'Unsupported certificate password format.')
  writeFileSync(join(work, 'Field.p12'), Buffer.from(p12, 'base64'), { mode: 0o600 })
  security(`create-keychain -p ${key} "${keychain}"`)
  try {
    security(`unlock-keychain -p ${key} "${keychain}"`)
    security(`import "${work}/Field.p12" -k "${keychain}" -x -P "${password}" -T /usr/bin/codesign`)
    rmSync(join(work, 'Field.p12'))
    security(`set-key-partition-list -S apple-tool:,apple:,codesign: -s -k ${key} "${keychain}"`)
    const identities = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning', keychain], {
      encoding: 'utf8',
    })
    assert(identities.includes('(' + team + ')'), 'No valid Field signing identity in temporary keychain.')
    // Set manual signing on the application only. Passing a profile on the
    // xcodebuild command line would also apply it to every CocoaPods target.
    run(
      'ruby',
      '-rxcodeproj',
      '-e',
      `
      project = Xcodeproj::Project.open('ios/PGMapsField.xcodeproj')
      target = project.targets.find { |t| t.name == 'PGMapsField' }
      config = target.build_configurations.find { |c| c.name == 'Release' }
      config.build_settings.merge!({
        'CODE_SIGN_STYLE' => 'Manual', 'DEVELOPMENT_TEAM' => '${team}',
        'CODE_SIGN_IDENTITY[sdk=iphoneos*]' => 'iPhone Distribution',
        'PROVISIONING_PROFILE_SPECIFIER' => '${uuid}'
      })
      project.save
    `,
    )
    const options = join(work, 'ExportOptions.plist')
    execFileSync('plutil', ['-convert', 'xml1', '-o', options, '-'], {
      input: JSON.stringify({
        method: 'app-store-connect',
        destination: 'export',
        signingStyle: 'manual',
        teamID: team,
        manageAppVersionAndBuildNumber: false,
        provisioningProfiles: { [bundle]: uuid },
      }),
    })
    writeFileSync(profilePath, Buffer.from(profile, 'base64'), { flag: 'wx', mode: 0o600 })
    try {
      searchList('-s', keychain, ...previous)
      try {
        const visible = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf8' })
        assert(visible.includes('(' + team + ')'), 'Xcode cannot see the temporary signing identity.')
        archive(options)
      } finally {
        searchList('-s', ...previous)
      }
    } finally {
      rmSync(profilePath, { force: true })
    }
  } finally {
    execFileSync('/usr/bin/security', ['delete-keychain', keychain])
  }
}
