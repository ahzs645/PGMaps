/**
 * Sends one file from this computer to PGMaps Field on the same network:
 *
 *     npm run phone:send -- path/to/map.zip [--host 192.168.1.20] [--preview | --dev]
 *
 * Prints a QR code to scan with the phone's camera. The file is sealed before it is served, and the key is
 * only in the code on this screen (docs/library-and-sharing.md, **From a computer**). Stops after one
 * complete download, or after ten minutes. Nothing leaves the local network.
 */
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backupWriter, newBackupCode, type BackupCipher } from '../src/lib/backup/format'
import { isPrivateHost, offerLink, sendProblem, SENT_PART, type Offer } from '../src/lib/transfer'

const OPEN_FOR_MS = 10 * 60 * 1000
const cipher: BackupCipher = {
  random: (n) => new Uint8Array(randomBytes(n)),
  sha256: async (bytes) => new Uint8Array(createHash('sha256').update(bytes).digest()),
  async seal(key, nonce, plain, bound) {
    const aes = createCipheriv('aes-256-gcm', key, nonce).setAAD(bound)
    return new Uint8Array(Buffer.concat([aes.update(plain), aes.final(), aes.getAuthTag()]))
  },
  async open() {
    throw Error('This script only sends.')
  },
}

/** Seals the file and serves it once from `host`. `done` settles when it has been fetched or time is up. */
export async function serveOnce(name: string, file: Uint8Array, host: string, openFor = OPEN_FOR_MS) {
  const code = newBackupCode(cipher)
  const parts: Uint8Array[] = []
  const writer = await backupWriter(cipher, code, (bytes) => void parts.push(bytes))
  for (let at = 0; at < file.length; at += SENT_PART) await writer.add(name, file.subarray(at, at + SENT_PART))
  await writer.finish()
  const sealed = Buffer.concat(parts)
  const token = randomBytes(16).toString('hex')

  let settle: (sent: boolean) => void = () => {}
  const done = new Promise<boolean>((resolve) => (settle = resolve))
  const server = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/' + token) {
      response.writeHead(404).end()
      return
    }
    response.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': sealed.length,
      'cache-control': 'no-store',
    })
    // `finish` means the whole file was handed over; a phone that dropped out can scan the code again.
    response.on('finish', () => close(true))
    response.end(sealed)
  })
  const timer = setTimeout(() => close(false), openFor)
  function close(sent: boolean) {
    clearTimeout(timer)
    server.close(() => settle(sent))
    if (!sent) server.closeAllConnections()
    else server.closeIdleConnections()
  }
  // Only this address: not every network the computer happens to be on.
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, host, resolve))
  const offer: Offer = { host, port: (server.address() as AddressInfo).port, token, code }
  return { offer, done, close: () => close(false) }
}

/** Addresses a phone on the same Wi-Fi could reach, the usual adapters before tunnels and containers. */
function addresses() {
  const usual = (name: string) => (/^(en|eth|wl|wi-?fi|ethernet)/i.test(name) ? 0 : 1)
  return Object.entries(networkInterfaces())
    .sort(([a], [b]) => usual(a) - usual(b))
    .flatMap(([, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address))
    .filter(isPrivateHost)
}

async function main(args: string[]) {
  const at = args.indexOf('--host')
  const chosen = at >= 0 ? args.splice(at, 2)[1] : undefined
  const flags = args.filter((arg) => arg.startsWith('--'))
  const [path, ...rest] = args.filter((arg) => !arg.startsWith('--'))
  if (!path || rest.length || flags.some((flag) => flag !== '--preview' && flag !== '--dev'))
    throw Error('Use: npm run phone:send -- <file> [--host <address>] [--preview | --dev]')
  const name = basename(path)
  const problem = sendProblem(name, (await stat(path)).size)
  if (problem) throw Error(problem)
  const found = addresses()
  const host = chosen ?? found[0]
  if (!host || !isPrivateHost(host))
    throw Error('No local network address found. Join the Wi-Fi the phone uses, or name one with --host.')

  const { offer, done, close } = await serveOnce(name, new Uint8Array(await readFile(path)), host)
  const scheme = flags.includes('--dev')
    ? 'pgmaps-field-dev'
    : flags.includes('--preview')
      ? 'pgmaps-field-preview'
      : 'pgmaps-field'
  const { renderUnicodeCompact } = await import('uqr')
  const drawn = renderUnicodeCompact(offerLink(offer, scheme), { border: 2 })
  // Light on dark whatever the terminal's own colours, or a light one would show the code inverted.
  console.log(process.stdout.isTTY ? drawn.replace(/^.*$/gm, '\x1b[97;40m$&\x1b[0m') : drawn)
  console.log(`Scan this with the phone's camera to send ${name} to PGMaps Field.`)
  console.log(`The phone must be on the same network as ${host}. The code works once, for ten minutes.`)
  const others = found.filter((address) => address !== host)
  if (others.length) console.log(`If the phone cannot reach it, try --host ${others.join(' or --host ')}.`)
  process.once('SIGINT', close)
  console.log((await done) ? 'Sent.' : 'Stopped before the file was fetched.')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2)).catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
