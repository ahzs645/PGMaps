// Manual, local review only. Save the original HTML outside the checkout.
import { log } from 'node:console'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { argv } from 'node:process'
import { URL } from 'node:url'
import { readOtwayReport } from '../../src/pages/dev-ski-hills/nordicPulse.ts'

const file = argv[2]
if (!file) throw Error('Usage: npm run ski:otway-demo -- /path/to/saved-report.html')
const report = readOtwayReport(await readFile(file, 'utf8'))
const dir = new URL('../../.vite/pgmaps-ski/', import.meta.url)
await mkdir(dir, { recursive: true, mode: 0o700 })
await writeFile(new URL('otway.json', dir), JSON.stringify(report), { mode: 0o600 })
const trails = report.trails.filter((trail) => !trail.route)
log(
  `Otway · ${report.updated} · ${trails.length} trails · ${trails.filter((t) => t.parts.length).length} with report geometry`,
)
log('Local demo ready at /dev/ski-hills/?hill=otway on the loopback Vite server.')
