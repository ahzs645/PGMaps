import { describe, expect, it } from 'vitest'
import { releaseKey } from '../../../../packages/legal-rules/src/contract'
import profile from '../../../../packages/legal-rules/forestry-profile.json'
import { defaults } from '../library'
import { instrumentOf } from './caseEdits'
import { currentReleases, PROFILE_RELEASES, profileLists } from './releaseHistory'
import { DEFAULT_ASSESSMENT_DATE, newReviewCase, REVIEW_SCOPES, scopeInstruments, type ReviewScopeId } from './scopes'

const scopes = Object.keys(REVIEW_SCOPES) as ReviewScopeId[]

describe('review scopes', () => {
  it('a new block case is the one the planner always started with', () => {
    expect(newReviewCase('block')).toEqual({
      selected: currentReleases(profile.blockReleases),
      date: profile.assessmentDate,
      sets: {},
    })
  })

  it('every scope release is in the library and in PROFILE_RELEASES', () => {
    const held = new Set(defaults.map(releaseKey))
    for (const scope of scopes)
      for (const key of REVIEW_SCOPES[scope].releases) {
        expect(held.has(key), key).toBe(true)
        expect(PROFILE_RELEASES).toContain(key)
      }
  })

  it('reads every release list in the profile, so a new scope needs no change to releaseHistory', () => {
    const lists = profileLists({ releases: ['a@1'], blockReleases: ['b@1'], fooReleases: ['c@1'], other: ['d@1'] })
    expect(lists.flat()).toEqual(['a@1', 'b@1', 'c@1'])
    const scoped = new Set(scopes.flatMap((s) => REVIEW_SCOPES[s].releases))
    for (const key of PROFILE_RELEASES) expect(scoped.has(key), `${key} has no scope`).toBe(true)
  })

  it('a case on a date takes the release whose window holds it', () => {
    for (const scope of scopes) {
      const now = newReviewCase(scope, DEFAULT_ASSESSMENT_DATE, defaults)
      expect(now.selected.map(instrumentOf)).toEqual(scopeInstruments(scope))
    }
    const past = newReviewCase('block', '2019-06-01', defaults)
    expect(past.selected).toContain('bc.fppr@1.3.20181231')
  })

  it('a scope with no releases in the profile starts an empty case rather than throwing', () => {
    for (const scope of scopes) expect(Array.isArray(newReviewCase(scope).selected)).toBe(true)
  })
})
