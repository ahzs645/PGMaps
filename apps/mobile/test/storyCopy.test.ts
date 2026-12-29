import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { authoredCamera } from '@/maps/project-story/editorial/adapters/arcgisWebMap'
import { reader } from '../src/maps/source'
import { projectBook, type Package } from '../src/projects/book'
import { linkedBook } from '../src/projects/documents'
import { articleSteps, importedCopy, linkGroups, storyWords } from '../src/projects/storyCopy'

function local<T>(path: string): T {
  const file = path.replace('/data/story-documents/prague/', '/../vendor/pgmaps-story-prague/')
  return JSON.parse(readFileSync(new URL('../../../public' + file, import.meta.url), 'utf8'))
}
async function load(slug: string) {
  const pkg = local<Package>('/data/projects/' + slug + '.json')
  const r = { ...reader(new AbortController().signal), json: async <T>(path: string) => local<T>(path) }
  return (await linkedBook(r, pkg, projectBook(pkg)))!
}

it('keeps ArcGIS text, nested emphasis and safe targets without running source markup', () => {
  const parts = importedCopy(
    '<li><a href="https://example.org/?x=1&amp;y=2"><strong>One </strong><em>two</em></a></li><li>Three&#33;</li><script>secret()</script><a href="javascript:void(0)">?</a><style>body{}</style>',
  )
  expect(storyWords(parts)).toBe('• One two\n• Three!?')
  expect(linkGroups(parts).filter((g) => g.href)).toEqual([
    expect.objectContaining({
      href: 'https://example.org/?x=1&y=2',
      parts: [
        expect.objectContaining({ text: 'One ', strong: true }),
        expect.objectContaining({ text: 'two', emphasis: true }),
      ],
    }),
  ])
})

it('routes each published Prague inline link to its own authored camera and existing layer', async () => {
  const b = await load('example/prague')
  const d = local<{ actions: { target: string; data: { actionId: string; mapData: Record<string, unknown> } }[] }>(
    '/data/story-documents/prague/story.json',
  )
  const labels = []
  for (const [chapter, steps] of b.steps!.entries()) {
    for (const step of steps) {
      if (step.type !== 'text' || !step.runs) continue
      for (const { action, parts } of linkGroups(step.runs)) {
        if (!action || !('choice' in action)) continue
        const v = b.options![chapter][action.choice]
        const first = parts[0]
        const source = d.actions.find((a) => typeof first !== 'string' && first.actionId === a.data.actionId)!
        const { center, zoom, bearing } = authoredCamera(source.data.mapData)
        expect(v.scene.camera).toEqual({ center, zoom, bearing })
        expect(v.scene.visibleLayerIds).toEqual(['map-' + source.target])
        expect(v.label).toBe(storyWords(parts))
        expect(parts.some((p) => typeof p !== 'string' && p.color && p.strong && p.emphasis)).toBe(true)
        labels.push(v.label)
      }
    }
  }
  expect(labels).toHaveLength(7)
  expect(labels).toContain('structures 12 + 13')
  expect(b.workspace.layers.filter((l) => l.webMap)).toHaveLength(19)
  expect(b.steps!.flat().some((s) => s.type === 'text' && s.kind === 'list' && s.value.startsWith('• '))).toBe(true)
  expect(b.steps!.flat().some((s) => s.type === 'text' && s.kind === 'quote')).toBe(true)
})

it('keeps the editorial actions inline and preserves deep links across grouped media', async () => {
  const b = await load('example/native-editorial')
  const steps = b.steps![1]
  const visible = articleSteps(steps)
  const inline = visible.flatMap((s) => (s.type === 'text' && s.runs ? linkGroups(s.runs).filter((g) => g.action) : []))
  expect(inline.map((g) => g.action)).toEqual([{ category: '5950' }, { choice: 1 }, { category: null }, { chapter: 2 }])
  expect(visible.filter((s) => s.type === 'action' && inline.some((g) => g.action === s.action))).toEqual([])
  for (const [i, s] of steps.entries()) if (s.type === 'text' && s.sectionId) expect(visible[i]).toBe(s)
  expect(b.steps![0].some((s) => s.type === 'text' && s.kind === 'separator')).toBe(true)
  for (const [book, chapter] of [
    [b, 4],
    [await load('bc-rule-of-road'), 1],
  ] as const) {
    const gallery = articleSteps(book.steps![chapter]).find((s) => s?.type === 'gallery')
    expect(gallery?.items).toEqual(book.media![chapter])
    expect(gallery?.items.length).toBeGreaterThan(1)
  }
})
