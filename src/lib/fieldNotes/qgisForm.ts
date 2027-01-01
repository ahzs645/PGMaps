/**
 * A field form from a QGIS layer style (`.qml`): the attribute form a QField or Mergin Maps crew
 * fills in, as one PGMaps field form (`forms.ts`) for PGMaps Field and the Explorer. Each field's
 * edit widget gives the question's type (text box, value map, range, date, check box), its alias the
 * label, and a hard not-null constraint makes it required. What the format cannot hold (photo
 * widgets, value relations, expressions, more than 40 questions) comes back as a note, never
 * silently dropped.
 *
 * Written from the QGIS project file format as QGIS 3 writes it, and checked on New Graph
 * Environment's digital field forms (https://github.com/NewGraphEnvironment/dff-2022, CC0 1.0: the
 * test fixture is trimmed from its `data/qgis/form_fhap.qml`). No DOM or network access.
 */
import { attr, child, childElements, descendants, parseXml, type XmlElement } from '@/lib/styleExchange/xml'
import { checkForm, type FieldForm, type Question } from './forms'

/** The most questions a PGMaps form holds (`checkForm`). */
const MAX_QUESTIONS = 40
const MAX_CHOICES = 40
/** QGIS writes a Range widget without limits as the 32-bit integer extremes. */
const INT_LIMIT = 2147483647
/** Fields a layer keeps for itself, never asked of a crew. */
const SKIPPED = new Set(['fid', 'ogc_fid', 'objectid', 'id'])

export interface QgisFormRead {
  form: FieldForm
  /** One line for each field left out or changed. */
  notes: string[]
}

/** A question id from a field name: lowercase, letters, digits and _, starting with a letter. */
function questionId(name: string, used: Set<string>): string {
  let id =
    name
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^[^a-z]+/, '')
      .slice(0, 36) || 'field'
  for (let n = 2; used.has(id) || id in Object.prototype; n++) id = `${id.slice(0, 36)}_${n}`
  used.add(id)
  return id
}

/** A label PGMaps accepts: one line, no `|`, at most 100 characters. */
const cleanLabel = (text: string) =>
  text
    .replace(/[|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
const fromName = (name: string) => cleanLabel(name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))

/** The `<Option name=… value=…>` children of a widget's config map. */
function options(widget: XmlElement): Map<string, XmlElement> {
  const map = child(child(widget, 'config') ?? widget, 'Option')
  const out = new Map<string, XmlElement>()
  for (const option of map ? childElements(map, 'Option') : []) {
    const name = attr(option, 'name')
    if (name) out.set(name, option)
  }
  return out
}

/** QGIS's stored value for a value map's empty (NULL) entry. */
const QGIS_NULL = '{2839923C-8B7D-419E-B84B-CA2FE9B80EC7}'

/** A value map's shown texts, in order: the `name` of each entry (QGIS stores display → value). */
function valueMapChoices(widget: XmlElement): string[] {
  const list = options(widget).get('map')
  if (!list) return []
  return descendants(list, 'Option')
    .filter((entry) => attr(entry, 'value') !== null && attr(entry, 'value') !== QGIS_NULL)
    .map((entry) => attr(entry, 'name'))
    .filter((name): name is string => !!name)
}

function rangeLimit(value: string | null | undefined): number | undefined {
  const n = Number(value)
  return value != null && Number.isFinite(n) && Math.abs(n) < INT_LIMIT ? n : undefined
}

/** Reads a QGIS layer style's attribute form as a field form. Throws when the file has no form. */
export function formFromQgisQml(text: string, form: { id: string; title: string }): QgisFormRead {
  const root = parseXml(text)
  const config = child(root, 'fieldConfiguration')
  if (!config) throw Error('This QGIS style has no attribute form: it holds no field configuration.')
  const aliases = new Map<string, string>()
  for (const alias of childElements(child(root, 'aliases') ?? root, 'alias')) {
    const field = attr(alias, 'field')
    if (field && attr(alias, 'name')) aliases.set(field, attr(alias, 'name')!)
  }
  const required = new Set<string>()
  for (const constraint of childElements(child(root, 'constraints') ?? root, 'constraint')) {
    // Bit 1 of `constraints` is not null; strength 1 is a hard constraint, 2 a soft one QGIS only warns about.
    const bits = Number(attr(constraint, 'constraints') ?? 0)
    if (bits & 1 && attr(constraint, 'notnull_strength') === '1') required.add(attr(constraint, 'field') ?? '')
  }
  const notes: string[] = []
  const used = new Set<string>()
  const fields: Question[] = []
  for (const field of childElements(config, 'field')) {
    const name = attr(field, 'name') ?? ''
    const widget = child(field, 'editWidget')
    const kind = attr(widget, 'type') ?? 'TextEdit'
    if (!name || SKIPPED.has(name.toLowerCase()) || kind === 'Hidden') continue
    const label = cleanLabel(aliases.get(name) ?? '') || fromName(name)
    if (kind === 'ExternalResource') {
      notes.push(`${label}: a photo or file field; PGMaps Field takes photos with each observation instead.`)
      continue
    }
    let question: Question = { id: questionId(name, used), label, type: 'text' }
    if (kind === 'ValueMap' && widget) {
      const raw = valueMapChoices(widget)
      const choices = [...new Set(raw.map((c) => cleanLabel(c.replace(/,/g, ';'))).filter(Boolean))]
      if (raw.some((c) => c.includes(','))) notes.push(`${label}: commas in its options were written as semicolons.`)
      if (choices.length >= 2 && choices.length <= MAX_CHOICES) question = { ...question, type: 'choice', choices }
      else notes.push(`${label}: ${choices.length} options do not fit a choice of 2 to ${MAX_CHOICES}; asked as text.`)
    } else if (kind === 'Range' && widget) {
      const values = options(widget)
      const min = rangeLimit(attr(values.get('Min'), 'value'))
      const max = rangeLimit(attr(values.get('Max'), 'value'))
      question = {
        ...question,
        type: 'number',
        ...(min !== undefined ? { min } : {}),
        ...(max !== undefined ? { max } : {}),
      }
    } else if (kind === 'DateTime') question = { ...question, type: 'date' }
    else if (kind === 'CheckBox') question = { ...question, type: 'yesno' }
    else if (kind !== 'TextEdit') notes.push(`${label}: its ${kind} widget is asked as text.`)
    if (required.has(name)) question.required = true
    fields.push(question)
  }
  if (fields.length > MAX_QUESTIONS) {
    notes.push(
      `The form has ${fields.length} questions; PGMaps forms hold ${MAX_QUESTIONS}, so the last ${fields.length - MAX_QUESTIONS} (from ${fields[MAX_QUESTIONS].label}) were left out.`,
    )
    fields.length = MAX_QUESTIONS
  }
  if (descendants(root, 'editform').some((node) => (node.textContent ?? '').trim()))
    notes.push('A custom Qt Designer form (.ui) is not read; the questions follow the fields.')
  if (!fields.length) throw Error('No field of this QGIS form can be asked in PGMaps.')
  return { form: checkForm({ id: form.id, version: 1, title: form.title, fields }), notes }
}
