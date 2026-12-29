import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Heading2,
  Link2,
  List,
  Plus,
  Trash2,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import Markdown from 'react-markdown'
import { z } from 'zod'
import { FormField, FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Button } from '@/components/ui/button'
import { Action, Choose, Color, Photo, Slider, Text, Toggle } from './fields'
import { assetURL, nameOf, newArticle, type Article, type Design, type Item } from './document'
import { Fonts } from './catalog'
import type { MapEditorController } from './use-map-editor'
import { promptJSON } from './services'

export const layoutOptions = [
  { value: 'classic', label: 'Classic' },
  { value: 'story', label: 'Story' },
  { value: 'cards', label: 'Cards' },
] as const
export function LayoutChoice({ ed }: { ed: MapEditorController }) {
  return (
    <SegmentedControl
      label="Story layout"
      value={ed.doc.meta.template}
      variant="solid"
      options={layoutOptions}
      onChange={(template) => {
        ed.edit((d) => ({ ...d, meta: { ...d.meta, template }, settings: { ...d.settings, showStory: true } }))
        ed.setSelection([])
      }}
    />
  )
}
const formatters = [
  { name: 'Bold', icon: Bold, open: '**', close: '**', key: 'b' },
  { name: 'Section', icon: Heading2, open: '\n## ', close: '', key: 'h' },
  { name: 'List', icon: List, open: '\n- ', close: '', key: 'l' },
  { name: 'Link', icon: Link2, open: '[', close: '](https://)', key: 'k' },
]
const defaults = formatters.map((f) => f.key)
function shortcuts() {
  try {
    const values = JSON.parse(localStorage.getItem('design.keys') ?? 'null')
    if (Array.isArray(values) && values.length === defaults.length && values.every((v) => typeof v === 'string'))
      return values as string[]
  } catch {
    /* use defaults */
  }
  return defaults
}
export function Shortcuts() {
  const [keys, set] = useState(shortcuts)
  function change(v: string[]) {
    set(v)
    try {
      localStorage.setItem('design.keys', JSON.stringify(v))
    } catch {
      /* session only */
    }
  }
  return (
    <details className="lab-group">
      <summary>Article shortcuts</summary>
      <div className="lab-stack">
        <p className="lab-hint">Control or Command + key. Clear the key to disable it.</p>
        {formatters.map((f, i) => (
          <Text
            key={f.name}
            label={f.name}
            value={keys[i]}
            max={1}
            set={(v) => change(keys.map((k, n) => (n === i ? v.toLowerCase() : k)))}
          />
        ))}
        <Action onClick={() => change(defaults)}>Restore shortcuts</Action>
      </div>
    </details>
  )
}
function Writing({ ed, a }: { ed: MapEditorController; a: Article }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const write = (v: Partial<Article>) => ed.write(a, v)
  function insert(i: number) {
    const el = ref.current
    if (!el) return
    const { selectionStart: x, selectionEnd: y } = el
    const f = formatters[i]
    const words = a.body.slice(x, y) || f.name
    const body = a.body.slice(0, x) + f.open + words + f.close + a.body.slice(y)
    if (body.length > 500000) return
    write({ body })
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(x + f.open.length, x + f.open.length + words.length)
    })
  }
  return (
    <>
      <Text label="Article title" value={a.title} set={(title) => write({ title })} />
      <Toggle label="Use notes from linked elements" value={a.derive} set={(derive) => write({ derive })} />
      {!a.derive && (
        <div>
          <div className="lab-row mb-1">
            {formatters.map((f, i) => (
              <Button
                variant="outline"
                key={f.name}
                aria-label={f.name}
                title={f.name}
                onClick={() => insert(i)}
                size="sm"
              >
                <f.icon size={15} />
              </Button>
            ))}
          </div>
          <FormField label="Article text">
            <textarea
              rows={5}
              ref={ref}
              className={FORM_INPUT_CLASS}
              maxLength={500000}
              value={a.body}
              onChange={(e) => write({ body: e.target.value })}
              onKeyDown={(e) => {
                const n = shortcuts().indexOf(e.key.toLowerCase())
                if ((e.ctrlKey || e.metaKey) && n >= 0) {
                  e.preventDefault()
                  e.stopPropagation()
                  insert(n)
                }
              }}
            />
          </FormField>
        </div>
      )}
      <details className="lab-group" open>
        <summary>Linked elements · {a.links.length}</summary>
        <div className="max-h-48 space-y-1 overflow-y-auto py-2">
          {ed.items.map((m) => (
            <label
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted"
              key={m.id}
            >
              <input
                type="checkbox"
                checked={a.links.includes(m.id)}
                onChange={(e) =>
                  write({ links: e.target.checked ? [...a.links, m.id] : a.links.filter((k) => k !== m.id) })
                }
              />
              {nameOf(m)}
            </label>
          ))}
        </div>
        <Action disabled={!a.links.length} onClick={() => ed.focus(a.links)}>
          Show on map
        </Action>
      </details>
      <details className="lab-group">
        <summary>Image & embed</summary>
        <div className="lab-stack">
          <Photo ed={ed} value={a.image} set={(image) => write({ image })} />
          <FormField label="YouTube or Vimeo URL">
            <input
              defaultValue={a.embed}
              type="url"
              className={FORM_INPUT_CLASS}
              onBlur={(e) => {
                const embed = e.target.value.trim()
                if (!embed || embedURL(embed)) write({ embed })
                else ed.notify('Use a YouTube or Vimeo video URL.')
              }}
            />
          </FormField>
        </div>
      </details>
    </>
  )
}
function embedURL(value: string) {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:') return
    const host = u.hostname.replace(/^www\./, '')
    const key = u.searchParams.get('v') || u.pathname.split('/').pop() || ''
    if (!/^[\w-]{4,40}$/.test(key)) return
    if (host === 'youtu.be' || host === 'youtube.com') return 'https://www.youtube-nocookie.com/embed/' + key
    if (host === 'vimeo.com') return 'https://player.vimeo.com/video/' + key
  } catch {
    return
  }
}
const textRoles = {
  articleBackground: 'Article background',
  textPrimary: 'Heading',
  textSecondary: 'Secondary',
  textDefault: 'Body',
}
export function ArticleStyle({ ed }: { ed: MapEditorController }) {
  const theme = ed.doc.theme
  return (
    <div className="lab-stack">
      <Choose
        label="Article font"
        options={Fonts}
        empty="Default"
        value={theme.font}
        set={(font) => ed.theme({ font })}
      />
      <div className="lab-row">
        {Object.entries({
          Default: ['#ffffff', '#1e293b', '#64748b', '#525252'],
          Inverted: ['#0f172a', '#f8fafc', '#94a3b8', '#cbd5e1'],
          Warm: ['#fffaf0', '#3b2f25', '#9c8b78', '#6b5b4b'],
        }).map(([name, c]) => (
          <Action
            key={name}
            onClick={() =>
              ed.theme({ articleBackground: c[0], textPrimary: c[1], textSecondary: c[2], textDefault: c[3] })
            }
          >
            {name}
          </Action>
        ))}
      </div>
      {(Object.keys(textRoles) as (keyof typeof textRoles)[]).map((k) => (
        <Color label={textRoles[k]} value={theme[k]} set={(v) => ed.theme({ [k]: v })} key={k} />
      ))}
    </div>
  )
}
export function StoryEditor({ ed }: { ed: MapEditorController }) {
  const { meta, studio: s } = ed.doc
  const { article, index } = ed
  const [suggestions, set] = useState<Article[]>([])
  const [busy, wait] = useState(false)
  const replace = (articles: Article[], n: number) => {
    ed.studio((v) => ({ ...v, articles }))
    ed.go(n, false)
  }
  function move(n: number) {
    const list = s.articles.slice()
    list.splice(index, 1)
    list.splice(index + n, 0, article)
    replace(list, index + n)
  }
  async function convert(auto: boolean) {
    wait(true)
    try {
      const sources = ed.items.map((m) => ({ title: nameOf(m), body: m.note, links: [m.id] }))
      if (!auto) set(sources.map((m) => newArticle(m)))
      else {
        const response = await promptJSON(
          'Organize these places into concise story articles in sequence. Use only these facts. Return [{title,body,links}] where links contains source IDs. ' +
            JSON.stringify(sources),
        )
        const arr = z
          .array(z.object({ title: z.string(), body: z.string(), links: z.array(z.string()) }))
          .min(1)
          .max(100)
          .parse(response)
        set(arr.map((row) => newArticle({ ...row, links: row.links.filter((k) => ed.items.some((i) => i.id === k)) })))
      }
    } catch {
      ed.notify('AI Auto needs a ready on-device language model. Use From notes for a direct conversion.')
    } finally {
      wait(false)
    }
  }
  const classic = meta.template === 'classic'
  return (
    <div className="lab-stack">
      <LayoutChoice ed={ed} />
      <p className="lab-hint">
        {
          {
            classic: 'Select a point, path or area to read and edit its own note.',
            story: 'Scroll one article to focus the map on each linked section.',
            cards: 'Swipe between cards to explore their linked places.',
          }[meta.template]
        }
      </p>
      <Text label="Map title" value={meta.title} set={(title) => ed.meta({ title })} />
      <Text label="Subtitle" value={meta.subtitle} set={(subtitle) => ed.meta({ subtitle })} />
      {!classic && (
        <>
          <Slider
            label="Story size"
            unit="%"
            min={20}
            max={70}
            value={meta.storySizePercent}
            set={(storySizePercent) => ed.meta({ storySizePercent })}
          />
          <div className="lab-row justify-between">
            <h3>
              {meta.template === 'cards' ? 'Cards' : 'Sections'} · {s.articles.length}
            </h3>
            <Action
              primary
              onClick={() =>
                replace(
                  [...s.articles, newArticle({ title: meta.template === 'cards' ? 'New card' : 'New section' })],
                  s.articles.length,
                )
              }
            >
              <Plus size={14} />
              {meta.template === 'cards' ? 'Add card' : 'Add section'}
            </Action>
          </div>
          <div className="max-h-40 space-y-1 overflow-auto">
            {s.articles.map((a, i) => (
              <button className="lab-entry" key={a.id} aria-pressed={i === index} onClick={() => ed.go(i)}>
                <span>{i + 1}</span>
                <span className="truncate">{a.title || 'Untitled'}</span>
                <span className="ml-auto">{a.links.length}</span>
              </button>
            ))}
          </div>
          {article && (
            <>
              <div className="lab-row">
                <Action title="Move up" disabled={!index} onClick={() => move(-1)}>
                  <ArrowUp size={14} />
                </Action>
                <Action title="Move down" disabled={index === s.articles.length - 1} onClick={() => move(1)}>
                  <ArrowDown size={14} />
                </Action>
                <Action
                  onClick={() =>
                    replace(
                      s.articles.filter((v) => v !== article),
                      Math.max(0, index - 1),
                    )
                  }
                >
                  <Trash2 size={14} />
                  Delete article
                </Action>
              </div>
              <Writing key={article.id} ed={ed} a={article} />
            </>
          )}
        </>
      )}
      {classic && <Action onClick={() => ed.navigate('items')}>Browse map elements</Action>}
      <details className="lab-group">
        <summary>Convert content</summary>
        <div className="lab-stack">
          <p className="lab-hint">
            Preview new sections from map notes. Existing sections are kept. Undo reverses the conversion.
          </p>
          <div className="lab-row">
            <Action disabled={busy || !ed.items.length} onClick={() => convert(false)}>
              From notes
            </Action>
            <Action disabled={busy || !ed.items.length} onClick={() => convert(true)}>
              AI Auto
            </Action>
          </div>
          {suggestions.length > 0 && (
            <>
              {suggestions.map((a) => (
                <div key={a.id}>
                  <strong>{a.title}</strong>
                  <p>{a.body}</p>
                </div>
              ))}
              <Action
                onClick={() => {
                  ed.edit((d) => ({
                    ...d,
                    studio: { ...d.studio, articles: [...d.studio.articles, ...suggestions] },
                    meta: { ...d.meta, template: 'story' },
                    settings: { ...d.settings, showStory: true },
                  }))
                  ed.go(s.articles.length, false)
                  set([])
                }}
              >
                Add to story
              </Action>
            </>
          )}
          <Action
            onClick={() =>
              ed.studio((v) => {
                const add = <T extends Item>(m: T) => {
                  const notes = s.articles
                    .filter((a) => a.links.includes(m.id) && !a.derive)
                    .map((a) => a.title + '\n\n' + a.body)
                  return notes.length ? { ...m, note: notes.join('\n\n').slice(0, 500000) } : m
                }
                return { ...v, markers: v.markers.map(add), paths: v.paths.map(add), areas: v.areas.map(add) }
              })
            }
          >
            Replace linked notes with articles
          </Action>
        </div>
      </details>
      <details className="lab-group">
        <summary>Article style</summary>
        <ArticleStyle ed={ed} />
      </details>
    </div>
  )
}

export function storyStyle({ theme: t }: Design): CSSProperties {
  return {
    backgroundColor: t.articleBackground,
    color: t.textDefault,
    fontFamily: t.font ? '"' + t.font + '", sans-serif' : undefined,
    '--heading': t.textPrimary,
    '--secondary-ink': t.textSecondary,
  } as CSSProperties
}
function Passage({ a, ed }: { a: Article; ed: MapEditorController }) {
  const src = embedURL(a.embed)
  return (
    <>
      <h3>{a.title}</h3>
      {a.image && <img className="lab-photo" src={assetURL(ed.doc.studio, a.image)} alt={a.title} />}
      <Markdown skipHtml>
        {a.derive
          ? a.links
              .map((id) => ed.items.find((i) => i.id === id))
              .map((m) => (m ? m.note || nameOf(m) : ''))
              .join('\n\n')
          : a.body}
      </Markdown>
      {src && <iframe title={a.title} className="aspect-video w-full" src={src} loading="lazy" allowFullScreen />}
    </>
  )
}
export function ClassicNote({ ed }: { ed: MapEditorController }) {
  const m = ed.selected
  if (!m || ed.doc.meta.template !== 'classic') return null
  return (
    <aside className="lab-note lab-prose" style={storyStyle(ed.doc)}>
      <button className="float-right" aria-label="Close note" onClick={() => ed.setSelection([])}>
        <X size={16} />
      </button>
      <h3>{nameOf(m)}</h3>
      <Markdown skipHtml>{m.note || (!ed.preview ? 'Write a Classic note in the editor.' : '')}</Markdown>
    </aside>
  )
}
export function Reader({ ed }: { ed: MapEditorController }) {
  const { meta, studio: s, settings } = ed.doc
  const cards = meta.template === 'cards'
  const lane = useRef<HTMLDivElement>(null)
  const active = ed.index
  const skip = useRef(-1)
  const current = ed.article?.id
  useEffect(() => {
    const root = lane.current
    if (!root || !current) return
    if (skip.current === active) {
      skip.current = -1
      return
    }
    skip.current = -1
    const el = root.children[active] as HTMLElement
    if (cards) root.scrollLeft = el.offsetLeft - 12
    else root.scrollTop = el.offsetTop - 12
  }, [active, current, cards, settings.showStory, meta.template])
  if (!settings.showStory || meta.template === 'classic') return null
  const previous = () => ed.go(active - 1),
    next = () => ed.go(active + 1)
  return (
    <aside
      className={'lab-reader ' + (cards ? 'is-cards' : 'is-story')}
      aria-label={cards ? 'Map cards' : 'Map story'}
      style={storyStyle(ed.doc)}
    >
      <button
        className="lab-resize"
        aria-label="Resize story panel"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const box = e.currentTarget.parentElement!.parentElement!.getBoundingClientRect()
          const value =
            cards || box.width <= 680 ? (box.bottom - e.clientY) / box.height : (box.right - e.clientX) / box.width
          ed.meta({ storySizePercent: Math.min(70, Math.max(20, Math.round(value * 100))) })
        }}
      />
      <header>
        <div className="min-w-0 flex-1">
          <h2 className="truncate">{meta.title}</h2>
          <p className="truncate">{meta.subtitle}</p>
        </div>
        <button aria-label="Previous article" disabled={!active} onClick={previous}>
          <ChevronLeft size={18} />
        </button>
        <span className="text-xs tabular-nums">
          {current ? active + 1 : 0} / {s.articles.length}
        </span>
        <button aria-label="Next article" disabled={active >= s.articles.length - 1} onClick={next}>
          <ChevronRight size={18} />
        </button>
        <button aria-label="Collapse story" onClick={() => ed.settings({ showStory: false })}>
          <X size={16} />
        </button>
      </header>
      <div
        className="lab-lane"
        ref={lane}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            if (e.key === 'ArrowRight') next()
            else previous()
          }
        }}
        onScroll={(e) => {
          const root = e.currentTarget
          let closest = 0
          Array.from(root.children).forEach((node, i) => {
            const el = node as HTMLElement
            if (
              cards
                ? el.offsetLeft - root.scrollLeft < el.clientWidth / 2
                : el.offsetTop - root.scrollTop < root.clientHeight * 0.34
            )
              closest = i
          })
          if (closest !== active) {
            skip.current = closest
            ed.go(closest)
          }
        }}
      >
        {s.articles.map((a, i) => (
          <article key={a.id} aria-current={i === active} className="lab-prose" onClick={() => ed.go(i)}>
            <span className="lab-number">{String(i + 1).padStart(2, '0')}</span>
            <Passage a={a} ed={ed} />
            {a.links.length > 0 && (
              <button
                className="lab-link"
                onClick={(e) => {
                  e.stopPropagation()
                  ed.go(i)
                }}
              >
                <Link2 size={13} />
                {a.links.length} linked {a.links.length === 1 ? 'place' : 'places'}
              </button>
            )}
          </article>
        ))}
        {!s.articles.length && <p className="p-4 text-sm">Add an article to start your story.</p>}
      </div>
    </aside>
  )
}
