import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assess } from '../../../packages/legal-rules/engine/evaluate'
import { makeFlow } from '../../../packages/legal-rules/engine/flow'
import { parsePack } from '../../../packages/legal-rules/src/contract'
import { releaseWindow } from '../../../packages/legal-rules/src/releaseWindow'

const pack = parsePack(
  JSON.parse(
    readFileSync(new URL('../../../packages/legal-rules/packs/bc-forest-permits.json', import.meta.url), 'utf8'),
  ),
)

describe('the decision flowchart caption', () => {
  it('states the window the evaluator assessed with, not the stored one', () => {
    const window = releaseWindow(pack)
    // The current-law check extends a current release past its stored window; the test means
    // something only while it does.
    expect(window.through > pack.coverage.through).toBe(true)
    const date = window.through
    const release = assess(
      date,
      [pack],
      [{ format: 'pgmaps-legal-facts/v1', pack: pack.id, version: pack.version, source: 'Caption test', facts: [] }],
    ).releases[0]
    const finding = release.findings[0]
    expect(finding.status).not.toBe('outside_source_window')
    const rule = pack.rules.find((r) => r.id === finding.rule)!
    const caption = makeFlow(pack, rule, finding, release.facts, date).find((n) => n.id === 'date')!
    expect(caption.detail).toBe(`${date} · release covers ${window.from} through ${window.through}`)
  })
})
