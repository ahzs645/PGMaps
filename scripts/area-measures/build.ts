/**
 * Writes every page's figures by census area, for the labs, from what the pages publish. Each page's own build writes
 * its file too. Run this after City access is rebuilt, since the others use its blocks and homes.
 *
 *   npm run areas:build                        every page
 *   npm run areas:build -- sidewalks trees
 *
 * The form and how to add a page: docs/area-measures.md.
 */
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { areaFiles } from './files'

const wanted = process.argv.slice(2)
for (const file of readdirSync(join(import.meta.dirname, '../city-access/cities'))) {
  console.log(file.replace('.json', ''))
  for (const [page, write] of Object.entries(areaFiles))
    if (!wanted.length || wanted.includes(page)) write(file.replace('.json', ''))
}
