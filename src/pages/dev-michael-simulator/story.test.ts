import { describe, expect, it } from 'vitest'
import { filmNote } from './core/film'
import { beats } from './core/story'
import { FILM_DURATION, stops, TEAM_END } from './core/trip'

describe('Michael Simulator story', () => {
  it('only tells the story on legs that are ridden, in lines a phone can show', () => {
    for (const [id, line] of Object.entries(beats)) {
      const stop = stops.find((s) => s.id === id)!
      expect(stop.approach, id).toBeGreaterThan(30)
      expect(line.length, id).toBeLessThanOrEqual(76)
    }
    // The solo half is told as closely as the ride with Ed.
    const told = (from: number, to: number) =>
      stops.slice(from, to).filter((s) => s.approach > 0 && beats[s.id as keyof typeof beats]).length
    expect(told(0, TEAM_END + 1)).toBeGreaterThan(15)
    expect(told(TEAM_END + 1, stops.length)).toBeGreaterThan(14)
  })

  it.each([
    [730, 'Meet Ed March'],
    [820, 'One more town'],
    [989, 'Staying on'],
    [1300, 'A date to keep'],
    [1425, 'Without Ed'],
    [1730, 'No support car'],
    [2230, 'Better with company'],
  ])('notes the beat at %s', (time, title) => expect(filmNote(time).title).toBe(title))

  it('never starts a note after the moment on screen', () => {
    for (let t = 0; t < FILM_DURATION; t += 0.5) {
      const { at, note } = filmNote(t)
      expect(at, String(t)).toBeLessThanOrEqual(Math.max(t, stops.find((s) => s.note === note)?.at ?? 0))
      expect(note).toBeTruthy()
    }
  })
})
