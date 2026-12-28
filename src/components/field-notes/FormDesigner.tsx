import { useRef, useState } from 'react'
import { ArrowUp, ArrowDown, GripVertical, RotateCw } from 'lucide-react'
import { DialogShell } from '@/components/ui/dialog-shell'
import { Button } from '@/components/ui/button'
import { AppSelect } from '@/components/ui/select'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { useElementSize } from '@/hooks/useElementSize'
import { typeLabel, types, sheetHelp, type FieldForm, type Submission } from '@/lib/fieldNotes/forms'
import {
  addQuestion,
  buildForm,
  conditions,
  changeQuestion,
  editQuestions,
  moveQuestion,
  questions,
  type FormDraft,
  type Item,
} from '@/lib/fieldNotes/designer'
import { AnswerForm, field } from './FieldEditors'

const devices = [
  { label: 'Responsive', w: 0, h: 0 },
  { label: 'Small phone', w: 320, h: 568 },
  { label: 'iPhone', w: 393, h: 852 },
  { label: 'Android', w: 412, h: 915 },
  { label: 'Tablet', w: 768, h: 1024 },
  { label: 'Desktop', w: 1280, h: 800 },
  { label: 'Custom', w: 390, h: 720 },
]
function Trial({ form }: { form: FieldForm }) {
  const [at] = useState(() => new Date().toISOString())
  const [round, reset] = useState(0)
  const [s, set] = useState<Submission>({ form, answers: {} })
  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-base font-semibold">{form.title}</h3>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            reset(round + 1)
            set({ form, answers: {} })
          }}
        >
          Reset
        </Button>
      </div>
      <AnswerForm key={round} forms={[]} s={s} context={{ at }} preview change={(v) => v && set(v)} />
    </div>
  )
}
function Preview({ form }: { form?: FieldForm }) {
  const [preset, choose] = useState('iPhone')
  const [width, w] = useState('390'),
    [height, h] = useState('720')
  const [portrait, rotate] = useState(true)
  const [zoom, magnify] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const size = useElementSize(box)
  const device = devices.find((d) => d.label === preset)!
  const custom = preset === 'Custom'
  const clamp = (n: string) => Math.min(2560, Math.max(240, Math.round(Number(n) || 0)))
  const x = custom ? clamp(width) : device.w || size.width,
    y = custom ? clamp(height) : device.h || size.height
  const [a, b] = portrait || !device.w ? [x, y] : [y, x]
  const scale = zoom ? 1 : Math.min(1, size.width / a || 1, size.height / b || 1)
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg bg-muted p-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <AppSelect
            triggerAriaLabel="Preview size"
            options={devices.map((d) => ({ value: d.label, label: d.label }))}
            value={preset}
            onValueChange={(v) => {
              choose(v)
              rotate(true)
            }}
          />
        </div>
        <Button
          variant="outline"
          size="icon-xs"
          disabled={!device.w}
          aria-label="Rotate preview"
          onClick={() => rotate(!portrait)}
        >
          <RotateCw />
        </Button>
        <Button size="sm" variant="outline" onClick={() => magnify(!zoom)}>
          {zoom ? 'Fit' : '100%'}
        </Button>
      </div>
      {custom && (
        <div className="grid grid-cols-2 gap-2">
          {[width, height].map((value, i) => (
            <label key={i}>
              {i ? 'Height' : 'Width'}
              <input
                className={field}
                min={240}
                max={2560}
                type="number"
                value={value}
                onChange={(e) => (i ? h : w)(e.target.value)}
                onBlur={() => (i ? h : w)(String(clamp(value)))}
              />
            </label>
          ))}
        </div>
      )}
      <p className="text-center text-xs tabular-nums text-muted-foreground">
        {Math.round(a)} × {Math.round(b)} · {Math.round(scale * 100)}% · Interactive web preview
      </p>
      <div ref={box} className="relative overflow-auto" style={{ height: '48vh' }}>
        <div className="relative mx-auto overflow-hidden" style={{ width: a * scale, height: b * scale }}>
          <div
            className="absolute left-0 top-0 origin-top-left overflow-y-auto rounded-xl border bg-background shadow-sm"
            style={{ width: a, height: b, transformOrigin: 'top left', transform: 'scale(' + scale + ')' }}
            data-testid="form-preview"
          >
            {form ? (
              <Trial key={JSON.stringify(form)} form={form} />
            ) : (
              <p className="p-4 text-muted-foreground">Complete the questions to try this form.</p>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Try answers and resize the form. Test entries stay in the preview.
      </p>
    </div>
  )
}
export function FormDesigner({
  initial,
  save,
  close,
}: {
  initial: FormDraft
  save: (f: FieldForm) => void
  close: () => void
}) {
  const [draft, set] = useState(initial)
  const [items, replace] = useState(() => questions(initial))
  const [raw, toggle] = useState(false)
  const [selected, pick] = useState(0)
  const drag = useRef<number | null>(null)
  const [problem, fail] = useState('')
  const current = raw ? draft : editQuestions(draft, items)
  let form: FieldForm | undefined,
    error = '',
    preview: FieldForm | undefined
  try {
    preview = buildForm({ ...current, id: 'preview', title: current.title.trim() || 'Untitled form', version: '1' })
    form = buildForm(current)
  } catch (e) {
    error = (e as Error).message
  }
  function move(i: number, j: number) {
    replace(moveQuestion(items, i, j))
    pick(j)
  }
  function change(i: number, patch: Partial<Item>) {
    replace(changeQuestion(items, i, patch))
  }
  function switchMode() {
    if (raw) {
      if (!preview) return
      replace(questions(draft))
      pick(0)
    } else set(current)
    toggle(!raw)
  }
  return (
    <DialogShell
      title="Form designer"
      subtitle="Build a reusable template for field notes and road plans."
      onClose={close}
      size="xl"
      expandable
      footer={
        <div className="flex w-full items-center justify-end gap-3">
          <p className="mr-auto text-xs text-danger" role="status">
            {error || problem}
          </p>
          <Button size="sm" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!form}
            onClick={() => {
              try {
                if (form) save(form)
              } catch (e) {
                fail((e as Error).message)
              }
            }}
          >
            Use form
          </Button>
        </div>
      }
    >
      <div className="@container text-sm">
        <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))' }}>
          <div className="min-w-0 space-y-3 overflow-y-auto pr-2" style={{ maxHeight: '68vh' }}>
            <label className="block">
              Form title
              <input
                className={field}
                placeholder="Stream crossing"
                value={draft.title}
                onChange={(e) => set({ ...draft, title: e.target.value })}
              />
            </label>
            <div className="grid grid-cols-[2fr_1fr] gap-2">
              <label>
                Form ID
                <input
                  className={field}
                  placeholder="crossing"
                  value={draft.id}
                  onChange={(e) => set({ ...draft, id: e.target.value })}
                />
              </label>
              <label>
                Version
                <input
                  className={field}
                  type="number"
                  min={1}
                  value={draft.version}
                  onChange={(e) => set({ ...draft, version: e.target.value })}
                />
              </label>
            </div>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Questions</h3>
              <Button variant="ghost" size="xs" disabled={raw && !preview} onClick={switchMode}>
                {raw ? 'Visual editor' : 'Edit as text'}
              </Button>
            </div>
            {raw ? (
              <>
                <p className="text-xs text-muted-foreground">{sheetHelp}</p>
                <textarea
                  className={field}
                  rows={10}
                  aria-label="Questions"
                  value={draft.rows}
                  onChange={(e) => set({ ...draft, rows: e.target.value })}
                />
              </>
            ) : (
              <>
                {items.map((q, i) => {
                  const options = conditions(items, i)
                  return (
                    <div
                      key={i}
                      className="space-y-2 rounded-lg border p-2"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault()
                        if (drag.current !== null) move(drag.current, i)
                        drag.current = null
                      }}
                    >
                      <div className="flex items-center gap-1">
                        <span
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', String(i))
                            drag.current = i
                          }}
                          onDragEnd={() => (drag.current = null)}
                          className="cursor-grab"
                        >
                          <GripVertical className="size-4 text-muted-foreground" />
                        </span>
                        <button
                          className="min-w-0 flex-1 truncate text-left font-medium"
                          aria-expanded={i === selected}
                          onClick={() => pick(i === selected ? -1 : i)}
                        >
                          {i + 1}. {q.label || 'Untitled'}
                          {q.required ? ' *' : ''}
                        </button>
                        <span className="text-xs text-muted-foreground">{q.kind}</span>
                        {[-1, 1].map((step) => (
                          <Button
                            size="icon-xs"
                            key={step}
                            variant="ghost"
                            aria-label={'Move ' + q.label + (step === 1 ? ' down' : ' up')}
                            disabled={!items[i + step]}
                            onClick={() => move(i, i + step)}
                          >
                            {step === 1 ? <ArrowDown /> : <ArrowUp />}
                          </Button>
                        ))}
                      </div>
                      {selected === i && (
                        <div className="space-y-2">
                          <label className="block">
                            Question label
                            <input
                              className={field}
                              value={q.label}
                              onChange={(e) => change(i, { label: e.target.value.replace(/[|]/g, '') })}
                            />
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label>
                              Question ID
                              <input
                                className={field}
                                value={q.id}
                                onChange={(e) => change(i, { id: e.target.value.replace(/[|]/g, '') })}
                              />
                            </label>
                            <div>
                              Answer type
                              <AppSelect
                                triggerAriaLabel="Answer type"
                                value={q.kind}
                                options={types.map((value) => ({
                                  value,
                                  label: typeLabel(value),
                                }))}
                                onValueChange={(v) => change(i, { kind: v as Item['kind'] })}
                              />
                            </div>
                          </div>
                          {(q.kind === 'choice' || q.kind === 'number' || q.kind === 'calculated') && (
                            <label className="block">
                              {q.kind === 'calculated'
                                ? 'Formula (e.g. width * depth)'
                                : q.kind === 'choice'
                                  ? 'Choices, separated by commas'
                                  : 'Minimum, maximum'}
                              <input
                                className={field}
                                value={q.options}
                                onChange={(e) => change(i, { options: e.target.value.replace(/[|]/g, '') })}
                              />
                            </label>
                          )}
                          {(options.length > 0 || q.condition) && (
                            <div>
                              Show when
                              <AppSelect
                                triggerAriaLabel="Show when"
                                value={q.condition || '-'}
                                options={[{ value: '-', label: 'Always' }, ...options]}
                                onValueChange={(v) => change(i, { condition: v === '-' ? '' : v })}
                              />
                            </div>
                          )}
                          <div className="flex justify-between">
                            <label>
                              <input
                                type="checkbox"
                                checked={q.required}
                                onChange={(e) => change(i, { required: e.target.checked })}
                              />{' '}
                              Required
                            </label>
                            <ConfirmRemoveButton
                              label="Remove question"
                              question="Remove this question?"
                              onConfirm={() => {
                                replace(items.filter((_, n) => n !== i))
                                pick(0)
                              }}
                            >
                              Remove
                            </ConfirmRemoveButton>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={items.length >= 40}
                  onClick={() => {
                    replace(addQuestion(items))
                    pick(items.length)
                  }}
                >
                  Add question
                </Button>
              </>
            )}
          </div>
          <Preview form={preview} />
        </div>
      </div>
    </DialogShell>
  )
}
