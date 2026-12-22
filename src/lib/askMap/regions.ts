/** The provinces, territories and states the park sources can be asked for by name. */
export interface Region {
  id: string
  name: string
  country: 'ca' | 'us'
  /** CPCAD's `LOC` value in Canada, PAD-US's `State_Nm` in the United States; none for a whole country. */
  code?: string
}

const canada: [id: string, name: string, loc: string][] = [
  ['AB', 'Alberta', '1'],
  ['BC', 'British Columbia', '2'],
  ['MB', 'Manitoba', '3'],
  ['NB', 'New Brunswick', '4'],
  ['NL', 'Newfoundland and Labrador', '5'],
  ['NT', 'Northwest Territories', '6'],
  ['NS', 'Nova Scotia', '7'],
  ['NU', 'Nunavut', '8'],
  ['ON', 'Ontario', '9'],
  ['PE', 'Prince Edward Island', '10'],
  ['QC', 'Quebec', '11'],
  ['SK', 'Saskatchewan', '12'],
  ['YT', 'Yukon', '13'],
]

const states =
  'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'

export const REGIONS: readonly Region[] = [
  ...canada.map(([id, name, code]): Region => ({ id, name, country: 'ca', code })),
  ...states.split(',').map((entry): Region => {
    const id = entry.slice(0, 2)
    return { id, name: entry.slice(3), country: 'us', code: id }
  }),
  { id: 'CANADA', name: 'Canada', country: 'ca' },
]

/** Two-letter names that are also words: only read in capitals ("in OR", never "park or"). */
const WORDS = new Set(['IN', 'OR', 'ME', 'OK', 'HI', 'OH', 'PA', 'MA', 'LA', 'ON', 'AL', 'AS', 'DE', 'ID', 'NB', 'PE'])

export const regionById = (id: string) => REGIONS.find((region) => region.id === id.toUpperCase())

/** The region a phrase names: its full name anywhere, or its letters as a word of their own. */
export function findRegion(text: string): Region | undefined {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}]+/gu, ' ')} `
  const named = REGIONS.filter((region) => lower.includes(` ${region.name.toLowerCase()} `))
  // "West Virginia" holds "Virginia": the longest name is the one meant.
  if (named.length) return named.reduce((best, region) => (region.name.length > best.name.length ? region : best))
  for (const word of text.replace(/\bB\.\s?C\b\.?/gi, 'BC').match(/\b[a-z]{2}\b/gi) ?? []) {
    const upper = word.toUpperCase()
    if (WORDS.has(upper) && word !== upper) continue
    const region = regionById(upper)
    if (region) return region
  }
  return undefined
}
