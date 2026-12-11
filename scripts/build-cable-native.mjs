#!/usr/bin/env node
/**
 * Builds the cable-layout crate (crates/cable-layout) as native static libraries over its C
 * interface (`include/cable_layout.h`, `src/native.rs`), for the phone app's module and the parity
 * check, with the toolchain and flags `build-cable-wasm.mjs` uses for the browser's WebAssembly:
 * the pinned toolchain, the release profile and every local path remapped out of the binary.
 * Nothing it writes is committed (see `.gitignore`).
 *
 *   npm run native:cable              the host library and, on macOS, iOS; Android when
 *                                     ANDROID_NDK_HOME is set
 *   npm run native:cable -- --host    the host library only (the parity check's)
 *   npm run native:cable -- --ios     iOS device and simulator, as an XCFramework
 *   npm run native:cable -- --android Android (needs ANDROID_NDK_HOME)
 *
 * Outputs:
 *   crates/cable-layout/target/<triple>/release/libcable_layout.a          every target
 *   apps/mobile/modules/cable-layout/ios/CableLayoutNative.xcframework     iOS
 *   apps/mobile/modules/cable-layout/android/libs/<abi>/libcable_layout.a   Android
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const crate = join(root, 'crates', 'cable-layout')
const target = join(crate, 'target')
const moduleDir = join(root, 'apps', 'mobile', 'modules', 'cable-layout')
const TOOLCHAIN = '1.98.0'

/** iOS: the lowest version Expo SDK 58's own pods support (React Native 0.88). */
const IOS_DEPLOYMENT_TARGET = '15.1'
const IOS = ['aarch64-apple-ios', 'aarch64-apple-ios-sim']
/** Android: 64-bit phones and the x86_64 emulator, at Expo SDK 58's minSdkVersion. */
const ANDROID_API = 24
const ANDROID = [
  { triple: 'aarch64-linux-android', abi: 'arm64-v8a', clang: 'aarch64-linux-android' },
  { triple: 'x86_64-linux-android', abi: 'x86_64', clang: 'x86_64-linux-android' },
]

const args = new Set(process.argv.slice(2))
const any = args.has('--host') || args.has('--ios') || args.has('--android')
const ndk = process.env.ANDROID_NDK_HOME
const wantHost = args.has('--host') || !any
const wantIos = args.has('--ios') || (!any && platform() === 'darwin')
const wantAndroid = args.has('--android') || (!any && Boolean(ndk))

const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo')
const bin = (name) =>
  process.env[name.toUpperCase()] ?? (existsSync(join(cargoHome, 'bin', name)) ? join(cargoHome, 'bin', name) : name)
const cargo = bin('cargo')
const rustup = bin('rustup')
const rustupHome = process.env.RUSTUP_HOME ?? join(homedir(), '.rustup')
const flags = [
  `--remap-path-prefix=${crate}=crates/cable-layout`,
  `--remap-path-prefix=${cargoHome}=/cargo`,
  `--remap-path-prefix=${rustupHome}=/rustup`,
].join('\x1f')

function hostTriple() {
  const out = execFileSync(join(dirname(cargo), 'rustc'), [`+${TOOLCHAIN}`, '-vV'], { cwd: crate, encoding: 'utf8' })
  return /^host: (.+)$/m.exec(out)[1].trim()
}

function ensureTarget(triple) {
  const installed = execFileSync(rustup, ['target', 'list', '--installed', '--toolchain', TOOLCHAIN], {
    encoding: 'utf8',
  })
  if (!installed.split('\n').includes(triple))
    execFileSync(rustup, ['target', 'add', triple, '--toolchain', TOOLCHAIN], { stdio: 'inherit' })
}

/** `cargo rustc` with a static library crate type, so the crate's own `[lib]` (and with it the
 * WebAssembly build) stays as it is. */
function buildStatic(triple, env = {}) {
  ensureTarget(triple)
  execFileSync(cargo, ['rustc', '--release', '--locked', '--lib', '--crate-type', 'staticlib', '--target', triple], {
    cwd: crate,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...env,
      CARGO_TARGET_DIR: target,
      CARGO_ENCODED_RUSTFLAGS: flags,
      RUSTFLAGS: '',
      SOURCE_DATE_EPOCH: '0',
    },
  })
  const lib = join(target, triple, 'release', 'libcable_layout.a')
  process.stdout.write(`Built ${lib} (${statSync(lib).size} bytes).\n`)
  return lib
}

/** The headers an XCFramework carries: the C header and a module map, so Swift can `import`. */
function headersDir() {
  const dir = join(target, 'native-headers')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  copyFileSync(join(crate, 'include', 'cable_layout.h'), join(dir, 'cable_layout.h'))
  writeFileSync(join(dir, 'module.modulemap'), 'module CableLayoutNative {\n  header "cable_layout.h"\n  export *\n}\n')
  return dir
}

if (wantHost) buildStatic(hostTriple())

if (wantIos) {
  if (platform() !== 'darwin') throw new Error('iOS libraries are built on macOS (xcodebuild).')
  const env = { IPHONEOS_DEPLOYMENT_TARGET: IOS_DEPLOYMENT_TARGET }
  const libs = IOS.map((t) => buildStatic(t, env))
  const headers = headersDir()
  const out = join(moduleDir, 'ios', 'CableLayoutNative.xcframework')
  rmSync(out, { recursive: true, force: true })
  execFileSync(
    'xcodebuild',
    ['-create-xcframework', ...libs.flatMap((lib) => ['-library', lib, '-headers', headers]), '-output', out],
    { stdio: 'inherit' },
  )
  process.stdout.write(`Wrote ${out}.\n`)
}

if (wantAndroid) {
  if (!ndk) throw new Error('Set ANDROID_NDK_HOME to an Android NDK to build the Android libraries.')
  const prebuilt = join(ndk, 'toolchains', 'llvm', 'prebuilt')
  const hosts = existsSync(prebuilt) ? readdirSync(prebuilt) : []
  if (hosts.length === 0) throw new Error(`No LLVM toolchain under ${prebuilt}.`)
  const tools = join(prebuilt, hosts[0], 'bin')
  for (const { triple, abi, clang } of ANDROID) {
    const key = triple.replaceAll('-', '_')
    const cc = join(tools, `${clang}${ANDROID_API}-clang`)
    const lib = buildStatic(triple, {
      [`CC_${key}`]: cc,
      [`AR_${key}`]: join(tools, 'llvm-ar'),
      [`CARGO_TARGET_${key.toUpperCase()}_LINKER`]: cc,
    })
    const dir = join(moduleDir, 'android', 'libs', abi)
    mkdirSync(dir, { recursive: true })
    copyFileSync(lib, join(dir, 'libcable_layout.a'))
  }
  cpSync(join(crate, 'include', 'cable_layout.h'), join(moduleDir, 'android', 'libs', 'include', 'cable_layout.h'))
  process.stdout.write(`Wrote ${join(moduleDir, 'android', 'libs')}.\n`)
}
