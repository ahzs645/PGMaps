// Prebuild in a disposable copy. The mini can sign explicitly. Never upload here.
// In particular, never prebuild over an existing development client's ios/ directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { decode } from 'fast-png'
import ignore from 'ignore'

if (process.platform !== 'darwin') throw Error('Use a Mac or the manual Field iOS unsigned check.')
const mobile = resolve(import.meta.dirname, '..')
const repo = resolve(mobile, '../..')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const eas = json(join(mobile, 'eas.json'))
assert(!eas.build, 'Field uses Xcode Cloud or the mini. Keep eas.json submit-only.')
const [, , mode, sign, number] = process.argv
assert(!mode || mode === '--native')
if (sign) {
  assert(sign === '--sign' && /^[1-9]\d*$/.test(number))
  assert(existsSync(join(repo, '../.pgmaps-hybrid')), 'Only sign in a temporary ios-mini release directory.')
}
const credentials = sign ? readFileSync(0, 'utf8') : null
if (sign) assert(credentials, 'Signing material missing on ios-mini.')
const filter = ignore().add(readFileSync(join(repo, '.easignore'), 'utf8'))
for (const name of [
  '.git',
  'public/data',
  'apps/mobile/ios',
  'apps/mobile/android',
  'apps/mobile/.env.local',
  'apps/mobile/credentials.json',
  'apps/mobile/modules/secret.p8',
  'apps/mobile/node_modules',
]) {
  assert(filter.ignores(name), 'Unexpected build input: ' + name)
}

assert.equal(eas.submit.testflight.ios.ascAppId, '6846574919')
assert.equal(eas.submit.testflight.ios.appleTeamId, '6347A46LMY')

const env = {
  ...process.env,
  APP_VARIANT: 'production',
  PGMAPS_FIELD_TESTFLIGHT: '1',
  PGMAPS_FIELD_BUILD_NUMBER: number ?? '1',
  COCOAPODS_DISABLE_STATS: 'true',
  CI: '1',
  EXPO_NO_TELEMETRY: '1',
  EXPO_NO_DOTENV: '1',
  LANG: 'en_US.UTF-8',
}
const work = mkdtempSync(join(tmpdir(), 'pgmaps-ios-'))
const cwd = join(work, 'apps/mobile')
const run = (command, ...args) => execFileSync(command, args, { cwd, env, stdio: 'inherit' })
const plist = (path) => JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path], { cwd }))
const version = json(join(mobile, 'package.json')).version

function checkApp(info, updates) {
  assert.equal(info.CFBundleDisplayName, 'PGMaps Field')
  assert.equal(info.UIUserInterfaceStyle, 'Automatic')
  assert.equal(info.UILaunchStoryboardName, 'SplashScreen')
  assert.equal(info.CFBundleShortVersionString, version)
  assert.equal(info.CFBundleVersion, env.PGMAPS_FIELD_BUILD_NUMBER)
  assert.deepEqual(info.UIBackgroundModes, ['location'])
  const schemes = info.CFBundleURLTypes.flatMap((row) => row.CFBundleURLSchemes)
  assert(schemes.includes('pgmaps-field') && !schemes.some((s) => s.startsWith('exp+')))
  for (const name of [
    'Camera',
    'PhotoLibrary',
    'LocationAlwaysAndWhenInUse',
    'LocationWhenInUse',
    'Motion',
    'LocalNetwork',
  ]) {
    assert(info['NS' + name + 'UsageDescription']?.trim(), 'Missing purpose for ' + name)
  }
  for (const key of ['NSMicrophoneUsageDescription', 'NSBonjourServices']) {
    assert(!(key in info), 'Unexpected permission: ' + key)
  }
  assert.equal(updates.EXUpdatesEnabled, false)
  assert.equal(updates.EXUpdatesCheckOnLaunch, 'NEVER')
}

function compile(options) {
  // Xcode collects framework signatures only when archiving. An ordinary
  // Release build can succeed with duplicate MapLibre signatures.
  const archive = join(work, 'PGMapsField.xcarchive')
  run(
    'xcodebuild',
    '-quiet',
    '-workspace',
    'ios/PGMapsField.xcworkspace',
    '-scheme',
    'PGMapsField',
    '-configuration',
    'Release',
    '-destination',
    'generic/platform=iOS',
    '-derivedDataPath',
    join(work, 'DerivedData'),
    '-archivePath',
    archive,
    ...(options ? [] : ['CODE_SIGNING_ALLOWED=NO']),
    '-jobs',
    '5',
    'COMPILER_INDEX_STORE_ENABLE=NO',
    'archive',
  )
  const app = join(archive, 'Products/Applications/PGMapsField.app')
  const info = plist(join(app, 'Info.plist'))
  checkApp(info, plist(join(app, 'Expo.plist')))
  assert.equal(info.CFBundleIdentifier, 'com.ahmadjalil.pgmaps')
  assert.equal(info.DTPlatformName, 'iphoneos')
  assert(statSync(join(app, 'main.jsbundle')).size > 0)
  assert(plist(join(app, 'PrivacyInfo.xcprivacy')).NSPrivacyAccessedAPITypes?.length)
  if (!options) return console.log('Unsigned iPhone Release archive passed.')
  run('codesign', '--verify', '--deep', '--strict', app)
  run(
    'xcodebuild',
    '-exportArchive',
    '-archivePath',
    archive,
    '-exportOptionsPlist',
    options,
    '-exportPath',
    join(repo, 'export'),
  )
  const archives = join(homedir(), 'Library/Developer/Xcode/Archives', new Date().toISOString().slice(0, 10))
  mkdirSync(archives, { recursive: true })
  const saved = join(archives, `PGMapsField-${version}-${number}-${Date.now()}.xcarchive`)
  renameSync(archive, saved)
  console.log('Signed Release archive saved on ios-mini:', saved)
}

try {
  cpSync(repo, work, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => source === repo || !filter.ignores(relative(repo, source)),
  })
  // Clone only the standalone mobile install. The repository's web dependencies must be absent.
  run('cp', '-cR', join(mobile, 'node_modules'), join(cwd, 'node_modules'))
  assert(!existsSync(join(work, 'node_modules')))
  // Resolve the filtered archive itself. A module directory alone does not register its views.
  const { modules } = JSON.parse(
    execFileSync('node_modules/.bin/expo-modules-autolinking', ['resolve', '--platform', 'apple', '--json'], {
      cwd,
      env,
      encoding: 'utf8',
    }),
  )
  const linked = new Set(
    modules
      .filter((m) => !m.debugOnly && m.packageName.startsWith('pgmaps-'))
      .flatMap((m) => m.modules.map((item) => item.class)),
  )
  for (const name of ['CableLayoutModule', 'FieldPdfModule', 'MapDataModule', 'MapTabsModule', 'ProfileTouchModule']) {
    assert(linked.has(name), 'Missing iOS release module: ' + name)
  }
  run('npx', '--yes', 'expo-doctor@1.21.9')
  const expo = 'node_modules/.bin/expo'
  run(expo, 'prebuild', '--platform', 'ios', '--no-install')
  checkApp(plist('ios/PGMapsField/Info.plist'), plist('ios/PGMapsField/Supporting/Expo.plist'))
  const images = join(cwd, 'ios/PGMapsField/Images.xcassets')
  const icons = join(images, 'AppIcon.appiconset')
  const icon = json(join(icons, 'Contents.json')).images.find((i) => i.size === '1024x1024')
  const image = execFileSync(
    'sips',
    ['-g', 'hasAlpha', '-g', 'pixelWidth', '-g', 'pixelHeight', join(icons, icon.filename)],
    { encoding: 'utf8' },
  )
  assert.match(image, /hasAlpha: no/)
  assert.match(image, /pixelWidth: 1024/)
  assert.match(image, /pixelHeight: 1024/)
  const logo = join(images, 'SplashScreenLogo.imageset')
  const pin = json(join(logo, 'Contents.json')).images.find((image) => image.scale === '2x')
  const { data, channels, width, height } = decode(readFileSync(join(logo, pin.filename)))
  // A blue icon tile is invisible in light mode but leaves a square on the dark background.
  assert.equal(channels, 4, 'Launch pin needs an alpha channel')
  assert.equal(data[3], 0, 'Launch pin background must be transparent')
  assert.equal(data[(Math.floor(height / 2) * width + Math.floor(width / 2)) * channels + 3], 0, 'Opaque pin hole')
  assert(
    data.some((value, index) => index % channels === 3 && value > 0),
    'Empty launch pin',
  )
  const { colors } = json(join(images, 'SplashScreenBackground.colorset/Contents.json'))
  const light = colors.find((entry) => !entry.appearances)
  const dark = colors.find((entry) =>
    entry.appearances?.some(({ appearance, value }) => appearance === 'luminosity' && value === 'dark'),
  )
  assert(light && dark, 'Missing light or dark launch background')
  assert.notDeepEqual(light.color.components, dark.color.components)
  run(expo, 'export', '--platform', 'ios', '--max-workers', '2')
  const dist = join(cwd, 'dist')
  const ios = json(join(dist, 'metadata.json')).fileMetadata.ios
  assert.match(ios.bundle, /\.hbc$/)
  for (const file of [ios.bundle, ...ios.assets.map((a) => a.path)]) {
    assert(statSync(join(dist, file)).size > 0, 'Empty iOS bundle asset: ' + file)
  }
  for (const sound of ['spinner-wheel-tick.mp3', 'spinner-wheel-celebration.mp3']) {
    const original = readFileSync(join(work, 'public/media', sound))
    assert(
      ios.assets.some((asset) => asset.ext === 'mp3' && readFileSync(join(dist, asset.path)).equals(original)),
      'Missing offline wheel sound: ' + sound,
    )
  }
  const views = readdirSync(join(dist, 'www.bundle')).filter((file) => file.endsWith('.html'))
  assert(views.length >= 5, 'Expected photo, terrain, story, spinner and trail profile views')
  console.log('TestFlight inputs, iOS prebuild and Hermes export passed for com.ahmadjalil.pgmaps.')
  if (mode === '--native') {
    run('pod', 'install', '--project-directory=ios')
    if (credentials) {
      const { withSigning } = await import('./testflight-signing.mjs')
      withSigning(work, credentials, run, compile)
    } else compile()
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}
