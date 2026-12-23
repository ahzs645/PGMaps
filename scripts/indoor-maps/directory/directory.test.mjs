import assert from 'node:assert/strict'
import test from 'node:test'
import { buildDirectory, changes, keptPerson, readClubs, serialize, spokenName } from './build.mjs'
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

test('reads a location card, the sitemap, the club list and a page’s own words', () => {
  const card = `<article class="node--type-our-location"><h3>Main office</h3>${field('building', 'Agora')}${field('office-number', '204')}</article>`
  assert.deepEqual(readLocations(card)[0].rooms, ['07-204'])
  const map = profilesIn(
    '<url><loc>https://www.unbc.ca/people/rivers-sam</loc><lastmod>2026-01-02</lastmod></url><url><loc>https://www.unbc.ca/news</loc></url>',
  )
  assert.deepEqual([...map], [['rivers-sam', '2026-01-02']])
  const clubs = readClubs(
    '<p>UNBC Chess Club - Dissolved</p><p>UNBC Arts Club - Established</p><p>UNBC Go Club – Probationary</p>',
  )
  assert.deepEqual(
    [...clubs.values()],
    [
      { name: 'Arts Club', standing: 'Established' },
      { name: 'Go Club', standing: 'Probationary' },
    ],
  )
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
    clubs: new Map(),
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
