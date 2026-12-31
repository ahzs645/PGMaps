import { useState } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { ArrowLeft, Plus, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import { EditorChanges, type EditorFile } from './EditorChanges'
import { LogoCrop } from './LogoCrop.tsx'
import { carriedBox } from './logoCrop'
import { isOval, pinSize, pinWithin } from './logoPins'
import { dropLogo, freshLogoName, logoProblems, logoWords, renameLogo, type LogoEdit } from './logoDraft'
import { cropPicture, PICTURE_FILES, pictureBox, pictureUrl, readPicture } from './logoPictures'
import {
  smallSizes,
  svgBox,
  type Box,
  type LogoRecord,
  type LogoSize,
  type SizeMade,
  type SmallSize,
} from './logoSizes'
import { ownLogoUrl } from './placeLogos'
import { editorRunAtom } from './state/editorView'
import { logoOpenAtom, logosAtom, projectPictureAtom, projectPictureIdle, type LogoEditing } from './state/logos'
import { logoNamesAtom, useLogoUrl } from './state/logoPictures'
import { organizationPreviewAtom } from './state/review'
import { placesAtom } from './state/places'
import { automatic, logoChange, madeNow, newLogo } from './useLogoFile'

const sizeNames: Record<LogoSize, { label: string; note: string }> = {
  page: { label: 'Whole logo', note: 'On an office’s own page' },
  lists: { label: 'Lists', note: 'Search, room cards and the directory' },
  map: { label: 'Map', note: 'The badge outdoors, and above a room' },
}
const choices = {
  lists: [
    { value: 'auto', label: 'Automatic' },
    { value: 'crop', label: 'Part of it' },
    { value: 'own', label: 'Own picture' },
  ],
  map: [
    { value: 'auto', label: 'As in lists' },
    { value: 'crop', label: 'Part of it' },
    { value: 'own', label: 'Own picture' },
  ],
} as const satisfies Record<SmallSize, readonly { value: SizeMade['how']; label: string }[]>

const madeText = (made: Required<LogoRecord>) =>
  smallSizes
    .map(
      (size) =>
        sizeNames[size].label + ': ' + choices[size].find((c) => c.value === made[size].how)!.label.toLowerCase(),
    )
    .join(' · ')
const message = (error: unknown) => (error instanceof Error ? error.message : 'The picture could not be used.')

/** A logo as it is shown at one size. `box` is a part of the whole that is still being chosen. */
function Shown({
  name,
  url,
  size,
  crop,
}: {
  name: string
  url?: string
  size: LogoSize
  crop?: { whole: Box; box: Box }
}) {
  const map = size === 'map'
  const box = crop?.box
  const longest = box && Math.max(box[2], box[3])
  const oval = size !== 'page' && isOval(name)
  return (
    <span
      className={cn(
        'grid shrink-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden bg-white',
        size === 'page'
          ? 'h-16 w-36 rounded border p-1'
          : map
            ? oval
              ? 'rounded-[50%] border-2'
              : 'size-9 rounded-full border-2 p-0.5'
            : oval
              ? 'rounded-[50%]'
              : 'size-8 rounded border',
      )}
      style={oval ? (map ? pinSize(name, 36) : pinWithin(name, 32)) : undefined}
    >
      {url && box ? (
        <span
          className="relative block overflow-hidden"
          style={{ width: (100 * box[2]) / longest! + '%', height: (100 * box[3]) / longest! + '%' }}
        >
          <img
            src={url}
            alt=""
            className="absolute max-w-none"
            style={{
              left: (100 * (crop.whole[0] - box[0])) / box[2] + '%',
              top: (100 * (crop.whole[1] - box[1])) / box[3] + '%',
              width: (100 * crop.whole[2]) / box[2] + '%',
              height: (100 * crop.whole[3]) / box[3] + '%',
            }}
          />
        </span>
      ) : (
        url && (
          <img
            src={url}
            alt=""
            className={cn('size-full object-contain', map && (oval ? 'rounded-[50%]' : 'rounded-full'))}
          />
        )
      )}
    </span>
  )
}

/** The logos of the map: each one's picture, and how it looks where there is less room. */
export default function LogosEditor({ file }: { file?: EditorFile }) {
  const { data: desk, error, retry } = useRead(logosAtom)
  const [open, setOpen] = useAtom(logoOpenAtom)
  const names = useAtomValue(logoNamesAtom)
  const act = useAtomSet(logosAtom)
  if (!desk || !file)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The logos could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the logos…" />
    )
  const wrong = logoProblems(desk.draft)
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <EditorChanges file={file}>
        {wrong.length > 0 && (
          <InlineAlert tone="warning" title="To fix first">
            <ul>
              {wrong.map(({ name, message: text }) => (
                <li key={name + text}>
                  <TextButton onClick={() => setOpen(name)}>{logoWords(name)}</TextButton>: {text}
                </li>
              ))}
            </ul>
          </InlineAlert>
        )}
      </EditorChanges>
      {open && names.includes(open) ? <OneLogo key={open} name={open} desk={desk} /> : <AllLogos desk={desk} />}
    </div>
  )
}

function AllLogos({ desk }: { desk: LogoEditing }) {
  const names = useAtomValue(logoNamesAtom)
  const urlOf = useLogoUrl()
  const setOpen = useAtomSet(logoOpenAtom)
  const act = useAtomSet(logosAtom)
  const titleOf = useLogoTitle()
  const runner = useAtomValue(editorRunAtom)
  const [failure, setFailure] = useState<string>()
  const add = async (file: File) => {
    try {
      const { name, note, next } = await newLogo(file, desk)
      if (note) runner?.say({ text: note })
      act({ edit: () => next })
      setOpen(name)
    } catch (error) {
      setFailure(message(error))
    }
  }
  return (
    <SidebarSection title={'Logos · ' + names.length}>
      <div className="space-y-2">
        <FileButton label="Add a logo" accept={PICTURE_FILES} onFiles={([file]) => void add(file)}>
          <Plus /> Add a logo
        </FileButton>
        {failure && <InlineAlert tone="error">{failure}</InlineAlert>}
        <div className="-mx-3">
          {names.map((name) => (
            <ResultRow
              key={name}
              leading={
                <span className="flex items-center gap-1.5">
                  <Shown name={name} url={urlOf(name, 'lists')} size="lists" />
                  <Shown name={name} url={urlOf(name, 'map')} size="map" />
                </span>
              }
              title={titleOf(name)}
              subtitle={madeText(madeNow(desk, name))}
              meta={desk.draft[name] ? (desk.draft[name].added ? 'New' : 'Changed') : undefined}
              onClick={() => setOpen(name)}
            />
          ))}
        </div>
      </div>
    </SidebarSection>
  )
}

function OneLogo({ name, desk }: { name: string; desk: LogoEditing }) {
  const names = useAtomValue(logoNamesAtom)
  const setOpen = useAtomSet(logoOpenAtom)
  const act = useAtomSet(logosAtom)
  const titleOf = useLogoTitle()
  const [told, setTold] = useState<{ text: string; error?: boolean }>()
  const [natural, setNatural] = useState<Box>()
  const edit: LogoEdit | undefined = desk.draft[name]
  const kept = edit?.files.page ?? desk.done[name]?.files.page ?? undefined
  const own = kept ? undefined : ownLogoUrl(name, 'page')
  const { data: read, error } = useRead(own ? projectPictureAtom(own) : projectPictureIdle)
  const picture = kept ?? read
  const whole = picture?.type === 'svg' ? svgBox(picture.data) : natural
  const url = picture && pictureUrl(picture)
  const made = madeNow(desk, name)
  const change = logoChange(desk, name)
  const source = edit?.source ?? desk.sources[name] ?? ''
  /** Pictures take a moment. What goes wrong is said here. */
  const work = (task: () => Promise<string | undefined | void>) => {
    setTold(undefined)
    void task().then(
      (text) => text && setTold({ text }),
      (failed) => setTold({ text: message(failed), error: true }),
    )
  }
  const replace = (file: File) =>
    work(async () => {
      const { picture: next, note } = await readPicture(file)
      const box = await pictureBox(next)
      const now: { made: LogoRecord; files: LogoEdit['files'] } = { made: {}, files: { page: next } }
      for (const size of smallSizes) {
        const was = made[size]
        if (was.how === 'crop' && whole) {
          const moved = carriedBox(was.box, whole, box)
          now.made[size] = { how: 'crop', box: moved }
          now.files[size] = await cropPicture(next, moved)
        } else if (was.how === 'auto' && size === 'lists') {
          const found = await automatic(next)
          Object.assign(now.made, found.made)
          Object.assign(now.files, found.files)
        }
      }
      act(change(now))
      return note
    })
  const rename = (text: string) => {
    const next = freshLogoName(
      text,
      names.filter((other) => other !== name),
    )
    if (next === name) return
    act({ edit: (now) => renameLogo(now, name, next) })
    setOpen(next)
  }
  return (
    <>
      <SidebarSection>
        <div className="flex items-center gap-1">
          <Button size="xs" variant="ghost" className="-ml-2" onClick={() => setOpen(undefined)}>
            <ArrowLeft /> All logos
          </Button>
          {edit && (
            <Button
              size="xs"
              variant="ghost"
              className="ml-auto"
              onClick={() => {
                if (edit.added) setOpen(undefined)
                act({ edit: (now) => dropLogo(now, name) })
              }}
            >
              {edit.added ? <Trash2 /> : <Undo2 />} {edit.added ? 'Remove' : 'Put back'}
            </Button>
          )}
        </div>
        <h3 className="text-base font-semibold">{titleOf(name)}</h3>
        <UsedBy name={name} />
        {told && <InlineAlert tone={told.error ? 'error' : 'info'}>{told.text}</InlineAlert>}
        {error && !picture && <InlineAlert tone="error">The picture could not be opened.</InlineAlert>}
      </SidebarSection>
      <SidebarSection title={sizeNames.page.label}>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">{sizeNames.page.note}</p>
          <div className="flex items-center gap-3">
            <Shown name={name} url={url} size="page" />
            <FileButton
              size="xs"
              label={'New picture for ' + logoWords(name)}
              accept={PICTURE_FILES}
              onFiles={([file]) => replace(file)}
            >
              Replace
            </FileButton>
            {picture && picture.type !== 'svg' && (
              <img
                src={url}
                alt=""
                className="hidden"
                onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
                  setNatural([0, 0, naturalWidth, naturalHeight])
                }
              />
            )}
          </div>
          {edit?.added && (
            <FormField label="Name" hint="What it is called in the lists of logos and as a file.">
              <input className={FORM_INPUT_CLASS} defaultValue={name} onBlur={(e) => rename(e.target.value)} />
            </FormField>
          )}
          <FormField label="Where it comes from" hint="A web address, or who sent it.">
            <input
              className={FORM_INPUT_CLASS}
              value={source}
              onChange={(e) => act(change({ source: e.target.value }, 'source ' + name))}
            />
          </FormField>
        </div>
      </SidebarSection>
      {picture &&
        whole &&
        smallSizes.map((size) => (
          <SmallLogo
            key={size}
            size={size}
            made={made[size]}
            whole={whole}
            wholeUrl={pictureUrl(picture)}
            name={name}
            onHow={(how, file) =>
              work(async () => {
                if (how === 'own') {
                  const { picture: next, note } = await readPicture(file!)
                  act(change({ made: { [size]: { how } }, files: { [size]: next } }))
                  return note
                }
                if (how === 'auto') {
                  if (size === 'lists') act(change(await automatic(picture)))
                  else act(change({ made: { map: { how } }, files: { map: null } }))
                  return
                }
                const start =
                  (made[size].how !== 'own' && made[size].box) || (made.lists.how !== 'own' && made.lists.box)
                const box = start || whole
                act(change({ made: { [size]: { how, box } }, files: { [size]: await cropPicture(picture, box) } }))
              })
            }
            onBox={(box, field) =>
              work(async () => {
                const next = await cropPicture(picture, box)
                act(
                  change(
                    { made: { [size]: { how: 'crop', box } }, files: { [size]: next } },
                    field && [field, size, name].join(' '),
                  ),
                )
              })
            }
          />
        ))}
      <Others name={name} />
    </>
  )
}

function SmallLogo({
  size,
  made,
  name,
  whole,
  wholeUrl,
  onHow,
  onBox,
}: {
  size: SmallSize
  made: SizeMade
  name: string
  whole: Box
  wholeUrl: string
  onHow: (how: SizeMade['how'], file?: File) => void
  onBox: (box: Box, field?: string) => void
}) {
  const url = useLogoUrl()(name, size)
  const [draw, setDraw] = useState<Box>()
  const [asking, setAsking] = useState(false)
  const { label, note } = sizeNames[size]
  const box = made.how === 'crop' ? (draw ?? made.box) : undefined
  const crop = box && { whole, box }
  return (
    <SidebarSection title={label}>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <Shown name={name} url={crop ? wholeUrl : url} size={size} crop={crop} />
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
        <SegmentedControl
          size="sm"
          label={'Picture for ' + label.toLowerCase()}
          value={asking ? 'own' : made.how}
          onChange={(how: SizeMade['how']) => {
            // Its picture comes first. Until then it stays as it is.
            setAsking(how === 'own' && made.how !== 'own')
            if (how !== 'own' && how !== made.how) onHow(how)
          }}
          options={[...choices[size]]}
        />
        {made.how === 'auto' && !asking && size === 'lists' && (
          <p className="text-xs text-muted-foreground">
            {made.box
              ? 'Its symbol was found, without the words.'
              : 'No symbol stands apart from the words, so all of it is shown.'}
          </p>
        )}
        {(asking || made.how === 'own') && (
          <FileButton
            size="xs"
            label={'Picture for ' + label.toLowerCase()}
            accept={PICTURE_FILES}
            onFiles={([file]) => {
              setAsking(false)
              onHow('own', file)
            }}
          >
            {asking ? 'Choose a picture' : 'Replace'}
          </FileButton>
        )}
        {box && !asking && (
          <LogoCrop
            url={wholeUrl}
            whole={whole}
            box={box}
            onDraw={setDraw}
            onChange={(next, field) => {
              setDraw(undefined)
              onBox(next, field)
            }}
          />
        )}
      </div>
    </SidebarSection>
  )
}

/** The names of the offices and places that show a logo. Undefined until they are read. */
function useLogoUsers() {
  const { data: offices } = useRead(organizationPreviewAtom)
  const { data: places } = useRead(placesAtom)
  if (!offices || !places) return undefined
  return (name: string) => [
    ...offices.offices.groups.filter(({ logo }) => logo === name).map((group) => group.name),
    ...places.marks.filter(({ logo }) => logo === name).map((mark) => mark.name),
  ]
}
/** What a logo is called here: the name of the one thing that shows it, or its own. */
function useLogoTitle() {
  const users = useLogoUsers()
  return (name: string) => {
    const all = users?.(name) ?? []
    return all.length === 1 ? all[0] : logoWords(name)
  }
}

/** Who shows it. */
function UsedBy({ name }: { name: string }) {
  const users = useLogoUsers()?.(name)
  if (!users) return null
  return (
    <p className="text-xs text-muted-foreground">
      {users.length
        ? 'Used by ' + users.join(', ')
        : 'Nothing uses it yet. Choose it for an office in Offices, or a place in Places.'}
    </p>
  )
}

/** Every logo at one size, to see that they go together. */
function Others({ name }: { name: string }) {
  const names = useAtomValue(logoNamesAtom)
  const setOpen = useAtomSet(logoOpenAtom)
  const urlOf = useLogoUrl()
  const titleOf = useLogoTitle()
  const [size, setSize] = useState<SmallSize>('lists')
  return (
    <SidebarSection title="Beside the others">
      <div className="space-y-3">
        <SegmentedControl
          size="sm"
          label="Size to compare"
          value={size}
          onChange={setSize}
          options={smallSizes.map((value) => ({ value, label: sizeNames[value].label }))}
        />
        <div className="flex flex-wrap gap-2">
          {names.map((other) => (
            <button
              key={other}
              type="button"
              aria-label={titleOf(other)}
              aria-current={other === name || undefined}
              title={titleOf(other)}
              className={cn(
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                size === 'map' || isOval(other) ? 'rounded-[50%]' : 'rounded',
                other === name && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
              )}
              onClick={() => setOpen(other)}
            >
              <Shown name={other} url={urlOf(other, size)} size={size} />
            </button>
          ))}
        </div>
      </div>
    </SidebarSection>
  )
}
