import { pose, sharedPhoto, type Listing, type Role, type SharedPhoto } from './sharedPhotos'
import type { HandDraft } from './handPlacing'

async function request<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const binary = data instanceof File
  const response = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    headers: data && !binary ? { 'Content-Type': 'application/json' } : undefined,
    body: binary ? data : JSON.stringify(data),
  })
  if (!response.ok) {
    const reply = await response.json().catch(() => null)
    throw new Error(reply?.error || 'The shared library could not answer. Try again.')
  }
  return response.json()
}

type Session = { role: Role }
const record = (photo: SharedPhoto) => 'photos/' + encodeURIComponent(photo.id)
export const sharing = {
  list: async () => (await request<Listing[]>('photos')).map(sharedPhoto),
  session: () => request<Session>('session'),
  enter: (key: string) => request<Session>('session', 'POST', { key }),
  leave: () => request<Session>('session', 'DELETE'),
  details: (photo: SharedPhoto) => request<{ title: string; building: string }>(record(photo)),
  upload: (file: File) => request<Listing>('photos', 'POST', file),
  save: (photo: SharedPhoto, draft: HandDraft) =>
    request<Listing>(record(photo), 'PATCH', {
      version: photo.version,
      title: draft.title ?? '',
      building: draft.building ?? '',
      ...pose(draft),
    }),
  remove: (photo: SharedPhoto) => request(record(photo), 'DELETE', { version: photo.version, confirm: photo.id }),
}
