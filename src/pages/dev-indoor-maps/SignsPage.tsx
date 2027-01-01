import { lazy, Suspense, useDeferredValue, useMemo, useState, type KeyboardEvent } from 'react'
import { useAtomSet } from '@effect/atom-react'
import {
  ArrowLeft,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  LayoutGrid,
  PersonStanding,
  Plus,
  Redo2,
  Save,
  TrafficCone,
  Undo2,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import { EditorChanges, plural, type EditorFile } from './EditorChanges'
import {
  designBounds,
  formatDesigns,
  groups,
  readDesigns,
  type ItemType,
  type SignDesign,
  type SignGroup,
  type SignItem,
} from './signs/signArt'
import { freshItem, itemNames, keptPlates, movedItem, nameOf, withoutPoint } from './signs/signEdit'
import { SignCanvas, type Chosen } from './signs/SignCanvas'
import { SignDrawing } from './signs/SignDrawing'
import { BlockFields, ItemFields } from './signs/SignFields'
import { freshSignId, sameDesign, signChanges, signProblems, takeSigns } from './signs/signDraft'
import { drawingOf } from './signs/signSvg'
import type { SignUse } from './signs/signUses'
import { saveSignsAtom, signsAtom, signUsesAtom } from './state/signs'
import { roadSignId, signForgePage } from './signs/roadSignNumber'
import { spotAddress } from './walk/address'

/** The catalogue comes with its own index, so only somebody who asks for it loads it. */
const RoadSignPicker = lazy(() => import('./signs/RoadSignPicker').then((m) => ({ default: m.RoadSignPicker })))
const groupIds = Object.keys(groups) as SignGroup[]
const added = ['text', 'rect', 'ellipse', 'line', 'shape', 'print'] as const satisfies readonly ItemType[]
const textFile = async (file: File) => {
  try {
    return JSON.parse(await file.text()) as unknown
  } catch {
    throw Error(file.name + ' is not a JSON file, so it cannot be read here.')
  }
}

/** The file of all drawings and its commands. Undefined until it is read. */
function useSignsFile(uses: readonly SignUse[] | undefined) {
  const { data: desk, error, retry } = useRead(signsAtom)
  const act = useAtomSet(signsAtom)
  const [result, save] = useOwnedRun(saveSignsAtom)
  const problems = useMemo(
    () => (desk ? signProblems(desk.designs, new Set(uses?.map(({ design }) => design))) : []),
    [desk, uses],
  )
  const changes = useMemo(() => (desk ? signChanges(desk.file, desk.designs) : []), [desk])
  const file: EditorFile | undefined = desk && {
    count: changes.length,
    canUndo: desk.steps.past.length > 0,
    canRedo: desk.steps.future.length > 0,
    undo: () => act('undo'),
    redo: () => act('redo'),
    discard: () => act({ edit: () => desk.file }),
    discarded: 'The signs go back to how the project has them.',
    blocked: problems.length > 0,
    save: () => save({ hash: desk.hash, designs: desk.designs }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatDesigns(desk.designs), 'sign-designs.json', 'application/json'),
    accept: '.json',
    take: async (picked) => {
      const read = readDesigns(await textFile(picked))
      act({ edit: (now) => takeSigns(now, read) })
      return `${plural(read.length, 'sign')} taken from ${picked.name}. Undo goes back.`
    },
    kept: desk.kept,
  }
  return { desk, file, act, problems, changes, error, retry }
}

/** Every sign of the campus in one place (docs/indoor-maps.md, "The signs"): see them all, and change their drawings. */
export default function SignsPage() {
  const [params, write] = useSearchParams()
  const uses = useRead(signUsesAtom)
  const signs = useSignsFile(uses.data)
  const { desk, file } = signs
  const [search, setSearch] = useState('')
  const [told, setTold] = useState<{ text: string; wrong?: true }>()
  const [picking, pick] = useState(false)
  const wanted = params.get('sign')
  const design = desk?.designs.find(({ id }) => id === wanted)
  const byDesign = useMemo(() => {
    const all = new Map<string, SignUse[]>()
    for (const use of uses.data ?? []) all.set(use.design, [...(all.get(use.design) ?? []), use])
    return all
  }, [uses.data])
  function open(id?: string) {
    const next = new URLSearchParams(params)
    if (id) next.set('sign', id)
    else next.delete('sign')
    write(next)
  }
  async function take(work: () => Promise<string | undefined>) {
    try {
      const text = await work()
      setTold(text ? { text } : undefined)
    } catch (error) {
      setTold({ text: error instanceof Error ? error.message : 'This file cannot be read here.', wrong: true })
    }
  }
  /** A sign of the catalogue: in place of the one that is open, or as one more. */
  function takeRoadSign({ name, from, items, ...rest }: Omit<SignDesign, 'id'>) {
    pick(false)
    if (design) {
      // It hangs where the one before it hung.
      const [was, now] = [design.items, items].map((list) =>
        designBounds({ ...design, post: undefined, blocks: undefined, items: list }),
      )
      const up = was.high - now.high
      const moved = items.map((item) => movedItem(item, 0, up))
      signs.act({ edit: (all) => all.map((one) => (one.id === design.id ? { ...one, from, items: moved } : one)) })
      setTold({ text: `${from} is in place of what was painted here. Undo goes back.` })
      return
    }
    const like = roadSignId(from!)
    const id = desk!.designs.some((one) => one.id === like) ? freshSignId(desk!.designs, like) : like
    signs.act({ edit: (all) => [...all, { id, name, from, ...rest, items }] })
    open(id)
  }
  /** Undo and the like work wherever the page has the focus, but a field keeps its own. */
  function keys(event: KeyboardEvent) {
    const typing = (event.target as HTMLElement).closest('input, textarea, select')
    if (typing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    event.preventDefault()
    if (event.shiftKey) file?.redo()
    else file?.undo()
  }
  if (!desk || !file)
    return (
      <div className="p-6">
        <ListState
          loading={!signs.error}
          loadingLabel="Opening the signs…"
          error={signs.error ? 'Load the page again to try once more.' : undefined}
          errorTitle="The signs could not be opened"
        />
      </div>
    )
  return (
    <div className="flex h-full min-h-0 flex-col bg-background" onKeyDown={keys}>
      <header className="flex flex-wrap items-center gap-2 border-b p-3">
        {design ? (
          <Button variant="outline" size="sm" onClick={() => open()}>
            <LayoutGrid /> All signs
          </Button>
        ) : (
          <Button variant="outline" size="sm" asChild>
            <Link to="?view=plan">
              <ArrowLeft /> Campus
            </Link>
          </Button>
        )}
        <h1 className="min-w-0 truncate text-base font-semibold">{design ? design.name : 'Campus signs'}</h1>
        {!design && (
          <SearchInput
            icon
            value={search}
            aria-label="Search the signs"
            placeholder="Name, place or words"
            onChange={(event) => setSearch(event.target.value)}
            onClear={() => setSearch('')}
            wrapperClassName="min-w-40 max-w-xs flex-1"
          />
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            title="Undo"
            aria-label="Undo"
            disabled={!file.canUndo}
            onClick={file.undo}
          >
            <Undo2 />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Redo"
            aria-label="Redo"
            disabled={!file.canRedo}
            onClick={file.redo}
          >
            <Redo2 />
          </Button>
          {(!design || design.group === 'road') && (
            <Button variant="outline" size="sm" onClick={() => pick(true)}>
              <TrafficCone /> {design ? 'Another road sign' : 'Add a road sign'}
            </Button>
          )}
          <FileButton
            label="Open a file of signs"
            accept={file.accept}
            onFiles={([picked]) => void take(() => file.take(picked))}
          >
            <FolderOpen /> Open
          </FileButton>
          <Button variant="outline" size="sm" onClick={file.download}>
            <Download /> Download
          </Button>
          {import.meta.env.DEV && (
            <Button size="sm" disabled={!file.count || file.blocked || file.saving} onClick={file.save}>
              <Save /> {file.saving ? 'Saving…' : 'Save to project'}
            </Button>
          )}
        </div>
      </header>
      {(told || (desk.both?.length ?? 0) > 0) && (
        <div className="space-y-2 border-b p-3">
          {told && <InlineAlert tone={told.wrong ? 'error' : 'info'}>{told.text}</InlineAlert>}
          {!!desk.both?.length && (
            <InlineAlert tone="warning" title="Changed here and in the project">
              <p>{desk.both.join(', ')}: yours are shown. Check them before you save.</p>
              <Button className="mt-2" size="sm" variant="outline" onClick={() => signs.act('accept')}>
                Go on with mine
              </Button>
            </InlineAlert>
          )}
        </div>
      )}
      {picking && (
        <Suspense fallback={null}>
          <RoadSignPicker into={design?.name} onTake={takeRoadSign} onClose={() => pick(false)} />
        </Suspense>
      )}
      {design ? (
        <SignEditor
          key={design.id}
          design={design}
          uses={byDesign.get(design.id)}
          signs={signs}
          file={file}
          open={open}
          take={take}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {wanted && <InlineAlert className="m-3">There is no sign “{wanted}”.</InlineAlert>}
          {(file.count > 0 || file.saved || file.failure) && (
            <div className="max-w-xl">
              <EditorChanges file={file}>
                <Problems problems={signs.problems} designs={desk.designs} open={open} />
              </EditorChanges>
            </div>
          )}
          <Gallery designs={desk.designs} file={desk.file} byDesign={byDesign} search={search} open={open} />
          {uses.error && (
            <InlineAlert tone="warning" className="m-3">
              Where the signs stand could not be read.
            </InlineAlert>
          )}
        </div>
      )}
    </div>
  )
}

function Problems({
  problems,
  designs,
  open,
}: {
  problems: { id: string; message: string }[]
  designs: readonly SignDesign[]
  open?: (id: string) => void
}) {
  if (!problems.length) return null
  return (
    <InlineAlert tone="warning" title="To put right before saving">
      <ul className="space-y-1">
        {problems.map(({ id, message }, i) => (
          <li key={i}>
            {open && (
              <button type="button" className="mr-1 font-medium underline underline-offset-4" onClick={() => open(id)}>
                {designs.find((d) => d.id === id)?.name ?? id}:
              </button>
            )}
            {message}
          </li>
        ))}
      </ul>
    </InlineAlert>
  )
}

const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ’']/g, '')
function Gallery({
  designs,
  file,
  byDesign,
  search,
  open,
}: {
  designs: readonly SignDesign[]
  file: readonly SignDesign[]
  byDesign: ReadonlyMap<string, SignUse[]>
  search: string
  open: (id: string) => void
}) {
  const asked = plain(useDeferredValue(search).trim())
  const found = useMemo(() => {
    const own = new Map(file.map((design) => [design.id, design]))
    return designs
      .filter((design) => {
        if (!asked) return true
        const words = design.items.map((item) => (item.type === 'text' ? item.text : ''))
        const places = (byDesign.get(design.id) ?? []).flatMap(({ name, of = '', says = [] }) => [name, of, ...says])
        return plain([design.name, design.from ?? '', ...words, ...places].join(' ')).includes(asked)
      })
      .map((design) => ({ design, changed: !sameDesign(own.get(design.id), design) }))
  }, [asked, byDesign, designs, file])
  if (!found.length) return <p className="p-6 text-sm text-muted-foreground">No sign has this name, place or words.</p>
  return groupIds.map((group) => {
    const here = found.filter(({ design }) => design.group === group)
    if (!here.length) return null
    return (
      <section key={group} className="p-3" aria-label={groups[group]}>
        <h2 className="mb-2 text-sm font-semibold">
          {groups[group]} <span className="font-normal text-muted-foreground">{here.length}</span>
        </h2>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3">
          {here.map(({ design, changed }) => {
            const places = byDesign.get(design.id)
            return (
              <li key={design.id}>
                <button
                  type="button"
                  onClick={() => open(design.id)}
                  className="flex h-full w-full flex-col overflow-hidden rounded-lg border text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <SignDrawing
                    design={design}
                    says={places?.find(({ says }) => says)?.says}
                    className="h-36 w-full bg-slate-300 p-2 dark:bg-slate-600"
                  />
                  <span className="space-y-0.5 p-2">
                    <span className="block text-sm leading-5">{design.name}</span>
                    <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                      {places ? plural(places.length, 'place') : 'Not on campus yet'}
                      {changed && <Badge variant="soft">Changed</Badge>}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    )
  })
}

/** One drawing: its shapes, the picture to pull at, and what the chosen one is. */
function SignEditor({
  design,
  uses = [],
  signs: { desk, act, problems },
  file,
  open,
  take,
}: {
  design: SignDesign
  uses?: SignUse[]
  signs: ReturnType<typeof useSignsFile>
  file: EditorFile
  open: (id?: string) => void
  take: (work: () => Promise<string | undefined>) => Promise<void>
}) {
  const [asked, choose] = useState<Chosen>()
  const own = uses.filter(({ says }) => says)
  const [shown, setShown] = useState<string>()
  const says = (own.find(({ key }) => key === shown) ?? own[0])?.says
  // An undo may have taken the chosen one away.
  const chosen =
    asked && ('item' in asked ? asked.item < design.items.length : asked.block < (design.blocks?.length ?? 0))
      ? asked
      : undefined
  const index = chosen && 'item' in chosen ? chosen.item : undefined
  const item = index === undefined ? undefined : design.items[index]
  const was = desk?.file.find(({ id }) => id === design.id)
  const change = (patch: Partial<SignDesign>, field?: string) =>
    act({
      edit: (all) => all.map((one) => (one.id === design.id ? { ...one, ...patch } : one)),
      field: field && `${field} ${design.id}`,
    })
  const setItem = (i: number, next: SignItem, field?: string) =>
    change({ items: design.items.map((one, k) => (k === i ? next : one)) }, field)
  function add(next: SignItem, at = design.items.length) {
    change({ items: design.items.toSpliced(at, 0, next) })
    choose({ item: at })
  }
  function remove(i: number) {
    change({ items: design.items.filter((_, k) => k !== i) })
    choose(undefined)
  }
  function order(from: number, to: number) {
    const items = [...design.items]
    items.splice(to, 0, ...items.splice(from, 1))
    change({ items })
    choose({ item: to })
  }
  function keys(event: KeyboardEvent) {
    if (!item || index === undefined) return
    const step = event.altKey ? 0.001 : event.shiftKey ? 0.1 : 0.01
    const ways: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    const way = ways[event.key]
    const point = chosen && 'item' in chosen ? chosen.point : undefined
    if (way) setItem(index, movedItem(item, ...way), 'nudge ' + index)
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (point && (item.type === 'shape' || item.type === 'line')) {
        setItem(index, withoutPoint(item, point))
        choose({ item: index })
      } else remove(index)
    } else if (event.key === 'Escape') choose(undefined)
    else if (event.key.toLowerCase() === 'd' && (event.metaKey || event.ctrlKey))
      add(movedItem(item, 0.02, -0.02), index + 1)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  function copy() {
    const id = freshSignId(desk!.designs, design.id)
    act({ edit: (all) => [...all, { ...design, id, name: design.name + ', copy' }] })
    open(id)
  }
  const { l, r, low, high } = designBounds({ ...design, blocks: design.items.length ? undefined : design.blocks }, says)
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(20rem,55vh)_auto] overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-1 lg:overflow-hidden">
      <div className="min-h-0 min-w-0">
        <SignCanvas
          design={design}
          says={says}
          chosen={chosen}
          onChoose={choose}
          onChange={setItem}
          onSettle={() => act('settle')}
          onKeyDown={keys}
        />
      </div>
      <div className="min-h-0 border-t lg:overflow-y-auto lg:border-l lg:border-t-0">
        <EditorChanges file={file}>
          <Problems problems={problems.filter(({ id }) => id === design.id)} designs={[design]} />
        </EditorChanges>
        <SidebarSection className="space-y-3">
          <SelectField
            label="Add"
            value=""
            placeholder="Words or a shape"
            onChange={(event) => {
              const type = added.find((t) => t === event.target.value)
              const light = design.items.find(({ type: t }) => t === 'text')?.fill
              if (type) add(freshItem(type, [(l + r) / 2, (low + high) / 2], r - l, light ?? '#eef0ee'))
            }}
          >
            {added.map((type) => (
              <option key={type} value={type}>
                {itemNames[type]}
              </option>
            ))}
          </SelectField>
          <ul className="max-h-56 overflow-y-auto rounded-md border" aria-label="Shapes, the top one first">
            {design.items
              .map((one, i) => ({ one, i }))
              .reverse()
              .map(({ one, i }) => (
                <ShapeRow key={'i' + i} fill={one.fill} on={index === i} onClick={() => choose({ item: i })}>
                  {nameOf(one)}
                </ShapeRow>
              ))}
            {design.blocks
              ?.map((one, i) => ({ one, i }))
              .reverse()
              .map(({ one, i }) => (
                <ShapeRow
                  key={'b' + i}
                  fill={one.fill}
                  on={!!chosen && 'block' in chosen && chosen.block === i}
                  onClick={() => choose({ block: i })}
                >
                  {one.name ?? 'Board or post'}
                </ShapeRow>
              ))}
          </ul>
        </SidebarSection>
        {item && index !== undefined && (
          <SidebarSection>
            <ItemFields
              key={index}
              design={design}
              item={item}
              index={index}
              onChange={(next, field) => setItem(index, next, field)}
              onOrder={(to) => order(index, to)}
              onCopy={() => add(movedItem(item, 0.02, -0.02), index + 1)}
              onRemove={() => remove(index)}
              onSettle={() => act('settle')}
            />
          </SidebarSection>
        )}
        {chosen && 'block' in chosen && design.blocks && (
          <SidebarSection>
            <BlockFields
              key={chosen.block}
              design={design}
              block={design.blocks[chosen.block]}
              onChange={(next) => change({ blocks: design.blocks!.map((one, k) => (k === chosen.block ? next : one)) })}
            />
          </SidebarSection>
        )}
        <SidebarSection title="About this sign" className="space-y-3">
          <FormField label="Name" error={design.name.trim() ? undefined : 'It needs a name.'}>
            <input
              className={FORM_INPUT_CLASS}
              value={design.name}
              onChange={(event) => change({ name: event.target.value }, 'name')}
              onBlur={() => act('settle')}
            />
          </FormField>
          <FormField label="Note" hint="What it was drawn from, and what of it is not certain.">
            <textarea
              rows={3}
              className={FORM_INPUT_CLASS}
              value={design.note ?? ''}
              onChange={(event) => change({ note: event.target.value || undefined }, 'note')}
              onBlur={() => act('settle')}
            />
          </FormField>
          {design.from && (
            <p className="text-xs leading-5 text-muted-foreground">
              Taken from British Columbia’s road sign{' '}
              <a
                href={signForgePage(design.from)}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                {design.from}
              </a>
              , in SignForge.
            </p>
          )}
          {(design.group === 'campus' || design.group === 'road') && (
            <SelectField
              label="Other side"
              hint="For a mark that is read from both sides."
              value={design.back ?? ''}
              onChange={(event) => change({ back: event.target.value || undefined })}
            >
              <option value="">The same</option>
              {(desk?.designs ?? [])
                .filter(({ id, group }) => id !== design.id && group === design.group)
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </SelectField>
          )}
          {own.length > 1 && (
            <SelectField
              label="Words shown"
              value={shown ?? own[0].key}
              onChange={(event) => setShown(event.target.value)}
            >
              {own.map(({ key, name }) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </SelectField>
          )}
          {(design.group === 'building' || design.group === 'indoors') && (
            <p className="text-xs leading-5 text-muted-foreground">
              A building has only its own materials, so on campus each colour becomes the closest of them.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}>
              <Copy /> Make a copy
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void take(async () => {
                  const { designSvg } = await import('./signs/signFile')
                  downloadText(designSvg(design, says), design.id + '.svg', 'image/svg+xml')
                  return undefined
                })
              }
            >
              <FileCode2 /> Download as SVG
            </Button>
            <FileButton
              label="Take the drawing from an SVG file"
              accept=".svg,image/svg+xml"
              onFiles={([picked]) =>
                void take(async () => {
                  const { readSvgShapes } = await import('./signs/svgShapes')
                  const { box } = drawingOf(design, says)
                  const items = keptPlates(design.items, readSvgShapes(await picked.text(), [box[0], box[1]]))
                  change({ items })
                  choose(undefined)
                  return `${plural(items.length, 'shape')} taken from ${picked.name}, in place of what was painted. Words are outlines now. Undo goes back.`
                })
              }
            >
              <Plus /> Take from an SVG
            </FileButton>
            {was && !sameDesign(was, design) && (
              <Button variant="outline" size="sm" onClick={() => change({ ...was })}>
                <Undo2 /> Back to the project’s
              </Button>
            )}
            {!uses.length && (
              <ConfirmRemoveButton
                label={'Delete ' + design.name}
                question="Delete this drawing?"
                detail="No sign on campus uses it."
                confirmLabel="Delete"
                onConfirm={() => {
                  act({ edit: (all) => all.filter(({ id }) => id !== design.id) })
                  open()
                }}
              >
                Delete
              </ConfirmRemoveButton>
            )}
          </div>
        </SidebarSection>
        <SidebarSection title={uses.length ? `Where it is: ${plural(uses.length, 'place')}` : 'Where it is'}>
          {uses.length ? (
            <ul className="space-y-2 text-sm">
              {uses.map(({ key, name, of, where, stand }) => (
                <li key={key} className="flex items-start gap-2">
                  <span className="min-w-0 flex-1">
                    {name}
                    <span className="block text-xs text-muted-foreground">{of ?? where}</span>
                  </span>
                  {stand && (
                    <Button variant="ghost" size="icon-sm" asChild>
                      <Link
                        to={`?view=walk&at=${spotAddress(stand)}`}
                        title="Stand in front of it"
                        aria-label={`Stand in front of ${name}`}
                      >
                        <PersonStanding />
                      </Link>
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs leading-5 text-muted-foreground">
              No sign has this drawing yet. Choose it for a sign in the campus editor, under Places.
            </p>
          )}
        </SidebarSection>
      </div>
    </div>
  )
}

function ShapeRow({
  fill,
  on,
  onClick,
  children,
}: {
  fill: string
  on: boolean
  onClick: () => void
  children: string
}) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        onClick={onClick}
        className={cn(
          'flex w-full items-center gap-2 px-2 py-1 text-left text-xs hover:bg-muted',
          on && 'bg-accent font-medium text-accent-foreground',
        )}
      >
        <span className="size-3 shrink-0 rounded-sm border" style={{ backgroundColor: fill }} />
        <span className="truncate">{children}</span>
      </button>
    </li>
  )
}
