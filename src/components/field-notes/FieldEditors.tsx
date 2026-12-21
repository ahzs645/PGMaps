import { InkControls, useInkEdit } from './InkEdit'
import { ScenePreview } from './ScenePreview'
import type { Rings } from '@/lib/fieldNotes/scene'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { PhotoMarkup } from '@/components/field-notes/PhotoMarkup'
import { palette, photoTools, maxStrokes, type Attachment, type Tool } from '@/lib/fieldNotes/markup'
import {
  answer,
  automatic,
  fillForm,
  type RelatedOption,
  type FormContext,
  visibleQuestion,
  answerText,
  formError,
  formKey,
  library,
  optionsFor,
  type FieldForm,
  type Submission,
} from '@/lib/fieldNotes/forms'
export const field = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground'
export function PhotoEditor({
  photo,
  polygons = [],
  scene,
  match,
  centre,
  onLocate,
  update,
  remove,
}: {
  centre?: import('@/lib/geo/mapSketch').LngLat
  match?: import('./matchTypes').Match
  scene?: import('@/lib/fieldNotes/scene').Scene
  onLocate?: (p: import('@/lib/geo/mapSketch').LngLat) => void
  polygons?: Rings
  photo: Attachment<'image'>
  update: (next: Attachment<'image'>) => void
  remove: () => void
}) {
  const [tool, pick] = useState<Tool>('Pen')
  const [text, write] = useState('')
  const [color, paint] = useState(palette[0].value)
  const ink = photo.ink ?? []
  const edit = useInkEdit(ink, (next) => update({ ...photo, ink: next }))
  return (
    <div className="space-y-2 rounded-lg border p-2">
      <div className="grid grid-cols-2 gap-2">
        <AppSelect
          triggerAriaLabel="Markup tool"
          value={tool}
          options={photoTools.map((v) => ({ value: v, label: v }))}
          onValueChange={(v) => pick(v as Tool)}
        />
        {tool !== 'Edit' && (
          <AppSelect triggerAriaLabel="Ink colour" value={color} options={palette} onValueChange={paint} />
        )}
      </div>
      {tool === 'Text' && (
        <input
          aria-label="Photo text"
          className={field}
          value={text}
          maxLength={100}
          placeholder="Type, then click the photo"
          onChange={(e) => write(e.target.value)}
        />
      )}
      <PhotoMarkup
        edit={tool === 'Edit' ? edit : undefined}
        tool={tool}
        color={color}
        text={text}
        image={photo.image}
        ink={ink}
        height={208}
        onStroke={(m) => update({ ...photo, ink: [...ink, m] })}
      />
      {tool === 'Edit' && <InkControls edit={edit} />}
      <div className="flex justify-between gap-2">
        {tool !== 'Edit' && (
          <Button
            variant="outline"
            size="xs"
            disabled={!ink.length}
            onClick={() => update({ ...photo, ink: ink.slice(0, -1) })}
          >
            Undo stroke
          </Button>
        )}
        <ConfirmRemoveButton label="Remove photo" question="Remove the photo, caption and drawing?" onConfirm={remove}>
          Remove photo
        </ConfirmRemoveButton>
      </div>
      <input
        aria-label="Photo caption"
        className={field}
        maxLength={1000}
        placeholder="Photo caption"
        value={photo.caption ?? ''}
        onChange={(e) => update({ ...photo, caption: e.target.value })}
      />
      <ScenePreview
        polygons={polygons}
        image={photo.image}
        resource={scene}
        match={match}
        centre={centre}
        onLocate={onLocate}
        saved={photo.alignment}
        capture={photo.capture}
        onSave={(alignment) => update({ ...photo, alignment })}
      />
      {photo.alignment && <span className="text-xs">Alignment · {photo.alignment.bearing.toFixed(1)}°</span>}
      {ink.length === maxStrokes && <p>Undo a stroke to draw again.</p>}
    </div>
  )
}
export function AnswerForm({
  forms,
  preview = false,
  records = [],
  context,
  s: input,
  change,
}: {
  records?: RelatedOption[]
  context?: FormContext
  preview?: boolean
  forms: FieldForm[]
  s?: Submission
  change: (v?: Submission) => void
}) {
  const s = input ? fillForm(input, context) : undefined
  const all = library(forms, s?.form)
  const error = formError(s)
  return (
    <div className="space-y-2">
      {!preview && (
        <>
          <p>Field form</p>
          <AppSelect
            triggerAriaLabel="Field form"
            value={s ? formKey(s.form) : '-'}
            options={[
              { value: '-', label: 'No form' },
              ...all.map((f) => ({ value: formKey(f), label: f.title + ' · v' + f.version })),
            ]}
            onValueChange={(v) => {
              if (s && v === formKey(s.form)) return
              const form = all.find((f) => formKey(f) === v)
              if (s && Object.keys(s.answers).length && !window.confirm('Switch forms and clear the current answers?'))
                return
              change(form ? fillForm({ form, answers: {} }, context) : undefined)
            }}
          />
        </>
      )}
      <div className="@container">
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,18rem),1fr))' }}>
          {s?.form.fields
            .filter((q) => visibleQuestion(s, q))
            .map((q) => {
              const values = optionsFor(q)
              const label = q.label + (q.required ? ' *' : '')
              const value = answerText(s, q)
              const update = (v: string) => change(answer(s, q, v))
              return (
                <div key={formKey(s.form) + q.id} className="min-w-0 space-y-1 break-words">
                  <p>{label}</p>
                  {automatic(q) ? (
                    <p className="text-muted-foreground">
                      {value ||
                        (q.type === 'accuracy'
                          ? 'No GPS accuracy'
                          : q.type === 'calculated'
                            ? q.formula + ' · waiting for valid inputs'
                            : 'Unavailable')}
                    </p>
                  ) : q.type === 'related' ? (
                    <AppSelect
                      triggerAriaLabel={label}
                      value={value ? 'v' + value : '-'}
                      options={[
                        { value: '-', label: 'Choose a record…' },
                        ...(value && !records.some((r) => r.value === value)
                          ? [{ value: 'v' + value, label: 'Missing record · ' + value }]
                          : []),
                        ...records.map((r) => ({ ...r, value: 'v' + r.value })),
                      ]}
                      onValueChange={(v) => update(v.slice(1))}
                    />
                  ) : values ? (
                    <AppSelect
                      triggerAriaLabel={label}
                      value={value ? 'v' + value : '-'}
                      options={[{ value: '-', label: 'Choose…' }, ...values.map((v) => ({ value: 'v' + v, label: v }))]}
                      onValueChange={(v) => update(v.slice(1))}
                    />
                  ) : (
                    <input
                      aria-label={label}
                      className={field}
                      defaultValue={value}
                      type={q.type === 'date' ? 'date' : 'text'}
                      maxLength={1000}
                      inputMode={q.type === 'number' ? 'decimal' : 'text'}
                      onChange={(e) => update(e.target.value)}
                    />
                  )}
                </div>
              )
            })}
        </div>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}
