// Negative test only. No reviewer labels are derived for an actual project.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strict as assert } from 'node:assert'
import { catalogue, history, edition } from './inputs.mts'
import { evaluate } from '../../src/maps/bcassessment/bylaws/municipal/engine.ts'
import { observation } from '../../src/maps/bcassessment/bylaws/municipal/model.ts'

const site = {
  pid: '000000001',
  address: 'Synthetic gate test',
  outsideCity: false,
  parcelArea: 510,
  notes: [],
  overlays: [],
}
const project = {
  date: observation.observed,
  work: ['principal', 'plumbing', 'soil', 'sign', 'trees', 'highway', 'wall', 'land'],
}
const weak = evaluate(catalogue, site, project, history).findings.filter((f) =>
  ['missing', 'review'].includes(f.status),
)
assert.equal(new Set(weak.map((f) => f.bylaw)).size, Object.keys(catalogue.sources).length)
const expected = weak.map(({ id, status, clause }) => ({ id, status, clause }))
const folder = mkdtempSync(join(tmpdir(), 'municipal-negative-'))
const file = join(folder, 'invalid.json')
const fixture = 'SYNTHETIC negative test'
try {
  writeFileSync(
    file,
    JSON.stringify({
      edition,
      asOf: observation.observed,
      authoritativeSources: fixture,
      reviewer: fixture,
      qualification: fixture,
      independent: true,
      reviewedOn: observation.observed,
      reviewEvidence: fixture,
      dispositions: {},
      cases: [
        {
          cohort: 'held-out',
          projectGroup: fixture,
          caseId: fixture,
          determination: fixture,
          evidenceReference: fixture,
          site,
          project,
          expected,
        },
      ],
    }),
    { mode: 0o600, flag: 'wx' },
  )
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/prince-george-bylaws/verify.mts', '--ready'],
    {
      env: { ...process.env, MUNICIPAL_REVIEW_FILE: file },
      encoding: 'utf8',
    },
  )
  assert.equal(result.status, 1)
  assert.match(result.stdout, /0 differences/)
  assert.match(result.stderr, /Missing independent zoning comparison for principal.within/)
  assert.match(result.stderr, /No matching professional determination for/)
  assert.match(result.stderr, /Missing or mismatched City zoning decisions/)
  const packet = JSON.parse(readFileSync(file, 'utf8'))
  const refuse = (pattern: RegExp) => {
    writeFileSync(file, JSON.stringify(packet))
    const failed = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/prince-george-bylaws/verify.mts', '--ready'],
      { env: { ...process.env, MUNICIPAL_REVIEW_FILE: file }, encoding: 'utf8' },
    )
    assert.equal(failed.status, 1)
    assert.match(failed.stderr, pattern)
    assert(!failed.stderr.includes(fixture))
  }
  packet.cases.push({ ...packet.cases[0], caseId: 'other', cohort: 'calibration' })
  refuse(/Keep related projects/)
  packet.cases[1].site = { ...site, pid: '000000002' }
  refuse(/Keep related projects/)
  packet.cases[1].projectGroup = 'unrelated'
  packet.reconciliation = { sourceFile: 'unrelated', decisions: [] }
  refuse(/Missing or mismatched City zoning decisions/)
  assert(![result.stdout, result.stderr].some((text) => text.includes(fixture) || text.includes(site.pid)))
} finally {
  rmSync(folder, { recursive: true, force: true })
}
