/**
 * The questions a block is answered on, and the reviewer's own answers to them (`answers.ts` works the
 * rest out). Small on purpose: the store and the backup read it without the legal library.
 */
export type Verdict = 'meets' | 'short' | 'settle' | 'none'
export const VERDICTS: Record<Verdict, string> = {
  meets: 'Meets',
  short: 'Does not meet',
  settle: 'To settle',
  none: 'Does not apply',
}
/** The badge colour of each. */
export const TONES = { meets: 'success', short: 'danger', settle: 'warning', none: 'neutral' } as const

export const TOPICS = {
  land: 'Land you can log',
  published: 'Other companies’ blocks',
  protected: 'Parks and reserves',
  oldGrowth: 'Old growth',
  wildlife: 'Wildlife habitat',
  size: 'Block size',
  beside: 'Openings beside it',
  access: 'Ground lost to roads',
  retention: 'Wildlife trees',
  treated: 'Treated stands',
  water: 'Watershed',
  streams: 'Stream crossings',
  views: 'Views',
  other: 'Other orders and interests',
  fsp: 'Forest stewardship plan',
  permits: 'Permits and notices',
} as const
export type Topic = keyof typeof TOPICS
export const topicIds = Object.keys(TOPICS) as Topic[]

/** The reviewer's own answer in place of the one worked out. */
export interface Ruling {
  blockId: string
  topic: Topic
  verdict: Verdict
  words: string
  date: string
  /** The ground it was given for, and the answer it replaced. A change in either asks for another look. */
  footprint: string
  replaced: Verdict
}
export const withRuling = (rulings: readonly Ruling[], next: Ruling) => [
  next,
  ...rulings.filter((r) => r.blockId !== next.blockId || r.topic !== next.topic),
]
export const withoutRuling = (rulings: readonly Ruling[], blockId: string, topic: Topic) =>
  rulings.filter((r) => r.blockId !== blockId || r.topic !== topic)
