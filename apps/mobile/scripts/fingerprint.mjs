// The native fingerprint of each variant and platform: the runtime version an over-the-air update
// is published for and a build accepts (README, "Updates").
//
//   npm run native:fingerprint
//     print the six fingerprints
//   npm run native:fingerprint -- --record preview
//     write the preview fingerprints to fingerprints.json, when a preview build goes to crews
//   npm run native:fingerprint -- --check
//     compare with fingerprints.json and list what moved; exits 1 if a recorded build would not
//     take an update published now
//
// Each fingerprint is computed in its own process with APP_VARIANT set, the way `expo-updates` does
// it at build time (`expo-updates fingerprint:generate`), so it reads this app's
// `fingerprint.config.js` and is the runtime version an update published now would carry.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const recordPath = path.join(root, 'fingerprints.json')
const VARIANTS = ['development', 'preview', 'production']
const PLATFORMS = ['ios', 'android']

function fingerprint(variant, platform) {
  const out = execFileSync(path.join(root, 'node_modules/.bin/expo-updates'), ['fingerprint:generate', '--platform', platform], {
    cwd: root,
    env: { ...process.env, APP_VARIANT: variant },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  })
  const { hash, sources } = JSON.parse(out)
  // Keep each source's name and hash only: enough to say what moved, without the whole config.
  return { hash, sources: Object.fromEntries(sources.map((s) => [`${s.type}:${s.filePath ?? s.id}`, s.hash])) }
}

function readRecord() {
  return fs.existsSync(recordPath) ? JSON.parse(fs.readFileSync(recordPath, 'utf8')) : {}
}

const args = process.argv.slice(2)
const recordAt = args.indexOf('--record')
if (recordAt >= 0) {
  const variant = args[recordAt + 1]
  if (!VARIANTS.includes(variant)) throw Error(`--record takes a variant: ${VARIANTS.join(', ')}.`)
  const record = readRecord()
  record[variant] = Object.fromEntries(PLATFORMS.map((p) => [p, fingerprint(variant, p)]))
  record[variant].recorded = new Date().toISOString().slice(0, 10)
  fs.writeFileSync(recordPath, JSON.stringify(record, null, 2) + '\n')
  for (const p of PLATFORMS) console.log(`${variant} ${p}: ${record[variant][p].hash} recorded`)
} else if (args.includes('--check')) {
  const record = readRecord()
  const variants = VARIANTS.filter((v) => record[v])
  if (!variants.length) {
    console.log('No build is recorded in fingerprints.json yet (npm run native:fingerprint -- --record <variant>).')
    process.exit(0)
  }
  let moved = 0
  for (const v of variants)
    for (const p of PLATFORMS) {
      const was = record[v][p]
      const now = fingerprint(v, p)
      if (now.hash === was.hash) {
        console.log(`${v} ${p}: ${now.hash} unchanged (recorded ${record[v].recorded}); an update reaches that build`)
        continue
      }
      moved++
      console.log(`${v} ${p}: ${was.hash} -> ${now.hash}; an update published now would NOT reach the recorded build`)
      for (const key of new Set([...Object.keys(was.sources), ...Object.keys(now.sources)]))
        if (was.sources[key] !== now.sources[key])
          console.log(`  ${key}: ${was.sources[key] === undefined ? 'added' : now.sources[key] === undefined ? 'removed' : 'changed'}`)
    }
  process.exit(moved ? 1 : 0)
} else {
  for (const v of VARIANTS) for (const p of PLATFORMS) console.log(`${v} ${p}: ${fingerprint(v, p).hash}`)
}
