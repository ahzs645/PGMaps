import type { Inline } from '@pgmaps/geo-toolkit/stories/model/types'
import type { StoryAction, StoryItem, StoryStep } from './documents'

type Format = Omit<Exclude<Inline, string>, 'text'> & {
  underline?: boolean
  strike?: boolean
  color?: string
  action?: StoryAction
}
export type StoryRun = string | ({ text: string } & Format)

export function storyWords(parts: StoryRun[]) {
  return parts
    .map((p) => (typeof p === 'string' ? p : p.text))
    .join('')
    .trim()
}

const entities: Record<string, string> = { amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>' }

function decode(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|apos|quot|nbsp|lt|gt);/gi, (match, entity: string) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()] ?? match
    const n = Number(entity.slice(1).replace(/^x/i, '0x'))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match
  })
}

/** Hermes has no DOMParser. Keep ArcGIS copy as the same Inline data the
 * editorial renderer uses. Never inject source HTML or pass styles through. */
export function importedCopy(html = ''): StoryRun[] {
  const runs: StoryRun[] = []
  const stack: { tag: string; format: Format }[] = []
  let hidden: string | undefined
  for (const token of html.match(/<[^>]*>|[^<]+|</g) ?? []) {
    const tag = /^<\/?([\w-]+)/.exec(token)?.[1]?.toLowerCase()
    const close = token.startsWith('</')
    if (hidden) {
      if (tag === hidden && close) hidden = undefined
      continue
    }
    if (!tag) {
      if (token.startsWith('<!')) continue
      const text = decode(token)
      const format = stack.at(-1)?.format
      runs.push(format ? { ...format, text } : text)
      continue
    }
    if (close) {
      if (tag === stack.at(-1)?.tag) stack.pop()
      continue
    }
    if (['script', 'style', 'iframe', 'object'].includes(tag)) {
      hidden = tag
      continue
    }
    if (tag === 'br') runs.push('\n')
    if (tag === 'li') runs.push(runs.length ? '\n• ' : '• ')
    if (tag === 'p' && runs.length) runs.push('\n')
    if (!['strong', 'b', 'em', 'i', 'u', 's', 'a', 'span'].includes(tag)) continue
    const format = { ...stack.at(-1)?.format }
    if (tag === 'strong' || tag === 'b') format.strong = true
    if (tag === 'em' || tag === 'i') format.emphasis = true
    if (tag === 'u') format.underline = true
    if (tag === 's') format.strike = true
    if (tag === 'span' || tag === 'a') {
      const attributes = Object.fromEntries(
        Array.from(token.matchAll(/\s([\w-]+)\s*=\s*(["'])(.*?)\2/g), ([, name, , value]) => [name, decode(value)]),
      )
      if (tag === 'span') {
        const color = /(?:^|\s)sm-text-color-([\da-f]{6})(?:\s|$)/i.exec(attributes.class ?? '')?.[1]
        if (color) format.color = color
        if (attributes['data-action-type'] === 'map-action' && attributes.id) format.actionId = attributes.id
      }
      if (tag === 'a' && /^(https:\/\/|\/(?!\/))/i.test(attributes.href)) format.href = attributes.href
    }
    stack.push({ tag, format })
  }
  return runs
}

export type Gallery = { type: 'gallery'; group: string; items: StoryItem[] }

/** Keep the complete, addressable media and action lists for the map and
 * project tools, but show each inline link and authored carousel only once. */
export function articleSteps(steps: StoryStep[]) {
  // Keep source indices stable for deep links, restore and reading anchors.
  const visible: (StoryStep | Gallery)[] = []
  const inline = new Set<StoryAction>()
  let start = -1
  for (const [i, step] of steps.entries()) {
    if (step.type === 'text') {
      for (const run of step.runs ?? []) if (typeof run !== 'string' && run.action) inline.add(run.action)
    }
    if (step.type === 'action' && inline.has(step.action)) continue
    if (step.type === 'figure' && step.group) {
      const first = visible[start]
      if (first?.type === 'gallery' && first.group === step.group) {
        first.items.push(step.item)
        continue
      }
      if (first?.type === 'figure' && first.group === step.group) {
        visible[start] = { type: 'gallery', group: step.group, items: [first.item, step.item] }
        continue
      }
    }
    start = i
    visible[i] = step
  }
  return visible
}

/** A single authored link often wraps multiple colours and emphasis spans.
 * Preserve that as one tappable and accessible target. */
export function linkGroups(runs: StoryRun[]) {
  const groups: { parts: StoryRun[]; action?: StoryAction; href?: string }[] = []
  for (const run of runs) {
    const { action, href } = typeof run === 'string' ? {} : run
    const last = groups.at(-1)
    if (last && last.action === action && last.href === href) last.parts.push(run)
    else groups.push({ parts: [run], action, href })
  }
  return groups
}
