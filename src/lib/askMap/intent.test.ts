import { describe, expect, it } from 'vitest'
import { EXAMPLE_QUESTIONS, ROAD_TRIP, suggestNext } from './examples'
import { planQuestion } from './intent'
import { findRegion } from './regions'
import type { AskMemory, Place, Route } from './types'

const place = (name: string): Place => ({ name, label: name, position: [0, 0], box: [0, 0, 0, 0], country: 'ca' })
const leg = { from: place('Prince George'), to: place('Vancouver'), metres: 1, seconds: 1, line: [] }
const route: Route = { legs: [leg], metres: 1, seconds: 1, line: [] }

describe('planQuestion', () => {
  it.each([
    ['how far is it from Nashville to Chicago', { tool: 'measure_drive', from: 'Nashville', to: 'Chicago' }],
    ['How far is Vancouver from Prince George?', { tool: 'measure_drive', from: 'Prince George', to: 'Vancouver' }],
    ['distance between Quesnel and Kamloops', { tool: 'measure_drive', from: 'Quesnel', to: 'Kamloops' }],
    ['Smithers to Terrace', { tool: 'measure_drive', from: 'Smithers', to: 'Terrace' }],
    [
      'drive from Nashville to Chicago via Louisville',
      { tool: 'measure_drive', from: 'Nashville', to: 'Chicago', via: ['Louisville'] },
    ],
    ['as the crow flies?', { tool: 'straight_line' }],
    ['how far is Prince George to Vancouver as the crow flies', { tool: 'straight_line' }],
    [
      'how far would it be if i went through Indianapolis vs the original route?',
      { tool: 'compare_via', via: 'Indianapolis' },
    ],
    ['what are all the national parks in utah?', { tool: 'find_parks', level: 'national', region: 'UT' }],
    ['What are all the national parks in B.C.?', { tool: 'find_parks', level: 'national', region: 'BC' }],
    ['are there any state parks along the way?', { tool: 'find_parks', level: 'provincial', alongRoute: true }],
    ['provincial parks near Prince George, BC', { tool: 'find_parks', level: 'provincial', near: 'Prince George, BC' }],
    [
      'show me some places to stay near downtown chicago',
      { tool: 'find_places', category: 'hotel', near: 'downtown chicago' },
    ],
    ['gas stations in Quesnel', { tool: 'find_places', category: 'fuel', near: 'Quesnel' }],
    ['coffee near me', { tool: 'find_places', category: 'cafe', near: undefined }],
    ['is there any construction along the way?', { tool: 'read_layer', layer: 'construction' }],
    ['turn off the construction', { tool: 'set_layer', layer: 'construction', on: false }],
    ['what are the road conditions along the way?', { tool: 'read_layer', layer: 'conditions' }],
    ['is there any construction in BC?', { tool: 'read_layer', layer: 'construction', everywhere: true }],
    [
      'road conditions near Prince George, BC today',
      { tool: 'read_layer', layer: 'conditions', near: 'Prince George, BC' },
    ],
    ['any wildfires in the area?', { tool: 'read_layer', layer: 'fires' }],
    ['any wildfires?', { tool: 'read_layer', layer: 'fires' }],
    ["what's the gas prices along the way?", { tool: 'none', about: 'gas prices' }],
    ['take me to Prince Rupert', { tool: 'show_place', place: 'Prince Rupert' }],
    ['clear the map', { tool: 'clear_annotations' }],
    ['write me a poem', { tool: 'none' }],
    ['  ', { tool: 'none' }],
  ])('%s', (question, plan) => {
    expect(planQuestion(question)).toEqual(plan)
  })

  it('reads a follow-up by what came before', () => {
    const parks: AskMemory = { parks: { tool: 'find_parks', level: 'national', region: 'BC' } }
    expect(planQuestion('what about Alberta?', parks)).toEqual({ tool: 'find_parks', level: 'national', region: 'AB' })
    const places: AskMemory = { places: { category: 'hotel', near: 'Prince George' } }
    expect(planQuestion('and in Kelowna?', places)).toEqual({ tool: 'find_places', category: 'hotel', near: 'Kelowna' })
    expect(planQuestion('how about Kamloops', { route })).toEqual({
      tool: 'measure_drive',
      from: 'Prince George',
      to: 'Kamloops',
    })
    expect(planQuestion('what about Kamloops')).toEqual({ tool: 'show_place', place: 'Kamloops' })
  })

  it('understands every example and suggestion it offers', () => {
    const memory: AskMemory = {
      route,
      parks: { tool: 'find_parks', level: 'national', region: 'UT' },
      places: { category: 'hotel', near: 'Vancouver' },
    }
    const offered = [...EXAMPLE_QUESTIONS, ...ROAD_TRIP]
    for (let asked: string[] = []; ; ) {
      const more = suggestNext(memory, asked)
      if (!more.length) break
      asked = [...asked, ...more]
      offered.push(...(more as never[]))
    }
    for (const question of offered) expect(planQuestion(question, memory).tool, question).not.toBe('none')
  })
})

describe('findRegion', () => {
  it('takes letters only where they are not a word', () => {
    expect(findRegion('parks in me')).toBeUndefined()
    expect(findRegion('parks in OR')?.name).toBe('Oregon')
    expect(findRegion('parks in bc')?.name).toBe('British Columbia')
    expect(findRegion('west virginia')?.id).toBe('WV')
  })
})
