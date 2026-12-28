// Run from the active checkout. Only the filtered tree and, for an explicit signed
// build, the existing app-specific signing pair cross SSH. Never send the Expo login.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import ignore from 'ignore'
import { sharedPathProblems } from './check-shared-paths.mjs'
import { checkIpa } from './testflight-submit.mjs'

const mobile = resolve(import.meta.dirname, '..')
const repo = resolve(mobile, '../..')
const ssh = (command, options = {}) =>
  execFileSync(
    'ssh',
    [
      '-T',
      '-o',
      'BatchMode=yes',
      '-o',
      'StrictHostKeyChecking=yes',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=15',
      'ios-mini',
      command,
    ],
    options,
  )

export function buildNumber(args) {
  if (args.length === 1 && args[0] === 'check') return null
  if (args.length === 3 && args[0] === 'build' && args[1] === '--build-number' && /^[1-9]\d*$/.test(args[2]))
    return args[2]
  throw Error('Use testflight:mini:build -- --build-number N with the next unused Apple build number.')
}

function packageSources(file, cloud) {
  assert.deepEqual(sharedPathProblems(), [])
  const filter = ignore().add(readFileSync(join(repo, '.easignore'), 'utf8'))
  const files = ['.easignore', 'apps/mobile/scripts/check-testflight.mjs', 'apps/mobile/scripts/testflight-signing.mjs']
  if (cloud)
    files.push(
      'apps/mobile/scripts/check-shared-paths.mjs',
      ...[
        'ci_scripts/ci_post_clone.sh',
        'ci_scripts/ci_post_xcodebuild.sh',
        'PGMapsField.xcworkspace/contents.xcworkspacedata',
        'PGMapsField.xcodeproj/project.pbxproj',
        'PGMapsField.xcodeproj/xcshareddata/xcschemes/PGMapsField.xcscheme',
        'PGMapsField/Info.plist',
        'PGMapsField/PGMapsField.entitlements',
      ].map((name) => 'apps/mobile/xcode-cloud/' + name),
    )
  function visit(dir) {
    for (const entry of readdirSync(join(repo, dir), { withFileTypes: true })) {
      const name = join(dir, entry.name)
      if (filter.ignores(name + (entry.isDirectory() ? '/' : ''))) continue
      if (entry.isDirectory()) visit(name)
      else {
        assert(entry.isFile(), 'Unexpected link or special file: ' + name)
        assert(
          !/(^|\/)(\.git|\.env.*|credentials\.json|\.npmrc)$|\.(key|pem|p8|p12|mobileprovision|cer|ipa|jks|keystore)$/i.test(
            name,
          ),
          'Private input: ' + name,
        )
        files.push(name)
      }
    }
  }
  visit('')
  execFileSync('/usr/bin/tar', ['--no-mac-metadata', '--no-xattrs', '-czf', file, '--null', '-T', '-'], {
    cwd: repo,
    input: files.join('\0') + '\0',
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  })
}

// The CLI's credentials menu is interactive. Use its pinned, read-only lookup
// for this one App Store identity. Do not print responses or write credentials.json.
async function signingPair() {
  const cli = createRequire(realpathSync(execFileSync('which', ['eas'], { encoding: 'utf8' }).trim()))
  assert.equal(cli('../package.json').version, '28.3.1')
  const Session = cli('../build/user/SessionManager').default
  const session = new Session()
  const client = session.getGraphqlClient({
    accessToken: session.getAccessToken(),
    sessionSecret: session.getSessionSecret(),
  })
  const api = cli('../build/credentials/ios/api/GraphqlClient')
  const result = await api
    .getIosAppCredentialsWithBuildCredentialsAsync(
      client,
      { account: { name: 'firstform' }, projectName: 'pgmaps', bundleIdentifier: 'com.ahmadjalil.pgmaps' },
      { iosDistributionType: 'APP_STORE' },
    )
    .catch(() => null)
  const entries = result?.iosAppBuildCredentialsList
  assert(entries?.length === 1, 'Expected one App Store signing pair. Check the Expo login and Field credentials.')
  const { distributionCertificate: cert, provisioningProfile: profile } = entries[0]
  for (const item of [cert, profile]) assert.equal(item?.appleTeam?.appleTeamIdentifier, '6347A46LMY')
  assert(
    cert.certificateP12 &&
      cert.certificatePassword &&
      profile.provisioningProfile &&
      profile.status === 'active' &&
      Date.parse(profile.expiration) > Date.now() &&
      Date.parse(cert.validityNotAfter) > Date.now(),
    'Missing or expired Field signing material.',
  )
  return JSON.stringify({
    p12: cert.certificateP12,
    password: cert.certificatePassword,
    profile: profile.provisioningProfile,
  })
}

const cloudCheck = `
  export CI_PRIMARY_REPOSITORY_PATH="$(cd ../.. && pwd)" CI_BUILD_NUMBER=1 CI_XCODEBUILD_ACTION=archive
  export CI_ARCHIVE_PATH="$CI_PRIMARY_REPOSITORY_PATH/PGMapsField.xcarchive"
  cd xcode-cloud/ci_scripts
  ./ci_post_clone.sh
  xcodebuild -quiet -workspace ../PGMapsField.xcworkspace -scheme PGMapsField -configuration Release \
    -destination generic/platform=iOS -derivedDataPath "$CI_PRIMARY_REPOSITORY_PATH/DerivedData" \
    -archivePath "$CI_ARCHIVE_PATH" -disableAutomaticPackageResolution -onlyUsePackageVersionsFromResolvedFile \
    -jobs 5 CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO archive
  ./ci_post_xcodebuild.sh`

async function main(number, cloud) {
  const base = '"$HOME/Developer/iOS/PGMaps-Hybrid"'
  const stage = ssh(`set -eu; umask 077; cd ${base}; test -f .pgmaps-hybrid; mktemp -d FieldRelease.XXXXXXXX`, {
    encoding: 'utf8',
  }).trim()
  assert.match(stage, /^FieldRelease\.[a-zA-Z0-9]{8}$/)
  const dir = base + '/' + stage
  const local = mkdtempSync(join(tmpdir(), 'pgmaps-send-'))
  const source = join(local, 'source.tar.gz')
  try {
    console.log('Preparing an isolated PGMaps Field Release build on ios-mini…')
    packageSources(source, cloud)
    const fd = openSync(source, 'r')
    try {
      ssh(`set -eu; umask 077; cd ${dir}; tar -xzf -; ${cloud ? '' : 'cd apps/mobile; npm ci --no-fund --no-audit'}`, {
        stdio: [fd, 'inherit', 'inherit'],
      })
    } finally {
      closeSync(fd)
    }
    const input = number ? await signingPair() : ''
    ssh(
      `set -eu
      umask 077
      cd ${dir}/apps/mobile
      export GEM_HOME=${base}/gems
      export PATH="$GEM_HOME/bin:/opt/homebrew/Library/Homebrew/vendor/portable-ruby/current/bin:$HOME/.local/bin:$PATH"
      export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
      export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 COCOAPODS_DISABLE_STATS=true
      ${cloud ? cloudCheck : `exec node scripts/check-testflight.mjs --native ${number ? '--sign ' + number : ''}`}`,
      { input, stdio: ['pipe', 'inherit', 'inherit'] },
    )
    if (!number) return
    const version = JSON.parse(readFileSync(join(mobile, 'package.json'))).version
    const output = mkdtempSync(join(homedir(), 'Downloads', `PGMapsField-${version}-${number}-`))
    const ipa = join(output, 'PGMapsField.ipa')
    const out = openSync(ipa, 'wx', 0o600)
    try {
      ssh(`cat ${dir}/export/PGMapsField.ipa`, { stdio: ['ignore', out, 'inherit'] })
    } finally {
      closeSync(out)
    }
    checkIpa(ipa, number)
    console.log('Signed IPA saved to', ipa)
    console.log('No upload requested.')
  } finally {
    rmSync(local, { recursive: true, force: true })
    ssh(`cd ${base} && test -f .pgmaps-hybrid && rm -rf -- ${stage}`)
  }
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  const args = process.argv.slice(2)
  const cloud = args.length === 1 && args[0] === 'cloud-check'
  await main(cloud ? null : buildNumber(args), cloud)
}
