// Joins the published profiles and contact pages to the reviewed organizations. No network or files.
import { plain } from './pages.mjs'

/** "Adesanya, Dr. Theresa" as people write it. The profile's address keeps the surname first for sorting. */
export function spokenName(name) {
  const at = name.indexOf(', ')
  return at < 0 ? name : name.slice(at + 2) + ' ' + name.slice(0, at)
}

const postcode = /\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/i

const slug = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** NUGSS lists every club with its standing. A dissolved one is left out. */
export function readClubs(page) {
  const lines = page
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
    .split(/<\/?(?:p|h\d|div|li|br|button|span)[^>]*>/)
    .map((line) => plain(line))
  const clubs = new Map()
  for (const line of lines) {
    const [, name, standing] = /^(.{4,90}?)\s*[-–]\s*(Established|Probationary)$/.exec(line) ?? []
    // The heading already says these are UNBC's clubs.
    const short = name?.replace(/^UNBC (?!Student Chapter)/, '')
    if (short) clubs.set('club-' + slug(short.replace(/^UNBC /, '')), { name: short, standing })
  }
  return clubs
}

/**
 * The file the page reads. A section people belong to becomes a group. The reviewed file names,
 * sorts and places the groups; a contact page's own room is used where the review gives none.
 */
export function buildDirectory({ people, locations, clubs, reviewed, retrieved }) {
  const { groups: written, sections, names } = reviewed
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
  for (const [id, { name, standing }] of clubs) {
    // Null marks one that already has its own entry.
    if (reviewed.clubs?.[id] === null) continue
    groups.set(id, {
      id,
      name,
      kind: 'club',
      parent: 'nugss',
      url: 'https://www.nugss.ca/slo-list',
      ...reviewed.clubs?.[id],
      ...(standing === 'Probationary' && { note: 'Probationary NUGSS club' }),
    })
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
