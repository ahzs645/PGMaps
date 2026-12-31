/**
 * Puts the map data of a trip's own cities in its zip (docs/openstreetmap-live.md): places worth a visit, train lines
 * and bus lines round every place the trip knows, so the page has them without asking anybody.
 *
 *     node scripts/trip-options/add-map-data.mjs <trip.zip> --out <new.zip> --cache <folder> [--room 3] [--dry]
 *
 * Only whole squares are asked for, one at a time, never a place of the trip. `--cache` keeps every answer that was
 * read, so a run that stopped goes on where it was. Every other file of the zip stays as it is.
 */
import { build } from 'esbuild'
import { Buffer } from 'node:buffer'
import console from 'node:console'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string' },
    cache: { type: 'string' },
    room: { type: 'string', default: '3' },
    dry: { type: 'boolean' },
  },
})
const [from] = positionals
if (!from || !values.cache || (!values.out && !values.dry)) throw Error('Name the zip, --out and --cache.')
if (values.out && existsSync(values.out)) throw Error(`${values.out} is there already. Name a new file.`)

// The page's own questions and readers, so a square from here is the same as one the page fetched.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./map-data.ts', import.meta.url))],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { squaresOfTrip, questionFor, serverOf, squareKey, readSquare, withFile, openTripPackage } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

const bytes = new Uint8Array(readFileSync(from))
const { trip, root } = openTripPackage(bytes)
if (root === null) throw Error('That is a trip file by itself. The map data goes in a zip.')
const wanted = squaresOfTrip(trip, Number(values.room))
const count = (kind) => wanted.filter((at) => at.kind === kind).length
console.log(`${count('place')} squares of places, ${count('rail')} of train lines, ${count('bus')} of bus lines`)

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
async function ask(at) {
  for (let turn = 0; ; turn++) {
    const answer = await fetch(serverOf(at), {
      method: 'POST',
      headers: { 'User-Agent': 'trip-map-squares/1.0' },
      body: new URLSearchParams({ data: questionFor(at) }),
    }).catch((error) => ({ ok: false, status: error.message }))
    if (answer.ok) return readSquare(at, await answer.json())
    if (turn === 3) throw Error(`The map service did not answer: ${answer.status}`)
    await wait(5000 * (turn + 1))
  }
}

if (!values.dry) {
  mkdirSync(values.cache, { recursive: true })
  const squares = {}
  for (const at of wanted) {
    const key = squareKey(at)
    const file = join(values.cache, `${key.replaceAll('/', '_')}.json`)
    if (!existsSync(file)) {
      const start = Date.now()
      writeFileSync(file, JSON.stringify(await ask(at)))
      console.log(`${key}: ${((Date.now() - start) / 1000).toFixed(1)} s`)
    }
    squares[key] = JSON.parse(readFileSync(file, 'utf8'))
  }
  const packed = withFile(bytes, root, { read: new Date().toISOString().slice(0, 10), squares })
  writeFileSync(values.out, packed)
  console.log(`Wrote ${values.out}, ${(packed.length / 1e6).toFixed(1)} MB (was ${(bytes.length / 1e6).toFixed(1)})`)
}
