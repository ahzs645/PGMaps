// The development server over https on your own network, so a phone's web views get the features
// WebKit keeps to secure pages (WebGPU, which SmartImposter needs). README, "Secure pages from Metro".
//
//   npm start            in one terminal, as usual
//   npm run start:https  in another; prints the address to open in PGMaps Field Dev
//   npm run start:https -- --metro 18081   when Metro is on another port
//
// It passes requests to the Metro already running and changes nothing in it. The first run makes a
// certificate for this Mac's .local name, outside the repository. The phone trusts its authority once.
// That authority can only vouch for this one name, and its private key is deleted after it signs, so
// trusting it lets nobody impersonate another site.
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

// React Native's debugger leaves the port out of an https address, so only 443 serves everything.
const PORT = 443
// iOS refuses a server certificate valid for more than 825 days.
const DAYS = 800
const RENEW_MS = 14 * 86_400_000
const store = path.join(os.homedir(), 'Library/Application Support/PGMapsFieldHttps')

function makeCertificate(host) {
  fs.mkdirSync(store, { recursive: true, mode: 0o700 })
  const work = fs.mkdtempSync(path.join(store, 'new-'))
  const at = (name) => path.join(work, name)
  const openssl = (...args) => execFileSync('openssl', args, { cwd: work, stdio: ['ignore', 'ignore', 'pipe'] })
  try {
    fs.writeFileSync(
      at('openssl.cnf'),
      `[req]
distinguished_name = name
prompt = no
[name]
CN = PGMaps Field dev (${os.hostname().split('.')[0].slice(0, 30)})
[authority]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign
subjectKeyIdentifier = hash
nameConstraints = critical, permitted;DNS:${host}, excluded;IP:0.0.0.0/0.0.0.0, excluded;IP:0:0:0:0:0:0:0:0/0:0:0:0:0:0:0:0
[server]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:${host}
`,
    )
    const key = (name) => openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', name)
    const days = String(DAYS)
    key('authority.key')
    key('server.key')
    openssl(
      'req',
      '-x509',
      '-new',
      '-sha256',
      '-key',
      'authority.key',
      '-days',
      days,
      '-config',
      'openssl.cnf',
      '-extensions',
      'authority',
      '-out',
      'authority.crt',
    )
    openssl(
      'req',
      '-new',
      '-sha256',
      '-key',
      'server.key',
      '-subj',
      '/CN=' + host,
      '-config',
      'openssl.cnf',
      '-out',
      'server.csr',
    )
    openssl(
      'x509',
      '-req',
      '-sha256',
      '-in',
      'server.csr',
      '-CA',
      'authority.crt',
      '-CAkey',
      'authority.key',
      '-set_serial',
      '0x' + Date.now().toString(16),
      '-days',
      days,
      '-extfile',
      'openssl.cnf',
      '-extensions',
      'server',
      '-out',
      'server.crt',
    )
    openssl('x509', '-in', 'authority.crt', '-outform', 'der', '-out', 'PGMaps Field dev.cer')
    fs.chmodSync(at('server.key'), 0o600)
    for (const name of ['server.key', 'server.crt', 'PGMaps Field dev.cer'])
      fs.renameSync(at(name), path.join(store, name))
  } finally {
    // The authority's key goes with the folder: it signs once and never again.
    fs.rmSync(work, { recursive: true, force: true })
  }
}

/** The certificate for this Mac's name, made again when the name changes or it is about to expire. */
export function certificate(host) {
  const read = (name) => fs.readFileSync(path.join(store, name))
  let fresh = false
  try {
    const made = new X509Certificate(read('server.crt'))
    if (!made.checkHost(host) || Date.parse(made.validTo) - Date.now() < RENEW_MS) throw Error('stale')
    read('server.key')
  } catch {
    makeCertificate(host)
    fresh = true
  }
  return {
    key: read('server.key'),
    cert: read('server.crt'),
    authority: path.join(store, 'PGMaps Field dev.cer'),
    fresh,
  }
}

/** Metro answers with addresses on `host` when told how it was reached; a caller's own claim is dropped. */
export function forwardedHeaders(headers, host, from) {
  const kept = Object.entries(headers).filter(([name]) => name !== 'forwarded' && !name.startsWith('x-forwarded-'))
  return { ...Object.fromEntries(kept), forwarded: `for="${from}";host="${host}";proto=https` }
}

export function serve({ key, cert, host, metro }) {
  const options = (req) => ({
    host: '127.0.0.1',
    port: metro,
    method: req.method,
    path: req.url,
    headers: forwardedHeaders(req.headers, host, req.socket.remoteAddress ?? 'unknown'),
  })
  const server = https.createServer({ key, cert, minVersion: 'TLSv1.2' }, (req, res) => {
    const up = http.request(options(req), (answer) => {
      res.writeHead(answer.statusCode, answer.headers)
      answer.pipe(res)
    })
    up.on('error', () => {
      if (res.headersSent) return res.destroy()
      res.writeHead(502, { 'content-type': 'text/plain' })
      res.end(`Metro is not answering on port ${metro}. Run npm start in apps/mobile.\n`)
    })
    res.on('close', () => up.destroy())
    req.pipe(up)
  })
  // Fast Refresh and the debugger are web sockets.
  server.on('upgrade', (req, socket, head) => {
    const up = http.request(options(req))
    const stop = () => {
      up.destroy()
      socket.destroy()
    }
    up.on('upgrade', (answer, metroSocket, first) => {
      const lines = answer.rawHeaders.flatMap((name, i, all) => (i % 2 ? [] : [`${name}: ${all[i + 1]}`]))
      socket.write(['HTTP/1.1 101 Switching Protocols', ...lines, '', ''].join('\r\n'))
      if (first.length) socket.write(first)
      if (head.length) metroSocket.write(head)
      metroSocket.on('error', stop).on('close', stop)
      socket.on('close', () => metroSocket.destroy())
      metroSocket.pipe(socket).pipe(metroSocket)
    })
    up.on('response', stop).on('error', stop)
    socket.on('error', stop)
    up.end()
  })
  return server
}

if (import.meta.main) {
  if (process.platform !== 'darwin') throw Error('start:https needs macOS: it uses this Mac’s .local name.')
  const { values } = parseArgs({ options: { metro: { type: 'string', default: '8081' } } })
  const metro = Number(values.metro)
  if (!Number.isInteger(metro) || metro < 1 || metro > 65535) throw Error('--metro needs a port number.')
  const host = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim().toLowerCase() + '.local'
  const { key, cert, authority, fresh } = certificate(host)
  serve({ key, cert, host, metro })
    .on('error', (error) => {
      console.error(
        error.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Is start:https already running?` : error.message,
      )
      process.exit(1)
    })
    .listen(PORT, () => {
      console.log(`Open https://${host} in PGMaps Field Dev (Metro on port ${metro}).`)
      if (fresh) console.log('New certificate. The phone must trust it once (README, "Secure pages from Metro"):')
      console.log(authority)
    })
}
