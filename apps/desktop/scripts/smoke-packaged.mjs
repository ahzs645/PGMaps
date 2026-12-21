import { readdir, access } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const release = fileURLToPath(new URL('../release/', import.meta.url))
const dirs = (await readdir(release, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
let candidates
if (process.platform === 'darwin') {
  candidates = dirs
    .filter((d) => /^mac($|-)/.test(d))
    .map((d) => path.join(release, d, 'PGMaps Desktop.app', 'Contents', 'MacOS', 'PGMaps Desktop'))
} else if (process.platform === 'win32') {
  candidates = dirs.filter((d) => /^win.*-unpacked$/.test(d)).map((d) => path.join(release, d, 'PGMaps Desktop.exe'))
} else if (process.platform === 'linux') {
  candidates = dirs.filter((d) => /^linux.*-unpacked$/.test(d)).map((d) => path.join(release, d, 'pgmaps-desktop'))
} else throw Error('Unsupported smoke platform: ' + process.platform)
const found = []
for (const candidate of candidates) {
  try {
    await access(candidate)
    found.push(candidate)
  } catch {}
}
if (found.length !== 1) throw Error('Expected one unpacked app for this host, got ' + JSON.stringify(found))
const child = spawn(found[0], ['--smoke-test', '--smoke-atlas'], { stdio: 'inherit', windowsHide: true })
const code = await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => {
    child.kill()
    reject(Error('Packaged smoke timed out'))
  }, 720000)
  child.once('error', (error) => {
    clearTimeout(timeout)
    reject(error)
  })
  child.once('exit', (code) => {
    clearTimeout(timeout)
    resolve(code)
  })
})
if (code !== 0) throw Error('Packaged application smoke failed: ' + code)
console.log('Packaged application smoke passed')
