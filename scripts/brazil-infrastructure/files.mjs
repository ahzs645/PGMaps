/** Downloads, the command line and the tables that the Brazil infrastructure page's two data scripts share. */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : fallback
}
export const DATE = option('date', new Date().toISOString().slice(0, 10))
export const CACHE = option('cache', join(tmpdir(), 'brazil-infrastructure'))
export const OUT = new URL('../../public/data/brazil-infrastructure/', import.meta.url).pathname
mkdirSync(CACHE, { recursive: true })
mkdirSync(OUT, { recursive: true })

/** Downloaded with curl, which follows the machine's proxy; public hosts here drop connections, hence the retries. */
export async function download(name, url, ...extra) {
  const file = join(CACHE, name)
  if (existsSync(file)) return file
  const part = file + '.part'
  await run('curl', ['-fsSL', '--retry', '6', '--retry-all-errors', '--retry-delay', '2', '-m', '240', '--compressed',
    '-A', 'open-map-data/1.0', '-o', part, ...extra, url]) // prettier-ignore
  renameSync(part, file)
  return file
}
export const text = async (...args) => readFileSync(await download(...args), 'utf8')
export const json = async (...args) => JSON.parse(await text(...args))

/** Semicolon-separated rows with optional quotes, as ANEEL and ONS publish them. */
export function csv(source) {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/)
  const cells = (line) =>
    [...line.matchAll(/(?:^|;)(?:"((?:[^"]|"")*)"|([^;]*))/g)].map((m) => (m[1]?.replaceAll('""', '"') ?? m[2]).trim())
  const head = cells(lines[0])
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const row = cells(line)
      return Object.fromEntries(head.map((name, i) => [name, row[i]]))
    })
}
/** "1.400,50", ",00" and "1400" to a number. */
export const decimal = (value) => (value ? Number(value.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) : 0)

export const write = (name, value) => {
  const body = JSON.stringify(value)
  writeFileSync(join(OUT, name), body)
  console.log(name.padEnd(22), `${(body.length / 1024).toFixed(0)} KB`)
}
