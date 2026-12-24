import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  buildDirectory,
  changes,
  contactPage,
  formatReviewed,
  keptPerson,
  kinds,
  problems,
  rebuildDirectory,
  serialize,
  spokenName,
} from './build.mjs'
import { mentions, profilesIn, readLocations, readProfile, roomNumbers } from './pages.mjs'

test('reads the ways UNBC writes a room, and no number that is not one', () => {
  for (const [office, rooms, building] of [
    ['10-3016', ['10-3016']],
    ['7-204', ['07-204']],
    ['TAL-2526', ['10-2526']],
    ['Teaching LAB 8-147', ['08-147']],
    ['CJMH- 1030', ['03-1030']],
    ['10-3064 and 10-3066', ['10-3064', '10-3066']],
    ['Front desk: 5-139G', ['05-139G']],
    ['Agora-7-232', ['07-232']],
    ['TAL-B508', ['10-B508']],
    ['B-014', ['03-014'], 'Charles J. McCaffray Hall'],
    ['2074', ['10-2074'], 'Teaching and Learning Centre'],
    ['Building 7', []],
    ['2074', []],
    ['51-383', []],
    ['WIDC-364', []],
    ['S135', []],
    ['250-960-5631', []],
    ['499 George Street, Room 270', []],
  ])
    assert.deepEqual(roomNumbers(office, building), rooms, office)
})

const field = (name, value) =>
  `<div class="field--name-field-${name}"><div class="field__item">${value}</div></div><!-- / -->`
const profile = `<main><span class="field--name-title">Rivers, Dr. Sam</span>
  ${field('positions', 'Professor &amp; Chair')}${field('office', 'TAL-2526')}${field('phone', '250-555-0100')}
  <div class="sites-assigned-wrapper"><a href="/physics">Physics</a></div></main>`

test('keeps the name, titles, office and sections of a profile and leaves contact details', () => {
  const read = readProfile(profile)
  assert.deepEqual(read, {
    name: 'Rivers, Dr. Sam',
    titles: ['Professor & Chair'],
    office: 'TAL-2526',
    campus: [],
    sections: [['physics', 'Physics']],
  })
  assert.throws(() => readProfile('<main>Access denied</main>'), /not a UNBC profile/)
})

test('reads a location card, the sitemap and a page’s own words', () => {
  const card = `<article class="node--type-our-location"><h3>Main office</h3>${field('building', 'Agora')}${field('office-number', '204')}</article>`
  assert.deepEqual(readLocations(card)[0].rooms, ['07-204'])
  const map = profilesIn(
    '<url><loc>https://www.unbc.ca/people/rivers-sam</loc><lastmod>2026-01-02</lastmod></url><url><loc>https://www.unbc.ca/news</loc></url>',
  )
  assert.deepEqual([...map], [['rivers-sam', '2026-01-02']])
  assert.ok(mentions('<p>Room <b>7-204</b></p><script>7-999</script>', 'room 7-204'))
  assert.ok(!mentions('<script>7-999</script>', '7-999'))
})

const person = {
  slug: 'rivers-sam',
  modified: '1',
  name: 'Rivers, Dr. Sam',
  titles: [],
  office: '',
  rooms: ['10-2526'],
  campus: [],
  sections: [
    ['physics', 'Physics'],
    ['news', 'News'],
  ],
}
const reviewed = {
  groups: [
    {
      id: 'cashier',
      name: 'Cashier',
      kind: 'service',
      url: 'https://www.unbc.ca/finance',
      rooms: [{ room: '07-204', source: 'https://x', says: 'Room 7-204' }],
    },
  ],
  sections: { news: null },
  names: {},
}
const build = (people) =>
  buildDirectory({
    people,
    locations: { physics: { source: 'https://y', rooms: ['10-2078'] } },
    reviewed,
    retrieved: '2026-12-22',
  })

test('joins people, sections and reviewed rooms, and names a section nobody has sorted', () => {
  const { directory, unsorted } = build([person])
  assert.deepEqual(unsorted, ['physics'])
  assert.deepEqual(
    directory.groups.map((g) => [g.id, g.rooms[0].room]),
    [
      ['cashier', '07-204'],
      ['physics', '10-2078'],
    ],
  )
  assert.ok(!serialize(directory).includes('says'))
  assert.equal(directory.people[0].name, 'Dr. Sam Rivers')
  assert.deepEqual(directory.people[0].groups, ['physics'])
  assert.deepEqual(JSON.parse(serialize(directory)), directory)
  // Read back from the file, a name is already the right way round.
  assert.equal(spokenName('Dr. Sam Rivers'), 'Dr. Sam Rivers')
})

test('leaves out a postal address, which may be a home', () => {
  const [home] = build([{ ...person, rooms: [], office: '12 Example Road, Prince George, BC, V2K 0A0' }]).directory
    .people
  assert.equal(home.office, undefined)
})

test('keeps the office and campus of a profile that could not be read', () => {
  const was = build([
    { ...person, rooms: [], office: 'By appointment' },
    { ...person, slug: 'terrace', rooms: [], campus: ['Northwest campus'] },
  ]).directory
  const names = new Map(was.groups.map((g) => [g.id, g.name]))
  const now = build(was.people.map((p) => keptPerson(p, names))).directory
  assert.deepEqual(now, was)
  assert.equal(now.people[0].office, 'By appointment')
  assert.equal(now.people[1].campus, 'Northwest campus')
})

test('reports who joined, left and moved', () => {
  const was = build([person, { ...person, slug: 'gone' }]).directory
  const now = build([
    { ...person, rooms: ['10-2000'] },
    { ...person, slug: 'new' },
  ]).directory
  const { added, removed, moved } = changes(was, now)
  assert.equal(added.length, 1)
  assert.equal(removed.length, 1)
  assert.deepEqual(moved, ['Dr. Sam Rivers · 10-2526 → 10-2000'])
})

const file = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const kept = file('organizations.json')
const published = file('../../../src/pages/dev-indoor-maps/campus-directory.json')

test('keeps organizations.json in the form the editor writes, with nothing to correct', () => {
  assert.equal(kept, formatReviewed(JSON.parse(kept)))
  assert.deepEqual(problems(JSON.parse(kept), { packet: JSON.parse(published) }), [])
})

test('knows the kinds the page shows', () => {
  const [, list] = /export const groupKinds = \{(.*?)\n\}/s.exec(file('../../../src/pages/dev-indoor-maps/offices.ts'))
  assert.deepEqual([...list.matchAll(/^ {2}(\w+):/gm)].map(([, kind]) => kind).sort(), [...kinds].sort())
})

test('rebuilds the published file to the byte when nothing was edited', () => {
  const packet = JSON.parse(published)
  const base = JSON.parse(kept)
  assert.equal(serialize(rebuildDirectory({ packet, base, reviewed: base })), published)
})

// Physics comes from people and its contact page, chemistry from its contact page by name.
const base = {
  groups: [
    {
      id: 'cashier',
      name: 'Cashier',
      kind: 'service',
      url: 'https://x.ca/',
      rooms: [{ room: '07-204', source: 'reported' }],
    },
    { id: 'gallery', name: 'Gallery', kind: 'service', url: 'https://x.ca/' },
    { id: 'pub', name: 'Pub', kind: 'food', url: 'https://x.ca/', rooms: [{ room: '06-254', source: 'reported' }] },
  ],
  sections: { news: null, physics: 'academic', chemistry: 'academic' },
  names: { chemistry: 'Chemistry' },
}
const packet = buildDirectory({
  people: [person],
  locations: {
    physics: { source: contactPage('physics'), rooms: ['10-2078', '10-2080'] },
    chemistry: { source: contactPage('chemistry'), rooms: [], place: 'Research Laboratory' },
    gallery: { source: contactPage('gallery'), rooms: ['08-100'] },
  },
  reviewed: base,
  retrieved: '2026-12-22',
}).directory
/** The directory after `edit` changes a copy of the reviewed file. */
const edited = (edit, from = { packet, base }) => {
  const reviewed = structuredClone(from.base)
  edit(reviewed)
  return { base: reviewed, packet: rebuildDirectory({ ...from, reviewed }) }
}
const group = ({ packet }, id) => packet.groups.find((g) => g.id === id)
const roomsOf = (from, id) => group(from, id).rooms?.map(({ room }) => room)

test('an edit changes only what it says', () => {
  const before = structuredClone({ packet, base })
  const now = edited((r) => (r.groups[0].note = 'Closed at noon'))
  assert.deepEqual({ packet, base }, before)
  assert.deepEqual(group(now, 'cashier').note, 'Closed at noon')
  delete group(now, 'cashier').note
  assert.deepEqual(now.packet, packet)
})

test('keeps what contact pages gave, also under a new reviewed entry', () => {
  const entry = { id: 'physics', name: 'Physics and Astronomy', kind: 'academic', url: 'https://x.ca/' }
  const now = edited((r) => r.groups.push(entry))
  assert.deepEqual(roomsOf(now, 'physics'), ['10-2078', '10-2080'])
  assert.equal(group(now, 'physics').rooms[0].source, contactPage('physics'))
  assert.equal(group(now, 'physics').name, 'Physics and Astronomy')
  assert.equal(group(now, 'chemistry').place, 'Research Laboratory')
  assert.deepEqual(roomsOf(now, 'gallery'), ['08-100'])
  // And once more, from the edited file.
  const again = edited((r) => (r.groups[0].name = 'Cashiers'), now)
  assert.deepEqual(roomsOf(again, 'physics'), ['10-2078', '10-2080'])
  assert.deepEqual(again.packet.people, packet.people)
})

test('does not bring back a room, a place or a group that was removed', () => {
  assert.equal(
    roomsOf(
      edited((r) => delete r.groups[0].rooms),
      'cashier',
    ),
    undefined,
  )
  assert.deepEqual(
    roomsOf(
      edited((r) => (r.groups[0].rooms = [])),
      'cashier',
    ),
    [],
  )
  assert.equal(
    group(
      edited((r) => r.groups.pop()),
      'pub',
    ),
    undefined,
  )
  const placed = edited((r) => (r.groups[1] = { ...r.groups[1], rooms: [], place: 'Atrium' }))
  assert.equal(
    group(
      edited((r) => delete r.groups[1].place, placed),
      'gallery',
    ).place,
    undefined,
  )
  const hidden = edited((r) => (r.sections.physics = null))
  assert.equal(group(hidden, 'physics'), undefined)
  assert.deepEqual(hidden.packet.people[0].groups, [])
})

test('keeps the order of the groups, with a new one last', () => {
  const now = edited((r) => r.groups.unshift({ id: 'farm', name: 'Farm', kind: 'student', url: 'https://x.ca/' }))
  assert.deepEqual(
    now.packet.groups.map((g) => g.id),
    [...packet.groups.map((g) => g.id), 'farm'],
  )
})

test('gives the order of the groups in a shared room, and says nothing when there is none', () => {
  assert.deepEqual(edited((r) => (r.order = { '06-254': ['pub'] })).packet.order, { '06-254': ['pub'] })
  assert.ok(!('order' in edited((r) => (r.order = {})).packet))
  assert.ok(!('order' in packet))
})

test('keeps which rooms are entered through another', () => {
  const entrances = { '07-204': ['07-205'] }
  assert.deepEqual(edited((r) => (r.entrances = entrances)).packet.entrances, entrances)
  assert.ok(!('entrances' in packet))
})

test('carries links, hours, an icon and a marker to the published file, and leaves the rest as it was', () => {
  const reviewed = structuredClone(base)
  const extra = {
    links: [{ title: 'Menu', url: 'https://x.ca/menu' }],
    hours: { ...hours, dates: [{ from: '2026-12-24', to: '2027-01-03', spans: [], note: 'Winter closure' }] },
    icon: 'coffee',
    show: 'icon',
  }
  Object.assign(reviewed.groups[0], extra)
  assert.deepEqual(problems(reviewed, { packet }), [])
  const built = rebuildDirectory({ packet, base, reviewed })
  const { id } = reviewed.groups[0]
  const was = packet.groups.find((g) => g.id === id)
  assert.deepEqual(
    built.groups.find((g) => g.id === id),
    { ...was, ...extra },
  )
  assert.deepEqual(
    built.groups.filter((g) => g.id !== id),
    packet.groups.filter((g) => g.id !== id),
  )
})

const hours = { week: { mon: [['08:30', '16:30']] }, source: 'Posted on the door', checked: '2026-12-01' }
test('says what is wrong with an edit', () => {
  const first = (change) => (r) => Object.assign(r.groups[0], change)
  const room = (change) => (r) => Object.assign(r.groups[0].rooms[0], change)
  const entry = base.groups[2]
  for (const [edit, field, message, id = 'cashier'] of [
    [first({ id: 'Cash_ier' }), 'id', /small letters/, 'Cash_ier'],
    [first({ id: 'cash--ier' }), 'id', /small letters/, 'cash--ier'],
    [(r) => r.groups.push(entry), 'id', /already has the id pub/, 'pub'],
    [first({ name: ' ' }), 'name', /name/],
    [first({ name: undefined }), 'name', /name/],
    [first({ kind: 'shop' }), 'kind', /kind/],
    [first({ url: 'http://x.ca/' }), 'url', /https/],
    [first({ url: 'javascript:alert(1)' }), 'url', /https/],
    [first({ aka: 'till' }), 'aka', /list/],
    [first({ icon: 'spoon' }), 'icon', /no icon called spoon/],
    [first({ show: 'photo' }), 'show', /logo, icon or name/],
    [first({ show: 'icon' }), 'show', /Choose an icon/],
    [first({ show: 'logo' }), 'show', /Choose a logo/],
    [first({ links: 'https://x.ca/' }), 'links', /list/],
    [first({ links: [{ title: '', url: 'https://x.ca/' }] }), 'links', /Link 1 needs a title/],
    [first({ links: [{ title: 'Menu', url: 'http://x.ca/' }] }), 'links', /“Menu” has to start with https/],
    [first({ links: [{ title: 'Menu', url: 'javascript:alert(1)' }] }), 'links', /https/],
    [first({ links: ['Menu', 'Food'].map((title) => ({ title, url: 'https://x.ca/' })) }), 'links', /listed twice/],
    [first({ hours: { ...hours, week: {} } }), 'hours', /one day or more/],
    [first({ hours: { ...hours, week: { mon: [['08:30', '25:00']] } } }), 'hours', /Monday has a time/],
    [first({ hours: { ...hours, source: undefined } }), 'hours', /where the hours come from/],
    [first({ hours: { ...hours, source: 'http://x.ca/' } }), 'hours', /https/],
    [first({ hours: { ...hours, checked: undefined } }), 'hours', /day the hours were checked/],
    [first({ parent: 'nobody' }), 'parent', /no group nobody/],
    [first({ parent: 'cashier' }), 'parent', /part of itself/],
    [first({ logo: 'nobody' }), 'logo', /no logo called nobody/],
    [room({ room: '7-204' }), 'rooms', /7-204 is not a room number/],
    [room({ room: undefined }), 'rooms', /no number/],
    [room({ room: '09-999' }), 'rooms', /09-999 is not on the map/],
    [room({ enter: '09-999' }), 'rooms', /through 09-999/],
    [room({ source: 'http://x.ca/' }), 'rooms', /where 07-204 comes from/],
    [room({ source: undefined }), 'rooms', /where 07-204 comes from/],
    [(r) => r.groups[0].rooms.push(r.groups[0].rooms[0]), 'rooms', /07-204 is listed twice/],
    [first({ rooms: '07-204' }), 'rooms', /list/],
    [first({ together: true }), 'together', /two rooms/],
    [first({ front: '07-204' }), 'front', /one place/],
    [
      (r) => {
        r.groups[0].rooms.push({ room: '07-205', source: 'reported' })
        Object.assign(r.groups[0], { together: true, front: '07-206' })
      },
      'front',
      /one of its rooms/,
    ],
    [(r) => (r.sections.physics = 'shop'), 'sections', /physics/, 'physics'],
    [(r) => (r.names.physics = ''), 'names', /physics/, 'physics'],
    [(r) => (r.order = { '06-254': ['cashier'] }), 'order', /Cashier is not at 06-254/, undefined],
    [(r) => (r.order = { '06-254': ['nobody'] }), 'order', /not a group/, undefined],
    [(r) => (r.order = { '06-254': ['pub', 'pub'] }), 'order', /twice/, undefined],
    [(r) => (r.order = { '06-254': 'pub' }), 'order', /list/, undefined],
    [(r) => (r.order = { pub: ['pub'] }), 'order', /not a room number/, undefined],
    [(r) => (r.entrances = { '07-204': '07-205' }), 'entrances', /list/, undefined],
    [(r) => (r.entrances = { '07-204': ['09-999'] }), 'entrances', /09-999 is not on the map/, undefined],
    [(r) => (r.entrances = { '07-204': ['07-206'], '07-205': ['07-206'] }), 'entrances', /two rooms/, undefined],
    [(r) => (r.entrances = { '07-204': ['07-205'], '07-205': ['07-206'] }), 'entrances', /nothing can be/, undefined],
  ]) {
    const reviewed = structuredClone(base)
    edit(reviewed)
    const found = problems(reviewed, { packet, rooms: (number) => number !== '09-999', logos: ['nugss'] })
    const at = ['order', 'entrances'].includes(field) ? undefined : id
    assert.deepEqual(
      found.map((p) => [p.id, p.field]),
      [[at, field]],
      message + JSON.stringify(found),
    )
    assert.match(found[0].message, message)
  }
  for (const file of [undefined, null, [], {}, { groups: [null], sections: {}, names: {} }])
    assert.equal(problems(file).length, 1)
})

test('finds a loop of parents once for each group in it', () => {
  const reviewed = structuredClone(base)
  reviewed.groups[0].parent = 'pub'
  reviewed.groups[2].parent = 'cashier'
  reviewed.groups[1].parent = 'pub'
  assert.deepEqual(
    problems(reviewed).map((p) => [p.id, p.field]),
    [
      ['cashier', 'parent'],
      ['pub', 'parent'],
    ],
  )
})

test('accepts what only contact pages give, and the room numbers in use', () => {
  const reviewed = structuredClone(base)
  reviewed.order = { '10-2078': ['physics'], '06-254': ['pub'], '09-272': ['cashier'] }
  reviewed.groups[0].parent = 'physics'
  reviewed.groups[0].logo = 'nugss'
  reviewed.groups[0].rooms = ['10-B508', '05-139G', '09-279-A', '09-272B', '14-101'].map((room) => ({
    room,
    source: 'drawing',
    enter: '07-204',
  }))
  reviewed.groups[0].together = true
  reviewed.groups.push({ id: 'physics', name: 'Physics', kind: 'academic', url: 'https://x.ca/', together: true })
  assert.deepEqual(problems(reviewed, { packet, logos: ['nugss'], rooms: () => true }), [])
  assert.deepEqual(problems(reviewed), [])
})
