import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { verifyCatalogue, type History, type Catalogue } from '../../src/maps/bcassessment/bylaws/municipal/model.ts'

export const base = 'src/maps/bcassessment/bylaws/municipal/'
export function read(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}
export function hash(path: string) {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}
export const catalogue = verifyCatalogue(read(base + 'catalogue.json') as Catalogue)
export const history: History = {
  amendments: read('packages/legal-rules/spatial/prince-george-zoning-amendments.json'),
  exhibits: read('packages/legal-rules/spatial/prince-george-zoning-exhibits.json'),
}
export const edition = createHash('sha256')
  .update(
    JSON.stringify([
      ...['model.ts', 'engine.ts', 'comparison.ts', 'zoning.ts', 'permits.ts', 'catalogue.json', 'contracts.json'].map(
        (v) => hash(base + v),
      ),
      hash(base + '../screen.ts'),
      hash(base + '../zoningExhibits.ts'),
      hash(base + '../sources.ts'),
      history,
    ]),
  )
  .digest('hex')
