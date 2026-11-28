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
  policy: 'Ministry policy and letters',
}

/** What a piece of policy or a letter is. A new form goes here before a source uses it. */
export const GUIDANCE_FORMS = ['letter', 'policy', 'protocol', 'guidebook'] as const
export type GuidanceForm = (typeof GUIDANCE_FORMS)[number]

export const isSourceKind = (kind: unknown): kind is SourceKind => SOURCE_KINDS.includes(kind as SourceKind)

/** A source PGMaps keeps as a transcription (`catalogue/orders/`) rather than stored text: an order, policy or letter. */
export const hasOrderText = (kind: string | undefined) =>
  kind === 'regional_order' || kind === 'provincial_order' || kind === 'guidance'

/** Whether a source binds anyone on its own: law does, policy and letters do not. */
export const isLaw = (kind: string | undefined) => isSourceKind(kind) && SOURCE_GROUP[kind] !== 'policy'
