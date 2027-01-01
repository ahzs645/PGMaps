// SignForge (vendor/signforge) keeps the pictures of a whole section of British Columbia's road signs in one file, up to 7 MB
// of it, and reads that file for one sign. Here each sign is a file of its own, so a page loads the signs that it shows.
// The catalogue itself stays as it is: `loadArtwork` and `plateArtwork` hand on what a file has for a sign, and take a
// promise for that as well. See docs/indoor-maps.md, "The signs".
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

const ROOT = path.resolve(import.meta.dirname, '../vendor/signforge/src/bc')
const NAME = 'virtual:road-sign-art/'
/** A file this small comes whole, bytes. */
const SMALL = 80_000
/** What reads a file for one sign at a time, after it has waited for it. */
const READERS = ['loadArtwork.js', 'history/plateIndex.js']

type Pictures = Record<string, unknown>
/** The files that were read, each once: a build asks for hundreds of signs of one. */
const files = new Map<string, unknown>()
function read<T>(name: string) {
  if (!files.has(name)) files.set(name, JSON.parse(fs.readFileSync(path.join(ROOT, name + '.json'), 'utf8')))
  return files.get(name) as T
}

/** The pictures of a file that today's catalogue can show. The old manuals have many more, for SignForge's own pages of history. */
function shown(name: string): [string, unknown][] {
  const all = Object.entries(read<Pictures>(name))
  const edition = /^history\/plates\/(\d+)$/.exec(name)?.[1]
  if (!edition) return all
  const { records } = read<{ records: { code: string; current?: boolean }[] }>('history/evidence/plates-' + edition)
  const current = new Set(records.filter((record) => record.current).map(({ code }) => code))
  return all.filter(([code]) => current.has(code))
}

export function roadSignArt(): Plugin {
  return {
    name: 'pgmaps-road-sign-art',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith(NAME)) return '\0' + source
      if (!source.endsWith('.json') || !importer) return
      const from = path.relative(ROOT, importer.split('?')[0]).replaceAll('\\', '/')
      const name = path.posix.join(path.posix.dirname(from), source).slice(0, -'.json'.length)
      if (!/^(artwork|history\/plates)\//.test(name)) return
      if (READERS.includes(from)) return '\0' + NAME + name
      // A drawing that borrows a few symbols from an old manual gets those, not the manual.
      if (from.startsWith('drawings/') && name.startsWith('history/')) return '\0' + NAME + name + '/borrowed'
    },
    load(id) {
      if (!id.startsWith('\0' + NAME)) return
      const name = id.slice(NAME.length + 1)
      if (name.endsWith('/borrowed')) {
        // By the numbers that any drawing names, as they lend each other their symbols.
        const drawings = path.join(ROOT, 'drawings')
        const code = fs
          .readdirSync(drawings)
          .filter((file) => file.endsWith('.js'))
          .map((file) => fs.readFileSync(path.join(drawings, file), 'utf8'))
        const used = Object.entries(read<Pictures>(path.posix.dirname(name))).filter(([key]) =>
          code.some((text) => text.includes(`'${key}'`)),
        )
        return 'export default ' + JSON.stringify(Object.fromEntries(used))
      }
      const one = /^(.+)\/(\d+)$/.exec(name)
      if (one && !fs.existsSync(path.join(ROOT, name + '.json')))
        return 'export default ' + JSON.stringify(shown(one[1])[Number(one[2])][1])
      const all = shown(name)
      const whole = JSON.stringify(Object.fromEntries(all))
      if (whole.length < SMALL) return 'export default ' + whole
      const lines = all.map(
        ([key], i) =>
          `  get ${JSON.stringify(key)}() { return import('${NAME}${name}/${i}').then((one) => one.default) },`,
      )
      return ['export default {', ...lines, '}'].join('\n')
    },
  }
}
