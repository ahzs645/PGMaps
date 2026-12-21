import type { MiniAppManifest, MiniAppSource } from './miniApp'
import { driveNotice, isDriveLink } from './miniMapDownload'

// A shared link can name a public package ID, never a local library key.
// Show the origin and filename without disclosing signed parameters or private paths.
export function miniMapLinkPrompt(url: URL, savedTitle?: string) {
  let file = ''
  try {
    file = decodeURIComponent(url.pathname.split('/').pop() ?? '')
  } catch {
    // A malformed display name doesn't change the validated download address.
  }
  const filename = file.length <= 160 && /^[^/\\\p{Cc}\p{Cf}]+\.zip$/iu.test(file) ? file : 'Mini map ZIP'
  const description = savedTitle
    ? 'Download this package to compare it with “' + savedTitle + '”. You’ll review any changes before updating.'
    : 'Download and save this map? If you already have it, you’ll review any changes first.'
  return {
    host: url.host,
    filename,
    title: savedTitle ? 'Update mini map?' : 'Import mini map?',
    action: savedTitle ? 'Check for update' : 'Import map',
    description: isDriveLink(url) ? description + ' ' + driveNotice : description,
  }
}

type Copy<K> = { key: K; manifest: MiniAppManifest }
type Decision<K> = { action: 'both' } | { action: 'open' | 'update'; key: K }
type Match<K> = Copy<K> & { status: 'identical' | 'numbered' | 'older' | 'newer' | 'unknown' | 'conflict' }
export type ReviewImport<K> = (
  incoming: MiniAppManifest,
  matches: Match<K>[],
  signal: AbortSignal,
) => Promise<Decision<K>>

// ZIP comments, filenames, entry ordering and timestamps do not identify a map.
// Only compare payloads for matching normalized manifests. Bound peak memory on phones.
export async function sameMapBytes(a: MiniAppSource, b: MiniAppSource, signal: AbortSignal) {
  if (a.size !== b.size) return false
  for (let start = 0; start < a.size; start += 512 * 1024) {
    if (signal.aborted) throw Error('Import cancelled.')
    const length = Math.min(512 * 1024, a.size - start)
    const [left, right] = await Promise.all([a.read(start, length), b.read(start, length)])
    if (left.length !== length || right.length !== length) throw Error('Incomplete map copy.')
    for (let i = 0; i < length; i++) if (left[i] !== right[i]) return false
  }
  return true
}

export async function decideImport<K extends string | number, T extends Copy<K>>(
  incoming: MiniAppManifest,
  copies: T[],
  samePayload: (saved: T) => Promise<boolean>,
  review: ReviewImport<K> | undefined,
  signal: AbortSignal,
  expectedId?: string,
): Promise<{ action: 'add' } | { action: 'update' | 'open'; saved: T }> {
  if (expectedId !== undefined && incoming.id !== expectedId)
    throw Error('The downloaded map does not match the shared link. Nothing was saved.')
  const matches: Match<K>[] = []
  const { revision: a, ...content } = incoming
  const attributes = JSON.stringify(content)
  for (const saved of copies) {
    if (incoming.id !== saved.manifest.id) continue
    const { key, manifest } = saved
    const { revision: b, ...savedContent } = manifest
    if ((a === b || !a || !b) && attributes === JSON.stringify(savedContent) && (await samePayload(saved))) {
      if (a && !b) {
        matches.push({ key, manifest, status: 'numbered' })
        continue
      }
      // An exact match takes precedence over any older copies.
      matches.splice(0, matches.length, { key, manifest, status: 'identical' })
      break
    }
    const status = a === undefined || b === undefined ? 'unknown' : a === b ? 'conflict' : a > b ? 'newer' : 'older'
    matches.push({ key, manifest, status })
  }
  // A legacy copy with exactly this content only needs its revision recorded.
  const numbered = matches.filter((item) => item.status === 'numbered')
  if (numbered.length) matches.splice(0, matches.length, ...numbered)
  if (!matches.length) return { action: 'add' }
  if (!review || signal.aborted) throw Error('Import cancelled.')
  const decision = await review(incoming, matches, signal)
  if (signal.aborted) throw Error('Import cancelled.')
  if (decision.action === 'both' && matches[0].status !== 'identical' && matches[0].status !== 'numbered')
    return { action: 'add' }
  if (decision.action !== 'both') {
    const match = matches.find((item) => item.key === decision.key)
    const saved = copies.find((item) => item.key === decision.key)
    if (match && saved) {
      if (decision.action === 'open') return { action: 'open', saved }
      if (match.status !== 'identical' && match.status !== 'older') return { action: 'update', saved }
    }
  }
  throw Error('This copy cannot be replaced.')
}

export function revisionLabel(map: MiniAppManifest) {
  return map.revision === undefined ? 'Unversioned' : 'Revision ' + map.revision
}

export function compareCopy<K>(incoming: MiniAppManifest, match: Match<K>) {
  const { manifest: saved, status } = match
  const changes: string[] = []
  for (const layer of incoming.layers) {
    const before = saved.layers.find((item) => item.id === layer.id)
    if (!before) changes.push('Added ' + layer.label + ' · ' + layer.count.toLocaleString('en-CA'))
    else if (before.count !== layer.count)
      changes.push(
        layer.label + ' · ' + before.count.toLocaleString('en-CA') + ' → ' + layer.count.toLocaleString('en-CA'),
      )
  }
  for (const layer of saved.layers)
    if (!incoming.layers.some((item) => item.id === layer.id)) changes.push('Removed ' + layer.label)
  if (saved.format !== incoming.format)
    changes.push(incoming.format === 'pgmaps-minimap-v2' ? 'Added search and table' : 'Removed search and table')
  const [title, description, update] = (
    {
      identical: ['Already saved', 'This package matches your saved map.'],
      numbered: [
        'Save the revision?',
        'The map data is identical. Save the revision so future imports can tell which copy is newer.',
        'Save revision',
      ],
      newer: [
        'Update this map?',
        'This package has a newer revision. Updating keeps your default map setting.',
        'Update existing',
      ],
      older: ['You have a newer map', 'This package is older. You can keep it as a separate copy.'],
      conflict: [
        'Different contents',
        'Both copies have the same revision but their contents differ. Check the source before replacing your map.',
        'Replace existing',
      ],
      unknown: [
        'Compare maps',
        'The contents differ. A missing revision means we can’t tell which copy is newer.',
        'Replace existing',
      ],
    } as const
  )[status]
  return { title, description, changes, update }
}
