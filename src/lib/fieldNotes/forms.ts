/** A form is a portable specification. Answers always keep their exact definition. */
export const types = [
  'text',
  'number',
  'choice',
  'date',
  'yesno',
  'recorded',
  'accuracy',
  'calculated',
  'related',
] as const
export type Question = {
  id: string
  label: string
  type: (typeof types)[number]
  required?: boolean
  when?: { field: string; equals: string }
  choices?: string[]
  formula?: string
  min?: number
  max?: number
}
export type FieldForm = { id: string; version: number; title: string; fields: Question[] }
export type Submission = { form: FieldForm; answers: Record<string, string | number | boolean> }
const format = 'pgmaps-field-form/v1'
export const formKey = (f: FieldForm) => f.id + '@' + f.version
const key = (s: string) => typeof s === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(s) && !(s in Object.prototype)
const label = (s: string) => typeof s === 'string' && s.length <= 100 && !!s.trim() && !/[|\r\n]/.test(s)
function only(o: object, keys: string[]) {
  return !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k))
}
export function typeLabel(type: Question['type']) {
  return {
    text: 'Text',
    number: 'Number',
    date: 'Date',
    yesno: 'Yes / No',
    choice: 'Choice',
    recorded: 'Record date (UTC)',
    accuracy: 'GPS accuracy (m)',
    calculated: 'Calculated number',
    related: 'Related record',
  }[type]
}
export const automatic = (q: Question) => q.type === 'recorded' || q.type === 'accuracy' || q.type === 'calculated'
const numericType = (q: Question) => q.type === 'number' || q.type === 'accuracy' || q.type === 'calculated'
function parseFormula(value?: string) {
  return typeof value === 'string' && /^([a-z][a-z0-9_]{0,39}) *([-+*/]) *([a-z][a-z0-9_]{0,39})$/.exec(value)
}
export function checkForm(f: FieldForm) {
  if (
    !only(f, ['id', 'version', 'title', 'fields']) ||
    !key(f.id) ||
    !Number.isSafeInteger(f.version) ||
    f.version < 1 ||
    !label(f.title)
  )
    throw Error('Give the form a title, positive version and a short lowercase ID starting with a letter.')
  if (!Array.isArray(f.fields) || !f.fields.length || f.fields.length > 40) throw Error('Add 1–40 questions.')
  const ids = new Set<string>()
  f.fields.forEach((q, i) => {
    const name = 'Question ' + (i + 1)
    if (
      !only(q, ['id', 'label', 'type', 'required', 'min', 'max', 'choices', 'when', 'formula']) ||
      !key(q.id) ||
      ids.has(q.id) ||
      !label(q.label) ||
      !types.includes(q.type) ||
      (q.required !== undefined && typeof q.required !== 'boolean')
    )
      throw Error(name + ' needs a unique lowercase ID, a label and a supported type.')
    if (q.when !== undefined) {
      const w = q.when
      const parent = w && f.fields.slice(0, i).find((p) => p.id === w.field)
      if (!only(w, ['field', 'equals']) || !parent || !optionsFor(parent)?.includes(w.equals))
        throw Error(name + ' must depend on an earlier choice or yes/no answer.')
    }
    if (q.type === 'calculated') {
      const parts = parseFormula(q.formula)
      const numeric = (id: string) => f.fields.slice(0, i).some((p) => p.id === id && numericType(p))
      if (!parts || !numeric(parts[1]) || !numeric(parts[3]))
        throw Error(name + ' needs two earlier numeric IDs, for example width * depth.')
    } else if (q.formula !== undefined) throw Error(name + ' cannot have a formula.')
    ids.add(q.id)
    if (
      q.type === 'choice'
        ? !Array.isArray(q.choices) ||
          q.choices.length < 2 ||
          q.choices.length > 40 ||
          new Set(q.choices).size !== q.choices.length ||
          !q.choices.every((c) => label(c) && !c.includes(','))
        : q.choices !== undefined
    )
      throw Error(name + ' needs 2–40 different options for choice fields only.')
    if (
      [q.min, q.max].some((v) => v !== undefined && (q.type !== 'number' || !Number.isFinite(v))) ||
      (q.min !== undefined && q.max !== undefined && q.min > q.max)
    )
      throw Error(name + ' has an invalid numeric range.')
  })
  return f
}
export function saveForm(f: FieldForm) {
  return JSON.stringify({ pgmaps: format, form: checkForm(f) }, null, 2)
}
export function readForm(text: string): FieldForm {
  if (text.length > 500000) throw Error('This form is too large.')
  const data = JSON.parse(text)
  if (data?.pgmaps !== format) throw Error('Choose a PGMaps field form JSON file.')
  return checkForm(data.form)
}
export const sheetHelp =
  'One question per line. Use id | Label | type. Add * for required. Types are text, date, yesno, number, choice, recorded (UTC date), accuracy (GPS metres), related and calculated. Column four holds choices, a numeric range or two earlier numeric IDs joined by +, -, * or / (width * depth). Optional fifth column for a condition, e.g. blocked=Yes.'
export const sampleRows =
  'site_id | Site ID | text*\ncondition | Condition | choice* | Good, Fair, Poor\nwidth | Width (m) | number | 0,\nfollow_up | Follow up | yesno'
export function fromRows(id: string, title: string, rows: string, version = 1): FieldForm {
  const fields = rows
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((s, i): Question => {
      const [key, label, kind = '', options = '', condition = '', ...rest] = s.split('|').map((t) => t.trim())
      const type = kind.replace(/\*$/, '') as Question['type']
      const values = options.split(',').map((t) => t.trim())
      if (
        (condition && !condition.includes('=')) ||
        rest.length ||
        (options && type !== 'calculated' && type !== 'choice' && (type !== 'number' || values.length > 2))
      )
        throw Error('Check the columns in question ' + (i + 1) + '.')
      return {
        id: key,
        ...(condition
          ? { when: { field: condition.split('=')[0], equals: condition.slice(condition.indexOf('=') + 1) } }
          : {}),
        label,
        type,
        ...(type === 'calculated' ? { formula: options } : {}),
        ...(kind.endsWith('*') ? { required: true } : {}),
        ...(type === 'choice'
          ? { choices: values }
          : type === 'number'
            ? { ...(values[0] ? { min: Number(values[0]) } : {}), ...(values[1] ? { max: Number(values[1]) } : {}) }
            : {}),
      }
    })
  return checkForm({ id: id.trim(), version, title: title.trim(), fields })
}
export function toRows(f: FieldForm) {
  return f.fields
    .map((q) =>
      [
        q.id,
        q.label,
        q.type + (q.required ? '*' : ''),
        ...(q.formula
          ? [q.formula]
          : q.choices
            ? [q.choices.join(', ')]
            : q.min !== undefined || q.max !== undefined
              ? [[q.min, q.max].join(',')]
              : q.when
                ? ['']
                : []),
        ...(q.when ? [q.when.field + '=' + q.when.equals] : []),
      ].join(' | '),
    )
    .join('\n')
}
export const templates = [
  fromRows(
    'forestry',
    'Forestry',
    'plot | Plot ID | text*\nspecies | Leading species | text*\ndbh | Diameter (cm) | number | 0,\nheight | Height (m) | number | 0,\nhealth | Condition | choice | Healthy, Damaged, Dead, Unknown',
  ),
  fromRows(
    'crossing',
    'Stream crossing',
    'crossing | Crossing ID | text*\nstructure | Structure | choice* | Culvert, Bridge, Ford, Other\nwidth | Channel width (m) | number | 0,\nblocked | Blocked | yesno\nfollowup | Revisit | date',
  ),
  fromRows(
    'inspection',
    'Inspection',
    'asset | Asset ID | text*\nresult | Result | choice* | Pass, Repair, Review\nurgent | Urgent | yesno\nnext | Next visit | date\naction | Action | text',
  ),
  fromRows(
    'kerb_visit',
    'Kerb and sidewalk visit',
    'visit | Recorded (UTC) | recorded*\nprecision | GPS accuracy (m) | accuracy\nkerb | Kerb at the crossing | choice* | lowered, flush, raised, no crossing here\nwidth | Narrowest clear width (m) | number | 0, 10\nblocked | Blocked or narrowed by | choice | nothing, pole or sign, tree or roots, parked vehicles, snow, other\nsteps | Steps | yesno\nsurface | Surface | choice | smooth, cracked or uneven, gravel',
  ),
  fromRows(
    'tree_visit',
    'Tree visit',
    'visit | Recorded (UTC) | recorded*\nprecision | GPS accuracy (m) | accuracy\ntree | Tree number on the map | text\nfound | What is there | choice* | tree as mapped, tree gone, tree not on the map, not a tree\nspecies | Species, if sure | text\ndbh | Trunk diameter at 1.3 m (cm) | number | 0, 400\nheight | Height (m) | number | 0, 80\nhealth | Condition | choice | healthy, damaged, dead, unsure',
  ),
  fromRows(
    'pgmaps_site_visit',
    'Site visit',
    'parent | Inspect a saved record | related\nvisit | Recorded (UTC) | recorded*\nprecision | GPS accuracy (m) | accuracy\nwidth | Width (m) | number | 0,\ndepth | Depth (m) | number | 0,\narea | Cross-section (m²) | calculated | width * depth',
  ),
]
export function library(forms: FieldForm[], selected?: FieldForm) {
  const combined = [...(selected ? [selected] : []), ...templates, ...forms]
  return combined.filter((f, i) => combined.findIndex((v) => formKey(f) === formKey(v)) === i)
}
export function addForm(forms: FieldForm[], form: FieldForm) {
  checkForm(form)
  const existing = library(forms).find((f) => formKey(f) === formKey(form))
  if (existing) {
    if (existing.title !== form.title || toRows(existing) !== toRows(form))
      throw Error('This ID and version are already in use. Increase the version or choose another ID.')
    return forms
  }
  if (forms.length >= 100) throw Error('This library already holds 100 forms.')
  return [...forms, form]
}
export const optionsFor = (q: Question) => (q.type === 'yesno' ? ['Yes', 'No'] : q.choices)
export type FormContext = { at: string; source?: 'gps' | 'map'; accuracyM?: number }
export type RelatedOption = { value: string; label: string }
export function relatedOptions(
  records: Iterable<{ id: string; title?: string; note: string; at: string; kind: string }>,
  self: string,
) {
  return Array.from(records)
    .filter((n) => n.id !== self)
    .map((n) => ({
      value: n.id,
      label: (n.title || n.note.slice(0, 50) || n.kind) + ' · ' + n.at.slice(0, 10) + ' · ' + n.id.slice(-6),
    }))
}
export function fillForm(s: Submission, context?: FormContext): Submission {
  const answers = { ...s.answers }
  const next = { form: s.form, answers }
  for (const q of s.form.fields) {
    if (!visibleQuestion(next, q)) {
      delete answers[q.id]
      continue
    }
    if (q.type === 'recorded' && context) answers[q.id] = context.at.slice(0, 10)
    if (q.type === 'accuracy' && context) {
      const v = context.accuracyM
      if (context.source === 'gps' && v != null && Number.isFinite(v) && v >= 0) answers[q.id] = v
      else delete answers[q.id]
    }
    if (q.type === 'calculated') {
      delete answers[q.id]
      const parts = parseFormula(q.formula)
      if (!parts) continue
      const a = answers[parts[1]],
        b = answers[parts[3]]
      if (typeof a !== 'number' || typeof b !== 'number') continue
      const v = parts[2] === '*' ? a * b : parts[2] === '/' ? a / b : parts[2] === '+' ? a + b : a - b
      if (Number.isFinite(v)) answers[q.id] = v
    }
  }
  return next
}
export function answer(s: Submission, q: Question, value: string): Submission {
  const answers = { ...s.answers }
  if (!value.trim()) delete answers[q.id]
  else
    answers[q.id] =
      q.type === 'yesno'
        ? value === 'Yes'
        : q.type === 'number' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value) && Number.isFinite(Number(value))
          ? Number(value)
          : value
  return fillForm({ ...s, answers })
}
export const answerText = (s: Submission, q: Question) =>
  typeof s.answers[q.id] === 'boolean' ? (s.answers[q.id] ? 'Yes' : 'No') : String(s.answers[q.id] ?? '')
export function visibleQuestion(s: Submission, q: Question): boolean {
  if (!q.when) return true
  const parent = s.form.fields.find((p) => p.id === q.when!.field)
  return !!parent && answerText(s, parent) === q.when.equals
}
export function formError(s?: Submission): string | undefined {
  if (s === undefined) return
  try {
    if (!only(s, ['form', 'answers'])) throw Error()
    const { fields } = checkForm(s.form)
    if (
      !only(
        s.answers,
        fields.map((q) => q.id),
      )
    )
      throw Error()
    const expected = fillForm(s)
    for (const q of fields) {
      const v = s.answers[q.id]
      if (!visibleQuestion(s, q)) {
        if (v !== undefined) return 'Clear the hidden answer for ' + q.label + '.'
        continue
      }
      if (q.type === 'calculated' && v !== expected.answers[q.id]) return 'Recalculate ' + q.label + '.'
      if (v === undefined || (typeof v === 'string' && !v.trim())) {
        if (q.required) return q.label + ' is required.'
        continue
      }
      if (q.type === 'related' && (typeof v !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(v)))
        return 'Choose a related record.'
      if (numericType(q)) {
        if (
          typeof v !== 'number' ||
          !Number.isFinite(v) ||
          v < (q.min ?? (q.type === 'accuracy' ? 0 : -Infinity)) ||
          v > (q.max ?? Infinity)
        )
          return (
            'Check ' +
            q.label +
            ' ' +
            (q.min !== undefined ? '(min ' + q.min + ')' : '') +
            (q.max !== undefined ? ' (max ' + q.max + ')' : '')
          )
      } else if (
        q.type === 'yesno'
          ? typeof v !== 'boolean'
          : typeof v !== 'string' ||
            v.length > 1000 ||
            (q.type === 'choice' && !q.choices?.includes(v)) ||
            ((q.type === 'date' || q.type === 'recorded') &&
              (!/^\d{4}-\d\d-\d\d$/.test(v) ||
                !Number.isFinite(Date.parse(v)) ||
                new Date(v).toISOString().slice(0, 10) !== v))
      )
        return 'Check ' + q.label + (q.type === 'date' ? ' (YYYY-MM-DD).' : '.')
    }
  } catch {
    return 'Invalid field form or answers.'
  }
}
