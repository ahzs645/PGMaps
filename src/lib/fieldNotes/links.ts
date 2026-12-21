/** A share is a copy. Do not put local IDs, issue links, form answers, photos or their metadata in a URL. */
import { zlibSync, unzlibSync, strToU8, strFromU8 } from 'fflate'
import { SITE, validCamera, type MapCamera } from '@/lib/mapApps/links'
import { checkForm, type FieldForm } from './forms'
import { readNotes, serializeNotes, type FieldNote } from './notebook'

export type FieldShare =
  | { form: FieldForm; notes?: never; camera?: never }
  | { camera: MapCamera; notes: FieldNote[]; form?: never }
export const fieldFragment = '#field=v1.'
const maxBytes = 64000
const maxChars = 7500
const large = 'Too much for a link. Share a smaller selection or send a file.'
const bad = 'This field link is incomplete or invalid.'
function compact(n: FieldNote) {
  const { kind, at, title, note, category, points, color, arrow } = n
  return { kind, at, title, note, category, points, color, arrow }
}
function camera(c: MapCamera) {
  if (!c || !validCamera(c)) throw Error(bad)
  return { lng: c.lng, lat: c.lat, z: c.z }
}
export function fieldLink(data: FieldShare) {
  if (data.notes && data.notes.length > 100) throw Error(large)
  const payload = data.notes
    ? { camera: camera(data.camera), notes: data.notes.map(compact) }
    : { form: checkForm(data.form) }
  const raw = strToU8(JSON.stringify(payload))
  if (raw.length > maxBytes) throw Error(large)
  const zipped = zlibSync(raw)
  if (zipped.length > maxChars * 0.75) throw Error(large)
  const token = btoa(String.fromCharCode(...zipped))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
  return SITE + '/explorer' + fieldFragment + token
}
export function readFieldLink(link: string, newId: () => string): FieldShare {
  const token = link.trim().split('#')
  if (
    token.length !== 2 ||
    ![
      '',
      SITE + '/explorer',
      'pgmaps-field://field',
      'pgmaps-field-dev://field',
      'pgmaps-field-preview://field',
    ].includes(token[0]) ||
    !/^field=v1\.[a-zA-Z0-9_-]+$/.test(token[1]) ||
    token[1].length > maxChars + 10
  )
    throw Error(bad)
  try {
    const base64 = token[1]
      .slice(fieldFragment.length - 1)
      .replace(/-/g, '+')
      .replace(/_/g, '/')
    const packed = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (s) => s.charCodeAt(0))
    const bytes = unzlibSync(packed, { out: new Uint8Array(maxBytes + 1) })
    if (bytes.length > maxBytes) throw Error(bad)
    // fflate's synchronous reader doesn't verify the Adler-32 footer.
    let a = 1,
      b = 0
    for (const v of bytes) {
      a = (a + v) % 65521
      b = (b + a) % 65521
    }
    if (new DataView(packed.buffer).getUint32(packed.length - 4) !== b * 65536 + a) throw Error(bad)
    const data = JSON.parse(strFromU8(bytes))
    if (data.form) return { form: checkForm(data.form) }
    if (!Array.isArray(data.notes) || data.notes.length > 100) throw Error(bad)
    const notes = data.notes.map((n: FieldNote) => ({ ...compact(n), id: newId() }))
    return { camera: camera(data.camera), notes: notes.length ? readNotes(serializeNotes(notes)) : [] }
  } catch {
    throw Error(bad)
  }
}
export function previewShare(s: FieldShare) {
  if (s.form)
    return (
      s.form.title +
      ' · v' +
      s.form.version +
      ' · ' +
      s.form.fields.length +
      ' questions. Only the blank form is included.'
    )
  return [
    `Map centre ${s.camera.lat.toFixed(5)}, ${s.camera.lng.toFixed(5)} · zoom ${s.camera.z.toFixed(1)}`,
    ...(s.notes.length
      ? [
          `${s.notes.length} ${s.notes.length === 1 ? 'item' : 'items'} · exact locations, dates, titles, notes, categories and map styles. Photos and answers stay out of the link.`,
          ...s.notes.slice(0, 5).map((n) => (n.title || n.kind) + ' · ' + n.note.slice(0, 70)),
          ...(s.notes.length > 5 ? ['+ ' + (s.notes.length - 5) + ' more'] : []),
        ]
      : []),
  ].join('\n')
}
