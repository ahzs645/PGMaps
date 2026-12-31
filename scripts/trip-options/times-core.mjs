/** The departures a trip needs out of a national GTFS timetable. Pure: `add-times.mjs` reads and writes the files. */

const plain = (name) =>
  name
    .toLowerCase()
    .replace(/\bshim-/, 'shin-')
    .replace(/[^a-z]/g, '')
/** "Asakusa · Toei", "JR Inari" and "Ueno Metro" are the stations Asakusa, Inari and Ueno. */
const bare = (name) => plain(name.replace(/ · .*|\(.*\)|\b(JR|Metro|TX)\b/g, ''))
const japanese = (name) => /[\u3040-\u30ff\u4e00-\u9fff]+/.exec(name)?.[0]
/** "桜島" for "桜島", "神田" for "神田(東京都)". */
const short = (name) => name.replace(/[(（].*/, '')

export function metres([x1, y1], [x2, y2]) {
  const k = Math.PI / 180
  return Math.hypot((x2 - x1) * Math.cos(((y1 + y2) / 2) * k), y2 - y1) * k * 6371008
}

/** The stops of the timetable a place can be: by name within 1.5 km, or else what is less than 120 m away. */
export function stopsOf(place, stops) {
  const near = stops.map((stop) => ({ stop, off: metres(place.at, stop.at) })).filter(({ off }) => off < 1500)
  const named = near.filter(
    ({ stop }) => plain(stop.english ?? '') === bare(place.name) || short(stop.name) === (japanese(place.name) ?? ' '),
  )
  return (named.length ? named : near.filter(({ off }) => off < 120)).map(({ stop }) => stop.id)
}

/** "07:05:00" as minutes after midnight, past 1440 for a train of the night before. */
export const minutes = (time) => Number(time.slice(0, -6)) * 60 + Number(time.slice(-5, -3))

const hit = (pattern, words) => new RegExp(pattern).test(words)

/**
 * Whether a train is one of a line, where others go between the same stations. `via`: it calls at one of these.
 * `never`: it calls at none of these. `only`: it calls nowhere else. `named`: its name is like this. Without `named`, one with a name of its own is a
 * limited express that asks for another ticket, unless it is only a kind of rapid.
 */
export function isOfLine({ via, never, only, named } = {}, { name, calls }) {
  const own = /\D/.test(name) && !name.includes('快速')
  if (named ? !hit(named, name) : own) return false
  if (never && calls.some((call) => never.includes(call))) return false
  return (!via || calls.some((call) => via.includes(call))) && (!only || calls.every((call) => only.includes(call)))
}

/** The ride of a train between two sets of stops: the last chance to board before the first to get off. */
export function rideOn(calls, from, to) {
  const off = calls.findIndex(({ stop }, index) => to.has(stop) && calls.slice(0, index).some((c) => from.has(c.stop)))
  if (off < 0) return undefined
  const on = calls.slice(0, off).findLastIndex(({ stop }) => from.has(stop))
  return { dep: calls[on].dep, arr: calls[off].arr }
}

/** In order of leaving, without those that a later train overtakes. */
export function worthTaking(runs) {
  const kept = []
  let best = Infinity
  for (const run of [...runs].sort((a, b) => b.dep - a.dep || a.arr - b.arr))
    if (run.arr < best) {
      best = run.arr
      kept.push(run)
    }
  return kept.reverse()
}

/** Dates that have the same trains share them. */
export function byService(perDate) {
  const same = new Map()
  for (const [date, runs] of perDate) {
    const key = JSON.stringify(runs)
    if (same.has(key)) same.get(key).dates.push(date)
    else same.set(key, { dates: [date], runs })
  }
  return [...same.values()]
}

/** "KIYOMIZU-GOJO" as people write it. */
export const titled = (name) =>
  name.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
