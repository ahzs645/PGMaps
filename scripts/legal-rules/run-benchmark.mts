import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareDeterminations, compareDeterminations, compareViews } from './benchmark'
import { readPacks } from './read-packs'
const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)))
const external = (path: string) => {
  const file = realpathSync(path)
  const rel = relative(root, file)
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) throw Error('Use external files')
  return file
}
const [mode, ...paths] = process.argv.slice(2)
try {
  if (mode === 'prepare' && paths.length === 2) {
    const bytes = readFileSync(external(paths[0]))
    external(dirname(paths[1]))
    const template = prepareDeterminations(bytes)
    writeFileSync(paths[1], JSON.stringify(template, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    console.log('Prepared ' + template.labels.length + ' blank review rows outside Git.')
    process.exit(0)
  }
  const files = paths.map(external)
  if (new Set(files).size !== files.length) throw Error('Duplicate files')
  const library = readPacks()
  if (mode === 'views' && files.length) {
    const inputs = files.map((f) => JSON.parse(readFileSync(f, 'utf8')))
    if (new Set(inputs.map((c) => JSON.stringify(c))).size !== files.length) throw Error('Duplicate reference')
    console.log(JSON.stringify(compareViews(inputs, library), null, 2))
  } else if ((mode === 'cases' || mode === 'original') && files.length === 2) {
    const result = compareDeterminations(
      readFileSync(files[0]),
      JSON.parse(readFileSync(files[1], 'utf8')),
      library,
      mode === 'original',
    )
    console.log(JSON.stringify(result, null, 2))
    if (
      result.disagreed ||
      result.indeterminate ||
      result.missingEvidence ||
      result.unrepresented ||
      result.outsideDates ||
      result.unlabelledRows
    )
      process.exitCode = 1
  } else throw Error('Arguments')
} catch {
  console.error(
    'Invalid external benchmark. Check paths, unique cases, schema, evidence digest, labels and review dates. See docs/legal-verification.md.',
  )
  process.exitCode = 2
}
