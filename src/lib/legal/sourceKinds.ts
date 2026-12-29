/**
 * What kind of source a catalogue entry is (`packages/legal-rules/catalogue/sources.json`), kept apart
 * by whether it binds anyone. Acts, regulations and orders are law; ministry policy and letters
 * (chief forester and district manager letters, guidance, protocols, guidebooks) bind nobody on
 * their own. A rule's legal basis is never policy or a letter: one may stand beside a finding only
 * as its `context`. DOM-free.
 */

export const SOURCE_KINDS = ['statute', 'regulation', 'regional_order', 'provincial_order', 'guidance'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

/** The four groups the owner keeps apart: Acts, regulations, orders, and ministry policy and letters. */
export type SourceGroup = 'act' | 'regulation' | 'order' | 'policy'
export const SOURCE_GROUP: Record<SourceKind, SourceGroup> = {
  statute: 'act',
  regulation: 'regulation',
  regional_order: 'order',
  provincial_order: 'order',
  guidance: 'policy',
}
export const SOURCE_GROUP_LABEL: Record<SourceGroup, string> = {
  act: 'Acts',
  regulation: 'Regulations',
  order: 'Orders',
  policy: 'Policy and letters',
}
/** The order the four groups are read in, wherever law and policy are listed by kind. */
export const SOURCE_GROUP_ORDER: readonly SourceGroup[] = ['act', 'regulation', 'order', 'policy']

/** What a piece of policy or a letter is. A new form goes here before a source uses it. */
export const GUIDANCE_FORMS = ['letter', 'policy', 'protocol', 'guidebook'] as const
export type GuidanceForm = (typeof GUIDANCE_FORMS)[number]

export const isSourceKind = (kind: unknown): kind is SourceKind => SOURCE_KINDS.includes(kind as SourceKind)

/** A source PGMaps keeps as a transcription (`catalogue/orders/`) rather than stored text: an order, policy or letter. */
export const hasOrderText = (kind: string | undefined) =>
  kind === 'regional_order' || kind === 'provincial_order' || kind === 'guidance'

/** Whether a source binds anyone on its own: law does, policy and letters do not. */
export const isLaw = (kind: string | undefined) => isSourceKind(kind) && SOURCE_GROUP[kind] !== 'policy'

/**
 * The kind of each catalogue source, looked up by the document address a pack's source cites (the
 * part before any `#`). Two entries can share a document (the 2004 Prince George order and its 2005
 * policy are one PDF): the first wins, as everywhere a pack's source is read against the catalogue.
 */
export function kindByUrl(
  catalogue: readonly { id: string; url: string; kind: string }[],
  /** Stored past versions (`catalogue/generated/versions/index.json`): a dated release cites one by its own address. */
  pastVersions: readonly { url: string; sourceId: string }[] = [],
) {
  const byUrl = new Map<string, SourceKind>()
  for (const s of catalogue) if (isSourceKind(s.kind) && !byUrl.has(s.url)) byUrl.set(s.url, s.kind)
  const byId = new Map(catalogue.map((s) => [s.id, s.kind]))
  for (const v of pastVersions) {
    const kind = byId.get(v.sourceId)
    if (isSourceKind(kind) && !byUrl.has(v.url)) byUrl.set(v.url, kind)
  }
  return (url: string | undefined) => (url ? byUrl.get(url.replace(/#.*$/, '')) : undefined)
}

/** The group a pack's source falls in, or `undefined` for a source the catalogue does not hold. */
export function packSourceGroup(
  pack: { sources: readonly { id: string; url: string }[] },
  sourceId: string,
  kindOf: (url: string | undefined) => SourceKind | undefined,
): SourceGroup | undefined {
  const kind = kindOf(pack.sources.find((s) => s.id === sourceId)?.url)
  return kind ? SOURCE_GROUP[kind] : undefined
}
