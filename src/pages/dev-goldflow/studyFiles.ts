import { strFromU8, unzip, type Unzipped } from 'fflate'
import type { PickedFile } from '@/components/ui/picked-files'
import { csvRows } from '@pgmaps/geo-toolkit/export/csv'
import { madeUpDays } from '@/lib/goldflow/creek'
import type { Reach } from '@/lib/goldflow/network'
import { readReaches, type ReadFile } from '@/lib/goldflow/study'
import { networkRows } from '@/lib/goldflow/terrain'
import { loadGround, type GroundSource, type TerrainSession } from './terrainFiles'

/**
 * Where a study's files come from. goldflow has no licence and parts of its Wingdam study come from reports the
 * Province has not said may be republished, so none of it is in this repository: a person's browser reads it from
 * goldflow's own, at the version the page was made against.
 */
export const GOLDFLOW_URL = 'https://github.com/amirrad98/goldflow'
export const GOLDFLOW_COMMIT = '1f0953f58c05ab1ce10e5e23942c8e1083eb0012'
const WINGDAM_URL = `https://raw.githubusercontent.com/amirrad98/goldflow/${GOLDFLOW_COMMIT}/studies/wingdam/`
const MOST_BYTES = 40 * 1024 * 1024

/** A study's tables, and its bare ground where it has some. */
export interface StudyFiles {
  read: ReadFile
  ground: GroundSource | null
}

/** Keeps each file once read. A failed read is not kept, so trying again asks again. */
function keeping(read: ReadFile): ReadFile {
  const kept = new Map<string, ReturnType<ReadFile>>()
  return (name) => {
    const known = kept.get(name)
    if (known) return known
    const reading = read(name)
    kept.set(name, reading)
    reading.catch(() => kept.delete(name))
    return reading
  }
}

async function fromWingdam(name: string, fetcher: typeof fetch): Promise<Response | null> {
  let response: Response
  try {
    response = await fetcher(WINGDAM_URL + name, { credentials: 'omit' })
  } catch {
    throw Error('GitHub could not be reached for the Wingdam study. Check the connection and try again.')
  }
  if (response.status === 404) return null
  if (!response.ok) throw Error(`GitHub answered ${response.status} for the Wingdam study.`)
  return response
}

export const WINGDAM_GROUND = { label: 'LidarBC bare ground at Wingdam', ask: '10 MB' } as const
export async function wingdamTerrain(fetcher: typeof fetch = fetch): Promise<Blob> {
  const response = await fromWingdam('derived/elevation.tif', fetcher)
  if (!response) throw Error('The Wingdam study’s terrain is no longer on GitHub.')
  return response.blob()
}

/** The top of its creek. The river comes in over the terrain's edge, so the ground alone does not show it. */
export async function wingdamHead(): Promise<[number, number] | null> {
  const text = await (await fromWingdam('derived/network.csv', fetch))?.text()
  const top = text ? readReaches(text)[0] : null
  return top ? [top.x0, top.y0] : null
}

/** Only its flows by the day: the rest of the study is about its own reaches. */
export const wingdamDays: ReadFile = async (name) =>
  name === 'derived/daily.csv' ? ((await fromWingdam(name, fetch))?.text() ?? null) : null
export const madeUpFlows: ReadFile = (name) =>
  Promise.resolve(
    name === 'derived/daily.csv'
      ? csvRows([['date', 'q_m3_s'], ...madeUpDays().map(({ date, discharge }) => [date, discharge])], {
          quote: 'needed',
        })
      : null,
  )

export const wingdamFiles = (fetcher: typeof fetch = fetch): StudyFiles => ({
  read: keeping(async (name) => (await fromWingdam(name, fetcher))?.text() ?? null),
  ground: { ...WINGDAM_GROUND, load: async () => loadGround(await wingdamTerrain(fetcher)) },
})

const isTable = (path: string) => /\.(csv|json)$/i.test(path)
const isRaster = (path: string) => /\.tiff?$/i.test(path)
/** A folder may hold other pictures of the ground, so the bare one is known by its name, or by being alone. */
const isGround = (path: string) => /(^|\/)(elevation|dem|ground|bare_?earth)\.tiff?$/i.test(path)

const unpack = (bytes: Uint8Array) =>
  new Promise<Unzipped>((resolve, reject) => {
    let total = 0
    unzip(
      bytes,
      {
        filter: ({ name, originalSize }) => {
          if (isGround(name)) return originalSize <= MOST_BYTES
          if (!isTable(name)) return false
          total += originalSize
          return total <= MOST_BYTES
        },
      },
      (error, files) => {
        if (error) reject(Error('That zip could not be read. It may be damaged.'))
        else if (total > MOST_BYTES)
          reject(Error('That zip holds more than 40 MB of tables. Choose the study’s folder.'))
        else resolve(files)
      },
    )
  })

/** Reads the files someone picked, by the end of each path, so a study may sit in any folder. */
export async function pickedFiles(
  picked: readonly PickedFile[],
): Promise<{ read: ReadFile; terrain: { name: string; file: Blob } | null }> {
  const found = new Map<string, () => Promise<string>>()
  const rasters = new Map<string, Blob>()
  for (const { file, path } of picked) {
    if (/\.zip$/i.test(path)) {
      if (file.size > MOST_BYTES) throw Error('That zip is over 40 MB. Choose the study’s folder instead.')
      for (const [name, bytes] of Object.entries(await unpack(new Uint8Array(await file.arrayBuffer()))))
        if (isRaster(name)) rasters.set(name, new Blob([bytes as Uint8Array<ArrayBuffer>]))
        else found.set(name, () => Promise.resolve(strFromU8(bytes)))
    } else if (isRaster(path)) rasters.set(path, file)
    else if (isTable(path)) found.set(path, () => file.text())
  }
  // The shortest path that fits, so a copy deeper in the folder does not win.
  const byDepth = (paths: Iterable<string>) => [...paths].sort((a, b) => a.length - b.length)
  const ground = byDepth(rasters.keys()).find(isGround) ?? (rasters.size === 1 ? [...rasters.keys()][0] : null)
  const paths = byDepth(found.keys())
  const read = keeping(async (name) => {
    const plain = name.split('/').at(-1)!
    const path =
      paths.find((each) => `/${each}`.endsWith(`/${name}`)) ?? paths.find((each) => `/${each}`.endsWith(`/${plain}`))
    return path === undefined ? null : found.get(path)!()
  })
  return { read, terrain: ground === null ? null : { name: ground.split('/').at(-1)!, file: rasters.get(ground)! } }
}
export const groundIn = (terrain: { name: string; file: Blob } | null): GroundSource | null =>
  terrain && { label: terrain.name, ask: null, load: () => loadGround(terrain.file) }

/** A creek drawn from terrain as a study's files: its own reaches and place, over any other tables picked with it. */
export function drawnFiles({ label, ground }: TerrainSession, reaches: readonly Reach[], others: ReadFile): StudyFiles {
  const own: Record<string, string> = {
    'derived/network.csv': csvRows(networkRows(reaches), { quote: 'needed' }),
    'study.json': JSON.stringify({
      name: `Creek drawn from ${label}`,
      ...(ground.epsg !== null && { crs: `EPSG:${ground.epsg}` }),
    }),
  }
  return {
    read: (name) => (name in own ? Promise.resolve(own[name]) : others(name)),
    ground: { label, ask: null, load: () => Promise.resolve(ground) },
  }
}
