import { describe, expect, it } from 'vitest'
import { changeSelection, readSelection } from './navigation'

describe('FRESH lab navigation', () => {
  it('opens a bookmarked run, keeps its landing across panels and does not mutate the original query', () => {
    const q = new URLSearchParams('site=prince-george&landing=NW&rule=dbh40&view=trees&other=3')
    expect(readSelection(q)).toEqual({ site: 'pg', landing: 'NW', rule: 'dbh40', view: 'trees' })
    const terrain = changeSelection(q, { site: 'q', view: 'terrain' })
    expect(terrain.get('other')).toBe('3')
    expect(terrain.get('site')).toBe('quesnel')
    expect(q.get('site')).toBe('prince-george')
    expect(readSelection(changeSelection(terrain, { view: 'trees', rule: 'all' }))).toEqual({
      site: 'q',
      view: 'trees',
      rule: 'all',
      landing: 'NW',
    })
  })
  it('ignores unknown sites and selectors, including inherited property names', () => {
    expect(readSelection(new URLSearchParams('site=no&view=__proto__&rule=constructor&landing=none'))).toEqual({
      site: 'q',
      view: 'trees',
      rule: 'below30',
      landing: 'MID',
    })
  })
})
