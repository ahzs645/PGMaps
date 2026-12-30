import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const OUTPUT = join(import.meta.dirname, '../../../../vendor/bcdatamapper/datascrapers/corridor/output')

/** A generated Corridor file on disk, in the submodule that publishes it. */
export const corridorFile = (path: string) => join(OUTPUT, path)
export const corridorJson = (path: string) => JSON.parse(readFileSync(corridorFile(path), 'utf8'))
