import { strFromU8, unzip, type Unzipped } from 'fflate'
import type { PickedFile } from '@/components/ui/picked-files'
import type { ReadFile } from '@/lib/goldflow/study'

/**
 * Where a study's files come from. goldflow has no licence and parts of its Wingdam study come from reports the
 * Province has not said may be republished, so none of it is in this repository: a person's browser reads it from
 * goldflow's own, at the version the page was made against.
 */
export const GOLDFLOW_URL = 'https://github.com/amirrad98/goldflow'
export const GOLDFLOW_COMMIT = '1f0953f58c05ab1ce10e5e23942c8e1083eb0012'
const WINGDAM_URL = `https://raw.githubusercontent.com/amirrad98/goldflow/${GOLDFLOW_COMMIT}/studies/wingdam/`
const MOST_BYTES = 40 * 1024 * 1024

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

export const wingdamFiles = (fetcher: typeof fetch = fetch): ReadFile =>
  keeping(async (name) => {
    let response: Response
    try {
      response = await fetcher(WINGDAM_URL + name, { credentials: 'omit' })
    } catch {
      throw Error('GitHub could not be reached for the Wingdam study. Check the connection and try again.')
    }
    if (response.status === 404) return null
    if (!response.ok) throw Error(`GitHub answered ${response.status} for the Wingdam study.`)
    return response.text()
  })

const isTable = (path: string) => /\.(csv|json)$/i.test(path)

const unpack = (bytes: Uint8Array) =>
  new Promise<Unzipped>((resolve, reject) => {
    let total = 0
    unzip(
      bytes,
      {
        filter: ({ name, originalSize }) => {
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
export async function pickedFiles(picked: readonly PickedFile[]): Promise<ReadFile> {
  const found = new Map<string, () => Promise<string>>()
  for (const { file, path } of picked) {
    if (/\.zip$/i.test(path)) {
      if (file.size > MOST_BYTES) throw Error('That zip is over 40 MB. Choose the study’s folder instead.')
      for (const [name, bytes] of Object.entries(await unpack(new Uint8Array(await file.arrayBuffer()))))
        found.set(name, () => Promise.resolve(strFromU8(bytes)))
    } else if (isTable(path)) found.set(path, () => file.text())
  }
  // The shortest path that fits, so a copy deeper in the folder does not win.
  const paths = [...found.keys()].sort((a, b) => a.length - b.length)
  return keeping(async (name) => {
    const plain = name.split('/').at(-1)!
    const path =
      paths.find((each) => `/${each}`.endsWith(`/${name}`)) ?? paths.find((each) => `/${each}`.endsWith(`/${plain}`))
    return path === undefined ? null : found.get(path)!()
  })
}
