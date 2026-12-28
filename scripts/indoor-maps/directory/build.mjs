// Joins the published profiles and contact pages to the reviewed organizations. No network or files:
// the refresh, the dev server and the page's own editor all use it.
import { parseHours } from '../../../src/pages/dev-indoor-maps/openHours.ts'

/** The kinds a group can be, as `groupKinds` in offices.ts names them. */
export const kinds = ['student', 'service', 'food', 'library', 'research', 'administration', 'academic']
/** The pictures a group can have on the map in place of a logo. `placeIcons.ts` draws them. */
export const icons = [
  'food',
  'coffee',
  'shop',
  'book',
  'study',
  'computer',
  'printing',
  'lab',
  'science',
  'art',
  'music',
  'radio',
  'news',
  'sport',
  'health',
  'care',
  'child',
  'access',
  'people',
  'talk',
  'nature',
  'world',
  'money',
  'records',
  'mail',
  'security',
  'repairs',
  'office',
  'building',
  'help',
]
/** What stands for a group on the map. */
export const shows = ['logo', 'icon', 'name']

/** Where UNBC gives a section's office. */
export const contactPage = (id) => 'https://www.unbc.ca/' + id + '/contact'

/** "Adesanya, Dr. Theresa" as people write it. The profile's address keeps the surname first for sorting. */
export function spokenName(name) {
  const at = name.indexOf(', ')
  return at < 0 ? name : name.slice(at + 2) + ' ' + name.slice(0, at)
}

const postcode = /\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/i

/**
 * The file the page reads. A section people belong to becomes a group. The reviewed file names,
 * sorts and places the groups; a contact page's own room is used where the review gives none.
 */
export function buildDirectory({ people, locations, reviewed, retrieved }) {
  const { groups: written, sections, names, order, entrances } = reviewed
  const groups = new Map(written.map((group) => [group.id, { ...group }]))
  const unsorted = new Set()
  for (const person of people)
    for (const [id, name] of person.sections) {
      if (groups.has(id) || sections[id] === null) continue
      if (!(id in sections)) unsorted.add(id)
      groups.set(id, { id, name: names[id] ?? name, kind: sections[id] ?? 'service', url: 'https://www.unbc.ca/' + id })
    }
  for (const [id, name] of Object.entries(names))
    if (!groups.has(id) && locations[id])
      groups.set(id, { id, name, kind: sections[id], url: 'https://www.unbc.ca/' + id })
  for (const [id, { source, rooms, place }] of Object.entries(locations)) {
    const group = groups.get(id)
    if (!group || group.rooms || group.floor) continue
    if (rooms.length) group.rooms = rooms.map((room) => ({ room, source }))
    else if (place && !group.place) group.place = place
  }
  const listed = people
    .map(({ slug, modified, name, titles, office, rooms, campus, sections }) => ({
      slug,
      modified,
      name: spokenName(name),
      titles,
      rooms,
      groups: sections.map(([id]) => id).filter((id) => groups.has(id)),
      // Said only where the map has no room to show. A full postal address may be someone's home.
      ...(!rooms.length && office && !postcode.test(office) && { office }),
      ...(!rooms.length && campus.length && campus[0] !== 'Prince George campus' && { campus: campus.join(', ') }),
      sections,
    }))
    .sort((a, b) => (a.slug < b.slug ? -1 : 1))
  return {
    directory: {
      format: 'campus-directory',
      version: 1,
      retrieved,
      ...(order && Object.keys(order).length && { order }),
      ...(entrances && Object.keys(entrances).length && { entrances }),
      groups: [...groups.values()].map(({ rooms, ...group }) => ({
        ...group,
        ...(rooms && { rooms: rooms.map(({ says: _, ...room }) => room) }),
      })),
      people: listed.map(({ sections: _, ...person }) => person),
    },
    unsorted: [...unsorted],
  }
}

/** Last time's entry as `buildDirectory` reads a person, for a profile that is unchanged or could not be read. */
export function keptPerson(last, groupNames) {
  return {
    ...last,
    // Already the spoken form, which has no comma to turn round.
    office: last.office ?? '',
    campus: last.campus ? [last.campus] : [],
    sections: last.groups.map((id) => [id, groupNames.get(id) ?? id]),
  }
}

/**
 * The file again after an edit to the reviewed groups, with no network. `base` is the reviewed file that
 * `packet` was built from. What it does not give came from UNBC's pages, and is kept.
 */
export function rebuildDirectory({ packet, base, reviewed }) {
  const before = new Map(base.groups.map((group) => [group.id, group]))
  const locations = {}
  for (const { id, rooms, place } of packet.groups) {
    const was = before.get(id)
    if (was?.rooms || was?.floor) continue
    const source = contactPage(id)
    const listed = (rooms ?? []).filter((room) => room.source === source).map(({ room }) => room)
    const said = was?.place ? undefined : place
    if (listed.length || said) locations[id] = { source, rooms: listed, place: said }
  }
  const names = new Map(packet.groups.map((group) => [group.id, group.name]))
  const { directory } = buildDirectory({
    people: packet.people.map((person) => keptPerson(person, names)),
    locations,
    reviewed,
    retrieved: packet.retrieved,
  })
  const at = new Map(packet.groups.map(({ id }, i) => [id, i]))
  directory.groups.sort((a, b) => (at.get(a.id) ?? at.size) - (at.get(b.id) ?? at.size))
  return directory
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isId = (value) => typeof value === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)
const isRoom = (value) => typeof value === 'string' && /^\d{2}-[A-Z]?\d+(-?[A-Z]+)?$/.test(value)
const isWeb = (value) => typeof value === 'string' && /^https:\/\/[\w-]+(\.[\w-]+)+(:\d+)?([/?#]\S*)?$/.test(value)
/** The page shows a bay that is not drawn, such as 09-272B, at its room. */
const bayRoom = (room) => room.replace(/(\d)[A-Z]$/, '$1')

function linkProblems(links) {
  if (links === undefined) return []
  if (!Array.isArray(links) || !links.every(isRecord)) return ['The links have to be a list.']
  const found = links.flatMap(({ title, url }, i) => {
    const which = isText(title) ? 'The link “' + title + '”' : 'Link ' + (i + 1)
    return [
      !isText(title) || /[\r\n]/.test(title) ? which + ' needs a title on one line.' : '',
      isWeb(url) ? '' : which + ' has to start with https://.',
    ].filter(Boolean)
  })
  const twice = links.find(({ url }, i) => isWeb(url) && links.findIndex((other) => other.url === url) < i)
  return twice ? [...found, twice.url + ' is listed twice.'] : found
}
/** Hours are only worth showing when someone can check them again. */
function hoursProblems(value) {
  let hours
  try {
    hours = parseHours(value)
  } catch (error) {
    return [error.message.replace(/^Hours: /, '')]
  }
  return [
    Object.values(hours.week).some((spans) => spans.length) || hours.dates?.length
      ? ''
      : 'Give the hours of one day or more, or remove them.',
    hours.source ? '' : 'Say where the hours come from: a page, or where they are posted.',
    /^https?:/.test(hours.source ?? '') && !isWeb(hours.source)
      ? 'The page for the hours has to start with https://.'
      : '',
    hours.checked ? '' : 'Give the day the hours were checked.',
  ].filter(Boolean)
}

/**
 * What is wrong with the reviewed file, in words for the person editing it. An empty list is a file that can
 * be built. `packet` is the directory built from it. Without one, a parent or an order that names a group
 * only UNBC's pages give is let through.
 */
export function problems(reviewed, { rooms: known, logos, packet } = {}) {
  if (
    !isRecord(reviewed) ||
    !Array.isArray(reviewed.groups) ||
    !reviewed.groups.every(isRecord) ||
    !isRecord(reviewed.sections) ||
    !isRecord(reviewed.names)
  )
    return [{ message: 'The file needs a list of groups, and its sections and names.' }]
  const { groups, sections, names, order, entrances } = reviewed
  const found = []
  const written = new Map(groups.map((group) => [group.id, group]))
  const published = new Map(packet?.groups.map((group) => [group.id, group]))
  const pictures = logos && new Set(logos)
  const exists = (id) => written.has(id) || (packet ? published.has(id) : Boolean(sections[id]))

  const ids = new Set()
  for (const group of groups) {
    const { id, name, kind, url, links, hours, phone, icon, show, parent, logo, aka, floor, rooms, together, front } =
      group
    const say = (field, message) => found.push({ ...(typeof id === 'string' && { id }), field, message })
    if (!isId(id)) say('id', 'The id needs small letters and numbers with single hyphens, such as campus-farm.')
    else if (ids.has(id)) say('id', 'Another group already has the id ' + id + '.')
    ids.add(id)
    if (!isText(name)) say('name', 'Give it a name.')
    if (!kinds.includes(kind)) say('kind', 'Choose what kind of group it is.')
    if (!isWeb(url)) say('url', 'The web address has to start with https://.')
    for (const field of ['short', 'note', 'place'])
      if (group[field] !== undefined && !isText(group[field])) say(field, 'Write something here or leave it out.')
    if (aka !== undefined && !(Array.isArray(aka) && aka.every(isText)))
      say('aka', 'The other names have to be a list of words.')
    if (floor !== undefined && !(isRecord(floor) && isText(floor.building) && isText(floor.floor)))
      say('floor', 'A floor needs its building and its floor.')

    if (parent !== undefined && !exists(parent)) say('parent', 'There is no group ' + parent + ' for it to be part of.')
    const passed = new Set([id])
    for (let up = parent; up !== undefined && !passed.has(up); up = written.get(up)?.parent) passed.add(up)
    // Said of each group in the loop, not of the ones that lead into it.
    if (parent !== undefined && [...passed].some((up) => written.get(up)?.parent === id))
      say('parent', 'It is part of itself, through ' + parent + '.')
    if (logo !== undefined && (!isText(logo) || (pictures && !pictures.has(logo))))
      say('logo', 'There is no logo called ' + logo + '.')
    if (icon !== undefined && !icons.includes(icon)) say('icon', 'There is no icon called ' + icon + '.')
    if (show !== undefined && !shows.includes(show)) say('show', 'Show it on the map as its logo, icon or name.')
    else if ((show === 'logo' && !logo) || (show === 'icon' && !icon))
      say('show', 'Choose ' + (show === 'logo' ? 'a logo' : 'an icon') + ' to show it as one on the map.')
    for (const message of linkProblems(links)) say('links', message)
    if (hours !== undefined) for (const message of hoursProblems(hours)) say('hours', message)

    if (phone !== undefined && !(isText(phone) && /^\d{3}-\d{3}-\d{4}$/.test(phone)))
      say('phone', 'Write the telephone number like 250-960-5555.')

    if (together !== undefined && typeof together !== 'boolean') say('together', 'Together is either on or off.')
    if (rooms !== undefined && !(Array.isArray(rooms) && rooms.every(isRecord))) {
      say('rooms', 'The rooms have to be a list.')
      continue
    }
    const seen = new Set()
    for (const { room, source, enter, what, says } of rooms ?? []) {
      if (!isRoom(room)) {
        say('rooms', (room ? room + ' is not a room number.' : 'A room has no number.') + ' Write it like 06-350.')
        continue
      }
      if (seen.has(room)) say('rooms', room + ' is listed twice.')
      else if (known && !known(room)) say('rooms', room + ' is not on the map.')
      seen.add(room)
      if (source !== 'drawing' && source !== 'reported' && !isWeb(source))
        say('rooms', 'Say where ' + room + ' comes from: a page that starts with https://, "drawing" or "reported".')
      if (enter !== undefined && (!isRoom(enter) || (known && !known(enter))))
        say('rooms', room + ' is reached through ' + (enter || 'a room with no number') + ', which is not on the map.')
      for (const text of [what, says])
        if (text !== undefined && !isText(text)) say('rooms', 'Write what ' + room + ' is, or leave it out.')
    }
    if (together === true && (rooms || packet) && roomsOf(group).length < 2)
      say('together', 'Combining rooms needs two rooms or more.')
    if (front !== undefined && !together) say('front', 'A front room needs the rooms shown as one place.')
    else if (front !== undefined && (rooms || packet) && !roomsOf(group).includes(front))
      say('front', 'The front room has to be one of its rooms.')
  }

  for (const [id, kind] of Object.entries(sections))
    if (kind !== null && !kinds.includes(kind))
      found.push({ id, field: 'sections', message: 'Choose what kind of section ' + id + ' is, or leave it out.' })
  for (const [id, name] of Object.entries(names))
    if (!isText(name)) found.push({ id, field: 'names', message: 'Give the section ' + id + ' a name.' })

  /** A group's rooms, from its contact page where the review gives none. */
  function roomsOf(group) {
    const { id, rooms, floor } = group
    const own = rooms ?? (floor ? [] : published.get(id)?.rooms) ?? []
    return Array.isArray(own) ? own.map((entry) => entry?.room).filter(isRoom) : []
  }
  const wrong = (message) => found.push({ field: 'order', message })
  if (order !== undefined && !isRecord(order)) wrong('The order has to be given by room.')
  else
    for (const [room, first] of Object.entries(order ?? {})) {
      if (!isRoom(room)) wrong(room + ' is not a room number. Write it like 06-350.')
      else if (!Array.isArray(first) || !first.every((id) => typeof id === 'string'))
        wrong('The order for ' + room + ' has to be a list of groups.')
      else
        for (const id of new Set(first)) {
          const group = written.get(id) ?? published.get(id)
          const name = group?.name ?? id
          if (first.filter((other) => other === id).length > 1) wrong(name + ' is in the order for ' + room + ' twice.')
          if (!exists(id)) wrong('The order for ' + room + ' names ' + id + ', which is not a group.')
          else if (
            (packet || group?.rooms) &&
            !roomsOf(group).some((own) => own === room || bayRoom(own) === room || own === bayRoom(room))
          )
            wrong(name + ' is not at ' + room + ', so it cannot be in the order there.')
        }
    }

  const unclear = (message) => found.push({ field: 'entrances', message })
  const inside = new Set()
  if (entrances !== undefined && !isRecord(entrances))
    unclear('The rooms inside have to be given by the room they are entered through.')
  else
    for (const [enter, within] of Object.entries(entrances ?? {})) {
      if (!Array.isArray(within) || !within.length)
        unclear('The rooms entered through ' + enter + ' have to be a list.')
      for (const room of [enter, ...(Array.isArray(within) ? within : [])]) {
        if (!isRoom(room)) unclear(room + ' is not a room number. Write it like 06-350.')
        else if (known && !known(room)) unclear(room + ' is not on the map.')
        if (room === enter) continue
        if (inside.has(room)) unclear(room + ' is entered through two rooms.')
        if (room in entrances)
          unclear(room + ' is entered through ' + enter + ', so nothing can be entered through it.')
        inside.add(room)
      }
    }
  return found
}

/** The reviewed file as it is kept, so an edit in the page and one by hand read the same in a pull request. */
export const formatReviewed = (reviewed) => JSON.stringify(reviewed, null, 2) + '\n'

/** What a person reviewing a refresh needs to see: arrivals, departures and moves. */
export function changes(before, after) {
  const old = new Map(before.people.map((p) => [p.slug, p]))
  const now = new Set(after.people.map((p) => p.slug))
  const where = (p) => p.rooms.join(', ') || p.office || 'no office listed'
  return {
    added: after.people.filter((p) => !old.has(p.slug)).map((p) => p.name + ' · ' + where(p)),
    removed: before.people.filter((p) => !now.has(p.slug)).map((p) => p.name + ' · ' + where(p)),
    moved: after.people.flatMap((p) => {
      const was = old.get(p.slug)
      return was && where(was) !== where(p) ? [p.name + ' · ' + where(was) + ' → ' + where(p)] : []
    }),
  }
}

/** One record a line, so a refresh reads as a list of changes in a pull request. */
export function serialize({ groups, people, ...head }) {
  const lines = (rows) => '[\n' + rows.map((row) => JSON.stringify(row)).join(',\n') + '\n]'
  return JSON.stringify(head).slice(0, -1) + ',\n"groups":' + lines(groups) + ',\n"people":' + lines(people) + '}\n'
}
