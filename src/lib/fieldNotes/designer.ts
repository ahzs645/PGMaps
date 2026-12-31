import { fromRows, sampleRows, toRows, type FieldForm, type Question } from './forms'

export type FormDraft = { title: string; id: string; version: string; rows: string }
export function designForm(source?: FieldForm): FormDraft {
  return source
    ? { title: source.title, id: source.id, version: String(source.version + 1), rows: toRows(source) }
    : { title: '', id: '', version: '1', rows: sampleRows }
}
export function buildForm(d: FormDraft) {
  return fromRows(d.id, d.title, d.rows, Number(d.version))
}
export type Item = {
  id: string
  label: string
  kind: Question['type']
  required: boolean
  options: string
  condition: string
}
export function questions(d: FormDraft): Item[] {
  return d.rows
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((row) => {
      const [id, label = '', kind = '', options = '', condition = ''] = row.split('|').map((v) => v.trim())
      return {
        id,
        label,
        kind: kind.replace(/\*$/, '') as Question['type'],
        required: kind.endsWith('*'),
        options,
        condition,
      }
    })
}
export function editQuestions(d: FormDraft, items: Item[]) {
  const rows = items
    .map((q) =>
      [q.id, q.label, q.kind + (q.required ? '*' : ''), q.options, q.condition].join(' | ').replace(/( \| )+$/, ''),
    )
    .join('\n')
  return { ...d, rows }
}
export function moveQuestion(items: Item[], from: number, to: number) {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return items
  const next = [...items]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
export function addQuestion(items: Item[]) {
  let i = items.length + 1
  while (items.some((q) => q.id === 'question_' + i)) i++
  return [
    ...items,
    { id: 'question_' + i, label: 'New question', kind: 'text' as const, required: false, options: '', condition: '' },
  ]
}
export function conditions(items: Item[], index: number) {
  return items.slice(0, index).flatMap((q) =>
    (q.kind === 'yesno'
      ? ['Yes', 'No']
      : q.kind === 'choice'
        ? q.options
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean)
        : []
    ).map((c) => ({ label: q.label + ' = ' + c, value: q.id + '=' + c })),
  )
}
export function changeQuestion(items: Item[], index: number, patch: Partial<Item>) {
  const prev = items[index]
  return items.map((q, i) => {
    if (i === index)
      return {
        ...q,
        ...patch,
        ...(patch.kind && patch.kind !== q.kind ? { options: patch.kind === 'choice' ? 'First, Second' : '' } : {}),
      }
    if (patch.id !== undefined && prev.id) {
      const condition = q.condition.startsWith(prev.id + '=')
        ? patch.id + q.condition.slice(prev.id.length)
        : q.condition
      const options =
        q.kind === 'calculated'
          ? q.options.replace(/[a-z][a-z0-9_]*/g, (id) => (id === prev.id ? patch.id! : id))
          : q.options
      return { ...q, condition, options }
    }
    return q
  })
}
