import type { EaseToOptions } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { campusFlight } from './campusFlight'

function setup() {
  let time = 0
  const flight = campusFlight(() => time)
  const moves: EaseToOptions[] = []
  let moving: object | undefined
  const stop = () => {
    const event = moving
    moving = undefined
    if (event) flight.ended({ type: 'moveend', ...event })
  }
  const map = {
    // As MapLibre does: a new move ends the one before it, and a move of no length is over at once.
    easeTo(options: EaseToOptions, data?: object) {
      stop()
      moves.push(options)
      moving = data ?? {}
      if (!options.duration) stop()
      return this as never
    },
  }
  return { flight, map, moves, stop, wait: (ms: number) => (time += ms) }
}
const building = (flat: boolean): EaseToOptions => ({ center: [-122.8138, 53.8944], zoom: 18.6, pitch: flat ? 0 : 38 })

describe('campus camera', () => {
  it('still arrives when Plan is pressed on the way', () => {
    const { flight, map, moves, wait } = setup()
    flight.start(map, building, false, 700)
    wait(150)
    expect(flight.again(map, { flat: true, atLeast: 500 })).toBe(true)
    expect(moves[1]).toEqual({ ...building(true), duration: 550 })
    wait(400)
    // The angle takes its own time even at the end of a move.
    flight.again(map, { flat: false, atLeast: 500 })
    expect(moves[2]).toEqual({ ...building(false), duration: 500 })
  })

  it('works out the place again when the map changes size on the way', () => {
    const { flight, map, moves, wait } = setup()
    let height = 354
    flight.start(map, () => ({ offset: [0, height / 4] }), true, 700)
    height = 752
    wait(100)
    flight.again(map)
    expect(moves[1]).toEqual({ offset: [0, 188], duration: 600 })
  })

  it('lets go once the move has ended or the person has taken over', () => {
    const { flight, map, moves, stop } = setup()
    expect(flight.again(map)).toBe(false)
    flight.start(map, building, false, 700)
    stop()
    expect(flight.again(map)).toBe(false)
    flight.start(map, building, false, 700)
    map.easeTo({ zoom: 17, duration: 300 })
    expect(flight.again(map)).toBe(false)
    expect(moves).toHaveLength(3)
  })

  it('frames the place again while a phone’s sheet is still coming back over it', () => {
    const { flight, map, moves, stop, wait } = setup()
    let height = 667
    flight.start(map, () => ({ offset: [0, height] }), true, 0)
    height = 319
    wait(900)
    expect(flight.again(map)).toBe(true)
    expect(moves[1]).toEqual({ offset: [0, 319], duration: 0 })
    // The same after a move that took its time.
    flight.start(map, building, false, 700)
    wait(700)
    stop()
    wait(1000)
    expect(flight.again(map)).toBe(true)
    // Not once it has settled, nor after the person has moved the map.
    wait(1300)
    expect(flight.again(map)).toBe(false)
    flight.start(map, building, false, 0)
    flight.ended({ type: 'moveend', originalEvent: {} })
    expect(flight.again(map)).toBe(false)
  })
})
