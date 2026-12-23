// Reads UNBC's public pages for the campus directory. No network or files here:
// refresh.mjs fetches, and the tests pass saved markup.

/** The names UNBC's own pages put in front of a room number instead of the building code. */
const prefixes = {
  CJMH: '03',
  CHMHA: '03',
  ADM: '03',
  ADMIN: '03',
  LAB: '08',
  AGO: '07',
  NHSC: '09',
  NMP: '09',
  TAL: '10',
  NSC: '14',
}
const buildings = {
  'Charles J. McCaffray Hall': '03',
  'Research Laboratory': '04',
  'Geoffrey R. Weller Library': '05',
  'Conference Centre': '06',
  Agora: '07',
  'Telus Student Street': '07',
  'Teaching Laboratory': '08',
  'Dr. Donald Rix Northern Health Sciences Centre': '09',
  'Teaching and Learning Centre': '10',
  'Charles Jago Northern Sport Centre': '14',
}

const entities = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ndash: '–',
  mdash: '—',
  eacute: 'é',
}
export function plain(markup) {
  return markup
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (all, name) => {
      if (name[0] !== '#') return entities[name] ?? all
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return String.fromCodePoint(code)
    })
    .replace(/\s+/g, ' ')
    .trim()
}

const main = (page) => {
  const from = page.indexOf('<main')
  return from < 0 ? page : page.slice(from, page.indexOf('</main', from))
}

/**
 * The map's own room numbers in a published office ("TAL-2526", "Teaching Lab 8-147",
 * "CJMH-1045A", "10-3064 and 10-3066"). A number alone counts only with a building.
 * Rooms at other campuses, in hospitals or at another address give none.
 */
export function roomNumbers(office, building) {
  const found = []
  const words = Object.keys(prefixes).join('|')
  // A digit or hyphen before the code means a longer number: 51-383, 250-960-5631.
  const pattern = new RegExp(
    `(?<![\\w-])(?:(0?[3-9]|1[014])\\s*[-–]\\s*|(${words})[\\s.–-]+)(B?\\d{3,4}) ?([A-Z])?(?![\\w-])`,
    'g',
  )
  for (const [, code, word, number, suffix = ''] of office.replace(/\bAgora-/g, '').matchAll(pattern))
    found.push((code ? code.padStart(2, '0') : prefixes[word]) + '-' + number + suffix)
  const alone = /^(?:Room |Office )?B?-?(\d{3,4}[A-Z]?)$/.exec(office.trim())
  if (!found.length && alone && buildings[building]) found.push(buildings[building] + '-' + alone[1])
  return [...new Set(found)]
}

function fields(markup, name) {
  // An empty field is absent, so each block ends where the next field or comment starts.
  const block = new RegExp(
    `field--name-field-${name}\\b[\\s\\S]*?(?=<!-- /|field--name-|<div class="people--col|</article|$)`,
  ).exec(markup)
  return block
    ? [...block[0].matchAll(/field__item["']>([\s\S]*?)<\/div>/g)].map((m) => plain(m[1])).filter(Boolean)
    : []
}

/** Name, titles, office, campus and sections of one profile. Contact details are left on UNBC's page. */
export function readProfile(page) {
  const markup = main(page)
  const title = /field--name-title[^>]*>([\s\S]*?)<\/span>/.exec(markup)
  if (!title) throw Error('This is not a UNBC profile.')
  const wrapper = /sites-assigned-wrapper">([\s\S]*?)<\/div>/.exec(markup)?.[1] ?? ''
  return {
    name: plain(title[1]),
    titles: fields(markup, 'positions'),
    office: fields(markup, 'office').join(', '),
    campus: fields(markup, 'campus'),
    sections: [...wrapper.matchAll(/<a href="\/([^"]+)">([\s\S]*?)<\/a>/g)].map((m) => [m[1], plain(m[2])]),
  }
}

/** The "Our location" cards of a contact page. */
export function readLocations(page) {
  return [...main(page).matchAll(/<article[^>]*node--type-our-location[\s\S]*?<\/article>/g)].map(([card]) => {
    const building = fields(card, 'building')[0]
    const office = fields(card, 'office-number')[0]
    return {
      title: plain(/<h3>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? ''),
      building,
      office,
      place: [building, fields(card, 'other-location')[0]].filter(Boolean).join(', '),
      rooms: office ? roomNumbers(office, building) : [],
    }
  })
}

/** Every profile in the sitemap with the day it last changed. */
export function profilesIn(sitemap) {
  return new Map(
    [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].flatMap(([, entry]) => {
      const slug = /<loc>https:\/\/www\.unbc\.ca\/people\/([^/<]+)<\/loc>/.exec(entry)?.[1]
      return slug ? [[slug, /<lastmod>([^<]+)</.exec(entry)?.[1] ?? '']] : []
    }),
  )
}

/** Whether a page still says what the directory takes from it. Markup and spacing are ignored. */
export const mentions = (page, text) =>
  plain(page.replace(/<(script|style)[\s\S]*?<\/\1>/g, ''))
    .toLowerCase()
    .includes(text.toLowerCase())
