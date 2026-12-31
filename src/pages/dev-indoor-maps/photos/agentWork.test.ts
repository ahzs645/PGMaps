import { describe, expect, it } from 'vitest'
import { beforeOf, lastWork, moveWords, workedOn } from './agentWork'
import { readFix, saidIn, type FixComment, type PhotoFix } from './fixes'
import type { LibraryPhoto } from './library'

const camera = { lng: -122.8138, lat: 53.8925, altitudeMeters: 762, bearing: 350, pitch: 0, roll: 0, hfov: 66 }
const to = { ...camera, bearing: 4, hfov: 60 }
const say = (id: string, by: FixComment['by'], at: string, more: Partial<FixComment> = {}, fix?: PhotoFix) =>
  saidIn(fix, { id, by, text: id, ...more }, at)!
const photo = (id: string, fix?: PhotoFix, more: Partial<LibraryPhoto> = {}): LibraryPhoto => ({ id, name: id, camera: to, fix, ...more }) // prettier-ignore

describe('what an agent did with the photos', () => {
  it('lists those it had a hand in: first those a person is to look at, then the latest', () => {
    const asks = say('asks', 'agent', '2')
    const list = workedOn([
      photo('nobody'),
      photo('person', say('p', 'person', '9')),
      // The search found nothing for it, so there is nothing to see.
      photo('lost', say('l', 'page', '9')),
      photo('done', { ...say('d', 'agent', '8'), state: 'done' }),
      photo('answered', say('p', 'person', '5', {}, say('a', 'agent', '4'))),
      photo('asks', asks),
      photo('moved', { ...say('m', 'page', '3', { moved: { to } }), state: 'look' }),
      // From before there were comments.
      photo('old', { state: 'look', about: 'camera', asked: '1', answer: 'Placed by itself.' }),
    ])
    expect(list.map(({ id }) => id)).toEqual(['moved', 'asks', 'answered', 'done'])
    expect(lastWork(photo('x', asks))?.text).toBe('asks')
  })

  it('knows how a photo stood before the last move, until it is put back', () => {
    const fix = say('m', 'agent', '2', { moved: { from: camera, to } })
    expect(readFix(JSON.parse(JSON.stringify(fix)))).toEqual(fix)
    expect(beforeOf(photo('a', fix))).toEqual(camera)
    expect(beforeOf(photo('a', fix, { camera }))).toBeUndefined()
    expect(beforeOf(photo('a', say('p', 'person', '1')))).toBeUndefined()
    // Another lens alone is a change too, and one that got its first camera has nothing before it.
    const lens = { ...to, hfov: 40 }
    expect(beforeOf(photo('a', say('m', 'agent', '2', { moved: { from: lens, to } })))).toEqual(lens)
    expect(beforeOf(photo('a', say('m', 'page', '2', { moved: { to } })))).toBeUndefined()
  })

  it('tells a move in words', () => {
    expect(moveWords(camera, to)).toBe('turned 14° right, lens 66.0° to 60.0°')
    expect(moveWords(to, { ...to, lat: to.lat + 2.3 / 111_195, altitudeMeters: 761, bearing: 1.9, pitch: 3 })).toBe(
      'moved 2.3 m, 1.0 m lower, turned 2.1° left, tilted 3.0° up',
    )
    expect(moveWords(camera, { ...camera, roll: 1.5, shiftY: 0.03 })).toBe('rolled 1.5°, picture shifted 3.0%')
    expect(moveWords(to, to)).toBe('changed by almost nothing')
  })
})
