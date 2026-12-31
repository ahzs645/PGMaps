import { useRef, useState } from 'react'
import { LOGO_FILE_ACCEPT, LOGO_FILE_TYPES_TEXT, readLogoFile } from '@/branding/logoFile'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { FileButton } from '@/components/ui/file-button'
import { CheckboxField, FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { INSIDE } from './messages'
import type { Point } from './pen'
import { MAX_LABEL, MAX_MARKS, MAX_POINTS, openSignDraft, signDraft } from './signDraft'
import { markName, TRAILS, type SignEdits, type SignMark, type TrailKind } from './signEdits'
import { SignPreview } from './SignPreview'
import { PLACES, SERVICES, type PlaceKind, type Service } from './signSymbols'
import type { Poster } from './usePoster'

const tools = [
  { value: 'place', label: 'Place' },
  { value: 'callout', label: 'Callout' },
  { value: 'trail', label: 'Trail' },
] as const

/** An uncommitted copy, including when the editor is cancelled with Escape or the close button. */
export default function SignEditor({
  hillId,
  original,
  edits,
  onClose,
  onApply,
}: {
  hillId: string
  original: Poster
  edits: SignEdits | null
  onClose: () => void
  onApply: (edits: SignEdits | null) => void
}) {
  const [marks, setMarks] = useState(edits?.marks ?? [])
  const [logo, setLogo] = useState(edits?.logo ?? null)
  const [reading, setReading] = useState(false)
  const [changed, setChanged] = useState(false)
  const [failed, setFailed] = useState(false)
  const [tool, setTool] = useState<SignMark['type']>('place')
  const [place, setPlace] = useState<PlaceKind>('parking')
  const [services, setServices] = useState<Service[]>([])
  const [trail, setTrail] = useState<TrailKind>('unrated')
  const [label, setLabel] = useState('')
  const [path, setPath] = useState<Point[]>([])
  const [revising, setRevising] = useState<SignMark | null>(null)
  const unfinished = !!revising || !!path.length
  const nameInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const text = label.trim()
  const drawing = tool === 'trail'
  const pointing = tool === 'callout'
  const needsName = drawing ? trail !== 'proposed' : pointing || place === 'label'

  const upload = async ([file]: File[], draft = false) => {
    setReading(true)
    setError(null)
    try {
      if (draft) {
        if (file.size > 4_000_000) throw Error('Choose a sign draft under 4 MB.')
        const next = openSignDraft(JSON.parse(await file.text()), hillId, original.picture)
        if (next.logo) {
          const image = new Image()
          image.src = next.logo.dataUrl
          await image.decode()
          if (image.naturalWidth !== next.logo.width || image.naturalHeight !== next.logo.height)
            throw Error('The saved logo has the wrong size.')
        }
        setLogo(next.logo)
        setMarks(next.marks)
        setServices([])
        setLabel('')
        setChanged(next.changed)
      } else {
        setLogo(await readLogoFile(file))
      }
    } catch (cause) {
      setError(
        cause instanceof Error && !(cause instanceof SyntaxError) ? cause.message : 'The file could not be read.',
      )
    }
    setReading(false)
  }
  const edit = (mark: SignMark) => {
    setRevising(mark)
    setTool(mark.type)
    setLabel(mark.label)
    if (mark.type === 'trail') {
      setTrail(mark.kind)
      setPath(mark.path)
    } else if (mark.type === 'callout') {
      setPath([mark.at, mark.centre])
      setServices(mark.services)
    } else setPlace(mark.kind)
    setError(null)
    nameInput.current?.focus()
  }
  const finish = (mark?: SignMark) => {
    if (mark) setMarks(revising ? marks.map((m) => (m === revising ? mark : m)) : [...marks, mark])
    setRevising(null)
    setPath([])
    setServices([])
    setLabel('')
    setError(null)
  }
  const add = (at: Point) => {
    setError(null)
    if (reading) return
    const [x, y] = at
    if (x < INSIDE.min || x > INSIDE.right || y < INSIDE.min || y > INSIDE.bottom)
      return setError('Choose a point inside the frame, above the credits.')
    if (!revising && marks.length >= MAX_MARKS) return setError(`A sign can have up to ${MAX_MARKS} additions.`)
    if (pointing) {
      setPath(path.length ? [path[0], at] : [at])
    } else if (drawing) {
      if (path.length >= MAX_POINTS) return setError(`Finish this trail after ${MAX_POINTS} points.`)
      const last = path.at(-1)
      if (!last || Math.hypot(last[0] - at[0], last[1] - at[1]) >= 4) setPath([...path, at])
    } else if (needsName && !text) setError('Enter the label first.')
    else finish({ type: 'place', kind: place, at, label: text })
  }
  return (
    <DialogShell
      title="Edit sign"
      subtitle="Changes apply to this view and its exports. Download a draft to keep them after leaving the trail map."
      size="xl"
      expandable
      className="h-[90dvh]"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={failed || reading || unfinished}
            onClick={() => onApply(logo || marks.length ? { logo, marks } : null)}
          >
            Apply changes
          </Button>
        </div>
      }
    >
      <div className="grid h-full gap-4 text-xs md:grid-cols-[minmax(0,1fr)_15rem]">
        <SignPreview
          original={original}
          logo={logo}
          marks={marks}
          revising={revising}
          path={path}
          onPlace={add}
          onFailure={setFailed}
        />
        <div className="min-h-0 space-y-3 md:overflow-y-auto md:pr-1">
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <FileButton label="Sign logo" size="xs" accept={LOGO_FILE_ACCEPT} onFiles={upload} disabled={reading}>
                {logo ? 'Change logo' : 'Add logo'}
              </FileButton>
              {logo && (
                <Button size="xs" variant="outline" disabled={reading} onClick={() => setLogo(null)}>
                  Remove logo
                </Button>
              )}
            </div>
            <p className="break-words text-muted-foreground">
              {logo ? logo.name : `${LOGO_FILE_TYPES_TEXT}. Replaces the mountain title.`}
            </p>
          </div>
          <SegmentedControl
            label="Add to sign"
            options={tools}
            value={tool}
            onChange={(next) => {
              if (next !== tool && unfinished) return setError('Finish or discard the current edit first.')
              setTool(next)
              setError(null)
            }}
          />
          {revising && <p className="break-words font-medium">Editing {markName(revising)}</p>}
          {drawing ? (
            <SelectField label="Trail type" value={trail} onChange={(e) => setTrail(e.target.value as TrailKind)}>
              {TRAILS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          ) : pointing ? null : (
            <SelectField label="Place type" value={place} onChange={(e) => setPlace(e.target.value as PlaceKind)}>
              {PLACES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          )}
          <FormField label={needsName ? 'Name' : 'Name (optional)'} htmlFor="sign-mark-name">
            <input
              ref={nameInput}
              id="sign-mark-name"
              className={FORM_INPUT_CLASS}
              maxLength={MAX_LABEL}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </FormField>
          <p className="text-muted-foreground">
            {pointing
              ? path.length === 0
                ? 'Click the building or feature on the sign.'
                : path.length === 1
                  ? 'Click where its label and symbols should go.'
                  : 'Click again to move the label. Undo both points to change the building.'
              : drawing
                ? 'Mark two or more points on the sign, then finish the trail.'
                : revising
                  ? 'Click to move this place or update it at the same spot.'
                  : place === 'label'
                    ? 'Enter a name and click the sign to place it.'
                    : 'Click the sign to add a symbol. Its meaning appears in the legend.'}
          </p>
          {pointing && (
            <fieldset>
              <legend className="mb-2 text-muted-foreground">Services (optional)</legend>
              <div className="grid grid-cols-2 gap-2">
                {SERVICES.map(({ value, label }) => (
                  <CheckboxField
                    key={value}
                    label={label}
                    checked={services.includes(value)}
                    onCheckedChange={(checked) =>
                      setServices((current) =>
                        checked ? [...current, value] : current.filter((item) => item !== value),
                      )
                    }
                  />
                ))}
              </div>
            </fieldset>
          )}
          {(drawing || pointing || revising) && (
            <div className="flex flex-wrap gap-2">
              {(drawing || pointing) && (
                <Button size="xs" variant="outline" disabled={!path.length} onClick={() => setPath(path.slice(0, -1))}>
                  Undo point
                </Button>
              )}
              {pointing && (
                <Button
                  size="xs"
                  disabled={path.length !== 2 || !text}
                  onClick={() => finish({ type: 'callout', at: path[0], centre: path[1], label: text, services })}
                >
                  {revising ? 'Update callout' : 'Add callout'}
                </Button>
              )}
              {drawing && (
                <Button
                  size="xs"
                  disabled={path.length < 2 || (needsName && !text)}
                  onClick={() => finish({ type: 'trail', kind: trail, path, label: text })}
                >
                  {revising ? 'Update trail' : 'Finish trail'}
                </Button>
              )}
              {revising?.type === 'place' && (
                <Button size="xs" disabled={needsName && !text} onClick={() => add(revising.at)}>
                  Update place
                </Button>
              )}
              {unfinished && (
                <Button size="xs" variant="ghost" onClick={() => finish()}>
                  Discard edit
                </Button>
              )}
            </div>
          )}
          <div className="space-y-1.5 border-t pt-3">
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="xs"
                variant="outline"
                disabled={failed || reading || unfinished || (!logo && !marks.length)}
                onClick={() =>
                  downloadText(
                    signDraft(hillId, original.picture, { marks, logo }),
                    `${hillId}-trail-sign.json`,
                    'application/json',
                  )
                }
              >
                Download draft
              </Button>
              <FileButton
                label="Sign draft"
                size="xs"
                accept="application/json,.json"
                onFiles={(files) => upload(files, true)}
                disabled={reading || unfinished}
              >
                Open draft
              </FileButton>
            </div>
            <p className="text-muted-foreground">
              A draft saves your additions and logo in a local JSON file. Opening one replaces them in this preview.
            </p>
          </div>
          {changed && (
            <InlineAlert tone="warning">
              The hill drawing has changed. Check the placement of your additions.
            </InlineAlert>
          )}
          {failed && (
            <InlineAlert tone="error">The preview could not be drawn. Check the logo or try again.</InlineAlert>
          )}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}
          {!!marks.length && (
            <div className="space-y-1.5 border-t pt-2">
              <p className="font-medium">Your additions ({marks.length})</p>
              {marks.map((mark, i) => (
                <div className="flex items-center justify-between gap-1" key={i}>
                  <span className="min-w-0 flex-1 break-words">{markName(mark)}</span>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`Edit ${markName(mark)}`}
                    disabled={reading || unfinished}
                    onClick={() => edit(mark)}
                  >
                    Edit
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`Remove ${markName(mark)}`}
                    disabled={reading || unfinished}
                    onClick={() => setMarks(marks.filter((_, j) => i !== j))}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DialogShell>
  )
}
